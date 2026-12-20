const mongoose = require('mongoose');
const Purchase = require('../models/purchase.model');
const Supplier = require('../models/supplier.model');
const PDFDocument = require('pdfkit');

const COMPANY_NAME     = process.env.COMPANY_NAME     || 'WIGRO GREEN TECH';
const COMPANY_SUBTITLE = process.env.COMPANY_SUBTITLE || '(Your One-Stop, Well Equipped Agro Clinic)';
const COMPANY_ADDRESS  = process.env.COMPANY_ADDRESS  || '310E, AA Builders Complex, Sivakasi Road, Malli, Srivilliputtur - 626141';
const COMPANY_GST      = process.env.COMPANY_GST      || '33GFTPP1334G1Z9';
const COMPANY_PHONE    = process.env.COMPANY_PHONE    || '63830 26582, 94882 35216';
const COMPANY_EMAIL    = process.env.COMPANY_EMAIL    || 'wigrogreentech@gmail.com';

/**
 * Helper: Resolve date range filters
 */
function resolveDateRange(rangeType, customFrom, customTo) {
  const now = new Date();
  let start = new Date(now);
  let end = new Date(now);

  switch (rangeType) {
    case 'today':
      start.setHours(0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
      break;

    case 'yesterday':
      start.setDate(now.getDate() - 1);
      start.setHours(0, 0, 0, 0);
      end.setDate(now.getDate() - 1);
      end.setHours(23, 59, 59, 999);
      break;

    case 'last7days':
      start.setDate(now.getDate() - 6);
      start.setHours(0, 0, 0, 0);
      end.setHours(23, 59, 59, 999);
      break;

    case 'thisMonth':
      start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
      break;

    case 'lastMonth':
      start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
      break;

    case 'thisYear':
      start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      end = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
      break;

    case 'custom':
      start = customFrom ? new Date(customFrom) : new Date(0);
      if (customFrom) start.setHours(0, 0, 0, 0);
      end = customTo ? new Date(customTo) : new Date();
      if (customTo) end.setHours(23, 59, 59, 999);
      break;

    default:
      start = new Date(0);
      end = new Date();
      break;
  }

  return { start, end };
}

/**
 * Format currency number
 */
function fmt(num) {
  return Number(num || 0).toFixed(2);
}

/* ===================================================
   1. GET SUPPLIER-WISE STATEMENT
   Single supplier purchases and summary metrics
=================================================== */
exports.getSupplierWiseStatement = async (req, res) => {
  try {
    const { supplierId, rangeType, from, to } = req.query;

    if (!supplierId) {
      return res.status(400).json({ error: 'Supplier ID is required for supplier-wise statement' });
    }

    const supplier = await Supplier.findById(supplierId).lean();
    if (!supplier) {
      return res.status(404).json({ error: 'Supplier not found' });
    }

    const { start, end } = resolveDateRange(rangeType, from, to);

    // Optimized aggregation query using compound index
    const purchases = await Purchase.aggregate([
      {
        $match: {
          supplierId: new mongoose.Types.ObjectId(supplierId),
          invoiceDate: { $gte: start, $lte: end }
        }
      },
      {
        $project: {
          supplierId: 1,
          invoiceDate: 1,
          invoiceNumber: {
            $ifNull: [
              "$invoiceNumber",
              { $concat: ["PO-", { $substr: [{ $toString: "$_id" }, 18, 6] }] }
            ]
          },
          products: 1,
          productCount: { $size: { $ifNull: ["$products", []] } },
          totalQuantity: {
            $reduce: {
              input: { $ifNull: ["$products", []] },
              initialValue: 0,
              in: { $add: ["$$value", { $ifNull: ["$$this.qty", 0] }] }
            }
          },
          totalValue: { $ifNull: ["$totalValue", 0] },
          paymentStatus: { $ifNull: ["$paymentStatus", "Pending"] }
        }
      },
      { $sort: { invoiceDate: -1 } }
    ]);

    // Summary calculation
    const summary = purchases.reduce(
      (acc, p) => {
        acc.totalPurchases += 1;
        acc.totalBills += p.invoiceNumber ? 1 : 0;
        acc.totalProducts += p.productCount;
        acc.totalQuantity += p.totalQuantity;
        acc.totalAmount += p.totalValue;
        if (p.paymentStatus === 'Paid') {
          acc.paidCount += 1;
        } else {
          acc.pendingCount += 1;
        }
        return acc;
      },
      {
        totalPurchases: 0,
        totalBills: 0,
        totalProducts: 0,
        totalQuantity: 0,
        totalAmount: 0,
        paidCount: 0,
        pendingCount: 0
      }
    );

    res.json({
      supplier: {
        _id: supplier._id,
        name: supplier.name,
        contact: supplier.contact || '—',
        address: supplier.address || '—',
        gstNo: supplier.gstNo || '—'
      },
      period: { start, end, rangeType },
      summary,
      purchases
    });
  } catch (err) {
    console.error('Supplier Wise Statement Error:', err);
    res.status(500).json({ error: err.message });
  }
};

/* ===================================================
   2. GET ALL SUPPLIERS STATEMENT
   Group records by supplier (Group-First Optimization)
=================================================== */
exports.getAllSuppliersStatement = async (req, res) => {
  try {
    const { rangeType, from, to } = req.query;
    const { start, end } = resolveDateRange(rangeType, from, to);

    // Group-First Optimization pipeline
    const groupPipeline = [
      {
        $match: {
          invoiceDate: { $gte: start, $lte: end },
          supplierId: { $ne: null }
        }
      },
      {
        $group: {
          _id: "$supplierId",
          billCount: { $sum: 1 },
          productCount: {
            $sum: { $size: { $ifNull: ["$products", []] } }
          },
          totalQuantity: {
            $sum: {
              $reduce: {
                input: { $ifNull: ["$products", []] },
                initialValue: 0,
                in: { $add: ["$$value", { $ifNull: ["$$this.qty", 0] }] }
              }
            }
          },
          totalPurchaseAmount: { $sum: { $ifNull: ["$totalValue", 0] } },
          paidCount: {
            $sum: { $cond: [{ $eq: ["$paymentStatus", "Paid"] }, 1, 0] }
          },
          pendingCount: {
            $sum: { $cond: [{ $ne: ["$paymentStatus", "Paid"] }, 1, 0] }
          }
        }
      },
      {
        $lookup: {
          from: "suppliers",
          localField: "_id",
          foreignField: "_id",
          as: "supplier"
        }
      },
      { $unwind: { path: "$supplier", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          supplierId: "$_id",
          supplierName: { $ifNull: ["$supplier.name", "Unknown Supplier"] },
          contact: { $ifNull: ["$supplier.contact", "—"] },
          address: { $ifNull: ["$supplier.address", "—"] },
          gstNo: { $ifNull: ["$supplier.gstNo", "—"] },
          billCount: 1,
          productCount: 1,
          totalQuantity: 1,
          totalPurchaseAmount: 1,
          paidCount: 1,
          pendingCount: 1
        }
      },
      { $sort: { supplierName: 1 } }
    ];

    const results = await Purchase.aggregate(groupPipeline);

    const grandTotal = results.reduce(
      (acc, s) => {
        acc.totalBills += s.billCount;
        acc.totalProducts += s.productCount;
        acc.totalQuantity += s.totalQuantity;
        acc.totalAmount += s.totalPurchaseAmount;
        acc.paidCount += s.paidCount;
        acc.pendingCount += s.pendingCount;
        return acc;
      },
      {
        totalBills: 0,
        totalProducts: 0,
        totalQuantity: 0,
        totalAmount: 0,
        paidCount: 0,
        pendingCount: 0
      }
    );

    res.json({
      period: { start, end, rangeType },
      grandTotal,
      suppliers: results
    });
  } catch (err) {
    console.error('All Suppliers Statement Error:', err);
    res.status(500).json({ error: err.message });
  }
};

/* ===================================================
   3. STATEMENT EXPORT HANDLER (PDF, CSV, Excel, Print)
   High-performance streaming export logic
=================================================== */
exports.exportStatement = async (req, res) => {
  try {
    const { statementType, scope, supplierId, rangeType, from, to, format } = req.query;
    const { start, end } = resolveDateRange(rangeType || statementType, from, to);

    const isSupplierWise = scope === 'supplier' || statementType === 'supplier-wise' || Boolean(supplierId);

    if (isSupplierWise) {
      if (!supplierId) {
        return res.status(400).json({ error: 'Supplier ID is required for supplier-wise export' });
      }
      return await exportSupplierWise(req, res, { supplierId, start, end, rangeType, format });
    } else {
      return await exportAllSuppliers(req, res, { start, end, rangeType, format });
    }
  } catch (err) {
    console.error('Export Statement Error:', err);
    res.status(500).json({ error: err.message });
  }
};

/* --- Helper: Export Supplier-Wise --- */
async function exportSupplierWise(req, res, { supplierId, start, end, rangeType, format }) {
  const supplier = await Supplier.findById(supplierId).lean();
  if (!supplier) return res.status(404).json({ error: 'Supplier not found' });

  const purchases = await Purchase.aggregate([
    {
      $match: {
        supplierId: new mongoose.Types.ObjectId(supplierId),
        invoiceDate: { $gte: start, $lte: end }
      }
    },
    {
      $project: {
        supplierId: 1,
        invoiceDate: 1,
        invoiceNumber: {
          $ifNull: [
            "$invoiceNumber",
            { $concat: ["PO-", { $substr: [{ $toString: "$_id" }, 18, 6] }] }
          ]
        },
        productCount: { $size: { $ifNull: ["$products", []] } },
        totalQuantity: {
          $reduce: {
            input: { $ifNull: ["$products", []] },
            initialValue: 0,
            in: { $add: ["$$value", { $ifNull: ["$$this.qty", 0] }] }
          }
        },
        totalValue: { $ifNull: ["$totalValue", 0] },
        paymentStatus: { $ifNull: ["$paymentStatus", "Pending"] }
      }
    },
    { $sort: { invoiceDate: -1 } }
  ]);

  const summary = purchases.reduce(
    (acc, p) => {
      acc.totalPurchases += 1;
      acc.totalBills += p.invoiceNumber ? 1 : 0;
      acc.totalProducts += p.productCount;
      acc.totalQuantity += p.totalQuantity;
      acc.totalAmount += p.totalValue;
      if (p.paymentStatus === 'Paid') acc.paidCount += 1;
      else acc.pendingCount += 1;
      return acc;
    },
    { totalPurchases: 0, totalBills: 0, totalProducts: 0, totalQuantity: 0, totalAmount: 0, paidCount: 0, pendingCount: 0 }
  );

  const filename = `${supplier.name.replace(/[^a-zA-Z0-9]/g, '_')}_Purchase_Statement`;

  if (format === 'csv' || format === 'excel') {
    const isExcel = format === 'excel';
    const rows = [
      [`${COMPANY_NAME} - Supplier Purchase Statement`],
      [`Supplier Name: ${supplier.name}`, `Contact: ${supplier.contact || '—'}`, `GST: ${supplier.gstNo || '—'}`],
      [`Period: ${start.toLocaleDateString('en-IN')} to ${end.toLocaleDateString('en-IN')}`, `Generated: ${new Date().toLocaleString()}`],
      [],
      ['Purchase Date', 'Invoice Number', 'Product Count', 'Total Quantity', 'Purchase Amount (INR)', 'Purchase Status'],
      ...purchases.map(p => [
        new Date(p.invoiceDate).toLocaleDateString('en-IN'),
        p.invoiceNumber,
        p.productCount,
        p.totalQuantity,
        fmt(p.totalValue),
        p.paymentStatus
      ]),
      [],
      ['STATEMENT SUMMARY'],
      ['Total Purchases', summary.totalPurchases],
      ['Total Bills', summary.totalBills],
      ['Total Products', summary.totalProducts],
      ['Total Quantity', summary.totalQuantity],
      ['Total Purchase Amount (INR)', fmt(summary.totalAmount)],
      ['Paid Purchase Count', summary.paidCount],
      ['Pending Purchase Count', summary.pendingCount]
    ];

    const esc = v => {
      const s = String(v ?? '');
      return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const csvData = '\uFEFF' + rows.map(r => r.map(esc).join(',')).join('\r\n');
    res.set({
      'Content-Type': isExcel ? 'application/vnd.ms-excel;charset=utf-8' : 'text/csv;charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}.${isExcel ? 'xls' : 'csv'}"`
    });
    return res.send(csvData);
  }

  if (format === 'pdf') {
    const doc = new PDFDocument({ size: 'A4', margin: 30, bufferPages: true });
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => {
      const pdf = Buffer.concat(chunks);
      res.set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}.pdf"`
      });
      res.send(pdf);
    });

    // PDF Header
    doc.font('Helvetica-Bold').fontSize(16).fillColor('#1E293B').text(COMPANY_NAME, 30, 30);
    doc.font('Helvetica').fontSize(9).fillColor('#64748B').text(COMPANY_ADDRESS, 30, 48);
    doc.text(`GST: ${COMPANY_GST}`, 30, 60);

    doc.moveTo(30, 75).lineTo(565, 75).strokeColor('#6366F1').lineWidth(2).stroke();

    doc.font('Helvetica-Bold').fontSize(13).fillColor('#6366F1').text('PURCHASE STATEMENT (SUPPLIER-WISE)', 30, 85, { align: 'center' });

    doc.font('Helvetica').fontSize(9).fillColor('#1E293B');
    doc.text(`Supplier: ${supplier.name}`, 30, 105);
    doc.text(`Contact: ${supplier.contact || '—'}`, 30, 118);
    doc.text(`Period: ${start.toLocaleDateString('en-IN')} - ${end.toLocaleDateString('en-IN')}`, 320, 105);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 320, 118);

    // Summary Box
    doc.rect(30, 135, 535, 45).fillColor('#F8FAFC').strokeColor('#CBD5E1').lineWidth(0.5).fillAndStroke();
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#1E293B').text('Summary Metrics:', 35, 140);
    doc.font('Helvetica').fontSize(8).fillColor('#334155');
    doc.text(`Total Purchases: ${summary.totalPurchases}   |   Total Bills: ${summary.totalBills}   |   Total Products: ${summary.totalProducts}`, 35, 153);
    doc.text(`Total Qty: ${summary.totalQuantity}   |   Paid Count: ${summary.paidCount}   |   Pending Count: ${summary.pendingCount}`, 35, 165);
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#16A34A').text(`Total Amount: INR ${fmt(summary.totalAmount)}`, 35, 177);

    // Table Header
    let y = 190;
    doc.rect(30, y, 535, 18).fillColor('#6366F1').fill();
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#FFFFFF');
    doc.text('Date', 35, y + 5);
    doc.text('Invoice No', 110, y + 5);
    doc.text('Products', 230, y + 5);
    doc.text('Qty', 310, y + 5);
    doc.text('Amount (INR)', 370, y + 5);
    doc.text('Status', 480, y + 5);

    y += 18;
    purchases.forEach((p, idx) => {
      if (y > 750) {
        doc.addPage();
        y = 40;
      }
      const bg = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
      doc.rect(30, y, 535, 16).fillColor(bg).fill();
      doc.font('Helvetica').fontSize(8).fillColor('#1E293B');
      doc.text(new Date(p.invoiceDate).toLocaleDateString('en-IN'), 35, y + 4);
      doc.text(p.invoiceNumber, 110, y + 4);
      doc.text(String(p.productCount), 230, y + 4);
      doc.text(String(p.totalQuantity), 310, y + 4);
      doc.text(fmt(p.totalValue), 370, y + 4);

      const statusColor = p.paymentStatus === 'Paid' ? '#16A34A' : '#DC2626';
      doc.font('Helvetica-Bold').fillColor(statusColor).text(p.paymentStatus, 480, y + 4);

      doc.moveTo(30, y + 16).lineTo(565, y + 16).strokeColor('#E2E8F0').lineWidth(0.5).stroke();
      y += 16;
    });

    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      const oldBottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc.font('Helvetica').fontSize(7).fillColor('#94A3B8').text(
        `Page ${i + 1} of ${range.count}  |  ${COMPANY_NAME}`,
        30, 808, { align: 'center', width: 535, lineBreak: false }
      );
      doc.page.margins.bottom = oldBottom;
    }

    doc.end();
    return;
  }
}

/* --- Helper: Export All Suppliers --- */
async function exportAllSuppliers(req, res, { start, end, rangeType, format }) {
  const groupPipeline = [
    { $match: { invoiceDate: { $gte: start, $lte: end } } },
    {
      $group: {
        _id: "$supplierId",
        billCount: { $sum: 1 },
        productCount: { $sum: { $size: { $ifNull: ["$products", []] } } },
        totalQuantity: {
          $sum: {
            $reduce: {
              input: { $ifNull: ["$products", []] },
              initialValue: 0,
              in: { $add: ["$$value", { $ifNull: ["$$this.qty", 0] }] }
            }
          }
        },
        totalPurchaseAmount: { $sum: { $ifNull: ["$totalValue", 0] } },
        paidCount: { $sum: { $cond: [{ $eq: ["$paymentStatus", "Paid"] }, 1, 0] } },
        pendingCount: { $sum: { $cond: [{ $ne: ["$paymentStatus", "Paid"] }, 1, 0] } }
      }
    },
    {
      $lookup: {
        from: "suppliers",
        localField: "_id",
        foreignField: "_id",
        as: "supplier"
      }
    },
    { $unwind: { path: "$supplier", preserveNullAndEmptyArrays: true } },
    {
      $project: {
        supplierName: { $ifNull: ["$supplier.name", "Unknown Supplier"] },
        contact: { $ifNull: ["$supplier.contact", "—"] },
        billCount: 1,
        productCount: 1,
        totalQuantity: 1,
        totalPurchaseAmount: 1,
        paidCount: 1,
        pendingCount: 1
      }
    },
    { $sort: { supplierName: 1 } }
  ];

  const results = await Purchase.aggregate(groupPipeline);

  const grandTotal = results.reduce(
    (acc, s) => {
      acc.totalBills += s.billCount;
      acc.totalProducts += s.productCount;
      acc.totalQuantity += s.totalQuantity;
      acc.totalAmount += s.totalPurchaseAmount;
      acc.paidCount += s.paidCount;
      acc.pendingCount += s.pendingCount;
      return acc;
    },
    { totalBills: 0, totalProducts: 0, totalQuantity: 0, totalAmount: 0, paidCount: 0, pendingCount: 0 }
  );

  const filename = `All_Suppliers_Purchase_Statement`;

  if (format === 'csv' || format === 'excel') {
    const isExcel = format === 'excel';
    const rows = [
      [`${COMPANY_NAME} - All Suppliers Purchase Statement`],
      [`Period: ${start.toLocaleDateString('en-IN')} to ${end.toLocaleDateString('en-IN')}`, `Generated: ${new Date().toLocaleString()}`],
      [],
      ['Supplier Name', 'Number of Bills', 'Product Count', 'Total Quantity', 'Total Purchase Amount (INR)', 'Paid Count', 'Pending Count'],
      ...results.map(s => [
        s.supplierName,
        s.billCount,
        s.productCount,
        s.totalQuantity,
        fmt(s.totalPurchaseAmount),
        s.paidCount,
        s.pendingCount
      ]),
      [],
      ['GRAND TOTALS'],
      ['Total Suppliers', results.length],
      ['Total Bills', grandTotal.totalBills],
      ['Total Products', grandTotal.totalProducts],
      ['Total Quantity', grandTotal.totalQuantity],
      ['Total Amount (INR)', fmt(grandTotal.totalAmount)],
      ['Total Paid Bills', grandTotal.paidCount],
      ['Total Pending Bills', grandTotal.pendingCount]
    ];

    const esc = v => {
      const s = String(v ?? '');
      return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const csvData = '\uFEFF' + rows.map(r => r.map(esc).join(',')).join('\r\n');
    res.set({
      'Content-Type': isExcel ? 'application/vnd.ms-excel;charset=utf-8' : 'text/csv;charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}.${isExcel ? 'xls' : 'csv'}"`
    });
    return res.send(csvData);
  }

  if (format === 'pdf') {
    const doc = new PDFDocument({ size: 'A4', margin: 30, bufferPages: true });
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => {
      const pdf = Buffer.concat(chunks);
      res.set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}.pdf"`
      });
      res.send(pdf);
    });

    // PDF Header
    doc.font('Helvetica-Bold').fontSize(16).fillColor('#1E293B').text(COMPANY_NAME, 30, 30);
    doc.font('Helvetica').fontSize(9).fillColor('#64748B').text(COMPANY_ADDRESS, 30, 48);
    doc.text(`GST: ${COMPANY_GST}`, 30, 60);

    doc.moveTo(30, 75).lineTo(565, 75).strokeColor('#6366F1').lineWidth(2).stroke();
    doc.font('Helvetica-Bold').fontSize(13).fillColor('#6366F1').text('ALL SUPPLIERS PURCHASE STATEMENT', 30, 85, { align: 'center' });

    doc.font('Helvetica').fontSize(9).fillColor('#1E293B');
    doc.text(`Period: ${start.toLocaleDateString('en-IN')} - ${end.toLocaleDateString('en-IN')}`, 30, 105);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 320, 105);

    // Table Header
    let y = 125;
    doc.rect(30, y, 535, 18).fillColor('#6366F1').fill();
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#FFFFFF');
    doc.text('Supplier Name', 35, y + 5);
    doc.text('Bills', 180, y + 5);
    doc.text('Products', 230, y + 5);
    doc.text('Qty', 290, y + 5);
    doc.text('Total Amount (INR)', 350, y + 5);
    doc.text('Paid', 460, y + 5);
    doc.text('Pending', 510, y + 5);

    y += 18;
    results.forEach((s, idx) => {
      if (y > 750) {
        doc.addPage();
        y = 40;
      }
      const bg = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
      doc.rect(30, y, 535, 16).fillColor(bg).fill();
      doc.font('Helvetica').fontSize(8).fillColor('#1E293B');
      doc.text(s.supplierName, 35, y + 4, { width: 140 });
      doc.text(String(s.billCount), 180, y + 4);
      doc.text(String(s.productCount), 230, y + 4);
      doc.text(String(s.totalQuantity), 290, y + 4);
      doc.text(fmt(s.totalPurchaseAmount), 350, y + 4);
      doc.font('Helvetica-Bold').fillColor('#16A34A').text(String(s.paidCount), 460, y + 4);
      doc.font('Helvetica-Bold').fillColor('#DC2626').text(String(s.pendingCount), 510, y + 4);

      doc.moveTo(30, y + 16).lineTo(565, y + 16).strokeColor('#E2E8F0').lineWidth(0.5).stroke();
      y += 16;
    });

    // Grand Totals Footer
    if (y > 720) { doc.addPage(); y = 40; }
    doc.moveTo(30, y + 5).lineTo(565, y + 5).strokeColor('#6366F1').lineWidth(1).stroke();
    y += 10;
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#1E293B');
    doc.text('Grand Totals:', 35, y);
    doc.text(`Bills: ${grandTotal.totalBills}  |  Products: ${grandTotal.totalProducts}  |  Qty: ${grandTotal.totalQuantity}`, 180, y);
    y += 14;
    doc.text(`Total Amount: INR ${fmt(grandTotal.totalAmount)}  |  Paid Bills: ${grandTotal.paidCount}  |  Pending Bills: ${grandTotal.pendingCount}`, 180, y);

    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      const oldBottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc.font('Helvetica').fontSize(7).fillColor('#94A3B8').text(
        `Page ${i + 1} of ${range.count}  |  ${COMPANY_NAME}`,
        30, 808, { align: 'center', width: 535, lineBreak: false }
      );
      doc.page.margins.bottom = oldBottom;
    }

    doc.end();
    return;
  }
}
