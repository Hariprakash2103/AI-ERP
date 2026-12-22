/**
 * Baseline Forecasting Models (Moving Average, Exponential Smoothing, Seasonal Naive, Naive)
 * and Time-Series Error Metrics (MAE, RMSE, WAPE, sMAPE).
 */

function movingAverageForecast(series, windowSize = 3) {
  if (!Array.isArray(series) || series.length === 0) return 0;
  const k = Math.max(1, Math.min(windowSize, series.length));
  const slice = series.slice(series.length - k);
  const sum = slice.reduce((acc, v) => acc + Number(v || 0), 0);
  return Math.max(0, sum / k);
}

function exponentialSmoothingForecast(series, alpha = 0.35) {
  if (!Array.isArray(series) || series.length === 0) return 0;
  const a = Math.max(0.05, Math.min(0.95, Number(alpha) || 0.35));
  let smoothed = Number(series[0] || 0);
  for (let i = 1; i < series.length; i++) {
    const actual = Number(series[i] || 0);
    smoothed = a * actual + (1 - a) * smoothed;
  }
  return Math.max(0, smoothed);
}

function naiveForecast(series) {
  if (!Array.isArray(series) || series.length === 0) return 0;
  return Math.max(0, Number(series[series.length - 1] || 0));
}

/**
 * Seasonal-Naive forecast: uses value from exactly `seasonLength` periods ago.
 * Returns null if history is shorter than one full seasonal cycle.
 */
function seasonalNaiveForecast(series, seasonLength = 12) {
  if (!Array.isArray(series) || series.length < seasonLength || seasonLength < 1) {
    return null;
  }
  return Math.max(0, Number(series[series.length - seasonLength] || 0));
}

function computeMetrics(actuals, predictions) {
  if (
    !Array.isArray(actuals) ||
    !Array.isArray(predictions) ||
    actuals.length === 0 ||
    actuals.length !== predictions.length
  ) {
    return { mae: null, rmse: null, wape: null, smape: null, sampleCount: 0, totalActual: 0 };
  }

  const n = actuals.length;
  let absErrSum = 0;
  let sqErrSum = 0;
  let smapeSum = 0;
  let totalActual = 0;

  for (let i = 0; i < n; i++) {
    const actual = Math.max(0, Number(actuals[i] || 0));
    const pred = Number.isFinite(Number(predictions[i])) ? Math.max(0, Number(predictions[i])) : 0;
    const err = actual - pred;
    absErrSum += Math.abs(err);
    sqErrSum += err * err;
    totalActual += actual;

    const denom = Math.abs(actual) + Math.abs(pred);
    if (denom > 0) {
      smapeSum += (2 * Math.abs(err)) / denom;
    }
  }

  // WAPE is safe for intermittent/zero individual periods; returns null only when aggregate demand is 0.
  const wape = totalActual > 0 ? Number(((absErrSum / totalActual) * 100).toFixed(2)) : null;

  return {
    mae: Number((absErrSum / n).toFixed(4)),
    rmse: Number(Math.sqrt(sqErrSum / n).toFixed(4)),
    wape,
    smape: Number(((smapeSum / n) * 100).toFixed(2)),
    sampleCount: n,
    totalActual: Number(totalActual.toFixed(2))
  };
}

module.exports = {
  movingAverageForecast,
  exponentialSmoothingForecast,
  naiveForecast,
  seasonalNaiveForecast,
  computeMetrics
};
