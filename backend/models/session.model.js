const mongoose = require('mongoose');
const { Schema } = mongoose;

const sessionSchema = new Schema({
  sid: { type: String, required: true, unique: true }, // JWT UUID or session identifier
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  device: { type: String },
  browser: { type: String },
  operatingSystem: { type: String },
  ipAddress: { type: String },
  loginTime: { type: Date, default: Date.now },
  lastActiveTime: { type: Date, default: Date.now },
  status: { type: String, enum: ['ACTIVE', 'REVOKED', 'EXPIRED'], default: 'ACTIVE' }
}, { timestamps: true });

sessionSchema.index({ sid: 1 });
sessionSchema.index({ userId: 1 });

module.exports = mongoose.model('Session', sessionSchema);
