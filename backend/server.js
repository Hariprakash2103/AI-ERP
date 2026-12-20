require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
const app = express();
const allowedOrigins = [
  process.env.ORIGIN_URI,
  'http://localhost:4200',
  'http://127.0.0.1:4200'
].filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(null, true);
  },
  credentials: true
}));

app.use(bodyParser.json());
app.use('/static', express.static('public'));

// Request Logger Middleware
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(`[Backend Log] ${req.method} ${req.originalUrl} - Status: ${res.statusCode} (${duration}ms)`);
  });
  next();
});

const { syncAiRbacPermissions } = require('./utils/aiRbacSync');

// MongoDB connection
mongoose.connect(process.env.MONGO_URI)
  .then(async () => {
    console.log('MongoDB connected');
    await syncAiRbacPermissions();
  })
  .catch(err => console.error('MongoDB connection error:', err));

app.use('/api/auth', require('./routes/auth.routes'));
app.use('/api/products', require('./routes/product.routes'));
app.use('/api/purchases', require('./routes/purchase.routes'));
app.use('/api/invoices', require('./routes/invoice.routes'));
app.use('/api/useditems', require('./routes/useditems.routes'));
app.use('/api/wasteditems', require('./routes/wasteditems.routes'));
app.use('/api/suppliers', require('./routes/supplier.routes'));
app.use('/api/quotations', require('./routes/quotation.routes'));
app.use('/api/challans', require('./routes/deliveryChallan.routes'));
app.use('/api/invoices/pdf', require('./routes/invoicePdf.routes'));
app.use('/api/reports', require('./routes/report.routes'));
app.use('/api/users', require('./routes/user.routes'));
app.use('/api/roles', require('./routes/role.routes'));
app.use('/api/permissions', require('./routes/permission.routes'));
app.use('/api/audits', require('./routes/audit.routes'));
app.use('/api/security', require('./routes/security.routes'));
app.use('/api/workflows', require('./routes/workflow.routes'));
app.use('/api/statements', require('./routes/statement.routes'));
app.use('/api/forecast', require('./routes/forecast.routes'));
app.use('/api/mrp', require('./routes/mrp.routes'));
app.use('/api/purchase-recommendations', require('./routes/purchaseRecommendation.routes'));
app.use('/api/inventory', require('./routes/inventoryIntelligence.routes'));

// ✅ Serve Angular frontend (dist folder)
app.use(express.static(path.join(__dirname, '../frontend/dist/frontend/browser')));

// Handle Angular routes
app.get(/(.*)/, (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/dist/frontend/browser/index.html'));
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
