const express = require('express');
const router = express.Router();
const Permission = require('../models/permission.model');
const auth = require('../middleware/auth.middleware');
const authorizePermission = require('../middleware/rbac.middleware');

// GET ALL REGISTRY PERMISSIONS
router.get('/', auth, authorizePermission('permission.view'), async (req, res) => {
  try {
    const permissions = await Permission.find({ status: 'ACTIVE' });
    res.json(permissions);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
