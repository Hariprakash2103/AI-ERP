const mongoose = require('mongoose');
const { Schema } = mongoose;

const auditLogSchema = new Schema({
  actorUserId: { type: Schema.Types.ObjectId, ref: 'User' },
  actorName: { type: String },
  action: { type: String, required: true }, // e.g. 'PRODUCT_CREATED', 'LOGIN_SUCCESS', 'FORBIDDEN_ACCESS_ATTEMPT'
  module: { type: String, required: true }, // e.g. 'PRODUCTS', 'INVOICES', 'SECURITY'
  resourceType: { type: String }, // e.g. 'Product', 'Invoice'
  resourceId: { type: String },
  resourceName: { type: String },
  targetUserId: { type: Schema.Types.ObjectId, ref: 'User' },
  description: { type: String },
  oldValues: { type: Schema.Types.Mixed },
  newValues: { type: Schema.Types.Mixed },
  changedFields: [{ type: String }],
  status: { type: String, enum: ['SUCCESS', 'FAILED'], default: 'SUCCESS' },
  severity: { type: String, enum: ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], default: 'INFO' },
  ipAddress: { type: String },
  userAgent: { type: String },
  device: { type: String },
  browser: { type: String },
  operatingSystem: { type: String },
  timestamp: { type: Date, default: Date.now },
  requestId: { type: String }
});

auditLogSchema.index({ timestamp: -1 });
auditLogSchema.index({ actorUserId: 1 });
auditLogSchema.index({ action: 1 });
auditLogSchema.index({ severity: 1 });

module.exports = mongoose.model('AuditLog', auditLogSchema);
