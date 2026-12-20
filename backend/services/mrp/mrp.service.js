const Product = require('../../models/product.model');
const Purchase = require('../../models/purchase.model');
const Invoice = require('../../models/invoice.model');
const Supplier = require('../../models/supplier.model');
const Forecast = require('../../models/forecast.model');
const UsedItem = require('../../models/useditem.model');
const WastedItem = require('../../models/wasteditem.model');
const PlanningPolicy = require('../../models/planningPolicy.model');
const { toId } = require('../ai/dataExtractor.service');

async function getPlanningPolicy() {
  let policy = await PlanningPolicy.findOne({ key: 'DEFAULT' }).lean();
  if (!policy) {
    policy = await PlanningPolicy.create({ key: 'DEFAULT' });
    policy = policy.toObject();
  }
  return policy;
}

/**
 * Pure MRP calculation function (deterministic & unit-testable without DB).
 */
function computeMrpMetrics({
  currentStock = 0,
  reservedStock = 0,
  pendingPurchase = 0,
  forecastDemand = null,
  forecastStatus = 'INSUFFICIENT_DATA',
  dailyDemandRate = null,
  demandStdDev = 0,
  periodDays = 7,
  nonZeroPeriods = 0,
  minQty = 0,
  safetyStockPolicy = 'AUTO_STATISTICAL',
  manualSafetyStock = null,
  leadTimeDays = null,
  leadTimeSource = 'UNCONFIGURED',
  serviceLevelZ = 1.65,
  planningHorizonDays = 30
}) {
  const curStock = Math.max(0, Number(currentStock || 0));
  const resStock = Math.max(0, Number(reservedStock || 0));
  const availableStock = Math.max(0, curStock - resStock);
  const pendingPO = Math.max(0, Number(pendingPurchase || 0));

  // 1. Safety Stock Calculation (Phase 14)
  let safetyStock = 0;
  let safetyStockMethod = '';
  const safetyStockInputs = {
    policy: safetyStockPolicy,
    serviceLevelZ,
    demandStdDev,
    periodDays,
    leadTimeDays,
    nonZeroPeriods,
    minQty
  };

  if (safetyStockPolicy === 'MANUAL' && manualSafetyStock !== null && manualSafetyStock !== undefined) {
    safetyStock = Math.max(0, Math.ceil(Number(manualSafetyStock)));
    safetyStockMethod = 'MANUAL_CONFIGURED';
  } else if (
    safetyStockPolicy === 'AUTO_STATISTICAL' &&
    nonZeroPeriods >= 2 &&
    demandStdDev > 0 &&
    leadTimeDays !== null &&
    leadTimeDays !== undefined &&
    leadTimeDays > 0
  ) {
    const sigmaDaily = demandStdDev / Math.sqrt(Math.max(1, periodDays));
    safetyStock = Math.max(0, Math.ceil(serviceLevelZ * sigmaDaily * Math.sqrt(leadTimeDays)));
    safetyStockMethod = `STATISTICAL (Z=${serviceLevelZ} * sigma_daily=${sigmaDaily.toFixed(2)} * sqrt(L=${leadTimeDays}))`;
  } else {
    safetyStock = Math.max(0, Number(minQty || 0));
    safetyStockMethod = 'MIN_QTY_POLICY_FALLBACK';
  }

  // 2. Average Daily Demand & Reorder Point (Phase 15)
  const avgDailyDemand = dailyDemandRate !== null && dailyDemandRate !== undefined
    ? Math.max(0, Number(dailyDemandRate))
    : (forecastDemand !== null && forecastDemand !== undefined
      ? Math.max(0, Number(forecastDemand) / Math.max(1, planningHorizonDays))
      : 0);

  let reorderPoint = null;
  if (leadTimeDays !== null && leadTimeDays !== undefined) {
    reorderPoint = Math.ceil(avgDailyDemand * Number(leadTimeDays) + safetyStock);
  }

  // 3. Stockout Risk (Phase 16 & 21)
  let daysUntilStockout = null;
  let stockoutRisk = 'UNKNOWN';
  let stockoutRiskReason = '';

  if (avgDailyDemand > 0) {
    daysUntilStockout = Number((availableStock / avgDailyDemand).toFixed(1));
    if (availableStock <= 0) {
      stockoutRisk = 'HIGH_RISK';
      stockoutRiskReason = 'Available stock is 0 while demand is active.';
    } else if (leadTimeDays !== null && leadTimeDays !== undefined) {
      if (daysUntilStockout <= leadTimeDays) {
        stockoutRisk = 'HIGH_RISK';
        stockoutRiskReason = `Days until stockout (${daysUntilStockout}d) <= Supplier Lead Time (${leadTimeDays}d).`;
      } else if (daysUntilStockout <= Math.max(leadTimeDays * 1.5, leadTimeDays + 7)) {
        stockoutRisk = 'MEDIUM_RISK';
        stockoutRiskReason = `Days until stockout (${daysUntilStockout}d) is within 1.5x Lead Time (${leadTimeDays}d) buffer.`;
      } else {
        stockoutRisk = 'LOW_RISK';
        stockoutRiskReason = `Days until stockout (${daysUntilStockout}d) exceeds Lead Time (${leadTimeDays}d) buffer.`;
      }
    } else {
      if (daysUntilStockout <= 7) {
        stockoutRisk = 'HIGH_RISK';
        stockoutRiskReason = `Days until stockout (${daysUntilStockout}d) <= 7d (lead time unconfigured).`;
      } else if (daysUntilStockout <= 14) {
        stockoutRisk = 'MEDIUM_RISK';
        stockoutRiskReason = `Days until stockout (${daysUntilStockout}d) <= 14d (lead time unconfigured).`;
      } else {
        stockoutRisk = 'LOW_RISK';
        stockoutRiskReason = `Days until stockout (${daysUntilStockout}d) > 14d (lead time unconfigured).`;
      }
    }
  } else {
    daysUntilStockout = null;
    if (forecastStatus === 'INSUFFICIENT_DATA') {
      stockoutRisk = availableStock <= minQty ? 'MEDIUM_RISK' : 'UNKNOWN';
      stockoutRiskReason = availableStock <= minQty
        ? 'Insufficient forecast history and stock is at/below minQty.'
        : 'Insufficient demand history to project days until stockout.';
    } else {
      stockoutRisk = availableStock <= minQty ? 'MEDIUM_RISK' : 'LOW_RISK';
      stockoutRiskReason = 'Projected daily demand is 0.';
    }
  }

  // 4. MRP Net Requirement (Phase 17 & 18)
  let netRequirement = 0;
  let recommendedQuantity = 0;
  let formulaBreakdown = '';
  let status = 'INSUFFICIENT_DATA';

  if (forecastStatus === 'INSUFFICIENT_DATA' || forecastDemand === null || forecastDemand === undefined) {
    status = 'INSUFFICIENT_DATA';
    formulaBreakdown = 'Insufficient historical sales data for AI/Baseline forecast. Manual planning required.';
  } else {
    const fDemand = Math.max(0, Number(forecastDemand));
    netRequirement = Number((fDemand + safetyStock - availableStock - pendingPO).toFixed(2));
    recommendedQuantity = Math.max(0, Math.ceil(netRequirement));
    formulaBreakdown = `${fDemand} (Forecast) + ${safetyStock} (Safety) - ${availableStock} (Available) - ${pendingPO} (Pending PO) = ${netRequirement}`;

    if (recommendedQuantity > 0 && (stockoutRisk === 'HIGH_RISK' || availableStock <= safetyStock || availableStock <= 0)) {
      status = 'URGENT_REORDER';
    } else if (recommendedQuantity > 0) {
      status = 'REORDER_REQUIRED';
    } else if (stockoutRisk === 'MEDIUM_RISK' || (reorderPoint !== null && availableStock <= reorderPoint)) {
      status = 'MONITOR';
    } else {
      status = 'SUFFICIENT_STOCK';
    }
  }

  return {
    currentStock: curStock,
    reservedStock: resStock,
    availableStock,
    pendingPurchase: pendingPO,
    safetyStock,
    safetyStockMethod,
    safetyStockInputs,
    reorderPoint,
    supplierLeadTimeDays: leadTimeDays,
    leadTimeSource,
    netRequirement,
    recommendedQuantity,
    averageDailyDemand: Number(avgDailyDemand.toFixed(4)),
    daysUntilStockout,
    stockoutRisk,
    stockoutRiskReason,
    status,
    formulaBreakdown
  };
}

/**
 * Loads latest forecasts, pending POs, supplier lead times, and purchase prices
 * in batched queries (zero N+1 queries) to compute live MRP intelligence for all products.
 */
async function evaluateInventoryIntelligence({ policyOverride = null } = {}) {
  const policy = { ...(await getPlanningPolicy()), ...(policyOverride || {}) };

  const [products, suppliers, purchases, invoices, forecasts, usedItems, wastedItems] = await Promise.all([
    Product.find({ status: { $ne: 'INACTIVE' } }).lean(),
    Supplier.find({}).lean(),
    Purchase.find({}).lean(),
    Invoice.find({}).lean(),
    Forecast.find({}).sort({ generatedAt: -1 }).lean(),
    UsedItem.find({}).lean(),
    WastedItem.find({}).lean()
  ]);

  const supplierMap = new Map(suppliers.map(s => [String(s._id), s]));

  // Latest forecast per product
  const latestForecastMap = new Map();
  for (const f of forecasts) {
    const pid = toId(f.productId);
    if (pid && !latestForecastMap.has(pid)) {
      latestForecastMap.set(pid, f);
    }
  }

  // Pending POs (ONLY orderStatus === 'ORDERED') + latest supplier/purchase cost + total purchased qty
  const pendingPoQtyMap = new Map();
  const purchasedQtyMap = new Map();
  const latestPurchaseInfoMap = new Map();

  const sortedPurchases = [...purchases].sort(
    (a, b) => new Date(a.invoiceDate || a.createdAt) - new Date(b.invoiceDate || b.createdAt)
  );

  for (const pur of sortedPurchases) {
    const oStatus = pur.orderStatus || 'RECEIVED';
    if (oStatus === 'CANCELLED') continue;

    for (const item of (pur.products || [])) {
      const pid = toId(item.productId);
      if (!pid) continue;
      const qty = Number(item.qty || 0);

      if (oStatus === 'ORDERED') {
        pendingPoQtyMap.set(pid, (pendingPoQtyMap.get(pid) || 0) + qty);
      } else {
        purchasedQtyMap.set(pid, (purchasedQtyMap.get(pid) || 0) + qty);
        latestPurchaseInfoMap.set(pid, {
          supplierId: toId(pur.supplierId),
          purchasePrice: Number(item.purchasePrice || 0),
          invoiceDate: pur.invoiceDate || pur.createdAt
        });
      }
    }
  }

  // Non-cancelled sales for dead stock & historical demand fallback
  const lastSaleMap = new Map();
  const totalSoldMap = new Map();
  const firstSaleMap = new Map();

  for (const inv of invoices) {
    if (String(inv.status || '').trim().toLowerCase() === 'cancelled') continue;
    const d = new Date(inv.date || inv.createdAt);
    if (isNaN(d.getTime())) continue;
    for (const item of (inv.products || [])) {
      const pid = toId(item.productId);
      if (!pid) continue;
      const qty = Number(item.qty || 0);
      totalSoldMap.set(pid, (totalSoldMap.get(pid) || 0) + qty);
      if (!firstSaleMap.has(pid) || d < firstSaleMap.get(pid)) firstSaleMap.set(pid, d);
      if (!lastSaleMap.has(pid) || d > lastSaleMap.get(pid)) lastSaleMap.set(pid, d);
    }
  }

  // Used & Wasted totals
  const usedQtyMap = new Map();
  for (const u of usedItems) {
    const pid = toId(u.product);
    if (pid) usedQtyMap.set(pid, (usedQtyMap.get(pid) || 0) + Number(u.qty || 0));
  }

  const wastedQtyMap = new Map();
  for (const w of wastedItems) {
    const pid = toId(w.product);
    if (pid) wastedQtyMap.set(pid, (wastedQtyMap.get(pid) || 0) + Number(w.wastedQty || 0));
  }

  const now = new Date();
  const items = [];

  for (const product of products) {
    const pid = String(product._id);
    const forecast = latestForecastMap.get(pid) || null;
    const lastPur = latestPurchaseInfoMap.get(pid) || null;
    const supplierId = toId(product.preferredSupplierId) || lastPur?.supplierId || null;
    const supplier = supplierId ? supplierMap.get(supplierId) : null;

    // Resolve Lead Time honestly
    let leadTimeDays = null;
    let leadTimeSource = 'UNCONFIGURED';
    if (product.leadTimeDays !== null && product.leadTimeDays !== undefined) {
      leadTimeDays = Number(product.leadTimeDays);
      leadTimeSource = 'PRODUCT';
    } else if (supplier && supplier.leadTimeDays !== null && supplier.leadTimeDays !== undefined) {
      leadTimeDays = Number(supplier.leadTimeDays);
      leadTimeSource = 'SUPPLIER';
    } else if (policy.allowFallbackDefaultLeadTime) {
      leadTimeDays = Number(policy.defaultLeadTimeDays || 7);
      leadTimeSource = 'CONFIGURED_DEFAULT';
    }

    const periodDays = forecast?.granularity === 'MONTHLY' ? 30 : 7;
    const mrp = computeMrpMetrics({
      currentStock: product.qty || 0,
      reservedStock: product.reservedQty || 0,
      pendingPurchase: pendingPoQtyMap.get(pid) || 0,
      forecastDemand: forecast?.forecastQuantity ?? null,
      forecastStatus: forecast?.forecastStatus || 'INSUFFICIENT_DATA',
      dailyDemandRate: forecast?.dailyDemandRate ?? null,
      demandStdDev: forecast?.demandStdDev || 0,
      periodDays,
      nonZeroPeriods: forecast?.nonZeroPeriods || 0,
      minQty: product.minQty || 0,
      safetyStockPolicy: product.safetyStockPolicy || 'AUTO_STATISTICAL',
      manualSafetyStock: product.manualSafetyStock ?? null,
      leadTimeDays,
      leadTimeSource,
      serviceLevelZ: policy.serviceLevelZ,
      planningHorizonDays: forecast?.horizonDays || policy.planningHorizonDays
    });

    const unitCost = Number(
      product.purchasePrice ?? lastPur?.purchasePrice ?? product.rate ?? 0
    );
    const estimatedOrderValue = Number((mrp.recommendedQuantity * unitCost).toFixed(2));
    const stockValue = Number(((product.qty || 0) * unitCost).toFixed(2));

    // Overstock detection (Phase 22)
    const expectedRequirement = forecast?.forecastQuantity !== null && forecast?.forecastQuantity !== undefined
      ? Number((forecast.forecastQuantity + mrp.safetyStock).toFixed(2))
      : null;

    let excessQuantity = 0;
    let isOverstock = false;
    let overstockReason = '';
    if (expectedRequirement !== null) {
      excessQuantity = Math.max(0, Number((mrp.currentStock - expectedRequirement).toFixed(2)));
      if (
        excessQuantity >= policy.overstockMinExcessUnits &&
        mrp.currentStock >= expectedRequirement * policy.overstockMultiplier
      ) {
        isOverstock = true;
        overstockReason = `Current stock (${mrp.currentStock}) exceeds ${policy.overstockMultiplier}x expected requirement (${expectedRequirement}).`;
      }
    } else if (product.maxQty && mrp.currentStock > product.maxQty) {
      excessQuantity = mrp.currentStock - product.maxQty;
      isOverstock = true;
      overstockReason = `Current stock (${mrp.currentStock}) exceeds configured maxQty (${product.maxQty}).`;
    }
    const estimatedExcessValue = Number((excessQuantity * unitCost).toFixed(2));

    // Dead Stock detection (Phase 23)
    const lastSaleDate = lastSaleMap.get(pid) || null;
    const refDate = lastSaleDate || (product.createdAt ? new Date(product.createdAt) : null);
    const daysSinceLastSale = refDate
      ? Math.max(0, Math.floor((now.getTime() - refDate.getTime()) / 86400000))
      : null;
    const isDeadStock =
      mrp.currentStock > 0 &&
      daysSinceLastSale !== null &&
      daysSinceLastSale >= policy.deadStockDaysThreshold;

    const isSlowMoving =
      !isDeadStock &&
      mrp.currentStock > 0 &&
      mrp.daysUntilStockout !== null &&
      mrp.daysUntilStockout > 120;

    // Wastage Analytics (Phase 24)
    const purchasedQty = purchasedQtyMap.get(pid) || 0;
    const usedQty = usedQtyMap.get(pid) || 0;
    const wastedQty = wastedQtyMap.get(pid) || 0;
    const wastageRate = purchasedQty > 0
      ? Number(((wastedQty / purchasedQty) * 100).toFixed(2))
      : 0;

    items.push({
      productId: pid,
      product,
      itemName: product.itemName,
      category: product.category,
      code: product.code,
      unit: product.unit || 'units',
      minQty: product.minQty,
      maxQty: product.maxQty ?? null,
      rate: product.rate,
      unitCost,
      stockValue,
      supplierId,
      supplierName: supplier?.name || null,
      forecastId: forecast?._id || null,
      forecastPeriod: forecast?.forecastPeriod || `NEXT_${policy.planningHorizonDays}_DAYS`,
      planningHorizonDays: forecast?.horizonDays || policy.planningHorizonDays,
      forecastDemand: forecast?.forecastQuantity ?? null,
      forecastStatus: forecast?.forecastStatus || 'INSUFFICIENT_DATA',
      modelUsed: forecast?.modelName || 'None',
      dataPointCount: forecast?.dataPointCount ?? 0,
      averageHistoricalDemand: forecast?.averageHistoricalDemand ?? 0,
      statusReason: forecast?.statusReason || 'No forecast generated yet. Run Forecast Generation.',
      ...mrp,
      estimatedOrderValue,
      expectedRequirement,
      excessQuantity,
      estimatedExcessValue,
      isOverstock,
      overstockReason,
      lastSaleDate,
      daysSinceLastSale,
      isDeadStock,
      isSlowMoving,
      purchasedQty,
      usedQty,
      wastedQty,
      wastageRate,
      totalSold: totalSoldMap.get(pid) || 0,
      isBelowMinQty: mrp.currentStock <= (product.minQty || 0)
    });
  }

  return { policy, items };
}

module.exports = {
  getPlanningPolicy,
  computeMrpMetrics,
  evaluateInventoryIntelligence
};
