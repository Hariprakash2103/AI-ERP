const mongoose = require('mongoose');
const { Schema } = mongoose;

const forecastEvaluationSchema = new Schema({
  modelName: {
    type: String,
    enum: ['RandomForestRegressor', 'ExponentialSmoothing', 'MovingAverage', 'SeasonalNaive', 'Naive'],
    required: true
  },
  modelVersion: { type: String, default: '2.0.0' },
  productId: { type: Schema.Types.ObjectId, ref: 'Product', default: null }, // null = overall aggregate
  granularity: { type: String, enum: ['DAILY', 'WEEKLY', 'MONTHLY'], default: 'WEEKLY' },
  mae: { type: Number, default: null },
  rmse: { type: Number, default: null },
  wape: { type: Number, default: null }, // weighted absolute percentage error (null if total actual == 0)
  smape: { type: Number, default: null }, // percentage 0..200
  trainingPeriod: { type: String, default: '' },
  validationPeriod: { type: String, default: '' },
  testPeriod: { type: String, default: '' },
  featureCount: { type: Number, default: 0 },
  sampleCount: { type: Number, default: 0 },
  validationFoldCount: { type: Number, default: 0 },
  isWinner: { type: Boolean, default: false },
  notes: { type: String, default: '' },
  evaluatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  evaluatedAt: { type: Date, default: Date.now }
}, { timestamps: true });

forecastEvaluationSchema.index({ productId: 1, evaluatedAt: -1 });
forecastEvaluationSchema.index({ modelName: 1, evaluatedAt: -1 });

module.exports = mongoose.model('ForecastEvaluation', forecastEvaluationSchema);
