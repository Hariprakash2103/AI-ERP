const express = require('express');
const router = express.Router();
const Purchase = require('../models/purchase.model');
const Product = require('../models/product.model');
const Supplier = require('../models/supplier.model');
const auth = require('../middleware/auth.middleware');
const authorizePermission = require('../middleware/rbac.middleware');
const checkLowStock = require('../utils/stockAlert');
const auditService = require('../services/audit.service');
const PurchaseRecommendation = require('../models/purchaseRecommendation.model');

/* ===================================================
   Helper: figure out the "new rate" for a product line
=================================================== */
function resolveRate(line, oldRate) {
  const rawPrice = line.sellPrice !== undefined ? line.sellPrice
    : (line.rate !== undefined ? line.rate : line.sellingPrice);
  const parsedPrice = Number(rawPrice);
  const hasValidPrice = rawPrice !== undefined && rawPrice !== null && rawPrice !== ''
    && !isNaN(parsedPrice) && parsedPrice >= 0;
  return hasValidPrice ? parsedPrice : oldRate;
}

/* ===================================================
   POST: CREATE PURCHASE
=================================================== */
router.post('/', auth, authorizePermission('purchase.create'), async (req, res) => {
  try {
    const { supplierId, invoiceDate, products = [], paymentStatus, orderStatus } = req.body;
    const effectiveOrderStatus = ['ORDERED', 'RECEIVED', 'CANCELLED'].includes(orderStatus)
      ? orderStatus
      : 'RECEIVED';

    let totalValue = 0;

    for (const p of products) {
      const targetId = p.productId?._id || p.productId;
      if (!targetId) continue;

      const qty = Number(p.qty || 0);

      if (effectiveOrderStatus === 'RECEIVED') {
        const current = await Product.findById(targetId);
        if (current) {
          const oldRate = current.rate || 0;
          const newRate = resolveRate(p, oldRate);
          const pPrice = Number(p.purchasePrice);

          await Product.findByIdAndUpdate(targetId, {
            $inc: { qty },
            $set: {
              rate: newRate,
              ...( !isNaN(pPrice) && pPrice >= 0 ? { purchasePrice: pPrice } : {} )
            },
            $push: {
              history: {
                date: new Date(),
                oldRate,
                newRate,
                changeReason: 'Purchase'
              }
            }
          });

          const refreshed = await Product.findById(targetId);
          checkLowStock(refreshed).catch(err => console.error('Stock alert failed:', err));
        }
      }

      totalValue += Number(p.purchasePrice || 0) * qty;
    }

    const status = paymentStatus || 'Pending';
    const invNumber = req.body.invoiceNumber || `PO-${Date.now().toString().slice(-6)}`;
    let paidAmt = 0;
    let balAmt = totalValue;
    if (status === 'Paid') {
      paidAmt = Number(req.body.paidAmount) || totalValue;
      balAmt = 0;
    } else if (status === 'Partial') {
      paidAmt = Number(req.body.paidAmount || 0);
      balAmt = Math.max(0, totalValue - paidAmt);
    }

    const purchase = new Purchase({
      supplierId,
      invoiceDate: invoiceDate || new Date(),
      invoiceNumber: invNumber,
      products,
      totalValue,
      paymentStatus: status,
      paidAmount: paidAmt,
      balanceAmount: balAmt,
      paymentMethod: req.body.paymentMethod || 'Cash',
      notes: req.body.notes || '',
      orderStatus: effectiveOrderStatus,
      expectedDeliveryDate: req.body.expectedDeliveryDate || null,
      receivedAt: effectiveOrderStatus === 'RECEIVED' ? new Date() : null,
      recommendationId: req.body.recommendationId || null
    });

    await purchase.save();

    res.json(purchase);

  } catch (err) {
    console.error('Create Purchase Error:', err);
    res.status(500).json({ error: err.message });
  }
});

/* ===================================================
   GET ALL PURCHASES
=================================================== */
router.get('/', auth, authorizePermission('purchase.view'), async (req, res) => {
  try {
    const purchases = await Purchase.find()
      .populate('supplierId', 'name contact')
      .populate('products.productId', 'itemName rate')
      .sort({ createdAt: -1 });

    res.json(purchases);

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ===================================================
   UPDATE PURCHASE
=================================================== */
router.put('/:id', auth, authorizePermission('purchase.update'), async (req, res) => {
  try {
    const { supplierId, invoiceDate, paymentStatus } = req.body;

    const oldPurchase = await Purchase.findById(req.params.id);
    if (!oldPurchase) return res.status(404).json({ error: 'Purchase not found' });

    let products = oldPurchase.products;
    let totalValue = oldPurchase.totalValue || 0;

    // Only update product stock if products array is explicitly provided
    if (Array.isArray(req.body.products)) {
      products = req.body.products;
      const oldMap = new Map();
      for (const old of oldPurchase.products) {
        const id = String(old.productId?._id || old.productId);
        if (id) oldMap.set(id, old);
      }

      const newMap = new Map();
      for (const p of products) {
        const id = String(p.productId?._id || p.productId);
        if (id) newMap.set(id, p);
      }

      const allIds = new Set([...oldMap.keys(), ...newMap.keys()]);
      totalValue = 0;

      for (const id of allIds) {
        const oldLine = oldMap.get(id);
        const newLine = newMap.get(id);

        const oldQty = Number(oldLine?.qty || 0);
        const newQty = Number(newLine?.qty || 0);
        const qtyDelta = newQty - oldQty;

        const current = await Product.findById(id);
        if (!current) continue;

        const oldRate = current.rate || 0;
        const newRate = newLine ? resolveRate(newLine, oldRate) : oldRate;
        const rateChanged = newLine && newRate !== oldRate;

        if (qtyDelta === 0 && !rateChanged) {
          if (newLine) totalValue += Number(newLine.purchasePrice || 0) * newQty;
          continue;
        }

        const update = {};
        if (qtyDelta !== 0) update.$inc = { qty: qtyDelta };
        if (rateChanged) {
          update.$set = { rate: newRate };
          update.$push = {
            history: {
              date: new Date(),
              oldRate,
              newRate,
              changeReason: 'Purchase Update'
            }
          };
        }

        await Product.findByIdAndUpdate(id, update);

        const refreshed = await Product.findById(id);
        checkLowStock(refreshed).catch(err => console.error('Stock alert failed:', err));

        if (newLine) totalValue += Number(newLine.purchasePrice || 0) * newQty;
      }
    }

    const discountAmt = req.body.discount !== undefined ? Number(req.body.discount || 0) : Number(oldPurchase.discount || 0);
    const netPayable = Math.max(0, totalValue - discountAmt);

    const status = paymentStatus || oldPurchase.paymentStatus || 'Pending';
    let paidAmt = Number(req.body.paidAmount);
    let balAmt = Number(req.body.balanceAmount);

    if (status === 'Paid') {
      paidAmt = netPayable;
      balAmt = 0;
    } else if (status === 'Pending') {
      paidAmt = 0;
      balAmt = netPayable;
    } else {
      if (isNaN(paidAmt)) paidAmt = Number(oldPurchase.paidAmount || 0);
      balAmt = Math.max(0, netPayable - paidAmt);
    }

    const updated = await Purchase.findByIdAndUpdate(
      req.params.id,
      {
        supplierId: supplierId || oldPurchase.supplierId,
        invoiceDate: invoiceDate || oldPurchase.invoiceDate,
        invoiceNumber: req.body.invoiceNumber || oldPurchase.invoiceNumber,
        products,
        totalValue,
        discount: discountAmt,
        paymentStatus: status,
        paidAmount: paidAmt,
        balanceAmount: balAmt,
        paymentMethod: req.body.paymentMethod || oldPurchase.paymentMethod || 'Cash',
        notes: req.body.notes !== undefined ? req.body.notes : oldPurchase.notes
      },
      { new: true }
    )
      .populate('supplierId', 'name')
      .populate('products.productId', 'itemName rate');

    res.json(updated);

  } catch (err) {
    console.error('Update Purchase Error:', err);
    res.status(500).json({ error: err.message });
  }
});

/* ===================================================
   PATCH: RECORD / UPDATE PAYMENT
=================================================== */
router.patch('/:id/payment', auth, authorizePermission('purchase.update'), async (req, res) => {
  try {
    const purchase = await Purchase.findById(req.params.id);
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });

    const totalValue = Number(purchase.totalValue || 0);
    const discountAmt = req.body.discount !== undefined ? Number(req.body.discount || 0) : Number(purchase.discount || 0);
    const netPayable = Math.max(0, totalValue - discountAmt);

    const status = req.body.paymentStatus || purchase.paymentStatus || 'Pending';
    let paidAmt = Number(req.body.paidAmount);
    let balAmt = 0;

    if (status === 'Paid') {
      paidAmt = netPayable;
      balAmt = 0;
    } else if (status === 'Pending') {
      paidAmt = 0;
      balAmt = netPayable;
    } else {
      if (isNaN(paidAmt)) paidAmt = Number(purchase.paidAmount || 0);
      balAmt = Math.max(0, netPayable - paidAmt);
    }

    const updated = await Purchase.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          paymentStatus: status,
          paidAmount: paidAmt,
          balanceAmount: balAmt,
          discount: discountAmt,
          paymentMethod: req.body.paymentMethod || purchase.paymentMethod || 'Cash',
          notes: req.body.notes !== undefined ? req.body.notes : purchase.notes,
          ...(req.body.invoiceNumber ? { invoiceNumber: req.body.invoiceNumber } : {})
        }
      },
      { new: true }
    )
      .populate('supplierId', 'name contact address gstNo')
      .populate('products.productId', 'itemName rate');

    res.json(updated);
  } catch (err) {
    console.error('Update Payment Error:', err);
    res.status(500).json({ error: err.message });
  }
});

/* ===================================================
   POST: RECEIVE PENDING PURCHASE ORDER (GOODS RECEIPT)
=================================================== */
router.post('/:id/receive', auth, authorizePermission('purchase.update'), async (req, res) => {
  try {
    const purchase = await Purchase.findById(req.params.id);
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });
    if (purchase.orderStatus === 'RECEIVED') {
      return res.status(400).json({ error: 'Purchase order is already received' });
    }
    if (purchase.orderStatus === 'CANCELLED') {
      return res.status(400).json({ error: 'Cancelled purchase order cannot be received' });
    }

    for (const p of purchase.products) {
      const targetId = p.productId?._id || p.productId;
      if (!targetId) continue;
      const qty = Number(p.qty || 0);
      const current = await Product.findById(targetId);
      if (current) {
        const oldRate = current.rate || 0;
        const newRate = resolveRate(p, oldRate);
        const pPrice = Number(p.purchasePrice);
        await Product.findByIdAndUpdate(targetId, {
          $inc: { qty },
          $set: {
            rate: newRate,
            ...(!isNaN(pPrice) && pPrice >= 0 ? { purchasePrice: pPrice } : {})
          },
          $push: {
            history: {
              date: new Date(),
              oldRate,
              newRate,
              changeReason: 'Goods Receipt (MRP PO)'
            }
          }
        });
        const refreshed = await Product.findById(targetId);
        checkLowStock(refreshed).catch(err => console.error('Stock alert failed:', err));
      }
    }

    purchase.orderStatus = 'RECEIVED';
    purchase.receivedAt = new Date();
    await purchase.save();

    if (purchase.recommendationId) {
      await PurchaseRecommendation.findByIdAndUpdate(purchase.recommendationId, {
        workflowStatus: 'RECEIVED'
      });
    }

    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'PURCHASE_ORDER_RECEIVED',
      module: 'PURCHASES',
      resourceType: 'Purchase',
      resourceId: String(purchase._id),
      resourceName: purchase.invoiceNumber,
      description: `Goods receipt completed for PO ${purchase.invoiceNumber}; inventory updated.`,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
      userAgent: req.headers['user-agent']
    });

    res.json(purchase);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ===================================================
   POST: CANCEL PENDING PURCHASE ORDER
=================================================== */
router.post('/:id/cancel-po', auth, authorizePermission('purchase.update'), async (req, res) => {
  try {
    const purchase = await Purchase.findById(req.params.id);
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });
    if (purchase.orderStatus !== 'ORDERED') {
      return res.status(400).json({ error: 'Only ORDERED purchase orders can be cancelled without stock reversal' });
    }

    purchase.orderStatus = 'CANCELLED';
    await purchase.save();

    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'PURCHASE_ORDER_CANCELLED',
      module: 'PURCHASES',
      resourceType: 'Purchase',
      resourceId: String(purchase._id),
      resourceName: purchase.invoiceNumber,
      description: `Cancelled pending PO ${purchase.invoiceNumber}`,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
      userAgent: req.headers['user-agent']
    });

    res.json(purchase);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ===================================================
   DELETE PURCHASE
=================================================== */
router.delete('/:id', auth, authorizePermission('purchase.delete'), async (req, res) => {
  try {
    const purchase = await Purchase.findById(req.params.id);
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });

    if (purchase.orderStatus !== 'ORDERED' && purchase.orderStatus !== 'CANCELLED') {
      for (const p of purchase.products) {
        const targetId = p.productId?._id || p.productId;
        if (targetId) {
          await Product.findByIdAndUpdate(targetId, { $inc: { qty: -Number(p.qty || 0) } });
        }
      }
    }

    await Purchase.findByIdAndDelete(req.params.id);

    res.json({ message: 'Purchase deleted successfully' });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ===================================================
   GET SUPPLIERS
=================================================== */
router.get('/supplier', auth, authorizePermission('supplier.view'), async (req, res) => {
  try {
    const suppliers = await Supplier.find().sort({ name: 1 });
    res.json(suppliers);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ===================================================
   CREATE SUPPLIER
=================================================== */
router.post('/supplier', auth, authorizePermission('supplier.create'), async (req, res) => {
  try {
    const { name, contact, address, gstNo } = req.body;

    const supplier = new Supplier({ name, contact, address, gstNo });
    await supplier.save();

    res.json(supplier);

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
