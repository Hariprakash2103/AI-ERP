const express = require("express");
const router = express.Router();
const DeliveryChallan = require("../models/deliveryChallan.model");
const auth = require("../middleware/auth.middleware");
const authorizePermission = require("../middleware/rbac.middleware");

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// CREATE
router.post("/", auth, authorizePermission('challan.create'), async (req, res) => {
  try {
    const { challanNo, date, items, footer } = req.body || {};
    const cleanChallanNo = typeof challanNo === "string" ? challanNo.trim() : "";
    const challan = new DeliveryChallan({
      ...(cleanChallanNo ? { challanNo: cleanChallanNo } : {}),
      date,
      items,
      footer
    });
    await challan.save();
    res.status(201).json(challan);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// LIST with search & pagination
router.get("/", auth, authorizePermission('challan.view'), async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize, 10) || 10));
    const search = String(req.query.search || "").trim();

    const query = search
      ? {
          $or: [
            { challanNo: { $regex: escapeRegex(search), $options: "i" } },
            { "customer.name": { $regex: escapeRegex(search), $options: "i" } }
          ]
        }
      : {};

    const total = await DeliveryChallan.countDocuments(query);
    const challans = await DeliveryChallan.find(query)
      .sort({ date: -1, createdAt: -1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize);

    res.json({ total, challans });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET single
router.get("/:id", auth, authorizePermission('challan.view'), async (req, res) => {
  try {
    const challan = await DeliveryChallan.findById(req.params.id);
    if (!challan) return res.status(404).json({ error: "Not found" });
    res.json(challan);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// UPDATE
router.put("/:id", auth, authorizePermission('challan.update'), async (req, res) => {
  try {
    const { challanNo, date, items, footer } = req.body || {};
    const updateFields = { date, items, footer };
    if (challanNo) updateFields.challanNo = challanNo;
    const challan = await DeliveryChallan.findByIdAndUpdate(req.params.id, updateFields, { new: true, runValidators: true });
    if (!challan) return res.status(404).json({ error: "Not found" });
    res.json(challan);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// DELETE
router.delete("/:id", auth, authorizePermission('challan.delete'), async (req, res) => {
  try {
    const challan = await DeliveryChallan.findByIdAndDelete(req.params.id);
    if (!challan) return res.status(404).json({ error: "Not found" });
    res.json({ message: "Deleted successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
