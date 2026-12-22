const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const auth = require('../middleware/auth.middleware');
const authorizePermission = require('../middleware/rbac.middleware');
const Forecast = require('../models/forecast.model');
const ForecastEvaluation = require('../models/forecastEvaluation.model');
const ForecastModelState = require('../models/forecastModelState.model');
const { extractProductDatasets } = require('../services/ai/dataExtractor.service');
const { trainAndEvaluateModels, generateForecasts } = require('../services/ai/forecast.service');
const { getClientIp } = require('../utils/clientIp');

function getReqMeta(req) {
  return {
    ipAddress: getClientIp(req),
    userAgent: req.headers['user-agent']
  };
}

// GET /api/forecast — Returns stored forecasts + historical series (NEVER retrains on dashboard GET)
router.get('/', auth, authorizePermission('forecast.view'), async (req, res) => {
  try {
    const granularity = req.query.granularity === 'MONTHLY' ? 'MONTHLY' : 'WEEKLY';
    const [forecasts, evaluations, modelState, extracted] = await Promise.all([
      Forecast.find({}).populate('productId', 'itemName category code qty reservedQty minQty rate purchasePrice unit leadTimeDays').sort({ generatedAt: -1 }).lean(),
      ForecastEvaluation.find({}).lean(),
      ForecastModelState.findOne({ key: 'RANDOM_FOREST_DEMAND' }).select('-serializedModel').lean(),
      extractProductDatasets({ granularity })
    ]);

    const latestByProduct = new Map();
    for (const f of forecasts) {
      const pid = String(f.productId?._id || f.productId);
      if (!latestByProduct.has(pid)) {
        latestByProduct.set(pid, f);
      }
    }

    const evalByProduct = new Map();
    for (const ev of evaluations) {
      if (!ev.productId) continue;
      const pid = String(ev.productId);
      if (!evalByProduct.has(pid)) evalByProduct.set(pid, []);
      evalByProduct.get(pid).push(ev);
    }

    const items = extracted.datasets.map(ds => {
      const saved = latestByProduct.get(ds.productId) || null;
      const prodEvals = evalByProduct.get(ds.productId) || [];
      const winnerEval = prodEvals.find(e => e.isWinner) || null;
      return {
        productId: ds.productId,
        itemName: ds.product.itemName,
        category: ds.product.category,
        code: ds.product.code,
        unit: ds.product.unit || 'units',
        currentStock: ds.product.qty || 0,
        reservedStock: ds.product.reservedQty || 0,
        minQty: ds.product.minQty || 0,
        pendingPurchase: ds.pendingPurchaseQty || 0,
        leadTimeDays: ds.leadTimeDays,
        firstSaleDate: ds.firstSaleDate,
        lastSaleDate: ds.lastSaleDate,
        dataPointCount: ds.dataPointCount,
        periodCount: ds.periodCount,
        nonZeroPeriods: ds.nonZeroPeriods,
        totalSold: ds.totalSold,
        averageHistoricalDemand: ds.averageDemand,
        dataQuality: ds.dataQuality || null,
        bestEvaluation: winnerEval ? {
          modelName: winnerEval.modelName,
          mae: winnerEval.mae,
          rmse: winnerEval.rmse,
          wape: winnerEval.wape,
          smape: winnerEval.smape,
          sampleCount: winnerEval.sampleCount
        } : null,
        historicalSeries: ds.periods.map(p => ({ period: p.key, qty: p.qty })),
        forecast: saved ? {
          _id: saved._id,
          forecastPeriod: saved.forecastPeriod,
          horizonDays: saved.horizonDays,
          granularity: saved.granularity,
          forecastQuantity: saved.forecastQuantity,
          dailyDemandRate: saved.dailyDemandRate,
          modelName: saved.modelName,
          modelVersion: saved.modelVersion,
          forecastStatus: saved.forecastStatus,
          statusReason: saved.statusReason,
          generatedAt: saved.generatedAt
        } : null
      };
    });

    res.json({
      granularity,
      modelState: modelState || null,
      dataQualitySummary: extracted.summary || null,
      items
    });
  } catch (err) {
    console.error('[Forecast API] GET / error:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/forecast/evaluation — Returns chronological model comparison metrics
router.get('/evaluation', auth, authorizePermission('forecast.evaluate'), async (req, res) => {
  try {
    const [evaluations, modelState] = await Promise.all([
      ForecastEvaluation.find({}).populate('productId', 'itemName category').sort({ evaluatedAt: -1 }).lean(),
      ForecastModelState.findOne({ key: 'RANDOM_FOREST_DEMAND' }).select('-serializedModel').lean()
    ]);

    const globalEvaluations = evaluations.filter(e => !e.productId);
    const productEvaluations = evaluations.filter(e => Boolean(e.productId));

    res.json({
      modelState: modelState || null,
      globalEvaluations,
      productEvaluations
    });
  } catch (err) {
    console.error('[Forecast API] GET /evaluation error:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/forecast/:productId — Single product forecast & series
router.get('/:productId', auth, authorizePermission('forecast.view'), async (req, res) => {
  try {
    const { productId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(productId)) {
      return res.status(400).json({ error: 'Invalid productId' });
    }
    const granularity = req.query.granularity === 'MONTHLY' ? 'MONTHLY' : 'WEEKLY';

    const [forecast, evaluations, extracted] = await Promise.all([
      Forecast.findOne({ productId }).sort({ generatedAt: -1 }).lean(),
      ForecastEvaluation.find({ productId }).sort({ evaluatedAt: -1 }).lean(),
      extractProductDatasets({ granularity, productId })
    ]);

    const ds = extracted.datasets[0];
    if (!ds) return res.status(404).json({ error: 'Product not found' });

    res.json({
      productId: ds.productId,
      itemName: ds.product.itemName,
      category: ds.product.category,
      firstSaleDate: ds.firstSaleDate,
      lastSaleDate: ds.lastSaleDate,
      dataPointCount: ds.dataPointCount,
      periodCount: ds.periodCount,
      nonZeroPeriods: ds.nonZeroPeriods,
      averageHistoricalDemand: ds.averageDemand,
      historicalSeries: ds.periods.map(p => ({ period: p.key, qty: p.qty })),
      forecast,
      evaluations
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/forecast/train — Explicit model training & chronological validation
router.post('/train', auth, authorizePermission('forecast.train'), async (req, res) => {
  try {
    const granularity = req.body?.granularity === 'MONTHLY' ? 'MONTHLY' : 'WEEKLY';
    const result = await trainAndEvaluateModels({
      userId: req.user._id,
      username: req.user.username,
      granularity,
      reqMeta: getReqMeta(req)
    });

    const sanitizedState = result.modelState?.toObject ? result.modelState.toObject() : result.modelState;
    if (sanitizedState) delete sanitizedState.serializedModel;

    res.json({
      message: sanitizedState?.statusMessage || 'Model training completed',
      modelState: sanitizedState,
      evaluationsCount: result.evaluations.length
    });
  } catch (err) {
    console.error('[Forecast API] POST /train error:', err);
    const code = err.statusCode || 500;
    res.status(code).json({ error: err.message });
  }
});

// POST /api/forecast/generate — Generate forecasts from stored model or baseline fallback
router.post('/generate', auth, authorizePermission('forecast.run'), async (req, res) => {
  try {
    const rawHorizon = Number(req.body?.horizonDays ?? 30);
    if (!Number.isFinite(rawHorizon) || rawHorizon < 1 || rawHorizon > 365) {
      return res.status(400).json({ error: 'horizonDays must be a number between 1 and 365.' });
    }
    const horizonDays = Math.round(rawHorizon);
    const granularity = req.body?.granularity === 'MONTHLY' ? 'MONTHLY' : 'WEEKLY';

    const generated = await generateForecasts({
      userId: req.user._id,
      username: req.user.username,
      horizonDays,
      granularity,
      reqMeta: getReqMeta(req)
    });

    res.json({
      message: `Generated forecasts for ${generated.length} product(s)`,
      count: generated.length,
      results: generated
    });
  } catch (err) {
    console.error('[Forecast API] POST /generate error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
