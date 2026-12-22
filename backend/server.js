require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
const fs = require('fs');
const { parseTrustProxy } = require('./utils/clientIp');
const app = express();

// Trust only the configured reverse-proxy hop(s) so req.ip reflects the real client IP
// without allowing arbitrary client-spoofed X-Forwarded-For headers.
app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY, process.env.NODE_ENV));
app.disable('x-powered-by');

// Minimal standard security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
const isProduction = process.env.NODE_ENV === 'production';
const configuredOrigins = [
  ...(process.env.FRONTEND_URL ? process.env.FRONTEND_URL.split(',') : []),
  ...(process.env.ORIGIN_URI ? process.env.ORIGIN_URI.split(',') : [])
];
const allowedOrigins = [...new Set([
  ...configuredOrigins,
  ...(!isProduction ? ['http://localhost:4200', 'http://127.0.0.1:4200'] : [])
]
  .map(origin => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean))];

if (isProduction && allowedOrigins.length === 0) {
  console.warn('[CORS] FRONTEND_URL is not set in production; cross-origin browser requests will be blocked.');
}

const corsOptions = {
  origin: (origin, callback) => {
    const normalized = origin ? origin.replace(/\/+$/, '') : origin;
    if (!normalized || allowedOrigins.includes(normalized)) {
      return callback(null, true);
    }
    console.warn(`[CORS] Blocked request from origin: ${origin}`);
    return callback(null, false);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
};

app.use(cors(corsOptions));
app.options(/(.*)/, cors(corsOptions));

app.use(bodyParser.json());
app.use('/static', express.static(path.join(__dirname, 'public')));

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
if (!process.env.MONGO_URI) {
  console.error('MongoDB connection error: MONGO_URI environment variable is not set.');
} else {
  mongoose.connect(process.env.MONGO_URI)
    .then(async () => {
      console.log('MongoDB connected');
      await syncAiRbacPermissions();
    })
    .catch(err => console.error('MongoDB connection error:', err));
}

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
app.use('/api/settings', require('./routes/settings.routes'));

// Serve Angular frontend only when the built bundle exists (e.g. Docker/monorepo deploy).
// On split deployments (Vercel frontend + Render backend), respond with a JSON health check.
const frontendDist = path.join(__dirname, '../frontend/dist/frontend/browser');
const frontendIndex = path.join(frontendDist, 'index.html');
if (fs.existsSync(frontendIndex)) {
  app.use(express.static(frontendDist));
  app.get(/(.*)/, (req, res) => {
    res.sendFile(frontendIndex);
  });
} else {
  app.get('/', (req, res) => {
    res.json({ status: 'ok', service: 'AI-ERP Backend' });
  });
  app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
  });
}

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
