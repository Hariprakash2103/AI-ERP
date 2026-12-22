const mongoose = require('mongoose');
const { Schema } = mongoose;

const forecastSchema = new Schema({
  productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
  forecastPeriod: { type: String, required: true }, // e.g., 'NEXT_30_DAYS' or '2026-09'
  horizonDays: { type: Number, default: 30 },
  granularity: { type: String, enum: ['DAILY', 'WEEKLY', 'MONTHLY'], default: 'WEEKLY' },
  forecastQuantity: { type: Number, default: null }, // null when INSUFFICIENT_DATA
  dailyDemandRate: { type: Number, default: null },
  modelName: {
    type: String,
    enum: ['RandomForestRegressor', 'ExponentialSmoothing', 'MovingAverage', 'SeasonalNaive', 'Naive', 'None'],
    default: 'None'
  },
  modelVersion: { type: String, default: '2.0.0' },
  forecastStatus: {
    type: String,
    enum: ['ML_FORECAST', 'BASELINE_FORECAST', 'INSUFFICIENT_DATA'],
    required: true
  },
  trainingStartDate: { type: Date, default: null },
  trainingEndDate: { type: Date, default: null },
  dataPointCount: { type: Number, default: 0 }, // raw non-cancelled invoice line records
  periodCount: { type: Number, default: 0 }, // total periods in span
  nonZeroPeriods: { type: Number, default: 0 },
  averageHistoricalDemand: { type: Number, default: 0 },
  demandStdDev: { type: Number, default: 0 },
  statusReason: { type: String, default: '' },
  featureSnapshot: { type: Schema.Types.Mixed, default: {} },
  generatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  generatedAt: { type: Date, default: Date.now }
}, { timestamps: true });

forecastSchema.index({ productId: 1, forecastPeriod: 1, generatedAt: -1 });
forecastSchema.index({ forecastStatus: 1 });

module.exports = mongoose.model('Forecast', forecastSchema);
