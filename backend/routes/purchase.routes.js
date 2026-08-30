const express = require('express');
const router = express.Router();
const Purchase = require('../models/purchase.model');
const Product = require('../models/product.model');
const Supplier = require('../models/supplier.model');
const auth = require('../middleware/auth.middleware');
const checkLowStock = require('../utils/stockAlert');

/* ===================================================
   Helper: figure out the "new rate" for a product line,
   same precedence used previously (sellPrice > rate > sellingPrice)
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
router.post('/', auth, async (req, res) => {
  try {
    const { supplierId, invoiceDate, products = [], paymentStatus } = req.body;

    let totalValue = 0;

    for (const p of products) {
      const targetId = p.productId?._id || p.productId;
      if (!targetId) continue;

      const qty = Number(p.qty || 0);

      // Read current rate once just to compute history/oldRate & the resolved new rate.
      const current = await Product.findById(targetId);
      if (current) {
        const oldRate = current.rate || 0;
        const newRate = resolveRate(p, oldRate);

        // Atomic increment — safe even if two purchases save concurrently.
        await Product.findByIdAndUpdate(targetId, {
          $inc: { qty },
          $set: { rate: newRate },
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

      totalValue += Number(p.purchasePrice || 0) * qty;
    }

    const purchase = new Purchase({
      supplierId,
      invoiceDate,
      products,
      totalValue,
      paymentStatus: paymentStatus || 'Pending'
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
router.get('/', auth, async (req, res) => {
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
   Only touches Product stock/rate for lines whose qty or
   price actually changed. A pure status edit (e.g. Pending
   -> Paid with the same products/qty) makes zero Product
   writes.
=================================================== */
router.put('/:id', auth, async (req, res) => {
  try {
    const { supplierId, invoiceDate, products = [], paymentStatus } = req.body;

    const oldPurchase = await Purchase.findById(req.params.id);
    if (!oldPurchase) return res.status(404).json({ error: 'Purchase not found' });

    // Map old + new product lines by productId so we can diff them.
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

    // Every product touched by either the old or the new version of this purchase.
    const allIds = new Set([...oldMap.keys(), ...newMap.keys()]);

    let totalValue = 0;

    for (const id of allIds) {
      const oldLine = oldMap.get(id);
      const newLine = newMap.get(id);

      const oldQty = Number(oldLine?.qty || 0);
      const newQty = Number(newLine?.qty || 0);
      const qtyDelta = newQty - oldQty; // 0 when unchanged (e.g. status-only edit)

      const current = await Product.findById(id);
      if (!current) continue;

      const oldRate = current.rate || 0;
      const newRate = newLine ? resolveRate(newLine, oldRate) : oldRate;
      const rateChanged = newLine && newRate !== oldRate;

      // Skip entirely if nothing about this line actually changed.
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

      // Atomic — safe under concurrent edits/double-submits.
      await Product.findByIdAndUpdate(id, update);

      const refreshed = await Product.findById(id);
      checkLowStock(refreshed).catch(err => console.error('Stock alert failed:', err));

      if (newLine) totalValue += Number(newLine.purchasePrice || 0) * newQty;
    }

    const updated = await Purchase.findByIdAndUpdate(
      req.params.id,
      {
        supplierId,
        invoiceDate,
        products,
        totalValue,
        paymentStatus: paymentStatus || oldPurchase.paymentStatus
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
   DELETE PURCHASE
=================================================== */
router.delete('/:id', auth, async (req, res) => {
  try {
    const purchase = await Purchase.findById(req.params.id);
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });

    for (const p of purchase.products) {
      const targetId = p.productId?._id || p.productId;
      if (targetId) {
        // Atomic decrement — safe under concurrent requests.
        await Product.findByIdAndUpdate(targetId, { $inc: { qty: -Number(p.qty || 0) } });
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
router.get('/supplier', auth, async (req, res) => {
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
router.post('/supplier', auth, async (req, res) => {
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
