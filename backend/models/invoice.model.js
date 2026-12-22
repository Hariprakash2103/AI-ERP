const mongoose = require('mongoose');
const { Schema } = mongoose;

const invoiceSchema = new Schema({
   invoiceNo: { type: String, unique: true },
  name: {type:String, required: true },
  address: String,
  land: String,
  email: { type: String, required: true },
  date: { type: Date, default: Date.now },
  status: { type: String, enum: ['paid','pending','cancelled'], default: 'pending' },
  phone: String,

  products: [
    { 
      productId: { type: Schema.Types.ObjectId, ref: 'Product' }, 
      itemName: String,
      qty: Number,
      hsn: Number, 
      rate: Number,

      // ✅ GST fields added
      gst: Number,         // % (0, 5, 18)
      gstAmount: Number,   // total GST for this item
      cgst: Number,        // half GST
      sgst: Number,        // half GST

      totalValue: Number   // final price (with GST)
    }
  ],

  totalInvoiceValue: Number,

  // Snapshot of business details at invoice creation time for historical accuracy
  businessSnapshot: {
    businessName: String,
    businessSubtitle: String,
    address: String,
    phone: String,
    email: String,
    gstin: String,
    logoUrl: String,
    logoPublicId: String,
    logoSource: { type: String, enum: ['default', 'cloudinary'] }
  }
}, { timestamps: true });

invoiceSchema.index({ date: -1 });
invoiceSchema.index({ status: 1 });
invoiceSchema.index({ 'products.productId': 1 });

module.exports = mongoose.model('Invoice', invoiceSchema);
