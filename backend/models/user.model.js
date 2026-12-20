const mongoose = require('mongoose');
const bcrypt = require('bcrypt');

const userSchema = new mongoose.Schema({
  username: { type: String, unique: true, required: true },
  email: { type: String, unique: true, required: true },
  password: { type: String, required: true },
  name: { type: String },
  phone: { type: String },
  role: { type: String, default: 'admin' },
  roles: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Role' }],
  directPermissionOverrides: [{
    permissionKey: { type: String, required: true },
    overrideType: { type: String, enum: ['ALLOW', 'DENY', 'INHERIT'], default: 'INHERIT' }
  }],
  status: { type: String, enum: ['ACTIVE', 'SUSPENDED', 'LOCKED', 'DEACTIVATED'], default: 'ACTIVE' },
  failedLoginAttempts: { type: Number, default: 0 },
  lockedUntil: { type: Date, default: null },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, {
  timestamps: true,
  strict: false
});

userSchema.pre('save', async function(next) {
  if(!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

userSchema.methods.comparePassword = async function(password) {
  return bcrypt.compare(password, this.password);
};

module.exports = mongoose.model('User', userSchema);
