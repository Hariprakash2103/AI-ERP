const Invoice = require('../../models/invoice.model');
const Purchase = require('../../models/purchase.model');
const Product = require('../../models/product.model');
const Supplier = require('../../models/supplier.model');

/**
 * Normalizes an ObjectId or populated subdocument to a plain string ID.
 */
function toId(ref) {
  if (!ref) return null;
  if (typeof ref === 'string') return ref;
  if (typeof ref === 'object' && ref._id) return String(ref._id);
  return String(ref);
}

/**
 * Generates chronological bucket key & boundary dates for WEEKLY or MONTHLY granularity.
 */
function getPeriodInfo(dateInput, granularity = 'WEEKLY') {
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return null;

  if (granularity === 'MONTHLY') {
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const key = `${y}-${String(m + 1).padStart(2, '0')}`;
    const start = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0));
    const end = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999));
    return {
      key,
      start,
      end,
      month: m + 1,
      quarter: Math.floor(m / 3) + 1,
      weekOfYear: getISOWeekNumber(start)
    };
  }

  // WEEKLY (Monday-based UTC week)
  const day = d.getUTCDay(); // 0=Sun..6=Sat
  const diffToMon = (day + 6) % 7;
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diffToMon, 0, 0, 0, 0));
  const sunday = new Date(monday.getTime() + 7 * 86400000 - 1);
  const key = monday.toISOString().slice(0, 10);
  return {
    key,
    start: monday,
    end: sunday,
    month: monday.getUTCMonth() + 1,
    quarter: Math.floor(monday.getUTCMonth() / 3) + 1,
    weekOfYear: getISOWeekNumber(monday)
  };
}

function getISOWeekNumber(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
}

function enumeratePeriods(startDate, endDate, granularity = 'WEEKLY') {
  const first = getPeriodInfo(startDate, granularity);
  const last = getPeriodInfo(endDate, granularity);
  if (!first || !last || first.start > last.start) return [];

  const periods = [];
  let cursor = new Date(first.start.getTime());
  while (cursor <= last.start) {
    const info = getPeriodInfo(cursor, granularity);
    periods.push(info);
    if (granularity === 'MONTHLY') {
      cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
    } else {
      cursor = new Date(cursor.getTime() + 7 * 86400000);
    }
  }
  return periods;
}

/**
 * Extracts chronological sales, purchases, and strictly leakage-free features per product.
 * All features for target period t are computed strictly from data <= periodEnd(t - 1).
 */
async function extractProductDatasets({ granularity = 'WEEKLY', referenceEndDate = null, productId = null } = {}) {
  const prodQuery = productId ? { _id: productId } : { status: { $ne: 'INACTIVE' } };
  const [products, invoices, purchases, suppliers] = await Promise.all([
    Product.find(prodQuery).lean(),
    Invoice.find({}).lean(),
    Purchase.find({}).lean(),
    Supplier.find({}).lean()
  ]);

  const supplierMap = new Map(suppliers.map(s => [String(s._id), s]));

  // Only include non-cancelled invoices (status case-insensitive)
  const validInvoices = invoices.filter(
    inv => String(inv.status || '').trim().toLowerCase() !== 'cancelled'
  );

  // Latest invoice date or today as span upper bound
  let maxSaleDate = null;
  for (const inv of validInvoices) {
    const d = new Date(inv.date || inv.createdAt);
    if (!isNaN(d.getTime()) && (!maxSaleDate || d > maxSaleDate)) {
      maxSaleDate = d;
    }
  }
  const endBound = referenceEndDate ? new Date(referenceEndDate) : (maxSaleDate || new Date());

  // Group sales lines by productId
  const salesByProduct = new Map();
  for (const inv of validInvoices) {
    const saleDate = new Date(inv.date || inv.createdAt);
    if (isNaN(saleDate.getTime())) continue;
    for (const item of (inv.products || [])) {
      const pid = toId(item.productId);
      if (!pid) continue;
      const qty = Number(item.qty || 0);
      if (qty <= 0) continue;
      if (!salesByProduct.has(pid)) salesByProduct.set(pid, []);
      salesByProduct.get(pid).push({
        date: saleDate,
        qty,
        rate: Number(item.rate || 0)
      });
    }
  }

  // Group received purchases and pending POs by productId
  const purchasesByProduct = new Map();
  const pendingPoQtyByProduct = new Map();
  for (const pur of purchases) {
    const pDate = new Date(pur.invoiceDate || pur.createdAt);
    const oStatus = pur.orderStatus || 'RECEIVED';
    for (const item of (pur.products || [])) {
      const pid = toId(item.productId);
      if (!pid) continue;
      const qty = Number(item.qty || 0);
      if (oStatus === 'ORDERED') {
        pendingPoQtyByProduct.set(pid, (pendingPoQtyByProduct.get(pid) || 0) + qty);
        continue;
      }
      if (oStatus === 'CANCELLED') continue;

      if (!purchasesByProduct.has(pid)) purchasesByProduct.set(pid, []);
      purchasesByProduct.get(pid).push({
        date: isNaN(pDate.getTime()) ? new Date(0) : pDate,
        qty,
        purchasePrice: Number(item.purchasePrice || 0),
        supplierId: toId(pur.supplierId)
      });
    }
  }

  const datasets = [];

  for (const product of products) {
    const pid = String(product._id);
    const rawSales = (salesByProduct.get(pid) || []).sort((a, b) => a.date - b.date);
    const rawPurchases = (purchasesByProduct.get(pid) || []).sort((a, b) => a.date - b.date);

    const firstSaleDate = rawSales.length ? rawSales[0].date : null;
    const lastSaleDate = rawSales.length ? rawSales[rawSales.length - 1].date : null;
    const totalSold = rawSales.reduce((s, r) => s + r.qty, 0);

    // Resolve supplier lead time (never fabricate silently)
    let leadTimeDays = null;
    let leadTimeSource = 'UNCONFIGURED';
    let resolvedSupplierId = toId(product.preferredSupplierId);
    if (product.leadTimeDays !== null && product.leadTimeDays !== undefined) {
      leadTimeDays = Number(product.leadTimeDays);
      leadTimeSource = 'PRODUCT';
    } else {
      if (!resolvedSupplierId && rawPurchases.length) {
        resolvedSupplierId = rawPurchases[rawPurchases.length - 1].supplierId;
      }
      if (resolvedSupplierId && supplierMap.has(resolvedSupplierId)) {
        const sup = supplierMap.get(resolvedSupplierId);
        if (sup.leadTimeDays !== null && sup.leadTimeDays !== undefined) {
          leadTimeDays = Number(sup.leadTimeDays);
          leadTimeSource = 'SUPPLIER';
        }
      }
    }

    if (!firstSaleDate) {
      datasets.push({
        product,
        productId: pid,
        granularity,
        firstSaleDate: null,
        lastSaleDate: null,
        dataPointCount: 0,
        periodCount: 0,
        nonZeroPeriods: 0,
        totalSold: 0,
        averageDemand: 0,
        demandStdDev: 0,
        periods: [],
        series: [],
        trainingRows: [],
        nextFeatureRow: null,
        featureNames: [],
        pendingPurchaseQty: pendingPoQtyByProduct.get(pid) || 0,
        leadTimeDays,
        leadTimeSource,
        resolvedSupplierId
      });
      continue;
    }

    const spanEnd = lastSaleDate > endBound ? lastSaleDate : endBound;
    const periods = enumeratePeriods(firstSaleDate, spanEnd, granularity);

    // Aggregate quantities and average price per period
    const qtyByPeriod = new Map();
    const revByPeriod = new Map();
    for (const s of rawSales) {
      const info = getPeriodInfo(s.date, granularity);
      if (!info) continue;
      qtyByPeriod.set(info.key, (qtyByPeriod.get(info.key) || 0) + s.qty);
      revByPeriod.set(info.key, (revByPeriod.get(info.key) || 0) + s.qty * s.rate);
    }

    const periodSeries = periods.map(p => {
      const qty = qtyByPeriod.get(p.key) || 0;
      const rev = revByPeriod.get(p.key) || 0;
      return {
        ...p,
        qty,
        avgSellPrice: qty > 0 ? rev / qty : null
      };
    });

    const values = periodSeries.map(p => p.qty);
    const periodCount = periodSeries.length;
    const nonZeroPeriods = values.filter(v => v > 0).length;
    const averageDemand = periodCount > 0 ? totalSold / periodCount : 0;
    const variance = periodCount > 1
      ? values.reduce((acc, v) => acc + Math.pow(v - averageDemand, 2), 0) / (periodCount - 1)
      : 0;
    const demandStdDev = Math.sqrt(Math.max(0, variance));

    // Build leakage-free supervised rows starting at t >= 3 (needs lag_1..lag_3)
    const { featureNames, trainingRows, nextFeatureRow } = buildLeakageFreeFeatures({
      product,
      periodSeries,
      rawPurchases,
      leadTimeDays,
      granularity
    });

    datasets.push({
      product,
      productId: pid,
      granularity,
      firstSaleDate,
      lastSaleDate,
      dataPointCount: rawSales.length,
      periodCount,
      nonZeroPeriods,
      totalSold,
      averageDemand: Number(averageDemand.toFixed(4)),
      demandStdDev: Number(demandStdDev.toFixed(4)),
      periods: periodSeries,
      series: values,
      trainingRows,
      nextFeatureRow,
      featureNames,
      pendingPurchaseQty: pendingPoQtyByProduct.get(pid) || 0,
      leadTimeDays,
      leadTimeSource,
      resolvedSupplierId
    });
  }

  return {
    granularity,
    referenceEndDate: endBound,
    datasets
  };
}

/**
 * Constructs supervised feature vectors using ONLY observations strictly prior to target period t.
 */
function buildLeakageFreeFeatures({ product, periodSeries, rawPurchases, leadTimeDays, granularity }) {
  const n = periodSeries.length;
  const useRolling6 = n >= 7; // only include rolling_mean_6 when history supports it

  const featureNames = [
    'lag_1',
    'lag_2',
    'lag_3',
    'rolling_mean_3',
    'rolling_std_3',
    ...(useRolling6 ? ['rolling_mean_6'] : []),
    'avg_sales_to_date',
    'max_sales_to_date',
    'sales_growth',
    'month',
    'quarter',
    ...(granularity === 'WEEKLY' ? ['week_of_year'] : []),
    'last_purchase_qty',
    'avg_purchase_qty_to_date',
    'last_purchase_price',
    'avg_selling_price_to_date',
    'price_change_pct'
  ];

  if (leadTimeDays !== null && leadTimeDays !== undefined) {
    featureNames.push('supplier_lead_time');
  }

  const buildRowAtIndex = (t, targetPeriodMeta) => {
    // Strictly past values: indices 0 .. t-1
    const past = periodSeries.slice(0, t);
    const pastQtys = past.map(p => p.qty);
    const cutoff = past[past.length - 1].end;

    const lag1 = pastQtys[pastQtys.length - 1] ?? 0;
    const lag2 = pastQtys[pastQtys.length - 2] ?? 0;
    const lag3 = pastQtys[pastQtys.length - 3] ?? 0;

    const last3 = pastQtys.slice(-3);
    const rollingMean3 = last3.reduce((a, b) => a + b, 0) / last3.length;
    const rollingVar3 = last3.length > 1
      ? last3.reduce((a, b) => a + Math.pow(b - rollingMean3, 2), 0) / (last3.length - 1)
      : 0;
    const rollingStd3 = Math.sqrt(Math.max(0, rollingVar3));

    const last6 = pastQtys.slice(-6);
    const rollingMean6 = last6.reduce((a, b) => a + b, 0) / last6.length;

    const avgSalesToDate = pastQtys.reduce((a, b) => a + b, 0) / pastQtys.length;
    const maxSalesToDate = Math.max(...pastQtys);
    const salesGrowth = (lag1 - lag2) / Math.max(1, lag2);

    // Past purchases strictly <= cutoff
    const pastPurchases = rawPurchases.filter(p => p.date <= cutoff);
    const lastPurchaseQty = pastPurchases.length ? pastPurchases[pastPurchases.length - 1].qty : 0;
    const avgPurchaseQty = pastPurchases.length
      ? pastPurchases.reduce((s, p) => s + p.qty, 0) / pastPurchases.length
      : 0;
    const lastPurchasePrice = pastPurchases.length
      ? pastPurchases[pastPurchases.length - 1].purchasePrice
      : Number(product.purchasePrice || 0);

    // Past selling prices strictly <= cutoff
    const pastPrices = past.map(p => p.avgSellPrice).filter(v => v !== null && v > 0);
    const avgSellingPrice = pastPrices.length
      ? pastPrices.reduce((a, b) => a + b, 0) / pastPrices.length
      : Number(product.rate || 0);
    const prevPrice = pastPrices.length >= 2 ? pastPrices[pastPrices.length - 2] : avgSellingPrice;
    const latestPrice = pastPrices.length ? pastPrices[pastPrices.length - 1] : avgSellingPrice;
    const priceChangePct = prevPrice > 0 ? (latestPrice - prevPrice) / prevPrice : 0;

    const vector = [
      lag1,
      lag2,
      lag3,
      Number(rollingMean3.toFixed(4)),
      Number(rollingStd3.toFixed(4)),
      ...(useRolling6 ? [Number(rollingMean6.toFixed(4))] : []),
      Number(avgSalesToDate.toFixed(4)),
      maxSalesToDate,
      Number(salesGrowth.toFixed(4)),
      targetPeriodMeta.month,
      targetPeriodMeta.quarter,
      ...(granularity === 'WEEKLY' ? [targetPeriodMeta.weekOfYear] : []),
      lastPurchaseQty,
      Number(avgPurchaseQty.toFixed(4)),
      lastPurchasePrice,
      Number(avgSellingPrice.toFixed(4)),
      Number(priceChangePct.toFixed(4))
    ];

    if (leadTimeDays !== null && leadTimeDays !== undefined) {
      vector.push(Number(leadTimeDays));
    }

    return vector;
  };

  const trainingRows = [];
  for (let t = 3; t < n; t++) {
    trainingRows.push({
      periodKey: periodSeries[t].key,
      periodStart: periodSeries[t].start,
      periodEnd: periodSeries[t].end,
      features: buildRowAtIndex(t, periodSeries[t]),
      target: periodSeries[t].qty
    });
  }

  let nextFeatureRow = null;
  if (n >= 3) {
    const lastPeriodEnd = periodSeries[n - 1].end;
    const nextDate = new Date(lastPeriodEnd.getTime() + 86400000);
    const nextMeta = getPeriodInfo(nextDate, granularity);
    nextFeatureRow = {
      periodKey: nextMeta.key,
      features: buildRowAtIndex(n, nextMeta)
    };
  }

  return { featureNames, trainingRows, nextFeatureRow };
}

module.exports = {
  extractProductDatasets,
  getPeriodInfo,
  enumeratePeriods,
  toId
};
