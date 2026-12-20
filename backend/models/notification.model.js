const mongoose = require('mongoose');
const { Schema } = mongoose;

const notificationSchema = new Schema({
  type: {
    type: String,
    enum: ['LOW_STOCK', 'STOCKOUT_RISK', 'MRP_REORDER'],
    default: 'LOW_STOCK'
  },
  productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
  productName: { type: String, default: '' },
  title: { type: String, required: true },
  message: { type: String, required: true },
  channel: { type: String, enum: ['EMAIL', 'IN_APP'], default: 'EMAIL' },
  recipientEmail: { type: String, default: '' },
  emailSent: { type: Boolean, default: false },
  emailError: { type: String, default: '' },
  metadata: { type: Schema.Types.Mixed, default: {} },
  isRead: { type: Boolean, default: false }
}, { timestamps: true });

notificationSchema.index({ productId: 1, type: 1, createdAt: -1 });
notificationSchema.index({ isRead: 1, createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);
