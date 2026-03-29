const express = require("express");
const router = express.Router();
const Invoice = require("../models/invoice.model");
const Purchase = require("../models/purchase.model");

// 🔥 PROFIT DASHBOARD API
router.get("/profit", async (req, res) => {
  try {
    const invoices = await Invoice.find();
    const purchases = await Purchase.find();
    // ---------------------------
    // 1. TOTAL SALES
    // ---------------------------
     
let totalSales = 0;

    invoices.forEach(inv => {
  inv.products.forEach(p => {
    if (p.baseValue) {
      totalSales += Number(p.baseValue);
    } else {
      // If p.gst is 18, then (18 / 100) + 1 = 1.18
      const gstPercentage = Number(p.gst) || 0;
      const totalIncludingTax = Number(p.totalValue) || 0;
      
      const calculatedBase = totalIncludingTax / (1 + (gstPercentage / 100));
      totalSales += calculatedBase;
      console.log(calculatedBase, totalSales);
    }
  });
});

// Final cleanup to ensure 2 decimal places
totalSales = parseFloat(totalSales.toFixed(2));


    // ---------------------------
    // 2. TOTAL PURCHASE COST
    // ---------------------------
    let totalPurchase = 0;

    purchases.forEach(p => {
      totalPurchase += p.totalValue || 0;
    });

    // ---------------------------
    // 3. PROFIT
    // ---------------------------
    const profit = totalSales - totalPurchase;

    res.json({
      totalSales,
      totalPurchase,
      profit
    });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;