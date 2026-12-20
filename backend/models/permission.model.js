const mongoose = require('mongoose');
const { Schema } = mongoose;

const permissionSchema = new Schema({
  key: { type: String, required: true, unique: true }, // Format: 'resource.action' (e.g. 'product.create')
  module: { type: String, required: true }, // e.g. 'PRODUCTS'
  resource: { type: String, required: true }, // e.g. 'product'
  action: { type: String, required: true }, // e.g. 'create'
  displayName: { type: String, required: true },
  description: { type: String },
  category: { type: String }, // e.g. 'Read', 'Write', 'Export', 'Security'
  status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE' }
}, { timestamps: true });

permissionSchema.index({ key: 1 });

module.exports = mongoose.model('Permission', permissionSchema);
