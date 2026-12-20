const mongoose = require('mongoose');
const { Schema } = mongoose;

const planningPolicySchema = new Schema({
  key: { type: String, required: true, unique: true, default: 'DEFAULT' },
  planningHorizonDays: { type: Number, default: 30, min: 1, max: 365 },
  deadStockDaysThreshold: { type: Number, default: 90, min: 7, max: 730 },
  overstockMultiplier: { type: Number, default: 1.5, min: 1.05, max: 10 },
  overstockMinExcessUnits: { type: Number, default: 10, min: 1 },
  serviceLevelZ: { type: Number, default: 1.65, min: 0.5, max: 3.5 }, // 95% default
  allowFallbackDefaultLeadTime: { type: Boolean, default: false },
  defaultLeadTimeDays: { type: Number, default: 7, min: 1, max: 180 },
  lowStockAlertCooldownHours: { type: Number, default: 24, min: 1, max: 168 },
  alertRecipientEmail: { type: String, default: 'wigrogreentechinvoice@gmail.com' },
  updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true });

module.exports = mongoose.model('PlanningPolicy', planningPolicySchema);
