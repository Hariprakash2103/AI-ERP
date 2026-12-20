const mongoose = require('mongoose');
const { Schema } = mongoose;

const workflowSchema = new Schema({
  type: { type: String, enum: ['STOCK_ADJUSTMENT', 'INVOICE_CANCELLATION', 'PERMISSION_CHANGE', 'ROLE_CHANGE'], required: true },
  status: { type: String, enum: ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'], default: 'PENDING' },
  details: { type: Schema.Types.Mixed }, // specific details of request
  requestedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  approvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  rejectedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  reason: { type: String },
  history: [{
    status: { type: String },
    user: { type: Schema.Types.ObjectId, ref: 'User' },
    timestamp: { type: Date, default: Date.now },
    comment: { type: String }
  }]
}, { timestamps: true });

module.exports = mongoose.model('Workflow', workflowSchema);
