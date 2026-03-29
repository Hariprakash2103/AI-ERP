const mongoose = require('mongoose');

const counterSchema = new mongoose.Schema({
  key: String,
  value: Number
});

module.exports = mongoose.model('Counter', counterSchema);
