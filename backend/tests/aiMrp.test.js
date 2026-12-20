const test = require('node:test');
const assert = require('node:assert/strict');

const { RandomForestRegressor } = require('../services/ai/randomForest.service');
const { movingAverageForecast, exponentialSmoothingForecast, computeMetrics } = require('../services/ai/baseline.service');
const { getEligibility, runChronologicalEvaluation } = require('../services/ai/forecast.service');
const { computeMrpMetrics } = require('../services/mrp/mrp.service');
const { enumeratePeriods } = require('../services/ai/dataExtractor.service');

test('RandomForestRegressor fits, predicts, computes feature importance, and round-trips via JSON', () => {
  const X = [
    [10, 8, 9, 1],
    [15, 10, 8, 2],
    [22, 15, 10, 3],
    [30, 22, 15, 4],
    [38, 30, 22, 1],
    [45, 38, 30, 2],
    [52, 45, 38, 3],
    [60, 52, 45, 4],
    [12, 10, 9, 1],
    [18, 12, 10, 2]
  ];
  const y = X.map(r => r[0] * 1.15 + r[1] * 0.1 + 2);
  const featureNames = ['lag_1', 'lag_2', 'lag_3', 'quarter'];

  const rf = new RandomForestRegressor({ nEstimators: 30, maxDepth: 5, minSamplesSplit: 2, seed: 42 });
  rf.fit(X, y, featureNames);

  const preds = rf.predict(X);
  assert.equal(preds.length, X.length);
  preds.forEach(p => assert.ok(p >= 0 && Number.isFinite(p)));

  const impSum = Object.values(rf.featureImportances).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(impSum - 1) < 0.02, `Expected feature importances ~1, got ${impSum}`);

  const serialized = rf.toJSON();
  const restored = RandomForestRegressor.fromJSON(serialized);
  assert.deepEqual(restored.predict(X), preds);
});

test('Baseline models and evaluation metrics (MAE, RMSE, sMAPE including zero actuals)', () => {
  const series = [10, 20, 30, 40];
  const ma = movingAverageForecast(series, 3);
  assert.equal(ma, 30);

  const es = exponentialSmoothingForecast(series, 0.5);
  assert.ok(es > 20 && es < 40);

  const metrics = computeMetrics([0, 10, 20], [0, 12, 18]);
  assert.equal(metrics.sampleCount, 3);
  assert.equal(metrics.mae, Number(((0 + 2 + 2) / 3).toFixed(4)));
  assert.ok(metrics.rmse > 0);
  assert.ok(metrics.smape >= 0 && Number.isFinite(metrics.smape));
});

test('Data eligibility strictly distinguishes INSUFFICIENT_DATA, BASELINE_FORECAST, and ML_FORECAST', () => {
  assert.equal(getEligibility({ dataPointCount: 1, periodCount: 1, nonZeroPeriods: 1, trainingRows: [] }).tier, 'INSUFFICIENT_DATA');
  assert.equal(getEligibility({ dataPointCount: 3, periodCount: 3, nonZeroPeriods: 2, trainingRows: [] }).tier, 'BASELINE_FORECAST');
  assert.equal(
    getEligibility({
      dataPointCount: 14,
      periodCount: 10,
      nonZeroPeriods: 8,
      trainingRows: new Array(7).fill({ features: [1, 2, 3], target: 5 })
    }).tier,
    'ML_FORECAST'
  );
});

test('Chronological expanding-window evaluation runs without future leakage and returns real metrics', () => {
  const periods = enumeratePeriods('2026-01-05', '2026-03-30', 'WEEKLY');
  const series = [10, 12, 14, 15, 18, 20, 21, 24, 25, 27, 29, 31, 33].slice(0, periods.length);
  const trainingRows = [];
  for (let t = 3; t < series.length; t++) {
    trainingRows.push({
      periodKey: periods[t].key,
      features: [series[t - 1], series[t - 2], series[t - 3], (series[t - 1] + series[t - 2] + series[t - 3]) / 3],
      target: series[t]
    });
  }

  const ds = {
    periods,
    series,
    trainingRows,
    featureNames: ['lag_1', 'lag_2', 'lag_3', 'rolling_mean_3']
  };

  const evalRes = runChronologicalEvaluation(ds);
  assert.equal(evalRes.evaluatedOnSameHoldout, true);
  assert.ok(evalRes.MovingAverage.mae >= 0);
  assert.ok(evalRes.ExponentialSmoothing.mae >= 0);
  assert.ok(evalRes.RandomForestRegressor.mae >= 0);
  assert.equal(evalRes.RandomForestRegressor.sampleCount, evalRes.MovingAverage.sampleCount);
});

test('MRP Engine exact test case: Forecast=500, Safety=100, Stock=150, Pending PO=50 => Net Requirement=400', () => {
  const res = computeMrpMetrics({
    currentStock: 150,
    reservedStock: 0,
    pendingPurchase: 50,
    forecastDemand: 500,
    forecastStatus: 'ML_FORECAST',
    safetyStockPolicy: 'MANUAL',
    manualSafetyStock: 100,
    leadTimeDays: 7,
    leadTimeSource: 'SUPPLIER',
    planningHorizonDays: 30
  });

  assert.equal(res.availableStock, 150);
  assert.equal(res.safetyStock, 100);
  assert.equal(res.netRequirement, 400);
  assert.equal(res.recommendedQuantity, 400);
  assert.equal(res.status, 'REORDER_REQUIRED');
  assert.equal(res.reorderPoint, Math.ceil((500 / 30) * 7 + 100));
});

test('MRP Engine edge cases: excess stock, zero stock, zero demand, pending PO > requirement, insufficient data, missing lead time', () => {
  // 1. Excess stock
  const excess = computeMrpMetrics({
    currentStock: 900,
    reservedStock: 0,
    pendingPurchase: 0,
    forecastDemand: 200,
    forecastStatus: 'BASELINE_FORECAST',
    safetyStockPolicy: 'MANUAL',
    manualSafetyStock: 50,
    leadTimeDays: 5
  });
  assert.equal(excess.netRequirement, -650);
  assert.equal(excess.recommendedQuantity, 0);
  assert.equal(excess.status, 'SUFFICIENT_STOCK');

  // 2. Zero stock -> URGENT_REORDER & HIGH_RISK
  const zeroStock = computeMrpMetrics({
    currentStock: 0,
    reservedStock: 0,
    pendingPurchase: 0,
    forecastDemand: 120,
    forecastStatus: 'ML_FORECAST',
    safetyStockPolicy: 'MANUAL',
    manualSafetyStock: 20,
    leadTimeDays: 5
  });
  assert.equal(zeroStock.netRequirement, 140);
  assert.equal(zeroStock.recommendedQuantity, 140);
  assert.equal(zeroStock.stockoutRisk, 'HIGH_RISK');
  assert.equal(zeroStock.status, 'URGENT_REORDER');

  // 3. Zero demand -> daysUntilStockout safely null
  const zeroDemand = computeMrpMetrics({
    currentStock: 50,
    forecastDemand: 0,
    dailyDemandRate: 0,
    forecastStatus: 'BASELINE_FORECAST',
    minQty: 10
  });
  assert.equal(zeroDemand.daysUntilStockout, null);
  assert.equal(zeroDemand.recommendedQuantity, 0);

  // 4. Pending PO > requirement
  const pendingCovered = computeMrpMetrics({
    currentStock: 50,
    pendingPurchase: 100,
    forecastDemand: 100,
    forecastStatus: 'ML_FORECAST',
    safetyStockPolicy: 'MANUAL',
    manualSafetyStock: 20,
    leadTimeDays: 5
  });
  assert.equal(pendingCovered.netRequirement, -30);
  assert.equal(pendingCovered.recommendedQuantity, 0);

  // 5. Insufficient data -> INSUFFICIENT_DATA
  const insuff = computeMrpMetrics({
    currentStock: 40,
    forecastDemand: null,
    forecastStatus: 'INSUFFICIENT_DATA',
    minQty: 10
  });
  assert.equal(insuff.status, 'INSUFFICIENT_DATA');
  assert.equal(insuff.recommendedQuantity, 0);

  // 6. Missing lead time -> reorderPoint null, UNCONFIGURED
  const noLead = computeMrpMetrics({
    currentStock: 25,
    forecastDemand: 60,
    forecastStatus: 'BASELINE_FORECAST',
    minQty: 10,
    leadTimeDays: null,
    leadTimeSource: 'UNCONFIGURED'
  });
  assert.equal(noLead.reorderPoint, null);
  assert.equal(noLead.leadTimeSource, 'UNCONFIGURED');

  // 7. Statistical safety stock when variability & lead time exist
  const stat = computeMrpMetrics({
    currentStock: 20,
    forecastDemand: 90,
    forecastStatus: 'ML_FORECAST',
    demandStdDev: 10,
    periodDays: 7,
    nonZeroPeriods: 5,
    leadTimeDays: 7,
    leadTimeSource: 'SUPPLIER',
    serviceLevelZ: 1.65
  });
  assert.equal(stat.safetyStock, Math.ceil(1.65 * (10 / Math.sqrt(7)) * Math.sqrt(7)));
  assert.ok(stat.safetyStockMethod.startsWith('STATISTICAL'));
});
