const express = require('express');
const router = express.Router();
const Product = require('../models/product.model');
const auth = require('../middleware/auth.middleware');
const authorizePermission = require('../middleware/rbac.middleware');
const checkLowStock = require('../utils/stockAlert');

// Add product 
router.post('/', auth, authorizePermission('product.create'), async (req, res) => {
  try {
    const {
      itemName, category, hsn, gst, qty, rate, minQty, batch, place,
      reservedQty, maxQty, reorderLevel, unit, purchasePrice,
      safetyStockPolicy, manualSafetyStock, preferredSupplierId, leadTimeDays, status
    } = req.body;
    const product = new Product({
      itemName, category, hsn, gst, qty, rate, minQty, batch, place,
      ...(reservedQty !== undefined ? { reservedQty: Number(reservedQty) || 0 } : {}),
      ...(maxQty !== undefined && maxQty !== '' ? { maxQty: Number(maxQty) } : {}),
      ...(reorderLevel !== undefined && reorderLevel !== '' ? { reorderLevel: Number(reorderLevel) } : {}),
      ...(unit ? { unit } : {}),
      ...(purchasePrice !== undefined && purchasePrice !== '' ? { purchasePrice: Number(purchasePrice) } : {}),
      ...(safetyStockPolicy ? { safetyStockPolicy } : {}),
      ...(manualSafetyStock !== undefined && manualSafetyStock !== '' ? { manualSafetyStock: Number(manualSafetyStock) } : {}),
      ...(preferredSupplierId ? { preferredSupplierId } : {}),
      ...(leadTimeDays !== undefined && leadTimeDays !== '' ? { leadTimeDays: Number(leadTimeDays) } : {}),
      ...(status ? { status } : {})
    });
    await product.save();
    // fire & forget low-stock alert
    checkLowStock(product).catch(err => console.error('Low-stock email error:', err));

    res.json(product);
  } catch(err) {
    res.status(500).json({ error: err.message });
  }
});

// Get all products
router.get('/', auth, authorizePermission('product.view'), async (req, res) => {
  try {
    const products = await Product.find();
    res.json(products);
  } catch(err) {
    res.status(500).json({ error: err.message });
  }
});

// ➡️ Update product
router.put('/:id', auth, authorizePermission('product.update'), async (req, res) => {
  try {
    const {
      itemName, category, hsn, gst, qty, rate, minQty, batch, place,
      reservedQty, maxQty, reorderLevel, unit, purchasePrice,
      safetyStockPolicy, manualSafetyStock, preferredSupplierId, leadTimeDays, status
    } = req.body;

    const updateFields = { itemName, category, hsn, gst, qty, rate, minQty, batch, place };
    if (reservedQty !== undefined) updateFields.reservedQty = Math.max(0, Number(reservedQty) || 0);
    if (maxQty !== undefined) updateFields.maxQty = maxQty === '' || maxQty === null ? null : Number(maxQty);
    if (reorderLevel !== undefined) updateFields.reorderLevel = reorderLevel === '' || reorderLevel === null ? null : Number(reorderLevel);
    if (unit !== undefined) updateFields.unit = unit || 'units';
    if (purchasePrice !== undefined) updateFields.purchasePrice = purchasePrice === '' || purchasePrice === null ? null : Number(purchasePrice);
    if (safetyStockPolicy !== undefined) updateFields.safetyStockPolicy = safetyStockPolicy;
    if (manualSafetyStock !== undefined) updateFields.manualSafetyStock = manualSafetyStock === '' || manualSafetyStock === null ? null : Number(manualSafetyStock);
    if (preferredSupplierId !== undefined) updateFields.preferredSupplierId = preferredSupplierId || null;
    if (leadTimeDays !== undefined) updateFields.leadTimeDays = leadTimeDays === '' || leadTimeDays === null ? null : Number(leadTimeDays);
    if (status !== undefined) updateFields.status = status;

    const updated = await Product.findByIdAndUpdate(
      req.params.id,
      updateFields,
      { new: true, runValidators: true } // return updated doc
    );

    if (!updated) return res.status(404).json({ error: 'Product not found' });

    // fire & forget low-stock alert
    checkLowStock(updated).catch(err => console.error('Low-stock email error:', err));

    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ➡️ Delete product
router.delete('/:id', auth, authorizePermission('product.delete'), async (req, res) => {
  try {
    const deleted = await Product.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Product not found' });
    res.json({ message: 'Product deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/by-code/:code', auth, authorizePermission('product.view'), async (req, res) => {
  try {
    const product = await Product.findOne({ code: req.params.code });
    if (!product) return res.status(404).json({ error: "Product not found" });
    res.json(product);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
