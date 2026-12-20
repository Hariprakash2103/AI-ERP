const mongoose = require('mongoose');
const { Schema } = mongoose;

const purchaseRecommendationSchema = new Schema({
  productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
  supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', default: null },
  planningPeriod: { type: String, required: true },
  planningHorizonDays: { type: Number, default: 30 },
  forecastId: { type: Schema.Types.ObjectId, ref: 'Forecast', default: null },
  forecastDemand: { type: Number, default: null },
  forecastStatus: {
    type: String,
    enum: ['ML_FORECAST', 'BASELINE_FORECAST', 'INSUFFICIENT_DATA'],
    default: 'INSUFFICIENT_DATA'
  },
  modelUsed: { type: String, default: 'None' },

  currentStock: { type: Number, required: true, default: 0 },
  reservedStock: { type: Number, required: true, default: 0 },
  availableStock: { type: Number, required: true, default: 0 },
  pendingPurchase: { type: Number, required: true, default: 0 },

  safetyStock: { type: Number, required: true, default: 0 },
  safetyStockMethod: { type: String, default: '' },
  safetyStockInputs: { type: Schema.Types.Mixed, default: {} },

  reorderPoint: { type: Number, default: null },
  supplierLeadTimeDays: { type: Number, default: null },
  leadTimeSource: {
    type: String,
    enum: ['PRODUCT', 'SUPPLIER', 'CONFIGURED_DEFAULT', 'UNCONFIGURED'],
    default: 'UNCONFIGURED'
  },

  netRequirement: { type: Number, default: 0 },
  recommendedQuantity: { type: Number, default: 0 },
  approvedQuantity: { type: Number, default: null },

  averageDailyDemand: { type: Number, default: 0 },
  daysUntilStockout: { type: Number, default: null },
  stockoutRisk: {
    type: String,
    enum: ['LOW_RISK', 'MEDIUM_RISK', 'HIGH_RISK', 'UNKNOWN'],
    default: 'UNKNOWN'
  },
  stockoutRiskReason: { type: String, default: '' },

  status: {
    type: String,
    enum: ['SUFFICIENT_STOCK', 'MONITOR', 'REORDER_REQUIRED', 'URGENT_REORDER', 'INSUFFICIENT_DATA'],
    required: true
  },

  workflowStatus: {
    type: String,
    enum: ['PENDING_REVIEW', 'APPROVED', 'MODIFIED', 'REJECTED', 'ORDERED', 'RECEIVED'],
    default: 'PENDING_REVIEW'
  },

  unitCostEstimate: { type: Number, default: 0 },
  estimatedOrderValue: { type: Number, default: 0 },
  formulaBreakdown: { type: String, default: '' },

  createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedAt: { type: Date, default: null },
  reviewNotes: { type: String, default: '' },
  purchaseOrderId: { type: Schema.Types.ObjectId, ref: 'Purchase', default: null }
}, { timestamps: true });

purchaseRecommendationSchema.index({ productId: 1, createdAt: -1 });
purchaseRecommendationSchema.index({ status: 1, workflowStatus: 1 });

module.exports = mongoose.model('PurchaseRecommendation', purchaseRecommendationSchema);
