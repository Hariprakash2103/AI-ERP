/**
 * Baseline Forecasting Models (Moving Average & Simple Exponential Smoothing)
 * and Time-Series Error Metrics (MAE, RMSE, sMAPE).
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

function computeMetrics(actuals, predictions) {
  if (!Array.isArray(actuals) || !Array.isArray(predictions) || actuals.length === 0 || actuals.length !== predictions.length) {
    return { mae: null, rmse: null, smape: null, sampleCount: 0 };
  }

  const n = actuals.length;
  let absErrSum = 0;
  let sqErrSum = 0;
  let smapeSum = 0;

  for (let i = 0; i < n; i++) {
    const actual = Number(actuals[i] || 0);
    const pred = Math.max(0, Number(predictions[i] || 0));
    const err = actual - pred;
    absErrSum += Math.abs(err);
    sqErrSum += err * err;

    const denom = Math.abs(actual) + Math.abs(pred);
    if (denom > 0) {
      smapeSum += (2 * Math.abs(err)) / denom;
    }
  }

  return {
    mae: Number((absErrSum / n).toFixed(4)),
    rmse: Number(Math.sqrt(sqErrSum / n).toFixed(4)),
    smape: Number(((smapeSum / n) * 100).toFixed(2)),
    sampleCount: n
  };
}

module.exports = {
  movingAverageForecast,
  exponentialSmoothingForecast,
  computeMetrics
};
