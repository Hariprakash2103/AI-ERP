const express = require('express');
const router = express.Router();
const Workflow = require('../models/workflow.model');
const Invoice = require('../models/invoice.model');
const Product = require('../models/product.model');
const auth = require('../middleware/auth.middleware');
const authorizePermission = require('../middleware/rbac.middleware');
const { hasPermission } = require('../utils/permissionResolver');
const auditService = require('../services/audit.service');

// 1. GET ALL APPROVAL WORKFLOWS
router.get('/', auth, async (req, res) => {
  try {
    const list = await Workflow.find()
      .populate('requestedBy', 'username name')
      .populate('approvedBy', 'username name')
      .populate('rejectedBy', 'username name')
      .sort({ createdAt: -1 });
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. CREATE AN APPROVAL REQUEST
router.post('/', auth, async (req, res) => {
  try {
    const { type, details, reason } = req.body;
    
    // Check permission to request
    let requiredPerm = '';
    if (type === 'INVOICE_CANCELLATION') requiredPerm = 'invoice.cancel';
    else if (type === 'STOCK_ADJUSTMENT') requiredPerm = 'inventory.adjust';
    else requiredPerm = 'role.update';

    const canRequest = await hasPermission(req.user, requiredPerm);
    if (!canRequest) {
      return res.status(403).json({ error: `Forbidden: Missing permission [${requiredPerm}] to request approvals` });
    }

    const workflow = new Workflow({
      type,
      details,
      reason,
      requestedBy: req.user._id,
      history: [{ status: 'PENDING', user: req.user._id, comment: 'Request submitted' }]
    });

    await workflow.save();

    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'APPROVAL_REQUESTED',
      module: 'WORKFLOW',
      resourceType: 'Workflow',
      resourceId: workflow._id,
      description: `Submitted a request for ${type.replace('_', ' ')}: ${reason}`,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
      userAgent: req.headers['user-agent']
    });

    res.status(201).json(workflow);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. APPROVE WORKFLOW REQUEST
router.post('/:id/approve', auth, async (req, res) => {
  try {
    const { comment } = req.body;
    const workflow = await Workflow.findById(req.params.id);
    if (!workflow) return res.status(404).json({ error: 'Request not found' });
    if (workflow.status !== 'PENDING') {
      return res.status(400).json({ error: 'Only pending requests can be approved' });
    }

    // Prevent self-approval (business rule)
    if (String(workflow.requestedBy) === String(req.user._id)) {
      return res.status(403).json({ error: 'Self-approval is forbidden. Another manager/admin must approve this request.' });
    }

    // Resolve approval permissions
    let requiredApprovePerm = '';
    if (workflow.type === 'INVOICE_CANCELLATION') requiredApprovePerm = 'invoice.cancel';
    else if (workflow.type === 'STOCK_ADJUSTMENT') requiredApprovePerm = 'inventory.update'; // inventory managers can approve adjustments
    else requiredApprovePerm = 'role.assign';

    const canApprove = await hasPermission(req.user, requiredApprovePerm);
    if (!canApprove) {
      return res.status(403).json({ error: `Forbidden: Missing permission [${requiredApprovePerm}] to approve this request` });
    }

    // Process the underlying business operation based on request type
    if (workflow.type === 'INVOICE_CANCELLATION') {
      const invoice = await Invoice.findById(workflow.details.invoiceId);
      if (invoice) {
        // Revert quantities
        for (let p of invoice.products) {
          const prod = await Product.findById(p.productId);
          if (prod) {
            prod.qty += p.qty;
            await prod.save();
          }
        }
        invoice.status = 'Cancelled';
        await invoice.save();
        
        await auditService.log({
          actorUserId: req.user._id,
          actorName: req.user.username,
          action: 'INVOICE_CANCELLED',
          module: 'INVOICES',
          resourceType: 'Invoice',
          resourceId: invoice._id,
          resourceName: invoice.invoiceNo,
          description: `Invoice ${invoice.invoiceNo} cancelled via approved workflow. Approved by: ${req.user.username}`,
          ipAddress: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
          userAgent: req.headers['user-agent']
        });
      }
    } else if (workflow.type === 'STOCK_ADJUSTMENT') {
      const product = await Product.findById(workflow.details.productId);
      if (product) {
        const oldQty = product.qty;
        product.qty = workflow.details.newQty;
        await product.save();

        await auditService.log({
          actorUserId: req.user._id,
          actorName: req.user.username,
          action: 'STOCK_ADJUSTED',
          module: 'INVENTORY',
          resourceType: 'Product',
          resourceId: product._id,
          resourceName: product.itemName,
          description: `Stock for ${product.itemName} manually adjusted from ${oldQty} to ${product.qty} via approved workflow. Approved by: ${req.user.username}`,
          oldValues: { qty: oldQty },
          newValues: { qty: product.qty },
          changedFields: ['qty'],
          ipAddress: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
          userAgent: req.headers['user-agent']
        });
      }
    }

    workflow.status = 'APPROVED';
    workflow.approvedBy = req.user._id;
    workflow.history.push({ status: 'APPROVED', user: req.user._id, comment: comment || 'Request approved' });
    await workflow.save();

    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'APPROVAL_APPROVED',
      module: 'WORKFLOW',
      resourceType: 'Workflow',
      resourceId: workflow._id,
      description: `Approved request ${workflow._id} for ${workflow.type.replace('_', ' ')}`,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
      userAgent: req.headers['user-agent']
    });

    res.json(workflow);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. REJECT WORKFLOW REQUEST
router.post('/:id/reject', auth, async (req, res) => {
  try {
    const { comment } = req.body;
    const workflow = await Workflow.findById(req.params.id);
    if (!workflow) return res.status(404).json({ error: 'Request not found' });
    if (workflow.status !== 'PENDING') {
      return res.status(400).json({ error: 'Only pending requests can be rejected' });
    }

    // Resolve rejection permissions
    let requiredApprovePerm = '';
    if (workflow.type === 'INVOICE_CANCELLATION') requiredApprovePerm = 'invoice.cancel';
    else if (workflow.type === 'STOCK_ADJUSTMENT') requiredApprovePerm = 'inventory.update';
    else requiredApprovePerm = 'role.assign';

    const canReject = await hasPermission(req.user, requiredApprovePerm);
    if (!canReject) {
      return res.status(403).json({ error: `Forbidden: Missing permission [${requiredApprovePerm}] to reject this request` });
    }

    workflow.status = 'REJECTED';
    workflow.rejectedBy = req.user._id;
    workflow.history.push({ status: 'REJECTED', user: req.user._id, comment: comment || 'Request rejected' });
    await workflow.save();

    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'APPROVAL_REJECTED',
      module: 'WORKFLOW',
      resourceType: 'Workflow',
      resourceId: workflow._id,
      description: `Rejected request ${workflow._id} for ${workflow.type.replace('_', ' ')}. Reason: ${comment || 'None provided'}`,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
      userAgent: req.headers['user-agent']
    });

    res.json(workflow);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. CANCEL WORKFLOW REQUEST
router.post('/:id/cancel', auth, async (req, res) => {
  try {
    const workflow = await Workflow.findById(req.params.id);
    if (!workflow) return res.status(404).json({ error: 'Request not found' });
    if (workflow.status !== 'PENDING') {
      return res.status(400).json({ error: 'Only pending requests can be cancelled' });
    }

    // Check if requester matches requestedBy
    if (String(workflow.requestedBy) !== String(req.user._id)) {
      return res.status(403).json({ error: 'Forbidden: Only the original requester can cancel this request' });
    }

    workflow.status = 'CANCELLED';
    workflow.history.push({ status: 'CANCELLED', user: req.user._id, comment: 'Request cancelled by submitter' });
    await workflow.save();

    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'APPROVAL_CANCELLED',
      module: 'WORKFLOW',
      resourceType: 'Workflow',
      resourceId: workflow._id,
      description: `Cancelled request ${workflow._id} by submitter.`,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
      userAgent: req.headers['user-agent']
    });

    res.json(workflow);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
