const mongoose = require('mongoose');
const { Schema } = mongoose;

const supplierSchema = new Schema({
  name: { type: String, required: true },
  contact: String,
  address: String,
  gstNo: String,
  leadTimeDays: { type: Number, default: null, min: 0 }
}, { timestamps: true });

module.exports = mongoose.model('Supplier', supplierSchema);
