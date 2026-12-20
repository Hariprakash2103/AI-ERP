const mongoose = require('mongoose');
const { Schema } = mongoose;

const productSchema = new Schema({
  itemName: { type: String, required: true },
  code: { type: String, unique: true }, // optional for non-zero-stock
  category: { type: String, enum: ['Seed','Fertilizer','Pesticide'], required: true },
  hsn:{type: Number,required: true},
  gst: { type: Number, enum: [0, 5, 18], default: 0 },
  qty: { type: Number, default: 0 },
  reservedQty: { type: Number, default: 0, min: 0 },
  rate: { type: Number, required: true },
  purchasePrice: { type: Number, default: null, min: 0 },
  minQty: { type: Number, required: true },
  maxQty: { type: Number, default: null, min: 0 },
  reorderLevel: { type: Number, default: null, min: 0 },
  unit: { type: String, default: 'units' },
  safetyStockPolicy: {
    type: String,
    enum: ['AUTO_STATISTICAL', 'MANUAL', 'MIN_QTY_BUFFER'],
    default: 'AUTO_STATISTICAL'
  },
  manualSafetyStock: { type: Number, default: null, min: 0 },
  preferredSupplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', default: null },
  leadTimeDays: { type: Number, default: null, min: 0 },
  status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE' },
  batch: { type: String },
   place: { type: String },
  history: [
    { date: Date, oldRate: Number, newRate: Number, changeReason: String }
  ]
}, { timestamps: true });
function computeEAN13Checksum(code12) {
  const digits = code12.split('').map(Number);
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += digits[i] * (i % 2 === 0 ? 1 : 3);
  }
  const checksum = (10 - (sum % 10)) % 10;
  return checksum;
}

productSchema.pre("save", function(next) {
  if (!this.code) {
    let code12 = Date.now().toString().slice(-10) + Math.floor(Math.random()*100).toString().padStart(2,"0");
    this.code = code12 + computeEAN13Checksum(code12);
  }
  next();
});


module.exports = mongoose.model('Product', productSchema);
