const Forecast = require('../../models/forecast.model');
const ForecastEvaluation = require('../../models/forecastEvaluation.model');
const ForecastModelState = require('../../models/forecastModelState.model');
const auditService = require('../audit.service');
const { RandomForestRegressor } = require('./randomForest.service');
const { movingAverageForecast, exponentialSmoothingForecast, computeMetrics } = require('./baseline.service');
const { extractProductDatasets } = require('./dataExtractor.service');

const MODEL_VERSION = '1.0.0';
const MODEL_STATE_KEY = 'RANDOM_FOREST_DEMAND';

// Clear, documented data-sufficiency thresholds
const MIN_RECORDS_FOR_BASELINE = 2;
const MIN_PERIODS_FOR_BASELINE = 2;
const MIN_PERIODS_FOR_ML = 8;
const MIN_NON_ZERO_PERIODS_FOR_ML = 4;
const MIN_TRAINING_ROWS_FOR_ML = 5;

function scalePeriodDemandToHorizon(periodQty, granularity, horizonDays) {
  const periodDays = granularity === 'MONTHLY' ? 30 : 7;
  return Math.max(0, Number(((periodQty / periodDays) * horizonDays).toFixed(2)));
}

function getEligibility(ds) {
  if (ds.dataPointCount < MIN_RECORDS_FOR_BASELINE || ds.periodCount < MIN_PERIODS_FOR_BASELINE) {
    return {
      tier: 'INSUFFICIENT_DATA',
      reason: `Only ${ds.dataPointCount} sales record(s) across ${ds.periodCount} period(s). Need at least ${MIN_RECORDS_FOR_BASELINE} records and ${MIN_PERIODS_FOR_BASELINE} periods for baseline, or ${MIN_PERIODS_FOR_ML} periods (${MIN_NON_ZERO_PERIODS_FOR_ML} active) for Random Forest.`
    };
  }

  if (
    ds.periodCount < MIN_PERIODS_FOR_ML ||
    ds.nonZeroPeriods < MIN_NON_ZERO_PERIODS_FOR_ML ||
    ds.trainingRows.length < MIN_TRAINING_ROWS_FOR_ML
  ) {
    return {
      tier: 'BASELINE_FORECAST',
      reason: `Has ${ds.periodCount} period(s) (${ds.nonZeroPeriods} non-zero). Random Forest requires >= ${MIN_PERIODS_FOR_ML} periods and >= ${MIN_NON_ZERO_PERIODS_FOR_ML} non-zero demand periods; using statistical baseline.`
    };
  }

  return {
    tier: 'ML_FORECAST',
    reason: `Eligible for Random Forest (${ds.periodCount} periods, ${ds.nonZeroPeriods} non-zero, ${ds.trainingRows.length} supervised windows).`
  };
}

/**
 * Chronological expanding-window backtest comparing:
 *   1. Moving Average
 *   2. Exponential Smoothing
 *   3. Random Forest Regressor (when enough supervised rows exist)
 * Zero random shuffling; zero future data leakage.
 */
function runChronologicalEvaluation(ds, rfHyperparams = {}) {
  const series = ds.series;
  const rows = ds.trainingRows;

  // Baseline chronological walk-forward starting from t = 2
  const baseActuals = [];
  const maPreds = [];
  const esPreds = [];
  for (let t = 2; t < series.length; t++) {
    const history = series.slice(0, t);
    baseActuals.push(series[t]);
    maPreds.push(movingAverageForecast(history, 3));
    esPreds.push(exponentialSmoothingForecast(history, 0.35));
  }

  const maMetrics = computeMetrics(baseActuals, maPreds);
  const esMetrics = computeMetrics(baseActuals, esPreds);

  // Random Forest chronological expanding-window evaluation (if eligible)
  let rfMetrics = { mae: null, rmse: null, smape: null, sampleCount: 0 };
  let rfFolds = 0;
  let trainPeriodStr = '';
  let valPeriodStr = '';

  if (rows.length >= MIN_TRAINING_ROWS_FOR_ML) {
    const initialTrainSize = Math.max(3, Math.floor(rows.length * 0.6));
    const rfActuals = [];
    const rfPreds = [];
    const maMatched = [];
    const esMatched = [];

    for (let k = initialTrainSize; k < rows.length; k++) {
      const trainX = rows.slice(0, k).map(r => r.features);
      const trainY = rows.slice(0, k).map(r => r.target);
      const rf = new RandomForestRegressor({
        nEstimators: rfHyperparams.nEstimators || 35,
        maxDepth: rfHyperparams.maxDepth || 5,
        minSamplesSplit: 2,
        minSamplesLeaf: 1,
        maxFeatures: 'sqrt',
        seed: 42
      });
      rf.fit(trainX, trainY, ds.featureNames);
      rfPreds.push(rf.predictOne(rows[k].features));
      rfActuals.push(rows[k].target);

      // Matched baseline predictions on exact same test timestamps for apples-to-apples comparison
      const periodIdx = k + 3; // trainingRows[0] corresponds to periodSeries[3]
      const hist = series.slice(0, periodIdx);
      maMatched.push(movingAverageForecast(hist, 3));
      esMatched.push(exponentialSmoothingForecast(hist, 0.35));
      rfFolds++;
    }

    if (rfActuals.length > 0) {
      rfMetrics = computeMetrics(rfActuals, rfPreds);
      const maMatchedMetrics = computeMetrics(rfActuals, maMatched);
      const esMatchedMetrics = computeMetrics(rfActuals, esMatched);
      trainPeriodStr = `${rows[0].periodKey} .. ${rows[initialTrainSize - 1].periodKey}`;
      valPeriodStr = `${rows[initialTrainSize].periodKey} .. ${rows[rows.length - 1].periodKey}`;
      return {
        evaluatedOnSameHoldout: true,
        MovingAverage: maMatchedMetrics,
        ExponentialSmoothing: esMatchedMetrics,
        RandomForestRegressor: rfMetrics,
        validationFoldCount: rfFolds,
        trainingPeriod: trainPeriodStr,
        validationPeriod: valPeriodStr
      };
    }
  }

  return {
    evaluatedOnSameHoldout: false,
    MovingAverage: maMetrics,
    ExponentialSmoothing: esMetrics,
    RandomForestRegressor: rfMetrics,
    validationFoldCount: baseActuals.length,
    trainingPeriod: ds.periods.length >= 2 ? `${ds.periods[0].key} .. ${ds.periods[1].key}` : '',
    validationPeriod: ds.periods.length >= 3 ? `${ds.periods[2].key} .. ${ds.periods[ds.periods.length - 1].key}` : ''
  };
}

/**
 * Separate Model Training & Evaluation job (never executed automatically on dashboard GET).
 */
async function trainAndEvaluateModels({ userId = null, username = 'system', granularity = 'WEEKLY', referenceEndDate = null, reqMeta = {} } = {}) {
  const { datasets } = await extractProductDatasets({ granularity, referenceEndDate });

  const eligibleDatasets = datasets.filter(ds => getEligibility(ds).tier === 'ML_FORECAST');
  const hyperparameters = {
    nEstimators: 40,
    maxDepth: 6,
    minSamplesSplit: 2,
    minSamplesLeaf: 1,
    maxFeatures: 'sqrt',
    seed: 42
  };

  // Run chronological evaluation per product and aggregate across eligible products
  const evalRecords = [];
  const allRfActuals = [];
  const allRfPreds = [];
  const allMaPreds = [];
  const allEsPreds = [];

  for (const ds of datasets) {
    const elig = getEligibility(ds);
    if (elig.tier === 'INSUFFICIENT_DATA') continue;

    const evalRes = runChronologicalEvaluation(ds, hyperparameters);

    // Determine winner by lowest MAE (with sMAPE tiebreaker)
    const candidates = [
      { name: 'MovingAverage', m: evalRes.MovingAverage },
      { name: 'ExponentialSmoothing', m: evalRes.ExponentialSmoothing },
      ...(evalRes.RandomForestRegressor.sampleCount > 0
        ? [{ name: 'RandomForestRegressor', m: evalRes.RandomForestRegressor }]
        : [])
    ].filter(c => c.m && c.m.mae !== null);

    let winnerName = candidates.length ? candidates[0].name : null;
    if (candidates.length > 1) {
      candidates.sort((a, b) => (a.m.mae - b.m.mae) || ((a.m.smape || 0) - (b.m.smape || 0)));
      winnerName = candidates[0].name;
    }

    for (const c of candidates) {
      evalRecords.push({
        modelName: c.name,
        modelVersion: MODEL_VERSION,
        productId: ds.product._id,
        granularity,
        mae: c.m.mae,
        rmse: c.m.rmse,
        smape: c.m.smape,
        trainingPeriod: evalRes.trainingPeriod,
        validationPeriod: evalRes.validationPeriod,
        testPeriod: evalRes.validationPeriod,
        featureCount: c.name === 'RandomForestRegressor' ? ds.featureNames.length : 1,
        sampleCount: c.m.sampleCount,
        validationFoldCount: evalRes.validationFoldCount,
        isWinner: c.name === winnerName,
        notes: evalRes.evaluatedOnSameHoldout
          ? 'Chronological expanding-window validation'
          : 'Baseline walk-forward validation (insufficient data for ML)',
        evaluatedBy: userId
      });
    }

    // Collect pooled RF vs baseline predictions for global model comparison
    if (elig.tier === 'ML_FORECAST' && ds.trainingRows.length >= MIN_TRAINING_ROWS_FOR_ML) {
      const rows = ds.trainingRows;
      const splitIdx = Math.max(3, Math.floor(rows.length * 0.6));
      for (let k = splitIdx; k < rows.length; k++) {
        const trainX = rows.slice(0, k).map(r => r.features);
        const trainY = rows.slice(0, k).map(r => r.target);
        const rf = new RandomForestRegressor(hyperparameters);
        rf.fit(trainX, trainY, ds.featureNames);
        allRfPreds.push(rf.predictOne(rows[k].features));
        allRfActuals.push(rows[k].target);

        const hist = ds.series.slice(0, k + 3);
        allMaPreds.push(movingAverageForecast(hist, 3));
        allEsPreds.push(exponentialSmoothingForecast(hist, 0.35));
      }
    }
  }

  // Persist global aggregate comparison if >= 1 product had chronological ML test points
  if (allRfActuals.length > 0) {
    const globalMa = computeMetrics(allRfActuals, allMaPreds);
    const globalEs = computeMetrics(allRfActuals, allEsPreds);
    const globalRf = computeMetrics(allRfActuals, allRfPreds);
    const globalList = [
      { name: 'MovingAverage', m: globalMa },
      { name: 'ExponentialSmoothing', m: globalEs },
      { name: 'RandomForestRegressor', m: globalRf }
    ].sort((a, b) => a.m.mae - b.m.mae);

    const globalWinner = globalList[0].name;
    for (const item of globalList) {
      evalRecords.push({
        modelName: item.name,
        modelVersion: MODEL_VERSION,
        productId: null,
        granularity,
        mae: item.m.mae,
        rmse: item.m.rmse,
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

  // Replace previous evaluations for clean latest snapshot
  await ForecastEvaluation.deleteMany({});
  if (evalRecords.length > 0) {
    await ForecastEvaluation.insertMany(evalRecords);
  }

  // Train final per-product models OR pooled global Random Forest model
  // Wait: if eligibleDatasets exist, align features cleanly and store per-product models inside serializedModel map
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
        statusMessage: `No products currently meet the minimum ML threshold (>= ${MIN_PERIODS_FOR_ML} chronological ${granularity.toLowerCase()} periods and >= ${MIN_NON_ZERO_PERIODS_FOR_ML} non-zero periods). Baseline or Insufficient Data fallback will be used.`,
        featureNames: [],
        featureImportances: {},
        hyperparameters,
        serializedModel: null,
        trainingSampleCount: 0,
        eligibleProductsCount: 0,
        trainedBy: userId,
        trainedAt: new Date()
      },
      { upsert: true, new: true }
    );
  } else {
    // Train dedicated Random Forest model per eligible product (avoids cross-SKU scale distortion between e.g. Seed bags and Pesticide bottles)
    const productModels = {};
    let totalSamples = 0;
    let minStart = null;
    let maxEnd = null;
    const aggImportances = {};

    for (const ds of eligibleDatasets) {
      const X = ds.trainingRows.map(r => r.features);
      const y = ds.trainingRows.map(r => r.target);
      const rf = new RandomForestRegressor(hyperparameters);
      rf.fit(X, y, ds.featureNames);
      productModels[ds.productId] = rf.toJSON();
      totalSamples += X.length;

      if (ds.firstSaleDate && (!minStart || ds.firstSaleDate < minStart)) minStart = ds.firstSaleDate;
      if (ds.lastSaleDate && (!maxEnd || ds.lastSaleDate > maxEnd)) maxEnd = ds.lastSaleDate;

      for (const [fName, imp] of Object.entries(rf.featureImportances)) {
        aggImportances[fName] = Number(((aggImportances[fName] || 0) + imp / eligibleDatasets.length).toFixed(4));
      }
    }

    stateDoc = await ForecastModelState.findOneAndUpdate(
      { key: MODEL_STATE_KEY },
      {
        key: MODEL_STATE_KEY,
        modelName: 'RandomForestRegressor',
        modelVersion: MODEL_VERSION,
        granularity,
        status: 'READY',
        statusMessage: `Trained Random Forest Regressor across ${eligibleDatasets.length} eligible product(s) (${totalSamples} chronological samples).`,
        featureNames: eligibleDatasets[0].featureNames,
        featureImportances: aggImportances,
        hyperparameters,
        serializedModel: { productModels },
        trainingSampleCount: totalSamples,
        eligibleProductsCount: eligibleDatasets.length,
        trainingStartDate: minStart,
        trainingEndDate: maxEnd,
        trainedBy: userId,
        trainedAt: new Date()
      },
      { upsert: true, new: true }
    );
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
      eligibleProductsCount: stateDoc.eligibleProductsCount,
      trainingSampleCount: stateDoc.trainingSampleCount,
      evaluationCount: evalRecords.length
    },
    ipAddress: reqMeta.ipAddress,
    userAgent: reqMeta.userAgent
  });

  if (evalRecords.length > 0) {
    await auditService.log({
      actorUserId: userId,
      actorName: username,
      action: 'MODEL_EVALUATED',
      module: 'FORECAST',
      resourceType: 'ForecastEvaluation',
      description: `Evaluated baseline and Random Forest models across ${evalRecords.length} metric entries.`,
      ipAddress: reqMeta.ipAddress,
      userAgent: reqMeta.userAgent
    });
  }

  return {
    modelState: stateDoc,
    evaluations: evalRecords
  };
}

/**
 * Generates demand forecasts for all active products using stored trained model (if READY)
 * or honest baseline/insufficient-data fallback. Does NOT retrain on dashboard loads.
 */
async function generateForecasts({ userId = null, username = 'system', horizonDays = 30, granularity = 'WEEKLY', referenceEndDate = null, reqMeta = {} } = {}) {
  const { datasets } = await extractProductDatasets({ granularity, referenceEndDate });
  const modelState = await ForecastModelState.findOne({ key: MODEL_STATE_KEY }).lean();
  const evaluations = await ForecastEvaluation.find({}).lean();

  const productModels = modelState?.status === 'READY' && modelState?.serializedModel?.productModels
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

    if (forecastStatus === 'ML_FORECAST' && productModels[ds.productId] && ds.nextFeatureRow) {
      const rf = RandomForestRegressor.fromJSON(productModels[ds.productId]);
      const rawPeriodPred = rf.predictOne(ds.nextFeatureRow.features);
      forecastQuantity = scalePeriodDemandToHorizon(rawPeriodPred, granularity, horizonDays);
      modelName = 'RandomForestRegressor';
      ds.featureNames.forEach((name, i) => {
        featureSnapshot[name] = ds.nextFeatureRow.features[i];
      });
    } else if (forecastStatus === 'ML_FORECAST' && !productModels[ds.productId]) {
      // Eligible for ML, but admin hasn't run /train yet -> honest baseline fallback until trained
      forecastStatus = 'BASELINE_FORECAST';
      statusReason = 'Sufficient data for ML, but Random Forest model has not been trained yet. Showing Exponential Smoothing baseline until trained.';
      const rawPeriodPred = exponentialSmoothingForecast(ds.series, 0.35);
      forecastQuantity = scalePeriodDemandToHorizon(rawPeriodPred, granularity, horizonDays);
      modelName = 'ExponentialSmoothing';
    } else if (forecastStatus === 'BASELINE_FORECAST') {
      // Choose best baseline from evaluations if available, else MovingAverage
      const prodEvals = evaluations.filter(e => String(e.productId) === ds.productId);
      const winner = prodEvals.find(e => e.isWinner);
      if (winner && winner.modelName === 'ExponentialSmoothing') {
        modelName = 'ExponentialSmoothing';
        forecastQuantity = scalePeriodDemandToHorizon(exponentialSmoothingForecast(ds.series, 0.35), granularity, horizonDays);
      } else {
        modelName = 'MovingAverage';
        forecastQuantity = scalePeriodDemandToHorizon(movingAverageForecast(ds.series, 3), granularity, horizonDays);
      }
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
  MIN_RECORDS_FOR_BASELINE,
  MIN_PERIODS_FOR_BASELINE,
  MIN_PERIODS_FOR_ML,
  MIN_NON_ZERO_PERIODS_FOR_ML,
  MIN_TRAINING_ROWS_FOR_ML,
  getEligibility,
  runChronologicalEvaluation,
  trainAndEvaluateModels,
  generateForecasts
};
