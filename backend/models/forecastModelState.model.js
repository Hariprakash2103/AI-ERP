const mongoose = require('mongoose');
const { Schema } = mongoose;

const forecastModelStateSchema = new Schema({
  key: { type: String, required: true, unique: true, default: 'RANDOM_FOREST_DEMAND' },
  modelName: { type: String, default: 'RandomForestRegressor' },
  modelVersion: { type: String, required: true },
  granularity: { type: String, enum: ['DAILY', 'WEEKLY', 'MONTHLY'], default: 'WEEKLY' },
  status: {
    type: String,
    enum: ['READY', 'INSUFFICIENT_DATA', 'FAILED'],
    default: 'INSUFFICIENT_DATA'
  },
  statusMessage: { type: String, default: '' },
  featureNames: [{ type: String }],
  featureImportances: { type: Schema.Types.Mixed, default: {} },
  hyperparameters: { type: Schema.Types.Mixed, default: {} },
  serializedModel: { type: Schema.Types.Mixed, default: null },
  trainingSampleCount: { type: Number, default: 0 },
  eligibleProductsCount: { type: Number, default: 0 },
  trainingStartDate: { type: Date, default: null },
  trainingEndDate: { type: Date, default: null },
  datasetVersion: { type: String, default: '' },
  bestGlobalModel: { type: String, default: '' },
  globalMae: { type: Number, default: null },
  previousModelKept: { type: Boolean, default: false },
  trainedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  trainedAt: { type: Date, default: Date.now }
}, { timestamps: true });

module.exports = mongoose.model('ForecastModelState', forecastModelStateSchema);
