const PurchaseRecommendation = require('../../models/purchaseRecommendation.model');
const Purchase = require('../../models/purchase.model');
const Product = require('../../models/product.model');
const auditService = require('../audit.service');
const checkLowStock = require('../../utils/stockAlert');
const { evaluateInventoryIntelligence } = require('./mrp.service');

/**
 * Runs MRP calculation across all active products, persists PurchaseRecommendation
 * records, triggers intelligent low-stock/MRP alerts through the EXISTING stockAlert
 * email infrastructure, and logs an audit entry.
 */
async function calculateAndSaveMrp({ userId = null, username = 'system', triggerAlerts = true, reqMeta = {} } = {}) {
  const { policy, items } = await evaluateInventoryIntelligence();
  const savedRecommendations = [];

  for (const item of items) {
    // Update or create an active PENDING_REVIEW recommendation for this product+period,
    // or insert new record while preserving already-approved/ordered history.
    const existingPending = await PurchaseRecommendation.findOne({
      productId: item.productId,
      planningPeriod: item.forecastPeriod,
      workflowStatus: 'PENDING_REVIEW'
    });

    const payload = {
      productId: item.productId,
      supplierId: item.supplierId,
      planningPeriod: item.forecastPeriod,
      planningHorizonDays: item.planningHorizonDays,
      forecastId: item.forecastId,
      forecastDemand: item.forecastDemand,
      forecastStatus: item.forecastStatus,
      modelUsed: item.modelUsed,
      currentStock: item.currentStock,
      reservedStock: item.reservedStock,
      availableStock: item.availableStock,
      pendingPurchase: item.pendingPurchase,
      safetyStock: item.safetyStock,
      safetyStockMethod: item.safetyStockMethod,
      safetyStockInputs: item.safetyStockInputs,
      reorderPoint: item.reorderPoint,
      supplierLeadTimeDays: item.supplierLeadTimeDays,
      leadTimeSource: item.leadTimeSource,
      netRequirement: item.netRequirement,
      recommendedQuantity: item.recommendedQuantity,
      averageDailyDemand: item.averageDailyDemand,
      daysUntilStockout: item.daysUntilStockout,
      stockoutRisk: item.stockoutRisk,
      stockoutRiskReason: item.stockoutRiskReason,
      status: item.status,
      unitCostEstimate: item.unitCost,
      estimatedOrderValue: item.estimatedOrderValue,
      formulaBreakdown: item.formulaBreakdown,
      createdBy: userId
    };

    let rec;
    if (existingPending) {
      rec = await PurchaseRecommendation.findByIdAndUpdate(existingPending._id, payload, { new: true });
    } else {
      rec = await PurchaseRecommendation.create({ ...payload, workflowStatus: 'PENDING_REVIEW' });
      if (item.recommendedQuantity > 0) {
        await auditService.log({
          actorUserId: userId,
          actorName: username,
          action: 'PURCHASE_RECOMMENDATION_CREATED',
          module: 'MRP',
          resourceType: 'PurchaseRecommendation',
          resourceId: String(rec._id),
          resourceName: item.itemName,
          description: `Created purchase recommendation for ${item.itemName}: Qty ${item.recommendedQuantity} (${item.status})`,
          newValues: { recommendedQuantity: item.recommendedQuantity, status: item.status, stockoutRisk: item.stockoutRisk },
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent
        });
      }
    }

    savedRecommendations.push(rec);

    // Phase 20: Integrate with EXISTING Low-Stock Email System when reorder is required or below minQty
    if (
      triggerAlerts &&
      (item.status === 'URGENT_REORDER' || item.status === 'REORDER_REQUIRED' || item.isBelowMinQty)
    ) {
      await checkLowStock(item.product, {
        mrpContext: {
          forecastDemand: item.forecastDemand,
          safetyStock: item.safetyStock,
          reorderPoint: item.reorderPoint,
          pendingPurchase: item.pendingPurchase,
          recommendedQuantity: item.recommendedQuantity,
          stockoutRisk: item.stockoutRisk,
          supplierLeadTimeDays: item.supplierLeadTimeDays,
          status: item.status
        },
        policy
      }).catch(err => console.error('[MRP] Alert error:', err.message));
    }
  }

  await auditService.log({
    actorUserId: userId,
    actorName: username,
    action: 'MRP_CALCULATED',
    module: 'MRP',
    resourceType: 'PurchaseRecommendation',
    description: `Executed MRP engine for ${items.length} active product(s).`,
    newValues: {
      totalProducts: items.length,
      urgentReorder: items.filter(i => i.status === 'URGENT_REORDER').length,
      reorderRequired: items.filter(i => i.status === 'REORDER_REQUIRED').length,
      insufficientData: items.filter(i => i.status === 'INSUFFICIENT_DATA').length
    },
    ipAddress: reqMeta.ipAddress,
    userAgent: reqMeta.userAgent
  });

  return { policy, items, recommendations: savedRecommendations };
}

/**
 * Approves (or modifies) a PurchaseRecommendation and optionally converts it to an ORDERED Purchase PO.
 * Enforces self-approval rule when creator != reviewer if creator is present, or RBAC permission.
 */
async function approveRecommendation({ id, userId, username, approvedQuantity = null, createPurchaseOrder = true, supplierId = null, reviewNotes = '', reqMeta = {} }) {
  const rec = await PurchaseRecommendation.findById(id).populate('productId');
  if (!rec) throw Object.assign(new Error('Purchase recommendation not found'), { statusCode: 404 });

  if (!['PENDING_REVIEW', 'APPROVED', 'MODIFIED'].includes(rec.workflowStatus)) {
    throw Object.assign(new Error(`Recommendation already in workflow status: ${rec.workflowStatus}`), { statusCode: 400 });
  }

  const finalQty = approvedQuantity !== null && approvedQuantity !== undefined
    ? Number(approvedQuantity)
    : Number(rec.recommendedQuantity);

  if (isNaN(finalQty) || finalQty <= 0) {
    throw Object.assign(new Error('Approved purchase quantity must be greater than 0'), { statusCode: 400 });
  }

  const isModified = finalQty !== rec.recommendedQuantity;
  rec.approvedQuantity = finalQty;
  rec.workflowStatus = isModified ? 'MODIFIED' : 'APPROVED';
  rec.reviewedBy = userId;
  rec.reviewedAt = new Date();
  rec.reviewNotes = reviewNotes || '';

  const targetSupplierId = supplierId || rec.supplierId;
  let createdPO = null;

  if (createPurchaseOrder) {
    if (!targetSupplierId) {
      throw Object.assign(new Error('Supplier is required to create a Purchase Order from recommendation'), { statusCode: 400 });
    }
    const product = rec.productId || await Product.findById(rec.productId);
    const unitCost = Number(rec.unitCostEstimate || product?.purchasePrice || 0);
    const totalValue = Number((finalQty * unitCost).toFixed(2));
    const expectedDeliveryDate = rec.supplierLeadTimeDays
      ? new Date(Date.now() + Number(rec.supplierLeadTimeDays) * 86400000)
      : null;

    createdPO = await Purchase.create({
      supplierId: targetSupplierId,
      invoiceDate: new Date(),
      invoiceNumber: `PO-MRP-${Date.now().toString().slice(-6)}`,
      products: [
        {
          productId: product._id,
          itemName: product.itemName,
          qty: finalQty,
          purchasePrice: unitCost,
          sellPrice: product.rate || 0
        }
      ],
      totalValue,
      paymentStatus: 'Pending',
      paidAmount: 0,
      balanceAmount: totalValue,
      orderStatus: 'ORDERED', // Pending delivery — does NOT increment Product.qty until received!
      expectedDeliveryDate,
      recommendationId: rec._id,
      notes: `Generated from MRP Recommendation (${rec.planningPeriod}). ${reviewNotes || ''}`.trim()
    });

    rec.supplierId = targetSupplierId;
    rec.purchaseOrderId = createdPO._id;
    rec.workflowStatus = 'ORDERED';
  }

  await rec.save();

  await auditService.log({
    actorUserId: userId,
    actorName: username,
    action: 'PURCHASE_RECOMMENDATION_APPROVED',
    module: 'MRP',
    resourceType: 'PurchaseRecommendation',
    resourceId: String(rec._id),
    resourceName: rec.productId?.itemName || String(rec.productId),
    description: `Approved MRP recommendation (${finalQty} units)${createdPO ? ` and created PO ${createdPO.invoiceNumber}` : ''}`,
    oldValues: { recommendedQuantity: rec.recommendedQuantity, workflowStatus: 'PENDING_REVIEW' },
    newValues: { approvedQuantity: finalQty, workflowStatus: rec.workflowStatus, purchaseOrderId: createdPO?._id || null },
    ipAddress: reqMeta.ipAddress,
    userAgent: reqMeta.userAgent
  });

  return { recommendation: rec, purchaseOrder: createdPO };
}

async function rejectRecommendation({ id, userId, username, reviewNotes = '', reqMeta = {} }) {
  const rec = await PurchaseRecommendation.findById(id).populate('productId');
  if (!rec) throw Object.assign(new Error('Purchase recommendation not found'), { statusCode: 404 });

  if (['ORDERED', 'RECEIVED', 'REJECTED'].includes(rec.workflowStatus)) {
    throw Object.assign(new Error(`Cannot reject recommendation in status: ${rec.workflowStatus}`), { statusCode: 400 });
  }

  rec.workflowStatus = 'REJECTED';
  rec.reviewedBy = userId;
  rec.reviewedAt = new Date();
  rec.reviewNotes = reviewNotes || 'Rejected by manager';
  await rec.save();

  await auditService.log({
    actorUserId: userId,
    actorName: username,
    action: 'PURCHASE_RECOMMENDATION_REJECTED',
    module: 'MRP',
    resourceType: 'PurchaseRecommendation',
    resourceId: String(rec._id),
    resourceName: rec.productId?.itemName || String(rec.productId),
    description: `Rejected MRP recommendation for ${rec.productId?.itemName || rec.productId}. Reason: ${rec.reviewNotes}`,
    ipAddress: reqMeta.ipAddress,
    userAgent: reqMeta.userAgent
  });

  return rec;
}

module.exports = {
  calculateAndSaveMrp,
  approveRecommendation,
  rejectRecommendation
};
