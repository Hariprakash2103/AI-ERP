const nodemailer = require('nodemailer');
const Supplier = require('../models/supplier.model');
const Purchase = require('../models/purchase.model');
const Forecast = require('../models/forecast.model');
const PurchaseRecommendation = require('../models/purchaseRecommendation.model');
const Notification = require('../models/notification.model');
const PlanningPolicy = require('../models/planningPolicy.model');
require('dotenv').config();

// Reuse a single transporter instead of creating a new one on every call.
const transporter = nodemailer.createTransport({
  host: 'smtp.gmail.com',
  port: 465,
  secure: true,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
  connectionTimeout: 15000,
  greetingTimeout: 15000,
  socketTimeout: 15000,
});

if (process.env.NODE_ENV !== 'test') {
  transporter.verify((err) => {
    if (err) {
      console.error('❌ Mail transporter verification failed:', err.message);
    } else {
      console.log('✅ Mail transporter is ready to send emails');
    }
  });
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Existing Low-Stock Alert System enhanced with AI Demand Forecast & MRP intelligence.
 * Preserves backwards-compatible signature `checkLowStock(product, options)`.
 */
async function checkLowStock(product, options = {}) {
  if (!product) return { skipped: true, reason: 'No product' };

  const mrpCtx = options.mrpContext || null;
  const isBelowMin = Number(product.qty || 0) <= Number(product.minQty || 0);
  const isMrpReorder = mrpCtx && (mrpCtx.status === 'URGENT_REORDER' || mrpCtx.status === 'REORDER_REQUIRED');

  if (!isBelowMin && !isMrpReorder) {
    return { skipped: true, reason: 'Stock sufficient and no MRP reorder trigger' };
  }

  let policy = options.policy || null;
  if (!policy) {
    policy = await PlanningPolicy.findOne({ key: 'DEFAULT' }).lean().catch(() => null);
  }
  const cooldownHours = Number(policy?.lowStockAlertCooldownHours ?? 24);
  const recipientEmail = process.env.ALERT_EMAIL || policy?.alertRecipientEmail || 'wigrogreentechinvoice@gmail.com';

  try {
    // Duplicate alert prevention within cooldown window unless forced
    if (!options.force && cooldownHours > 0) {
      const cutoff = new Date(Date.now() - cooldownHours * 3600000);
      const recentAlert = await Notification.findOne({
        productId: product._id,
        emailSent: true,
        createdAt: { $gte: cutoff }
      }).lean();
      if (recentAlert) {
        return { skipped: true, reason: `Cooldown active (${cooldownHours}h)` };
      }
    }

    // Enrich with latest Forecast / MRP context if caller didn't pass mrpContext
    let enrichedMrp = mrpCtx;
    if (!enrichedMrp) {
      const [latestForecast, latestRec, pendingPOs] = await Promise.all([
        Forecast.findOne({ productId: product._id }).sort({ generatedAt: -1 }).lean(),
        PurchaseRecommendation.findOne({ productId: product._id }).sort({ createdAt: -1 }).lean(),
        Purchase.find({ 'products.productId': product._id, orderStatus: 'ORDERED' }).lean()
      ]);

      let pendingPurchase = 0;
      for (const po of pendingPOs) {
        for (const item of (po.products || [])) {
          if (String(item.productId) === String(product._id)) {
            pendingPurchase += Number(item.qty || 0);
          }
        }
      }

      if (latestForecast || latestRec) {
        enrichedMrp = {
          forecastDemand: latestRec?.forecastDemand ?? latestForecast?.forecastQuantity ?? null,
          safetyStock: latestRec?.safetyStock ?? product.minQty ?? 0,
          reorderPoint: latestRec?.reorderPoint ?? null,
          pendingPurchase: latestRec?.pendingPurchase ?? pendingPurchase,
          recommendedQuantity: latestRec?.recommendedQuantity ?? null,
          stockoutRisk: latestRec?.stockoutRisk ?? 'UNKNOWN',
          supplierLeadTimeDays: latestRec?.supplierLeadTimeDays ?? product.leadTimeDays ?? null,
          status: latestRec?.status ?? (isBelowMin ? 'REORDER_REQUIRED' : 'MONITOR')
        };
      }
    }

    // 1. Find past purchases for this product (excluding cancelled POs)
    const purchases = await Purchase.find({
      'products.productId': product._id,
      orderStatus: { $ne: 'CANCELLED' }
    })
      .sort({ invoiceDate: -1 })
      .limit(10)
      .lean();

    const supplierData = [];
    for (const p of purchases) {
      const prodItem = (p.products || []).find(pr => String(pr.productId) === String(product._id));
      if (prodItem && p.supplierId) {
        supplierData.push({ supplierId: p.supplierId, price: Number(prodItem.purchasePrice || 0) });
      }
    }
    supplierData.sort((a, b) => a.price - b.price);

    const supplierList = await Supplier.find({ _id: { $in: supplierData.map(s => s.supplierId) } })
      .select('name contact leadTimeDays')
      .lean();

    const seenSuppliers = new Set();
    const topSuppliers = supplierData
      .filter(s => {
        const key = String(s.supplierId);
        if (seenSuppliers.has(key)) return false;
        seenSuppliers.add(key);
        return true;
      })
      .slice(0, 5)
      .map(s => {
        const supplier = supplierList.find(sup => String(sup._id) === String(s.supplierId));
        if (!supplier) return null;
        const ltNote = supplier.leadTimeDays !== null && supplier.leadTimeDays !== undefined
          ? ` (Lead Time: ${supplier.leadTimeDays}d)`
          : '';
        return `${escapeHtml(supplier.name)} - ₹${s.price} - ${escapeHtml(supplier.contact || 'N/A')}${ltNote}`;
      })
      .filter(Boolean);

    const supplierListHtml = topSuppliers.length
      ? topSuppliers.map(s => `<li>${s}</li>`).join('')
      : '<li>No purchase history found for this product yet.</li>';

    const mrpRowsHtml = enrichedMrp ? `
      <h3 style="margin-top: 22px; font-size: 16px; color: #4F46E5;">AI Forecast &amp; MRP Intelligence</h3>
      <table style="border-collapse: collapse; width: 100%; margin-top: 8px; font-size: 13px; background: #fff;">
        <tbody>
          <tr><td style="padding: 8px; border: 1px solid #e2e8f0; font-weight: 600;">Forecast Demand</td><td style="padding: 8px; border: 1px solid #e2e8f0;">${enrichedMrp.forecastDemand !== null && enrichedMrp.forecastDemand !== undefined ? `${enrichedMrp.forecastDemand} units` : 'Insufficient Data'}</td></tr>
          <tr><td style="padding: 8px; border: 1px solid #e2e8f0; font-weight: 600;">Safety Stock</td><td style="padding: 8px; border: 1px solid #e2e8f0;">${enrichedMrp.safetyStock ?? '—'} units</td></tr>
          <tr><td style="padding: 8px; border: 1px solid #e2e8f0; font-weight: 600;">Reorder Point</td><td style="padding: 8px; border: 1px solid #e2e8f0;">${enrichedMrp.reorderPoint !== null && enrichedMrp.reorderPoint !== undefined ? `${enrichedMrp.reorderPoint} units` : 'Lead time unconfigured'}</td></tr>
          <tr><td style="padding: 8px; border: 1px solid #e2e8f0; font-weight: 600;">Pending Purchase (Open PO)</td><td style="padding: 8px; border: 1px solid #e2e8f0;">${enrichedMrp.pendingPurchase ?? 0} units</td></tr>
          <tr><td style="padding: 8px; border: 1px solid #e2e8f0; font-weight: 600;">Recommended Purchase Qty</td><td style="padding: 8px; border: 1px solid #e2e8f0; font-weight: bold; color: #B91C1C;">${enrichedMrp.recommendedQuantity !== null && enrichedMrp.recommendedQuantity !== undefined ? `${enrichedMrp.recommendedQuantity} units` : 'Manual review'}</td></tr>
          <tr><td style="padding: 8px; border: 1px solid #e2e8f0; font-weight: 600;">Stockout Risk</td><td style="padding: 8px; border: 1px solid #e2e8f0;">${escapeHtml(enrichedMrp.stockoutRisk || 'UNKNOWN')}</td></tr>
          <tr><td style="padding: 8px; border: 1px solid #e2e8f0; font-weight: 600;">Supplier Lead Time</td><td style="padding: 8px; border: 1px solid #e2e8f0;">${enrichedMrp.supplierLeadTimeDays !== null && enrichedMrp.supplierLeadTimeDays !== undefined ? `${enrichedMrp.supplierLeadTimeDays} days` : 'Unconfigured'}</td></tr>
        </tbody>
      </table>
    ` : '';

    const alertHeading = isMrpReorder && !isBelowMin
      ? `MRP Reorder Alert: ${escapeHtml(product.itemName)}`
      : `Low Stock Alert: ${escapeHtml(product.itemName)}`;

    const htmlMessage = `
<div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 620px; margin: auto; color: #333;">
  <div style="background-color: #D32F2F; color: #fff; padding: 15px; border-radius: 5px 5px 0 0;">
    <h2 style="margin: 0; font-size: 22px;">⚠️ ${alertHeading}</h2>
  </div>

  <div style="padding: 20px; background-color: #f9f9f9; border-radius: 0 0 5px 5px;">
    <p>Dear Inventory Manager,</p>

    <p>${isBelowMin
      ? 'The stock for the following product has reached its minimum threshold:'
      : 'AI Demand Forecasting &amp; MRP detected an upcoming replenishment requirement:'}</p>

    <table style="border-collapse: collapse; width: 100%; margin-top: 15px; font-size: 14px;">
      <thead>
        <tr style="background-color: #eeeeee; text-align: left;">
          <th style="padding: 10px; border-bottom: 1px solid #ddd;">Product Name</th>
          <th style="padding: 10px; border-bottom: 1px solid #ddd;">Product Code</th>
          <th style="padding: 10px; border-bottom: 1px solid #ddd;">Current Qty</th>
          <th style="padding: 10px; border-bottom: 1px solid #ddd;">Minimum Qty</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td style="padding: 10px; border-bottom: 1px solid #ddd;">${escapeHtml(product.itemName)}</td>
          <td style="padding: 10px; border-bottom: 1px solid #ddd;">${escapeHtml(product.code || '—')}</td>
          <td style="padding: 10px; border-bottom: 1px solid #ddd; color: #D32F2F; font-weight: bold;">${product.qty}</td>
          <td style="padding: 10px; border-bottom: 1px solid #ddd;">${product.minQty}</td>
        </tr>
      </tbody>
    </table>

    ${mrpRowsHtml}

    <h3 style="margin-top: 25px; font-size: 18px; color: #1976D2;">Top Supplier Recommendations:</h3>
    <ul style="padding-left: 20px; font-size: 14px; line-height: 1.6;">
      ${supplierListHtml}
    </ul>

    <p style="margin-top: 20px;">Please review the MRP Purchase Recommendation workflow to authorize replenishment.</p>

    <p>Best regards,<br/>
    <strong>Wigro Green Tech ERP — Inventory &amp; MRP Intelligence</strong></p>

    <hr style="border: none; border-top: 1px solid #ccc; margin: 20px 0;">
    <small style="color: #777;">This is an automated message. Please do not reply directly to this email.</small>
  </div>
</div>
`;

    let emailSent = false;
    let emailError = '';
    if (!options.skipEmail && process.env.EMAIL_USER && process.env.EMAIL_PASS) {
      try {
        const info = await transporter.sendMail({
          from: `"Inventory Alerts" <${process.env.EMAIL_USER}>`,
          to: recipientEmail,
          subject: alertHeading,
          html: htmlMessage,
        });
        emailSent = true;
        console.log(`✅ Low stock / MRP alert sent for ${product.itemName} (messageId: ${info.messageId})`);
      } catch (mailErr) {
        emailError = mailErr.message;
        console.error(`❌ Failed to send low stock alert for ${product.itemName}:`, mailErr.message);
      }
    } else if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
      emailError = 'SMTP credentials (EMAIL_USER/EMAIL_PASS) not configured';
    }

    const notif = await Notification.create({
      type: isMrpReorder && !isBelowMin ? 'MRP_REORDER' : 'LOW_STOCK',
      productId: product._id,
      productName: product.itemName,
      title: alertHeading,
      message: enrichedMrp?.recommendedQuantity
        ? `Stock: ${product.qty} (Min: ${product.minQty}). Recommended PO: ${enrichedMrp.recommendedQuantity} units (${enrichedMrp.stockoutRisk}).`
        : `Stock: ${product.qty} reached minimum threshold (${product.minQty}).`,
      channel: 'EMAIL',
      recipientEmail,
      emailSent,
      emailError,
      metadata: {
        currentStock: product.qty,
        minQty: product.minQty,
        ...(enrichedMrp || {})
      }
    });

    return { skipped: false, emailSent, notification: notif };
  } catch (err) {
    console.error(`❌ Failed to process low stock alert for ${product.itemName}:`, err.message);
    return { skipped: true, error: err.message };
  }
}

module.exports = checkLowStock;
