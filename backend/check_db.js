require('dotenv').config({ path: '../backend/.env' });
const mongoose = require('mongoose');

async function checkData() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log('Connected to MongoDB');
  
  const Invoice = mongoose.model('Invoice', new mongoose.Schema({}, { strict: false }));
  const Product = mongoose.model('Product', new mongoose.Schema({}, { strict: false }));
  const Purchase = mongoose.model('Purchase', new mongoose.Schema({}, { strict: false }));
  
  const invCount = await Invoice.countDocuments();
  const prodCount = await Product.countDocuments();
  const purCount = await Purchase.countDocuments();
  
  console.log('Invoices:', invCount);
  console.log('Products:', prodCount);
  console.log('Purchases:', purCount);
  
  if (invCount > 0) {
    const inv = await Invoice.findOne();
    console.log('Sample invoice date:', inv.date || inv.createdAt);
    console.log('Sample invoice status:', inv.status);
  }
  
  mongoose.disconnect();
}

checkData().catch(console.error);
