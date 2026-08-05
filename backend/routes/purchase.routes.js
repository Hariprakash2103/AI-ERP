const express = require('express');
const router = express.Router();
const Purchase = require('../models/purchase.model');
const Product = require('../models/product.model');
const Supplier = require('../models/supplier.model');
const auth = require('../middleware/auth.middleware');
const checkLowStock = require('../utils/stockAlert');


/* ===================================================
   POST: CREATE PURCHASE
=================================================== */
router.post('/', auth, async (req, res) => {
  try {
    const { supplierId, invoiceDate, products, paymentStatus } = req.body;

    let totalValue = 0;

    for (let p of products) {
      const targetId = p.productId?._id || p.productId;
      if (!targetId) continue;

      const prod = await Product.findById(targetId);

      if (prod) {
        const oldRate = prod.rate || 0;
        const rawPrice = p.sellPrice !== undefined ? p.sellPrice : (p.rate !== undefined ? p.rate : p.sellingPrice);
        const parsedPrice = Number(rawPrice);
        const hasValidPrice = rawPrice !== undefined && rawPrice !== null && rawPrice !== '' && !isNaN(parsedPrice) && parsedPrice >= 0;
        const updatedRate = hasValidPrice ? parsedPrice : oldRate;

        prod.rate = updatedRate;
        prod.qty = (prod.qty || 0) + Number(p.qty || 0);

        prod.history.push({
          date: new Date(),
          oldRate: oldRate,
          newRate: updatedRate,
          changeReason: 'Purchase'
        });

        await prod.save();

        checkLowStock(prod)
          .catch(err => console.error('Stock alert failed:', err));
      }

      totalValue += Number(p.purchasePrice || 0) * Number(p.qty || 0);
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
=================================================== */
router.put('/:id', auth, async (req, res) => {
  try {
    const { supplierId, invoiceDate, products, paymentStatus } = req.body;

    const oldPurchase = await Purchase.findById(req.params.id);

    if (!oldPurchase)
      return res.status(404).json({ error: 'Purchase not found' });

    // 1. Rollback old qty
    for (let old of oldPurchase.products) {
      const oldId = old.productId?._id || old.productId;
      if (oldId) {
        const prod = await Product.findById(oldId);
        if (prod) {
          prod.qty -= Number(old.qty || 0);
          await prod.save();
        }
      }
    }

    let totalValue = 0;

    // 2. Apply new qty & updated sell price
    for (let p of products) {
      const targetId = p.productId?._id || p.productId;
      if (!targetId) continue;

      const prod = await Product.findById(targetId);

      if (prod) {
        const oldRate = prod.rate || 0;
        const rawPrice = p.sellPrice !== undefined ? p.sellPrice : (p.rate !== undefined ? p.rate : p.sellingPrice);
        const parsedPrice = Number(rawPrice);
        const hasValidPrice = rawPrice !== undefined && rawPrice !== null && rawPrice !== '' && !isNaN(parsedPrice) && parsedPrice >= 0;
        const updatedRate = hasValidPrice ? parsedPrice : oldRate;

        prod.rate = updatedRate;
        prod.qty = (prod.qty || 0) + Number(p.qty || 0);

        prod.history.push({
          date: new Date(),
          oldRate: oldRate,
          newRate: updatedRate,
          changeReason: 'Purchase Update'
        });

        await prod.save();

        checkLowStock(prod)
          .catch(err => console.error('Stock alert failed:', err));
      }

      totalValue += Number(p.purchasePrice || 0) * Number(p.qty || 0);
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

    if (!purchase)
      return res.status(404).json({ error: 'Purchase not found' });

    for (let p of purchase.products) {
      const targetId = p.productId?._id || p.productId;
      if (targetId) {
        const prod = await Product.findById(targetId);
        if (prod) {
          prod.qty -= Number(p.qty || 0);
          await prod.save();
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

    const supplier = new Supplier({
      name,
      contact,
      address,
      gstNo
    });

    await supplier.save();

    res.json(supplier);

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
