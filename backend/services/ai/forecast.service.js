const crypto = require('crypto');
const Forecast = require('../../models/forecast.model');
const ForecastEvaluation = require('../../models/forecastEvaluation.model');
const ForecastModelState = require('../../models/forecastModelState.model');
const auditService = require('../audit.service');
const { RandomForestRegressor } = require('./randomForest.service');
const {
  movingAverageForecast,
  exponentialSmoothingForecast,
  seasonalNaiveForecast,
  computeMetrics
} = require('./baseline.service');
const { extractProductDatasets } = require('./dataExtractor.service');

const MODEL_VERSION = '2.0.0';
const MODEL_STATE_KEY = 'RANDOM_FOREST_DEMAND';

// Clear, documented data-sufficiency thresholds
const MIN_RECORDS_FOR_BASELINE = 2;
const MIN_PERIODS_FOR_BASELINE = 2;
const MIN_PERIODS_FOR_ML = 8;
const MIN_NON_ZERO_PERIODS_FOR_ML = 4;
const MIN_TRAINING_ROWS_FOR_ML = 5;

// Small deterministic hyperparameter candidates tuned strictly on chronological holdout folds
const RF_TUNING_GRID = [
  { nEstimators: 30, maxDepth: 4, minSamplesSplit: 2, minSamplesLeaf: 1, maxFeatures: 'sqrt', seed: 42 },
  { nEstimators: 50, maxDepth: 6, minSamplesSplit: 2, minSamplesLeaf: 2, maxFeatures: 'sqrt', seed: 42 }
];

// Concurrency lock prevents duplicate simultaneous training runs
let trainingInProgress = false;

function isTrainingRunning() {
  return trainingInProgress;
}

function getSeasonLength(granularity) {
  return granularity === 'MONTHLY' ? 12 : 52;
}

function scalePeriodDemandToHorizon(periodQty, granularity, horizonDays) {
  const periodDays = granularity === 'MONTHLY' ? 30 : 7;
  return Math.max(0, Number(((periodQty / periodDays) * horizonDays).toFixed(2)));
}

function getEligibility(ds) {
  if (ds.dataPointCount < MIN_RECORDS_FOR_BASELINE || ds.periodCount < MIN_PERIODS_FOR_BASELINE) {
    return {
      tier: 'INSUFFICIENT_DATA',
      reason: `Only ${ds.dataPointCount} sales record(s) across ${ds.periodCount} completed period(s). Need at least ${MIN_RECORDS_FOR_BASELINE} records and ${MIN_PERIODS_FOR_BASELINE} periods for a baseline estimate, or ${MIN_PERIODS_FOR_ML} periods (${MIN_NON_ZERO_PERIODS_FOR_ML} active) for Random Forest.`
    };
  }

  if (
    ds.periodCount < MIN_PERIODS_FOR_ML ||
    ds.nonZeroPeriods < MIN_NON_ZERO_PERIODS_FOR_ML ||
    ds.trainingRows.length < MIN_TRAINING_ROWS_FOR_ML
  ) {
    return {
      tier: 'BASELINE_FORECAST',
      reason: `Has ${ds.periodCount} completed period(s) (${ds.nonZeroPeriods} active). Random Forest needs at least ${MIN_PERIODS_FOR_ML} periods and ${MIN_NON_ZERO_PERIODS_FOR_ML} active demand periods; using best statistical baseline.`
    };
  }

  return {
    tier: 'ML_FORECAST',
    reason: `Eligible for Random Forest (${ds.periodCount} completed periods, ${ds.nonZeroPeriods} active, ${ds.trainingRows.length} chronological windows).`
  };
}

function buildModelComparisonSort(a, b) {
  if (a.m.mae !== b.m.mae) return a.m.mae - b.m.mae;
  if (a.m.rmse !== b.m.rmse) return a.m.rmse - b.m.rmse;
  return (a.m.smape || 0) - (b.m.smape || 0);
}

/**
 * Chronological expanding-window backtest comparing:
 *   1. Moving Average (3-period)
 *   2. Exponential Smoothing (alpha = 0.35)
 *   3. Seasonal Naive (when full seasonal cycle exists)
 *   4. Random Forest Regressor (when enough supervised rows exist)
 * Zero random shuffling; zero future data leakage.
 */
function runChronologicalEvaluation(ds, rfHyperparams = null) {
  const series = ds.series;
  const rows = ds.trainingRows;
  const seasonLength = getSeasonLength(ds.granularity || 'WEEKLY');
  const candidatesToTune = rfHyperparams ? [rfHyperparams] : RF_TUNING_GRID;

  // Random Forest chronological expanding-window evaluation (single pass — also reused for global metrics)
  if (rows.length >= MIN_TRAINING_ROWS_FOR_ML) {
    const initialTrainSize = Math.max(3, Math.floor(rows.length * 0.6));
    const rfActuals = [];
    const maMatched = [];
    const esMatched = [];
    const snMatched = [];
    const snActuals = [];

    for (let k = initialTrainSize; k < rows.length; k++) {
      rfActuals.push(rows[k].target);
      const periodIdx = k + 3; // trainingRows[0] corresponds to periodSeries[3]
      const hist = series.slice(0, periodIdx);
      maMatched.push(movingAverageForecast(hist, 3));
      esMatched.push(exponentialSmoothingForecast(hist, 0.35));

      const snVal = seasonalNaiveForecast(hist, seasonLength);
      if (snVal !== null) {
        snMatched.push(snVal);
        snActuals.push(rows[k].target);
      }
    }

    if (rfActuals.length > 0) {
      let bestRfResult = null;
      for (const cfg of candidatesToTune) {
        const preds = [];
        for (let k = initialTrainSize; k < rows.length; k++) {
          const trainX = rows.slice(0, k).map(r => r.features);
          const trainY = rows.slice(0, k).map(r => r.target);
          const rf = new RandomForestRegressor(cfg);
          rf.fit(trainX, trainY, ds.featureNames);
          const p = rf.predictOne(rows[k].features);
          preds.push(Number.isFinite(p) ? Math.max(0, p) : 0);
        }
        const m = computeMetrics(rfActuals, preds);
        if (!bestRfResult || buildModelComparisonSort({ m }, { m: bestRfResult.metrics }) < 0) {
          bestRfResult = { config: cfg, preds, metrics: m };
        }
      }

      const maMatchedMetrics = computeMetrics(rfActuals, maMatched);
      const esMatchedMetrics = computeMetrics(rfActuals, esMatched);
      const snMetrics = snActuals.length === rfActuals.length
        ? computeMetrics(snActuals, snMatched)
        : { mae: null, rmse: null, wape: null, smape: null, sampleCount: 0, totalActual: 0 };

      const trainPeriodStr = `${rows[0].periodKey} .. ${rows[initialTrainSize - 1].periodKey}`;
      const valPeriodStr = `${rows[initialTrainSize].periodKey} .. ${rows[rows.length - 1].periodKey}`;

      return {
        evaluatedOnSameHoldout: true,
        MovingAverage: maMatchedMetrics,
        ExponentialSmoothing: esMatchedMetrics,
        SeasonalNaive: snMetrics,
        RandomForestRegressor: bestRfResult.metrics,
        bestRfConfig: bestRfResult.config,
        validationFoldCount: rfActuals.length,
        trainingPeriod: trainPeriodStr,
        validationPeriod: valPeriodStr,
        _foldData: {
          actuals: rfActuals,
          rfPreds: bestRfResult.preds,
          maPreds: maMatched,
          esPreds: esMatched
        }
      };
    }
  }

  // Baseline-only walk-forward evaluation starting from t = 2
  const baseActuals = [];
  const maPreds = [];
  const esPreds = [];
  const snActuals = [];
  const snPreds = [];
  for (let t = 2; t < series.length; t++) {
    const history = series.slice(0, t);
    baseActuals.push(series[t]);
    maPreds.push(movingAverageForecast(history, 3));
    esPreds.push(exponentialSmoothingForecast(history, 0.35));
    const snVal = seasonalNaiveForecast(history, seasonLength);
    if (snVal !== null) {
      snActuals.push(series[t]);
      snPreds.push(snVal);
    }
  }

  return {
    evaluatedOnSameHoldout: false,
    MovingAverage: computeMetrics(baseActuals, maPreds),
    ExponentialSmoothing: computeMetrics(baseActuals, esPreds),
    SeasonalNaive: snActuals.length > 0
      ? computeMetrics(snActuals, snPreds)
      : { mae: null, rmse: null, wape: null, smape: null, sampleCount: 0, totalActual: 0 },
    RandomForestRegressor: { mae: null, rmse: null, wape: null, smape: null, sampleCount: 0, totalActual: 0 },
    bestRfConfig: null,
    validationFoldCount: baseActuals.length,
    trainingPeriod: ds.periods.length >= 2 ? `${ds.periods[0].key} .. ${ds.periods[1].key}` : '',
    validationPeriod: ds.periods.length >= 3 ? `${ds.periods[2].key} .. ${ds.periods[ds.periods.length - 1].key}` : '',
    _foldData: null
  };
}

function predictWithBestModel(modelName, ds, productModels) {
  if (modelName === 'RandomForestRegressor' && productModels[ds.productId] && ds.nextFeatureRow) {
    try {
      const savedJson = productModels[ds.productId];
      const rf = RandomForestRegressor.fromJSON(savedJson);
      if (rf.featureNames.length !== ds.nextFeatureRow.features.length) {
        throw new Error('Feature vector length mismatch with stored model');
      }
      const val = rf.predictOne(ds.nextFeatureRow.features);
      if (!Number.isFinite(val)) throw new Error('Non-finite Random Forest prediction');
      return { value: Math.max(0, val), usedModel: 'RandomForestRegressor', fallbackReason: '' };
    } catch (err) {
      return {
        value: exponentialSmoothingForecast(ds.series, 0.35),
        usedModel: 'ExponentialSmoothing',
        fallbackReason: `Stored Random Forest model could not be used (${err.message}); fell back to Exponential Smoothing baseline.`
      };
    }
  }

  if (modelName === 'SeasonalNaive') {
    const sn = seasonalNaiveForecast(ds.series, getSeasonLength(ds.granularity));
    if (sn !== null) return { value: sn, usedModel: 'SeasonalNaive', fallbackReason: '' };
  }

  if (modelName === 'ExponentialSmoothing') {
    return { value: exponentialSmoothingForecast(ds.series, 0.35), usedModel: 'ExponentialSmoothing', fallbackReason: '' };
  }

  return { value: movingAverageForecast(ds.series, 3), usedModel: 'MovingAverage', fallbackReason: '' };
}

/**
 * Separate Model Training & Evaluation job (never executed automatically on dashboard GET).
 * Uses a concurrency lock, tunes RF hyperparameters strictly on chronological holdout folds,
 * and keeps the previous model if the candidate performs worse globally.
 */
async function trainAndEvaluateModels({ userId = null, username = 'system', granularity = 'WEEKLY', referenceEndDate = null, reqMeta = {} } = {}) {
  if (trainingInProgress) {
    const err = new Error('A model training job is already running. Please wait for it to finish.');
    err.statusCode = 409;
    throw err;
  }

  trainingInProgress = true;
  try {
    const { datasets } = await extractProductDatasets({ granularity, referenceEndDate });
    const existingState = await ForecastModelState.findOne({ key: MODEL_STATE_KEY }).lean();

    const eligibleDatasets = datasets.filter(ds => getEligibility(ds).tier === 'ML_FORECAST');
    const evalRecords = [];
    const allRfActuals = [];
    const allRfPreds = [];
    const allMaPreds = [];
    const allEsPreds = [];
    const bestConfigByProduct = new Map();

    // Single pass: evaluate each product once and reuse fold predictions for global comparison
    for (const ds of datasets) {
      const elig = getEligibility(ds);
      if (elig.tier === 'INSUFFICIENT_DATA') continue;

      const evalRes = runChronologicalEvaluation(ds);
      if (evalRes.bestRfConfig) {
        bestConfigByProduct.set(ds.productId, evalRes.bestRfConfig);
      }

      const candidates = [
        { name: 'MovingAverage', m: evalRes.MovingAverage },
        { name: 'ExponentialSmoothing', m: evalRes.ExponentialSmoothing },
        ...(evalRes.SeasonalNaive?.sampleCount > 0 && evalRes.SeasonalNaive.sampleCount === evalRes.MovingAverage.sampleCount
          ? [{ name: 'SeasonalNaive', m: evalRes.SeasonalNaive }]
          : []),
        ...(evalRes.RandomForestRegressor.sampleCount > 0
          ? [{ name: 'RandomForestRegressor', m: evalRes.RandomForestRegressor }]
          : [])
      ].filter(c => c.m && c.m.mae !== null);

      candidates.sort(buildModelComparisonSort);
      const winnerName = candidates.length ? candidates[0].name : null;

      for (const c of candidates) {
        evalRecords.push({
          modelName: c.name,
          modelVersion: MODEL_VERSION,
          productId: ds.product._id,
          granularity,
          mae: c.m.mae,
          rmse: c.m.rmse,
          wape: c.m.wape,
          smape: c.m.smape,
          trainingPeriod: evalRes.trainingPeriod,
          validationPeriod: evalRes.validationPeriod,
          testPeriod: evalRes.validationPeriod,
          featureCount: c.name === 'RandomForestRegressor' ? ds.featureNames.length : 1,
          sampleCount: c.m.sampleCount,
          validationFoldCount: evalRes.validationFoldCount,
          isWinner: c.name === winnerName,
          notes: evalRes.evaluatedOnSameHoldout
            ? `Chronological expanding-window validation (winner: ${winnerName})`
            : 'Baseline walk-forward validation (insufficient data for Random Forest)',
          evaluatedBy: userId
        });
      }

      if (evalRes._foldData) {
        allRfActuals.push(...evalRes._foldData.actuals);
        allRfPreds.push(...evalRes._foldData.rfPreds);
        allMaPreds.push(...evalRes._foldData.maPreds);
        allEsPreds.push(...evalRes._foldData.esPreds);
      }
    }

    // Global aggregate comparison on identical holdout folds
    let globalWinner = '';
    let globalRfMae = null;
    let globalBestMae = null;
    if (allRfActuals.length > 0) {
      const globalMa = computeMetrics(allRfActuals, allMaPreds);
      const globalEs = computeMetrics(allRfActuals, allEsPreds);
      const globalRf = computeMetrics(allRfActuals, allRfPreds);
      globalRfMae = globalRf.mae;

      const globalList = [
        { name: 'MovingAverage', m: globalMa },
        { name: 'ExponentialSmoothing', m: globalEs },
        { name: 'RandomForestRegressor', m: globalRf }
      ].sort(buildModelComparisonSort);

      globalWinner = globalList[0].name;
      globalBestMae = globalList[0].m.mae;

      for (const item of globalList) {
        evalRecords.push({
          modelName: item.name,
          modelVersion: MODEL_VERSION,
          productId: null,
          granularity,
          mae: item.m.mae,
          rmse: item.m.rmse,
          wape: item.m.wape,
          smape: item.m.smape,
          trainingPeriod: 'Chronological Expanding Window',
          validationPeriod: 'Walk-Forward Holdout',
          testPeriod: 'Walk-Forward Holdout',
          featureCount: item.name === 'RandomForestRegressor' ? (eligibleDatasets[0]?.featureNames.length || 0) : 1,
          sampleCount: item.m.sampleCount,
          validationFoldCount: item.m.sampleCount,
          isWinner: item.name === globalWinner,
          notes: `Global comparison across ${eligibleDatasets.length} ML-eligible product(s)`,
          evaluatedBy: userId
        });
      }
    }

    await ForecastEvaluation.deleteMany({});
    if (evalRecords.length > 0) {
      await ForecastEvaluation.insertMany(evalRecords);
    }

    let stateDoc;
    if (eligibleDatasets.length === 0) {
      stateDoc = await ForecastModelState.findOneAndUpdate(
        { key: MODEL_STATE_KEY },
        {
          key: MODEL_STATE_KEY,
          modelName: 'RandomForestRegressor',
          modelVersion: MODEL_VERSION,
          granularity,
          status: 'INSUFFICIENT_DATA',
          statusMessage: `No products currently meet the minimum Random Forest threshold (>= ${MIN_PERIODS_FOR_ML} completed ${granularity.toLowerCase()} periods and >= ${MIN_NON_ZERO_PERIODS_FOR_ML} active periods). Best statistical baseline or Insufficient Data fallback will be used.`,
          featureNames: [],
          featureImportances: {},
          hyperparameters: {},
          serializedModel: null,
          trainingSampleCount: 0,
          eligibleProductsCount: 0,
          datasetVersion: '',
          bestGlobalModel: globalWinner,
          globalMae: globalBestMae,
          previousModelKept: false,
          trainedBy: userId,
          trainedAt: new Date()
        },
        { upsert: true, new: true }
      );
    } else {
      const productModels = {};
      let totalSamples = 0;
      let minStart = null;
      let maxEnd = null;
      const aggImportances = {};

      for (const ds of eligibleDatasets) {
        const X = ds.trainingRows.map(r => r.features);
        const y = ds.trainingRows.map(r => r.target);
        const tunedCfg = bestConfigByProduct.get(ds.productId) || RF_TUNING_GRID[0];
        const rf = new RandomForestRegressor(tunedCfg);
        rf.fit(X, y, ds.featureNames);
        productModels[ds.productId] = rf.toJSON();
        totalSamples += X.length;

        if (ds.firstSaleDate && (!minStart || ds.firstSaleDate < minStart)) minStart = ds.firstSaleDate;
        if (ds.lastSaleDate && (!maxEnd || ds.lastSaleDate > maxEnd)) maxEnd = ds.lastSaleDate;

        for (const [fName, imp] of Object.entries(rf.featureImportances)) {
          aggImportances[fName] = Number(((aggImportances[fName] || 0) + imp / eligibleDatasets.length).toFixed(4));
        }
      }

      const datasetVersion = crypto
        .createHash('sha1')
        .update(`${granularity}:${eligibleDatasets.length}:${totalSamples}:${minStart?.toISOString() || ''}:${maxEnd?.toISOString() || ''}`)
        .digest('hex')
        .slice(0, 10);

      // Retain previous READY model if it used the same granularity & feature set and achieved strictly lower global RF MAE
      const shouldKeepPrevious =
        existingState &&
        existingState.status === 'READY' &&
        existingState.granularity === granularity &&
        existingState.serializedModel?.productModels &&
        typeof existingState.globalMae === 'number' &&
        typeof globalRfMae === 'number' &&
        existingState.globalMae < globalRfMae &&
        existingState.datasetVersion === datasetVersion;

      if (shouldKeepPrevious) {
        stateDoc = await ForecastModelState.findOneAndUpdate(
          { key: MODEL_STATE_KEY },
          {
            $set: {
              previousModelKept: true,
              statusMessage: `Candidate model did not improve over previous model (MAE ${globalRfMae.toFixed(2)} vs ${existingState.globalMae.toFixed(2)}). Previous trained model retained.`,
              trainedAt: new Date()
            }
          },
          { new: true }
        );
      } else {
        const beatBaselineMsg = globalWinner === 'RandomForestRegressor'
          ? 'Random Forest achieved the lowest average error (MAE) across eligible products.'
          : `Best baseline (${globalWinner || 'baseline'}) achieved lower or equal error on current data; baseline is automatically selected for products where Random Forest did not beat it.`;

        stateDoc = await ForecastModelState.findOneAndUpdate(
          { key: MODEL_STATE_KEY },
          {
            key: MODEL_STATE_KEY,
            modelName: 'RandomForestRegressor',
            modelVersion: MODEL_VERSION,
            granularity,
            status: 'READY',
            statusMessage: `Evaluated ${eligibleDatasets.length} eligible product(s) (${totalSamples} chronological samples). ${beatBaselineMsg}`,
            featureNames: eligibleDatasets[0].featureNames,
            featureImportances: aggImportances,
            hyperparameters: { tuningGrid: RF_TUNING_GRID },
            serializedModel: { productModels },
            trainingSampleCount: totalSamples,
            eligibleProductsCount: eligibleDatasets.length,
            trainingStartDate: minStart,
            trainingEndDate: maxEnd,
            datasetVersion,
            bestGlobalModel: globalWinner,
            globalMae: globalRfMae,
            previousModelKept: false,
            trainedBy: userId,
            trainedAt: new Date()
          },
          { upsert: true, new: true }
        );
      }
    }

    await auditService.log({
      actorUserId: userId,
      actorName: username,
      action: 'MODEL_TRAINED',
      module: 'FORECAST',
      resourceType: 'ForecastModelState',
      resourceId: String(stateDoc._id),
      resourceName: 'RandomForestRegressor',
      description: stateDoc.statusMessage,
      newValues: {
        status: stateDoc.status,
        modelVersion: MODEL_VERSION,
        eligibleProductsCount: stateDoc.eligibleProductsCount,
        trainingSampleCount: stateDoc.trainingSampleCount,
        bestGlobalModel: stateDoc.bestGlobalModel,
        evaluationCount: evalRecords.length
      },
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent
    });

    return {
      modelState: stateDoc,
      evaluations: evalRecords
    };
  } finally {
    trainingInProgress = false;
  }
}

/**
 * Generates demand forecasts for all active products using the best validated model per product
 * (Random Forest only when it beat or tied baselines on chronological holdout; otherwise winning baseline).
 * Never retrains on dashboard loads.
 */
async function generateForecasts({ userId = null, username = 'system', horizonDays = 30, granularity = 'WEEKLY', referenceEndDate = null, reqMeta = {} } = {}) {
  const { datasets } = await extractProductDatasets({ granularity, referenceEndDate });
  const modelState = await ForecastModelState.findOne({ key: MODEL_STATE_KEY }).lean();
  const evaluations = await ForecastEvaluation.find({}).lean();

  const productModels =
    modelState?.status === 'READY' &&
    modelState?.granularity === granularity &&
    modelState?.serializedModel?.productModels
      ? modelState.serializedModel.productModels
      : {};

  const forecastPeriodLabel = `NEXT_${horizonDays}_DAYS`;
  const generated = [];

  for (const ds of datasets) {
    const elig = getEligibility(ds);
    let forecastStatus = elig.tier;
    let modelName = 'None';
    let forecastQuantity = null;
    let statusReason = elig.reason;
    let featureSnapshot = {};

    const prodEvals = evaluations.filter(e => String(e.productId) === ds.productId);
    const prodWinner = prodEvals.find(e => e.isWinner);
    const rfEval = prodEvals.find(e => e.modelName === 'RandomForestRegressor');

    if (forecastStatus === 'ML_FORECAST' && productModels[ds.productId] && ds.nextFeatureRow) {
      // Honor chronological backtest winner: use RF only if RF won/tied or no evaluation row exists yet
      const preferredModel = prodWinner ? prodWinner.modelName : 'RandomForestRegressor';
      const pred = predictWithBestModel(preferredModel, ds, productModels);
      modelName = pred.usedModel;
      forecastQuantity = scalePeriodDemandToHorizon(pred.value, granularity, horizonDays);

      if (modelName === 'RandomForestRegressor') {
        statusReason = `Random Forest selected (won or tied chronological backtest with ${ds.periodCount} completed periods).`;
        ds.featureNames.forEach((name, i) => {
          featureSnapshot[name] = ds.nextFeatureRow.features[i];
        });
      } else {
        forecastStatus = 'BASELINE_FORECAST';
        statusReason = pred.fallbackReason ||
          `${modelName} selected because it outperformed Random Forest on chronological backtest (${prodWinner?.mae?.toFixed(2)} vs RF MAE ${rfEval?.mae?.toFixed(2) ?? 'N/A'}).`;
      }
    } else if (forecastStatus === 'ML_FORECAST' && !productModels[ds.productId]) {
      forecastStatus = 'BASELINE_FORECAST';
      const fallbackModel = prodWinner && prodWinner.modelName !== 'RandomForestRegressor'
        ? prodWinner.modelName
        : 'ExponentialSmoothing';
      const pred = predictWithBestModel(fallbackModel, ds, productModels);
      modelName = pred.usedModel;
      forecastQuantity = scalePeriodDemandToHorizon(pred.value, granularity, horizonDays);
      statusReason = `Sufficient data for ML, but Random Forest is not trained for ${granularity.toLowerCase()} granularity yet. Showing ${modelName} baseline.`;
    } else if (forecastStatus === 'BASELINE_FORECAST') {
      const chosenBaseline = prodWinner && prodWinner.modelName !== 'RandomForestRegressor'
        ? prodWinner.modelName
        : 'MovingAverage';
      const pred = predictWithBestModel(chosenBaseline, ds, productModels);
      modelName = pred.usedModel;
      forecastQuantity = scalePeriodDemandToHorizon(pred.value, granularity, horizonDays);
    }

    const dailyDemandRate = forecastQuantity !== null ? Number((forecastQuantity / horizonDays).toFixed(4)) : null;

    const doc = await Forecast.findOneAndUpdate(
      { productId: ds.product._id, forecastPeriod: forecastPeriodLabel },
      {
        productId: ds.product._id,
        forecastPeriod: forecastPeriodLabel,
        horizonDays,
        granularity,
        forecastQuantity,
        dailyDemandRate,
        modelName,
        modelVersion: MODEL_VERSION,
        forecastStatus,
        trainingStartDate: ds.firstSaleDate,
        trainingEndDate: ds.lastSaleDate,
        dataPointCount: ds.dataPointCount,
        periodCount: ds.periodCount,
        nonZeroPeriods: ds.nonZeroPeriods,
        averageHistoricalDemand: ds.averageDemand,
        demandStdDev: ds.demandStdDev,
        statusReason,
        featureSnapshot,
        generatedBy: userId,
        generatedAt: new Date()
      },
      { upsert: true, new: true }
    );

    generated.push({
      forecast: doc,
      datasetSummary: {
        productId: ds.productId,
        itemName: ds.product.itemName,
        category: ds.product.category,
        totalSold: ds.totalSold,
        periods: ds.periods.map(p => ({ key: p.key, qty: p.qty }))
      }
    });
  }

  await auditService.log({
    actorUserId: userId,
    actorName: username,
    action: 'FORECAST_GENERATED',
    module: 'FORECAST',
    resourceType: 'Forecast',
    description: `Generated ${forecastPeriodLabel} demand forecasts for ${generated.length} product(s).`,
    newValues: {
      horizonDays,
      granularity,
      mlCount: generated.filter(g => g.forecast.forecastStatus === 'ML_FORECAST').length,
      baselineCount: generated.filter(g => g.forecast.forecastStatus === 'BASELINE_FORECAST').length,
      insufficientCount: generated.filter(g => g.forecast.forecastStatus === 'INSUFFICIENT_DATA').length
    },
    ipAddress: reqMeta.ipAddress,
    userAgent: reqMeta.userAgent
  });

  return generated;
}

module.exports = {
  MODEL_VERSION,
  MIN_RECORDS_FOR_BASELINE,
  MIN_PERIODS_FOR_BASELINE,
  MIN_PERIODS_FOR_ML,
  MIN_NON_ZERO_PERIODS_FOR_ML,
  MIN_TRAINING_ROWS_FOR_ML,
  RF_TUNING_GRID,
  isTrainingRunning,
  getEligibility,
  runChronologicalEvaluation,
  trainAndEvaluateModels,
  generateForecasts
};
