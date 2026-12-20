const express = require('express');
const router = express.Router();
const Supplier = require('../models/supplier.model');
const auth = require('../middleware/auth.middleware');
const authorizePermission = require('../middleware/rbac.middleware');

// Get all suppliers
router.get('/', auth, authorizePermission('supplier.view'), async (req, res) => {
  try {
    const suppliers = await Supplier.find();
    res.json(suppliers);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch suppliers' });
  }
});

// Add supplier
router.post('/', auth, authorizePermission('supplier.create'), async (req, res) => {
  try {
    const payload = { ...req.body };
    if (payload.leadTimeDays === '' || payload.leadTimeDays === undefined) {
      payload.leadTimeDays = null;
    } else if (payload.leadTimeDays !== null) {
      const lt = Number(payload.leadTimeDays);
      if (isNaN(lt) || lt < 0) return res.status(400).json({ error: 'leadTimeDays must be >= 0' });
      payload.leadTimeDays = lt;
    }
    const supplier = new Supplier(payload);
    await supplier.save();
    res.json(supplier);
  } catch (err) {
    res.status(400).json({ error: 'Failed to add supplier' });
  }
});

// Update supplier
router.put('/:id', auth, authorizePermission('supplier.update'), async (req, res) => {
  try {
    const payload = { ...req.body };
    if (payload.leadTimeDays === '') {
      payload.leadTimeDays = null;
    } else if (payload.leadTimeDays !== undefined && payload.leadTimeDays !== null) {
      const lt = Number(payload.leadTimeDays);
      if (isNaN(lt) || lt < 0) return res.status(400).json({ error: 'leadTimeDays must be >= 0' });
      payload.leadTimeDays = lt;
    }
    const supplier = await Supplier.findByIdAndUpdate(req.params.id, payload, { new: true, runValidators: true });
    res.json(supplier);
  } catch (err) {
    res.status(400).json({ error: 'Failed to update supplier' });
  }
});

// Delete supplier
router.delete('/:id', auth, authorizePermission('supplier.delete'), async (req, res) => {
  try {
    await Supplier.findByIdAndDelete(req.params.id);
    res.json({ message: 'Supplier deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete supplier' });
  }
});

module.exports = router;
