const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Purchase = require('../models/purchase.model');
const Supplier = require('../models/supplier.model');
const auth = require('../middleware/auth.middleware');
const authorizePermission = require('../middleware/rbac.middleware');
const PDFDocument = require('pdfkit');
const archiver = require('archiver');
const statementController = require('../controllers/statement.controller');

const path = require('path');
const fs = require('fs');

const {
  getBusinessSettings,
  getDefaultSettings,
  loadLogoBuffer,
} = require('../services/businessSettings.service');

/* ─────────────────────────────────────────────────────────
   HELPERS
───────────────────────────────────────────────────────── */

/** Build a $match stage from common query params */
function buildDateMatch(from, to) {
  const match = {};
  if (from || to) {
    match.invoiceDate = {};
    if (from) match.invoiceDate.$gte = new Date(from);
    if (to)   match.invoiceDate.$lte = new Date(new Date(to).setHours(23, 59, 59, 999));
  }
  return match;
}

/** Determine ledger status from purchase amounts */
function getStatus(totalValue, paidAmount) {
  if (!paidAmount || paidAmount <= 0) return 'Pending';
  if (paidAmount >= totalValue)        return 'Paid';
  return 'Partial';
}

/** Format a number as Indian currency string */
function fmt(n) { return Number(n || 0).toFixed(2); }

/* ─────────────────────────────────────────────────────────
   AGGREGATION PIPELINE — supplier summary list
───────────────────────────────────────────────────────── */
async function getSupplierSummaries({ from, to, status, search, page = 1, limit = 10 }) {
  const dateMatch = buildDateMatch(from, to);

  const pipeline = [
    ...(search ? [{ $match: { name: { $regex: search, $options: 'i' } } }] : []),
    {
      $lookup: {
        from: 'purchases',
        let: { supId: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: { $eq: ['$supplierId', '$$supId'] },
              ...(dateMatch.invoiceDate ? { invoiceDate: dateMatch.invoiceDate } : {})
            }
          }
        ],
        as: 'purchases'
      }
    },
    {
      $project: {
        _id: 1,
        supplierName: { $ifNull: ['$name', 'Unknown Supplier'] },
        contact: { $ifNull: ['$contact', '—'] },
        address: { $ifNull: ['$address', '—'] },
        gstNo: { $ifNull: ['$gstNo', '—'] },
        totalPurchase: { $sum: '$purchases.totalValue' },
        totalPaid: {
          $sum: {
            $map: {
              input: '$purchases',
              as: 'p',
              in: {
                $cond: [
                  { $eq: ['$$p.paymentStatus', 'Paid'] },
                  {
                    $cond: [
                      { $gt: [{ $ifNull: ['$$p.paidAmount', 0] }, 0] },
                      '$$p.paidAmount',
                      { $ifNull: ['$$p.totalValue', 0] }
                    ]
                  },
                  { $ifNull: ['$$p.paidAmount', 0] }
                ]
              }
            }
          }
        },
        lastTransactionDate: { $max: '$purchases.invoiceDate' },
        invoiceCount: { $size: '$purchases' }
      }
    },
    {
      $addFields: {
        outstandingBalance: {
          $max: [0, { $subtract: ['$totalPurchase', '$totalPaid'] }]
        },
        status: {
          $cond: [
            { $lte: [{ $subtract: ['$totalPurchase', '$totalPaid'] }, 0] },
            'Paid',
            {
              $cond: [
                { $gt: ['$totalPaid', 0] },
                'Partial',
                'Pending'
              ]
            }
          ]
        }
      }
    }
  ];

  // Filter by status
  if (status && ['Paid', 'Partial', 'Pending'].includes(status)) {
    pipeline.push({ $match: { status } });
  }

  // Count total docs for pagination
  const countPipeline = [...pipeline, { $count: 'total' }];
  const [countResult] = await Supplier.aggregate(countPipeline);
  const total = countResult ? countResult.total : 0;

  // Sort + paginate
  pipeline.push({ $sort: { lastTransactionDate: -1, supplierName: 1 } });
  pipeline.push({ $skip: (Number(page) - 1) * Number(limit) });
  pipeline.push({ $limit: Number(limit) });

  const suppliers = await Supplier.aggregate(pipeline);

  return { suppliers, total, page: Number(page), limit: Number(limit) };
}

/* ─────────────────────────────────────────────────────────
   AGGREGATION — single supplier ledger entries
───────────────────────────────────────────────────────── */
async function getSupplierLedger({ supplierId, from, to, page = 1, limit = 15, search }) {
  if (!supplierId || !mongoose.Types.ObjectId.isValid(supplierId)) {
    return {
      rows: [],
      allRows: [],
      total: 0,
      page: Number(page),
      limit: Number(limit),
      openingBalance: 0,
      totalPurchase: 0,
      totalPaid: 0,
      closingBalance: 0,
      outstandingAmount: 0
    };
  }

  const dateMatch = buildDateMatch(from, to);
  dateMatch.supplierId = new mongoose.Types.ObjectId(supplierId);

  // Opening balance = sum of purchases BEFORE from date
  let openingBalance = 0;
  if (from) {
    const obPurchases = await Purchase.find({
      supplierId: new mongoose.Types.ObjectId(supplierId),
      invoiceDate: { $lt: new Date(from) }
    });
    for (const ob of obPurchases) {
      const pAmt = Number(ob.totalValue || 0);
      let pdAmt = Number(ob.paidAmount || 0);
      if (ob.paymentStatus === 'Paid' && (pdAmt === 0 || !ob.paidAmount)) {
        pdAmt = pAmt;
      }
      openingBalance += (pAmt - pdAmt);
    }
  }

  // All matching purchases
  const allPurchases = await Purchase.find(dateMatch)
    .populate('supplierId', 'name contact address gstNo')
    .populate('products.productId', 'itemName rate')
    .sort({ invoiceDate: 1, createdAt: 1 });

  // Calculate running balance
  let runningBalance = openingBalance;
  const ledgerRows = allPurchases.map((p, idx) => {
    const purchaseAmt = Number(p.totalValue || 0);
    let paidAmt = Number(p.paidAmount || 0);
    if (p.paymentStatus === 'Paid' && (paidAmt === 0 || !p.paidAmount)) {
      paidAmt = purchaseAmt;
    }
    const discountAmt = Number(p.discount || 0);
    const gstAmt      = Number(p.gstAmount || 0);
    const balance     = Math.max(0, purchaseAmt - paidAmt);
    runningBalance   += (purchaseAmt - paidAmt);

    const invNum = p.invoiceNumber || `PO-${p._id.toString().slice(-6).toUpperCase()}`;
    const itemsSummary = (p.products || []).map(pr => {
      const name = pr.productId?.itemName || pr.itemName || 'Item';
      return pr.qty ? `${name} (x${pr.qty})` : name;
    }).join(', ');

    return {
      _id:           p._id,
      itemsSummary:  itemsSummary || '—',
      date:          p.invoiceDate,
      invoiceNumber: invNum,
      purchaseNumber: p._id.toString().slice(-6).toUpperCase(),
      productCount:  p.products ? p.products.length : 0,
      totalQty:      (p.products || []).reduce((s, pr) => s + (pr.qty || 0), 0),
      purchaseAmount: purchaseAmt,
      paidAmount:    paidAmt,
      discount:      discountAmt,
      gstAmount:     gstAmt,
      balanceAmount: balance,
      runningBalance,
      paymentMethod: p.paymentMethod || 'Cash',
      paymentStatus: p.paymentStatus || getStatus(purchaseAmt, paidAmt),
      notes:         p.notes || ''
    };
  });

  // Summary totals
  const totalPurchase = ledgerRows.reduce((s, r) => s + r.purchaseAmount, 0);
  const totalPaid     = ledgerRows.reduce((s, r) => s + r.paidAmount,     0);
  const closingBalance = openingBalance + totalPurchase - totalPaid;

  // Search filter
  let rowsToPaginate = ledgerRows;
  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    rowsToPaginate = ledgerRows.filter(r =>
      (r.invoiceNumber && r.invoiceNumber.toLowerCase().includes(q)) ||
      (r.purchaseNumber && r.purchaseNumber.toLowerCase().includes(q)) ||
      (r.paymentMethod && r.paymentMethod.toLowerCase().includes(q)) ||
      (r.notes && r.notes.toLowerCase().includes(q)) ||
      (r.paymentStatus && r.paymentStatus.toLowerCase().includes(q))
    );
  }

  // Pagination
  const total = rowsToPaginate.length;
  const start = (Number(page) - 1) * Number(limit);
  const paginated = rowsToPaginate.slice(start, start + Number(limit));

  return {
    rows:            paginated,
    allRows:         ledgerRows,
    total,
    page:            Number(page),
    limit:           Number(limit),
    openingBalance,
    totalPurchase,
    totalPaid,
    closingBalance,
    outstandingAmount: Math.max(0, closingBalance)
  };
}

/* ─────────────────────────────────────────────────────────
   HIGH-FIDELITY LANDSCAPE PDF GENERATOR (A4 Landscape)
───────────────────────────────────────────────────────── */
function generateLedgerPDF(doc, supplier, ledger, period, businessSettings, logoBuffer) {
  const biz = { ...getDefaultSettings(), ...(businessSettings || {}) };
  const COMPANY_NAME = biz.businessName;
  const COMPANY_SUBTITLE = biz.businessSubtitle || '';
  const COMPANY_ADDRESS = biz.address;
  const COMPANY_GST = biz.gstin || '';
  const COMPANY_PHONE = biz.phone || '';
  const COMPANY_EMAIL = biz.email || '';

  const INDIGO  = '#4338CA';
  const DARK    = '#0F172A';
  const GRAY    = '#64748B';
  const LIGHT   = '#F8FAFC';
  const GREEN   = '#15803D';
  const AMBER   = '#B45309';
  const RED     = '#B91C1C';
  const WHITE   = '#FFFFFF';
  const BORDER  = '#E2E8F0';

  let y = 0;

  const cols = [
    { label: 'Date',          x: 30,  w: 60,  align: 'left'   },
    { label: 'Invoice #',     x: 90,  w: 74,  align: 'left'   },
    { label: 'PO Ref',        x: 164, w: 56,  align: 'left'   },
    { label: 'Purchased Items',x: 220, w: 134, align: 'left'   },
    { label: 'Qty',           x: 354, w: 34,  align: 'right'  },
    { label: 'Gross (Rs.)',   x: 388, w: 64,  align: 'right'  },
    { label: 'Disc (Rs.)',    x: 452, w: 46,  align: 'right'  },
    { label: 'Paid (Rs.)',    x: 498, w: 64,  align: 'right'  },
    { label: 'Balance (Rs.)', x: 562, w: 64,  align: 'right'  },
    { label: 'Run. Bal',      x: 626, w: 66,  align: 'right'  },
    { label: 'Method',        x: 692, w: 52,  align: 'center' },
    { label: 'Status',        x: 744, w: 68,  align: 'center' }
  ];

  const addHeader = (isFirstPage = false) => {
    y = 24;

    // Company Logo
    let hasLogo = false;
    if (logoBuffer) {
      try {
        doc.image(logoBuffer, 30, y, { width: 50 });
        hasLogo = true;
      } catch (e) {
        console.error('Logo render error:', e);
      }
    }

    // Company Header Text
    const compX = hasLogo ? 88 : 30;
    doc.font('Helvetica-Bold').fontSize(14).fillColor(DARK).text(COMPANY_NAME, compX, y);
    if (COMPANY_SUBTITLE) {
      doc.font('Helvetica-Oblique').fontSize(7.5).fillColor(GRAY).text(COMPANY_SUBTITLE, compX, y + 15);
    }
    doc.font('Helvetica').fontSize(7.5).fillColor('#334155').text(COMPANY_ADDRESS, compX, y + 25);
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor(DARK).text(
      `GSTIN: ${COMPANY_GST}   |   Phone: ${COMPANY_PHONE}   |   Email: ${COMPANY_EMAIL}`,
      compX, y + 35
    );

    // Right Title & Period Badge
    doc.rect(530, y, 282, 45).fillColor('#EEF2FF').strokeColor(INDIGO).lineWidth(1).fillAndStroke();
    doc.font('Helvetica-Bold').fontSize(11).fillColor(INDIGO).text('SUPPLIER ACCOUNT STATEMENT', 535, y + 6, { width: 272, align: 'center' });
    doc.font('Helvetica').fontSize(8).fillColor(DARK).text(`Period: ${period}`, 535, y + 21, { width: 272, align: 'center' });
    doc.font('Helvetica').fontSize(7).fillColor(GRAY).text(`Generated: ${new Date().toLocaleString('en-IN')}`, 535, y + 33, { width: 272, align: 'center' });

    y += 50;

    // Divider Line
    doc.moveTo(30, y).lineTo(812, y).strokeColor(INDIGO).lineWidth(1.5).stroke();
    y += 8;

    if (isFirstPage) {
      // Supplier Details Card
      doc.rect(30, y, 290, 48).fillColor(LIGHT).strokeColor(BORDER).lineWidth(0.8).fillAndStroke();
      doc.font('Helvetica-Bold').fontSize(8).fillColor(GRAY).text('SUPPLIER DETAILS', 36, y + 4);
      doc.font('Helvetica-Bold').fontSize(10).fillColor(DARK).text(supplier.name || 'Unknown', 36, y + 14, { width: 278, ellipsis: true });
      doc.font('Helvetica').fontSize(7.5).fillColor(DARK).text(
        `Contact: ${supplier.contact || '—'}   |   GSTIN: ${supplier.gstNo || '—'}`,
        36, y + 26, { width: 278, ellipsis: true }
      );
      doc.font('Helvetica').fontSize(7).fillColor(GRAY).text(
        `Address: ${supplier.address || '—'}`,
        36, y + 36, { width: 278, ellipsis: true }
      );

      // 4 Metric Summary Cards
      const metrics = [
        { label: 'Opening Balance',  value: `Rs. ${fmt(ledger.openingBalance)}`, color: DARK, bg: LIGHT },
        { label: 'Total Purchases',  value: `Rs. ${fmt(ledger.totalPurchase)}`,  color: INDIGO, bg: '#EEF2FF' },
        { label: 'Total Amount Paid',value: `Rs. ${fmt(ledger.totalPaid)}`,      color: GREEN, bg: '#ECFDF5' },
        { label: 'Outstanding Due',  value: `Rs. ${fmt(ledger.outstandingAmount)}`, color: ledger.outstandingAmount > 0 ? RED : GREEN, bg: ledger.outstandingAmount > 0 ? '#FEF2F2' : '#ECFDF5' }
      ];

      let mx = 328;
      const cardW = 117;
      metrics.forEach(m => {
        doc.rect(mx, y, cardW, 48).fillColor(m.bg).strokeColor(BORDER).lineWidth(0.8).fillAndStroke();
        doc.font('Helvetica-Bold').fontSize(7).fillColor(GRAY).text(m.label.toUpperCase(), mx + 6, y + 6, { width: cardW - 12 });
        doc.font('Helvetica-Bold').fontSize(10.5).fillColor(m.color).text(m.value, mx + 6, y + 20, { width: cardW - 12 });
        mx += cardW + 4;
      });

      y += 56;
    }

    // Table Header
    doc.rect(30, y, 782, 17).fillColor(INDIGO).fill();
    cols.forEach(c => {
      doc.font('Helvetica-Bold').fontSize(7).fillColor(WHITE).text(c.label, c.x + 2, y + 4.5, {
        width: c.w - 4,
        align: c.align
      });
    });
    y += 17;
  };

  addHeader(true);

  // Table Rows
  const rows = ledger.allRows || [];
  if (rows.length === 0) {
    doc.rect(30, y, 782, 22).fillColor(WHITE).fill();
    doc.moveTo(30, y + 22).lineTo(812, y + 22).strokeColor(BORDER).lineWidth(0.5).stroke();
    doc.font('Helvetica-Oblique').fontSize(8).fillColor(GRAY)
       .text('No transactions found for the selected period.', 30, y + 7, { width: 782, align: 'center' });
    y += 22;
  } else {
    rows.forEach((row, idx) => {
      // Break page if next row would collide with footer
      if (y > 480) {
        doc.addPage();
        addHeader(false);
      }

      const isEven = idx % 2 === 0;
      doc.rect(30, y, 782, 15).fillColor(isEven ? WHITE : LIGHT).fill();
      doc.moveTo(30, y + 15).lineTo(812, y + 15).strokeColor(BORDER).lineWidth(0.5).stroke();

      const dateStr = row.date ? new Date(row.date).toLocaleDateString('en-IN') : '—';
      const statusColor = row.paymentStatus === 'Paid' ? GREEN : row.paymentStatus === 'Partial' ? AMBER : RED;

      const values = [
        { text: dateStr,                                 color: DARK },
        { text: row.invoiceNumber || '—',               color: DARK, bold: true },
        { text: row.purchaseNumber || '—',              color: GRAY },
        { text: row.itemsSummary || (row.productCount ? `${row.productCount} items` : '—'), color: DARK },
        { text: String(row.totalQty || 0),               color: DARK },
        { text: fmt(row.purchaseAmount),                color: DARK },
        { text: fmt(row.discount),                      color: row.discount > 0 ? '#7C3AED' : GRAY },
        { text: fmt(row.paidAmount),                    color: row.paidAmount > 0 ? GREEN : GRAY },
        { text: fmt(row.balanceAmount),                 color: row.balanceAmount > 0 ? RED : GRAY },
        { text: fmt(row.runningBalance),                color: DARK, bold: true },
        { text: row.paymentMethod || 'Cash',            color: GRAY },
        { text: row.paymentStatus || 'Pending',         color: statusColor, bold: true }
      ];

      cols.forEach((c, i) => {
        const v = values[i];
        doc.font(v.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(6.8).fillColor(v.color).text(v.text, c.x + 2, y + 4, {
          width: c.w - 4,
          align: c.align,
          ellipsis: true
        });
      });

      y += 15;
    });
  }

  // Ensure totals + signatures fit on this page, or move cleanly together
  if (y > 470) {
    doc.addPage();
    addHeader(false);
  }

  y += 4;
  doc.rect(30, y, 782, 18).fillColor('#F1F5F9').strokeColor(BORDER).lineWidth(0.8).fillAndStroke();
  doc.font('Helvetica-Bold').fontSize(7.5).fillColor(DARK).text(`TOTALS (${rows.length} purchases)`, 34, y + 5);
  doc.text(fmt(ledger.totalPurchase), cols[5].x + 2, y + 5, { width: cols[5].w - 4, align: 'right' });
  doc.text(fmt(ledger.totalPaid),     cols[7].x + 2, y + 5, { width: cols[7].w - 4, align: 'right' });
  doc.text(fmt(ledger.outstandingAmount), cols[8].x + 2, y + 5, { width: cols[8].w - 4, align: 'right' });
  doc.text(fmt(ledger.closingBalance),cols[9].x + 2, y + 5, { width: cols[9].w - 4, align: 'right' });

  y += 24;

  // Signatures Block
  doc.font('Helvetica-Bold').fontSize(8).fillColor(DARK);
  doc.text('FOR ' + COMPANY_NAME, 30, y);
  doc.text('SUPPLIER ACKNOWLEDGEMENT', 630, y);

  y += 28;
  doc.moveTo(30, y).lineTo(180, y).strokeColor(GRAY).lineWidth(0.8).stroke();
  doc.moveTo(630, y).lineTo(780, y).strokeColor(GRAY).lineWidth(0.8).stroke();

  y += 4;
  doc.font('Helvetica').fontSize(7).fillColor(GRAY);
  doc.text('Authorised Signatory', 30, y);
  doc.text('Signature & Seal', 630, y);

  // Bottom Running Footers without causing auto-page wrap
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const oldMarginBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(6.8).fillColor(GRAY).text(
      `Computer generated statement  |  Page ${i + 1} of ${range.count}  |  ${COMPANY_NAME} · ${COMPANY_ADDRESS}`,
      30, 574, { align: 'center', width: 782, lineBreak: false }
    );
    doc.page.margins.bottom = oldMarginBottom;
  }
}

/* ─────────────────────────────────────────────────────────
   OPTIMIZED STATEMENT ENDPOINTS
───────────────────────────────────────────────────────── */
router.get('/supplier-wise', auth, authorizePermission('purchase.view'), statementController.getSupplierWiseStatement);
router.get('/all-suppliers', auth, authorizePermission('purchase.view'), statementController.getAllSuppliersStatement);
router.get('/export', auth, authorizePermission('purchase.view'), statementController.exportStatement);

/* ─────────────────────────────────────────────────────────
   ROUTE 1 — GET /api/statements/suppliers
   Returns paginated supplier list with aggregated totals
───────────────────────────────────────────────────────── */
router.get('/suppliers', auth, authorizePermission('purchase.view'), async (req, res) => {
  try {
    const { from, to, status, search, page = 1, limit = 10 } = req.query;
    const result = await getSupplierSummaries({ from, to, status, search, page, limit });
    res.json(result);
  } catch (err) {
    console.error('[Statement] /suppliers error:', err);
    res.status(500).json({ error: err.message });
  }
});

/* ─────────────────────────────────────────────────────────
   ROUTE 2 — GET /api/statements/supplier/:supplierId
   Returns paginated ledger for one supplier
───────────────────────────────────────────────────────── */
router.get('/supplier/:supplierId', auth, authorizePermission('purchase.view'), async (req, res) => {
  try {
    const { supplierId } = req.params;
    if (!supplierId || !mongoose.Types.ObjectId.isValid(supplierId)) {
      return res.status(400).json({ error: 'Valid Supplier ID is required' });
    }
    const { from, to, page = 1, limit = 15, search } = req.query;
    const supplier = await Supplier.findById(supplierId);
    if (!supplier) return res.status(404).json({ error: 'Supplier not found' });

    const ledger = await getSupplierLedger({ supplierId, from, to, page, limit, search });
    res.json({ supplier, ledger });
  } catch (err) {
    console.error('[Statement] /supplier/:id error:', err);
    res.status(500).json({ error: err.message });
  }
});

/* ─────────────────────────────────────────────────────────
   ROUTE 3 — GET /api/statements/supplier/:supplierId/pdf
───────────────────────────────────────────────────────── */
router.get('/supplier/:supplierId/pdf', auth, authorizePermission('purchase.view'), async (req, res) => {
  try {
    const { supplierId } = req.params;
    if (!supplierId || !mongoose.Types.ObjectId.isValid(supplierId)) {
      return res.status(400).json({ error: 'Valid Supplier ID is required' });
    }
    const { from, to } = req.query;
    const supplier = await Supplier.findById(supplierId);
    if (!supplier) return res.status(404).json({ error: 'Supplier not found' });

    const ledger = await getSupplierLedger({ supplierId, from, to, page: 1, limit: 99999 });

    const period = from && to ? `${new Date(from).toLocaleDateString('en-IN')} to ${new Date(to).toLocaleDateString('en-IN')}` : 'All Time';

    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', bufferPages: true, margin: 30 });
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => {
      const pdf = Buffer.concat(chunks);
      const filename = `${supplier.name.replace(/\s+/g, '_')}_Statement.pdf`;
      res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${filename}"` });
      res.send(pdf);
    });

    const biz = await getBusinessSettings();
    const logoBuffer = await loadLogoBuffer(biz);
    generateLedgerPDF(doc, supplier, ledger, period, biz, logoBuffer);
    doc.end();
  } catch (err) {
    console.error('[Statement] /supplier/:id/pdf error:', err);
    res.status(500).json({ error: err.message });
  }
});

/* ─────────────────────────────────────────────────────────
   ROUTE 4 — GET /api/statements/supplier/:supplierId/csv
───────────────────────────────────────────────────────── */
router.get('/supplier/:supplierId/csv', auth, authorizePermission('purchase.view'), async (req, res) => {
  try {
    const { supplierId } = req.params;
    if (!supplierId || !mongoose.Types.ObjectId.isValid(supplierId)) {
      return res.status(400).json({ error: 'Valid Supplier ID is required' });
    }
    const { from, to } = req.query;
    const supplier = await Supplier.findById(supplierId);
    if (!supplier) return res.status(404).json({ error: 'Supplier not found' });

    const ledger = await getSupplierLedger({ supplierId: req.params.supplierId, from, to, page: 1, limit: 99999 });

    const esc = v => {
      const s = String(v ?? '');
      return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const biz = await getBusinessSettings();
    const rows = [
      [`${biz.businessName} - Supplier Account Statement`],
      [`Supplier: ${supplier.name}`, `Contact: ${supplier.contact || ''}`, `GST: ${supplier.gstNo || ''}`],
      [`Period: ${from || 'Beginning'} to ${to || 'Now'}`, `Generated: ${new Date().toLocaleString()}`],
      [],
      ['Supplier Name', 'Date', 'Invoice / Bill Number', 'Purchase PO Ref', 'Purchased Items', 'Total Qty', 'Purchase Gross (INR)', 'Discount (INR)', 'Paid Amount (INR)', 'GST Amount (INR)', 'Balance Due (INR)', 'Running Balance (INR)', 'Payment Method', 'Status', 'Notes / Remarks'],
      ...ledger.allRows.map(r => [
        supplier.name,
        new Date(r.date).toLocaleDateString('en-IN'),
        r.invoiceNumber,
        r.purchaseNumber,
        r.itemsSummary || (r.productCount + ' items'), r.totalQty, fmt(r.purchaseAmount), fmt(r.discount), fmt(r.paidAmount),
        fmt(r.gstAmount),
        fmt(r.balanceAmount),
        fmt(r.runningBalance),
        r.paymentMethod,
        r.paymentStatus,
        r.notes || ''
      ]),
      [],
      ['Summary'],
      ['Opening Balance', fmt(ledger.openingBalance)],
      ['Total Purchase', fmt(ledger.totalPurchase)],
      ['Total Paid', fmt(ledger.totalPaid)],
      ['Closing Balance', fmt(ledger.closingBalance)],
      ['Outstanding', fmt(ledger.outstandingAmount)]
    ];

    const csv = '\uFEFF' + rows.map(r => r.map(esc).join(',')).join('\r\n');
    const filename = `${supplier.name.replace(/\s+/g, '_')}_Statement.csv`;
    res.set({ 'Content-Type': 'text/csv;charset=utf-8', 'Content-Disposition': `attachment; filename="${filename}"` });
    res.send(csv);
  } catch (err) {
    console.error('[Statement] /supplier/:id/csv error:', err);
    res.status(500).json({ error: err.message });
  }
});

/* ─────────────────────────────────────────────────────────
   ROUTE 5 — GET /api/statements/all/pdf
───────────────────────────────────────────────────────── */
router.get('/all/pdf', auth, authorizePermission('purchase.view'), async (req, res) => {
  try {
    const { from, to } = req.query;
    const suppliers = await Supplier.find().sort({ name: 1 });
    const period = from && to ? `${new Date(from).toLocaleDateString('en-IN')} to ${new Date(to).toLocaleDateString('en-IN')}` : 'All Time';

    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', bufferPages: true, margin: 30 });
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => {
      const pdf = Buffer.concat(chunks);
      res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="All_Suppliers_Statement.pdf"' });
      res.send(pdf);
    });

    const biz = await getBusinessSettings();
    const logoBuffer = await loadLogoBuffer(biz);
    let renderedCount = 0;
    for (let i = 0; i < suppliers.length; i++) {
      const s = suppliers[i];
      const ledger = await getSupplierLedger({ supplierId: s._id.toString(), from, to, page: 1, limit: 99999 });
      if (!ledger.allRows || ledger.allRows.length === 0) continue;
      if (renderedCount > 0) doc.addPage();
      generateLedgerPDF(doc, s, ledger, period, biz, logoBuffer);
      renderedCount++;
    }

    if (renderedCount === 0) {
      const defaultSupplier = suppliers[0] || { name: 'All Suppliers', contact: '—', address: '—', gstNo: '—' };
      const emptyLedger = { openingBalance: 0, totalPurchase: 0, totalPaid: 0, closingBalance: 0, outstandingAmount: 0, allRows: [] };
      generateLedgerPDF(doc, defaultSupplier, emptyLedger, period, biz, logoBuffer);
    }

    doc.end();
  } catch (err) {
    console.error('[Statement] /all/pdf error:', err);
    res.status(500).json({ error: err.message });
  }
});

/* ─────────────────────────────────────────────────────────
   ROUTE 6 — GET /api/statements/all/csv
───────────────────────────────────────────────────────── */
router.get('/all/csv', auth, authorizePermission('purchase.view'), async (req, res) => {
  try {
    const { from, to } = req.query;
    const suppliers = await Supplier.find().sort({ name: 1 });

    const esc = v => {
      const s = String(v ?? '');
      return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const header = ['Supplier Name', 'Date', 'Invoice / Bill Number', 'Purchase PO Ref', 'Purchased Items', 'Total Qty', 'Purchase Gross (INR)', 'Discount (INR)', 'Paid Amount (INR)', 'GST Amount (INR)', 'Balance Due (INR)', 'Running Balance (INR)', 'Payment Method', 'Status', 'Notes / Remarks'];

    const biz = await getBusinessSettings();
    const allRows = [
      [`${biz.businessName} - All Suppliers Account Statement`],
      [`Period: ${from || 'Beginning'} to ${to || 'Now'}`, `Generated: ${new Date().toLocaleString()}`],
      [],
      header
    ];

    for (const s of suppliers) {
      const ledger = await getSupplierLedger({ supplierId: s._id.toString(), from, to, page: 1, limit: 99999 });
      ledger.allRows.forEach(r => {
        allRows.push([
          s.name,
          new Date(r.date).toLocaleDateString('en-IN'),
          r.invoiceNumber,
          r.purchaseNumber,
          r.itemsSummary || (r.productCount + ' items'), r.totalQty, fmt(r.purchaseAmount), fmt(r.discount), fmt(r.paidAmount),
          fmt(r.gstAmount),
          fmt(r.balanceAmount),
          fmt(r.runningBalance),
          r.paymentMethod,
          r.paymentStatus,
          r.notes || ''
        ]);
      });
    }

    const csv = '\uFEFF' + allRows.map(r => r.map(esc).join(',')).join('\r\n');
    res.set({ 'Content-Type': 'text/csv;charset=utf-8', 'Content-Disposition': 'attachment; filename="All_Suppliers_Statement.csv"' });
    res.send(csv);
  } catch (err) {
    console.error('[Statement] /all/csv error:', err);
    res.status(500).json({ error: err.message });
  }
});

/* ─────────────────────────────────────────────────────────
   ROUTE 7 — GET /api/statements/all/zip
───────────────────────────────────────────────────────── */
router.get('/all/zip', auth, authorizePermission('purchase.view'), async (req, res) => {
  try {
    const { from, to } = req.query;
    const suppliers = await Supplier.find().sort({ name: 1 });
    const period = from && to ? `${new Date(from).toLocaleDateString('en-IN')} to ${new Date(to).toLocaleDateString('en-IN')}` : 'All Time';

    res.set({
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="All_Supplier_Statements.zip"'
    });

    const archive = archiver('zip', { zlib: { level: 6 } });
    archive.on('error', err => { throw err; });
    archive.pipe(res);

    for (const s of suppliers) {
      const ledger = await getSupplierLedger({ supplierId: s._id.toString(), from, to, page: 1, limit: 99999 });
      if (ledger.allRows.length === 0) continue;

      const doc = new PDFDocument({ size: 'A4', layout: 'landscape', bufferPages: true, margin: 30 });
      const chunks = [];
      doc.on('data', c => chunks.push(c));

      await new Promise((resolve, reject) => {
        doc.on('end', resolve);
        doc.on('error', reject);
        generateLedgerPDF(doc, s, ledger, period);
        doc.end();
      });

      const pdfBuffer = Buffer.concat(chunks);
      const filename = `${s.name.replace(/[^a-zA-Z0-9_]/g, '_')}_Statement.pdf`;
      archive.append(pdfBuffer, { name: filename });
    }

    await archive.finalize();
  } catch (err) {
    console.error('[Statement] /all/zip error:', err);
    if (!res.headersSent) res.status(500).json({ error: err.message });
  }
});

module.exports = router;
