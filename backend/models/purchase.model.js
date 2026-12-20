const mongoose = require('mongoose');
const { Schema } = mongoose;

const purchaseSchema = new Schema({
  supplierId: {
    type: Schema.Types.ObjectId,
    ref: 'Supplier',
    required: true
  },

  invoiceDate: {
    type: Date,
    required: true
  },

  invoiceNumber: {
    type: String
  },

  discount: {
    type: Number,
    default: 0
  },

  gstAmount: {
    type: Number,
    default: 0
  },

  paymentMethod: {
    type: String,
    default: 'Cash'
  },

  notes: {
    type: String,
    default: ''
  },

  products: [
    {
      productId: { type: Schema.Types.ObjectId, ref: 'Product' },
      itemName: String,
      qty: Number,
      purchasePrice: Number,
      sellPrice: Number,
    }
  ],

  totalValue: Number,

  paymentStatus: {
    type: String,
    enum: ['Pending', 'Paid', 'Partial'],
    default: 'Pending'
  },

  paidAmount: {
    type: Number,
    default: 0
  },

  balanceAmount: {
    type: Number,
    default: 0
  },

  orderStatus: {
    type: String,
    enum: ['ORDERED', 'RECEIVED', 'CANCELLED'],
    default: 'RECEIVED'
  },

  expectedDeliveryDate: {
    type: Date,
    default: null
  },

  receivedAt: {
    type: Date,
    default: null
  },

  recommendationId: {
    type: Schema.Types.ObjectId,
    ref: 'PurchaseRecommendation',
    default: null
  }

}, { timestamps: true });

purchaseSchema.index({ supplierId: 1, invoiceDate: -1 });
purchaseSchema.index({ orderStatus: 1 });
purchaseSchema.index({ 'products.productId': 1 });

module.exports = mongoose.model('Purchase', purchaseSchema);
