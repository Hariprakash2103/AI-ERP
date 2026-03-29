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

      const prod = await Product.findById(p.productId);

      if (prod) {
        prod.history.push({
          date: new Date(),
          oldRate: prod.rate,
          newRate: p.sellPrice,
          changeReason: 'Purchase'
        });

        prod.qty += p.qty;
        await prod.save();

        checkLowStock(prod)
          .catch(err => console.error('Stock alert failed:', err));
      }

      totalValue += p.purchasePrice * p.qty;
    }

    // ✅ only added paymentStatus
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


    // rollback old qty
    for (let old of oldPurchase.products) {
      const prod = await Product.findById(old.productId);
      if (prod) {
        prod.qty -= old.qty;
        await prod.save();
      }
    }

    let totalValue = 0;

    // apply new qty
    for (let p of products) {

      const prod = await Product.findById(p.productId);

      if (prod) {
        prod.history.push({
          date: new Date(),
          oldRate: prod.rate,
          newRate: p.sellPrice,
          changeReason: 'Purchase Update'
        });

        prod.qty += p.qty;
        await prod.save();

        checkLowStock(prod)
          .catch(err => console.error('Stock alert failed:', err));
      }

      totalValue += p.purchasePrice * p.qty;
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
      .populate('products.productId', 'itemName');

    res.json(updated);

  } catch (err) {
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
      const prod = await Product.findById(p.productId);
      if (prod) {
        prod.qty -= p.qty;
        await prod.save();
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