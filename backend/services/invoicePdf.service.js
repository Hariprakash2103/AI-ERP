const fs = require("fs");
const path = require("path");
const PDFDocument = require("pdfkit");
const numberToWords = require("number-to-words");

// ---- Static assets ----
const LOGO_PATH = path.join(__dirname, "../public/logo.jpeg");
const TAMIL_FONT_PATH = path.join(__dirname, "../fonts/NotoSansTamil-Regular.ttf");

const PAGE_MARGIN = 40;
const RUPEE = "Rs."; // Helvetica has no ₹ glyph; switch to "₹" only when using the Tamil font, or embed a font with the glyph.

// ==================== Lightweight JPEG dimension reader (replaces `image-size`) ====================
// Only handles JPEG, which is all this file needs (LOGO_PATH is a .jpg).
// Avoids adding an extra npm dependency that can go missing in production builds.
function getJpegDimensions(filePath) {
  const buffer = fs.readFileSync(filePath);

  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    throw new Error("Not a valid JPEG file");
  }

  let offset = 2;
  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset++;
      continue;
    }

    const marker = buffer[offset + 1];

    // SOF0, SOF1, SOF2 markers (baseline/progressive) contain the dimensions
    const isSOF =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);

    if (isSOF) {
      const height = buffer.readUInt16BE(offset + 5);
      const width = buffer.readUInt16BE(offset + 7);
      return { width, height };
    }

    // Skip this segment: next 2 bytes are the segment length (includes itself)
    const segmentLength = buffer.readUInt16BE(offset + 2);
    offset += 2 + segmentLength;
  }

  throw new Error("Could not find JPEG dimensions");
}

// ==================== Amount-in-words helpers (unchanged logic) ====================

function amountInWords(amount) {
  if (!amount || isNaN(amount)) return "Zero";

  const whole = Math.floor(amount);
  const decimal = Math.round((amount - whole) * 100);

  let words = numberToWords.toWords(whole) + " rupees";

  if (decimal > 0) {
    words += " and " + numberToWords.toWords(decimal) + " paise";
  }

  return words.charAt(0).toUpperCase() + words.slice(1);
}

function amountInWordsTamil(num) {
  if (!num) return "பூஜ்யம்";

  // Guard against decimals (e.g. 1220.50 from GST/2 math) — without this,
  // the final remainder branch can hit ones[0.5] and silently emit "undefined".
  num = Math.round(num);
  if (num === 0) return "பூஜ்யம்";

  const ones = ["பூஜ்யம்","ஒன்று","இரண்டு","மூன்று","நான்கு","ஐந்து","ஆறு","ஏழு","எட்டு","ஒன்பது"];
  const tens = ["","பத்து","இருபது","முப்பது","நாற்பது","ஐம்பது","அறுபது","எழுபது","எண்பது","தொண்ணூறு"];
  const teens = ["பத்து","பதினொன்று","பன்னொன்று","பதின்மூன்று","பதினான்கு","பதினைந்து","பதினாறு","பதினேழு","பதினெட்டு","பத்தொன்பது"];
  const scales = ["","நூறு","ஆயிரம்","லட்சம்","கோடி"];

  let str = "";

  if (num >= 10000000) {
    const crore = Math.floor(num / 10000000);
    str += amountInWordsTamil(crore) + " " + scales[4] + " ";
    num = num % 10000000;
  }
  if (num >= 100000) {
    const lakh = Math.floor(num / 100000);
    str += amountInWordsTamil(lakh) + " " + scales[3] + " ";
    num = num % 100000;
  }
  if (num >= 1000) {
    const thousand = Math.floor(num / 1000);
    str += amountInWordsTamil(thousand) + " " + scales[2] + " ";
    num = num % 1000;
  }
  if (num >= 100) {
    const hundred = Math.floor(num / 100);
    str += ones[hundred] + " " + scales[1] + " ";
    num = num % 100;
  }
  if (num >= 20) {
    const t = Math.floor(num / 10);
    const o = num % 10;
    str += tens[t] + " ";
    if (o) str += ones[o] + " ";
  } else if (num >= 10) {
    str += teens[num - 10] + " ";
  } else if (num > 0) {
    str += ones[num] + " ";
  }

  return str.trim();
}

// ==================== GST calculation helpers ====================

function computeRows(products) {
  let subTotal = 0;
  let totalGST = 0;
  const taxSummary = {};

  const rows = (products || []).map((p, i) => {
    const qty = Number(p.qty || 0);
    const rate = Number(p.rate || 0);
    const amount = qty * rate;
    const gstPercent = (p.gst !== undefined && p.gst !== null) ? Number(p.gst) : 18;
    const gst = (amount * gstPercent) / 100;
    const cgst = gst / 2;
    const sgst = gst / 2;
    const total = amount + gst;

    subTotal += amount;
    totalGST += gst;

    if (!taxSummary[gstPercent]) {
      taxSummary[gstPercent] = { taxable: 0, cgst: 0, sgst: 0, gst: 0 };
    }
    taxSummary[gstPercent].taxable += amount;
    taxSummary[gstPercent].cgst += cgst;
    taxSummary[gstPercent].sgst += sgst;
    taxSummary[gstPercent].gst += gst;

    return {
      sno: i + 1,
      itemName: p.itemName || "",
      hsn: p.hsn || "",
      qty,
      rate,
      amount,
      gstPercent,
      cgst,
      sgst,
      gst,
      total
    };
  });

  const grandTotal = subTotal + totalGST;

  const taxRows = Object.entries(taxSummary)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([tax, g]) => ({ tax: Number(tax), ...g }));

  return { rows, subTotal, totalGST, grandTotal, taxRows };
}

// ==================== Low-level draw helpers ====================

function money(n) {
  return `${RUPEE} ${Number(n || 0).toFixed(2)}`;
}

/**
 * Draws a single table row across fixed column widths, starting at (x, y).
 * Returns the y position after the row (accounting for wrapped text height).
 */
function drawRow(doc, x, y, colWidths, cells, opts = {}) {
  const {
    font = "Helvetica",
    fontSize = 9,
    fillColor = null,
    textColor = "#000000",
    align = [],
    padding = 4,
    minHeight = 18
  } = opts;

  doc.font(font).fontSize(fontSize);

  // Work out row height from the tallest wrapped cell
  let rowHeight = minHeight;
  cells.forEach((text, i) => {
    const w = colWidths[i] - padding * 2;
    const h = doc.heightOfString(String(text), { width: w });
    rowHeight = Math.max(rowHeight, h + padding * 2);
  });

  if (fillColor) {
    doc.rect(x, y, colWidths.reduce((a, b) => a + b, 0), rowHeight).fill(fillColor);
    doc.fillColor(textColor);
  } else {
    doc.fillColor(textColor);
  }

  let cx = x;
  cells.forEach((text, i) => {
    doc
      .rect(cx, y, colWidths[i], rowHeight)
      .stroke("#cccccc");
    doc.fillColor(textColor).text(String(text), cx + padding, y + padding, {
      width: colWidths[i] - padding * 2,
      align: align[i] || "center"
    });
    cx += colWidths[i];
  });

  doc.fillColor("#000000"); // reset
  return y + rowHeight;
}

function ensureSpace(doc, y, needed, onNewPage) {
  const bottom = doc.page.height - PAGE_MARGIN;
  if (y + needed > bottom) {
    doc.addPage();
    return onNewPage ? onNewPage(doc) : PAGE_MARGIN;
  }
  return y;
}

// ==================== Main render function ====================

const {
  DEFAULT_BUSINESS_NAME,
  getDefaultSettings,
  getImageDimensionsFromBuffer,
} = require("./businessSettings.service");

/**
 * Draws the full invoice into an existing PDFDocument.
 * Caller owns doc creation / piping / doc.end().
 */
function renderInvoice(doc, inv, options = {}) {
  const biz = { ...getDefaultSettings(), ...(options.settings || (inv && inv.businessSnapshot) || {}) };
  const isDefaultBusiness =
    String(biz.businessName || "").trim().toUpperCase() === DEFAULT_BUSINESS_NAME.toUpperCase();

  // Register Tamil font once per document
  console.log("Looking for Tamil font at:", TAMIL_FONT_PATH, "| exists:", fs.existsSync(TAMIL_FONT_PATH));
  if (fs.existsSync(TAMIL_FONT_PATH)) {
    doc.registerFont("Tamil", TAMIL_FONT_PATH);
  }

  const pageWidth = doc.page.width;
  const contentWidth = pageWidth - PAGE_MARGIN * 2;
  let y = PAGE_MARGIN;

  // ---------- Header ----------
  const logoW = 90;
  let logoH = logoW; // fallback if dimensions can't be read
  const logoBuffer = options.logoBuffer || (fs.existsSync(LOGO_PATH) ? fs.readFileSync(LOGO_PATH) : null);
  if (logoBuffer) {
    try {
      const dims = getImageDimensionsFromBuffer(logoBuffer);
      if (dims && dims.width > 0) {
        logoH = logoW * (dims.height / dims.width);
      }
      doc.image(logoBuffer, PAGE_MARGIN, y, { width: logoW });
    } catch (e) {
      console.warn("Logo render failed in invoice PDF:", e.message);
    }
  }

  const companyX = PAGE_MARGIN + logoW + 15;
  const companyW = contentWidth - logoW - 15;

  doc.font("Helvetica-Bold").fontSize(18).fillColor("#1a1a1a")
    .text(String(biz.businessName || DEFAULT_BUSINESS_NAME).toUpperCase(), companyX, y, { width: companyW, align: "center" });

  let cy = doc.y + 2;

  if (isDefaultBusiness && fs.existsSync(TAMIL_FONT_PATH)) {
    doc.font("Tamil").fontSize(14).fillColor("#1a1a1a")
      .text("ஸ்ரீ ஹரி பெர்டிலைசர்ஸ்", companyX, cy, { width: companyW, align: "center" });
    cy = doc.y + 2;
  }

  if (biz.businessSubtitle) {
    doc.font("Helvetica").fontSize(9).fillColor("#555555")
      .text(biz.businessSubtitle, companyX, cy, { width: companyW, align: "center" });
    cy = doc.y;
  }
  if (biz.address) {
    doc.font("Helvetica").fontSize(9).fillColor("#555555")
      .text(biz.address, companyX, cy, { width: companyW, align: "center" });
    cy = doc.y;
  }
  if (isDefaultBusiness) {
    doc.fontSize(8).text(
      "PL.NO: TN/2025-26/VNGR/SVPR/RL0006; FL.NO: 465/RS/VNR/SVPR/2025-2030; SL.NO: 2432/VNR/2025",
      companyX, cy, { width: companyW, align: "center" }
    );
    cy = doc.y;
  }
  const contactParts = [];
  if (biz.email) contactParts.push(`Email: ${biz.email}`);
  if (biz.phone) contactParts.push(`Phone: ${biz.phone}`);
  if (contactParts.length > 0) {
    doc.fontSize(9).text(contactParts.join(" | "), companyX, cy, { width: companyW, align: "center" });
    cy = doc.y;
  }
  if (biz.gstin) {
    doc.font("Helvetica-Bold").text(`GSTIN: ${biz.gstin}`, companyX, cy, { width: companyW, align: "center" });
  }

  y = Math.max(doc.y, y + logoH) + 10;

  doc.moveTo(PAGE_MARGIN, y).lineTo(pageWidth - PAGE_MARGIN, y).lineWidth(2).strokeColor("#2a2a2a").stroke();
  y += 15;

  // ---------- Title ----------
  doc.font("Helvetica-Bold").fontSize(16).fillColor("#1a1a1a")
    .text("TAX INVOICE", PAGE_MARGIN, y, { width: contentWidth, align: "center" });
  y = doc.y + 12;

  // ---------- Invoice No / Date ----------
  doc.font("Helvetica").fontSize(10).fillColor("#000000");
  doc.text(`Invoice No: ${inv.invoiceNo || "-"}`, PAGE_MARGIN, y, { width: contentWidth / 2, align: "left" });
  doc.text(`Date: ${inv.date || ""}`, PAGE_MARGIN + contentWidth / 2, y, { width: contentWidth / 2, align: "right" });
  y = doc.y + 12;

  // ---------- Billing address box ----------
  const billing = inv.billingAddress || {};
  const billingLines = [
    billing.name || "",
    billing.address || "",
    `${billing.city || ""}, ${billing.state || ""}`
  ];
  doc.font("Helvetica").fontSize(10);
  const billingTextHeight = billingLines.reduce(
    (h, line) => h + doc.heightOfString(line, { width: contentWidth - 20 }),
    18
  );
  doc.rect(PAGE_MARGIN, y, contentWidth, billingTextHeight + 10).fillAndStroke("#fafafa", "#cccccc");
  doc.fillColor("#000000").font("Helvetica-Bold").fontSize(10)
    .text("Billing Address", PAGE_MARGIN + 10, y + 6);
  doc.font("Helvetica").text(billingLines.join("\n"), PAGE_MARGIN + 10, doc.y + 2, { width: contentWidth - 20 });
  y = y + billingTextHeight + 10 + 15;

  // ---------- Items table ----------
  const { rows, subTotal, totalGST, grandTotal, taxRows } = computeRows(inv.products);

  // Column widths as proportions of contentWidth — always fits regardless of
  // page size/margin, unlike hardcoded pt values which silently overflow.
  const colFractions = [0.055, 0.185, 0.075, 0.055, 0.095, 0.10, 0.06, 0.085, 0.085, 0.10, 0.105];
  const colWidths = colFractions.map((f) => f * contentWidth);
  const headers = ["S.No", "Item", "HSN", "Qty", "Rate", "Amount", "Tax%", "CGST", "SGST", "Total GST", "Total"];
  const headerAlign = ["center", "left", "center", "center", "right", "right", "center", "right", "right", "right", "right"];

  function drawTableHeader(startY) {
    return drawRow(doc, PAGE_MARGIN, startY, colWidths, headers, {
      font: "Helvetica-Bold",
      fontSize: 9,
      fillColor: "#1a73e8",
      textColor: "#ffffff",
      align: headerAlign
    });
  }

  y = ensureSpace(doc, y, 20, () => PAGE_MARGIN);
  y = drawTableHeader(y);

  rows.forEach((r) => {
    const cells = [
      r.sno, r.itemName, r.hsn, r.qty,
      money(r.rate), money(r.amount), `${r.gstPercent}%`,
      money(r.cgst), money(r.sgst), money(r.gst), money(r.total)
    ];
    // If close to bottom, start a new page and repeat the header
    y = ensureSpace(doc, y, 20, (d) => {
      const ny = PAGE_MARGIN;
      return drawTableHeader(ny);
    });
    y = drawRow(doc, PAGE_MARGIN, y, colWidths, cells, {
      fontSize: 8.5,
      align: headerAlign
    });
  });

  y += 15;

  // ---------- Tax summary (left) + Totals (right) ----------
  const leftW = contentWidth * 0.55;
  const rightX = PAGE_MARGIN + leftW + 15;
  const rightW = contentWidth - leftW - 15;

  const taxColWidths = [leftW * 0.16, leftW * 0.28, leftW * 0.2, leftW * 0.2, leftW * 0.16];
  const taxHeaders = ["Tax %", "Taxable Value", "CGST", "SGST", "Total GST"];
  const taxAlign = ["center", "right", "right", "right", "right"];

  let leftY = ensureSpace(doc, y, 20, () => PAGE_MARGIN);
  leftY = drawRow(doc, PAGE_MARGIN, leftY, taxColWidths, taxHeaders, {
    font: "Helvetica-Bold", fontSize: 8.5, fillColor: "#1a73e8", textColor: "#ffffff", align: taxAlign
  });
  taxRows.forEach((t) => {
    leftY = drawRow(doc, PAGE_MARGIN, leftY, taxColWidths,
      [`${t.tax}%`, money(t.taxable), money(t.cgst), money(t.sgst), money(t.gst)],
      { fontSize: 8.5, align: taxAlign }
    );
  });

  leftY += 10;
  doc.font("Helvetica-Bold").fontSize(9).fillColor("#000000")
    .text("Amount in Words (English):", PAGE_MARGIN, leftY, { continued: false });
  leftY = doc.y + 2;
  doc.font("Helvetica").fontSize(9)
    .text(`${amountInWords(grandTotal)} Only`, PAGE_MARGIN, leftY, { width: leftW });
  leftY = doc.y + 6;

  if (fs.existsSync(TAMIL_FONT_PATH)) {
    doc.font("Helvetica-Bold").fontSize(9).text("Amount in Words (Tamil):", PAGE_MARGIN, leftY);
    leftY = doc.y + 2;
    doc.font("Tamil").fontSize(9)
      .text(`${amountInWordsTamil(grandTotal)} மட்டும்`, PAGE_MARGIN, leftY, { width: leftW });
    leftY = doc.y + 6;
  }

  // Right summary block
  let rightY = y;
  doc.font("Helvetica").fontSize(10);
  const summaryLine = (label, value, bold = false) => {
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 12 : 10);
    doc.text(label, rightX, rightY, { width: rightW * 0.5, align: "left" });
    doc.text(value, rightX + rightW * 0.5, rightY, { width: rightW * 0.5, align: "right" });
    rightY = doc.y + 4;
  };
  summaryLine("Sub Total", money(subTotal));
  summaryLine("Total GST", money(totalGST));
  doc.moveTo(rightX, rightY).lineTo(rightX + rightW, rightY).lineWidth(1.5).strokeColor("#000000").stroke();
  rightY += 6;
  summaryLine("Grand Total", money(grandTotal), true);

  y = Math.max(leftY, rightY) + 20;

  // ---------- Footer ----------
  y = ensureSpace(doc, y, 100, () => PAGE_MARGIN);

  const termsW = contentWidth * 0.6;
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#000000")
    .text("Terms and Conditions", PAGE_MARGIN, y, { width: termsW });
  let termsY = doc.y + 2;

  if (fs.existsSync(TAMIL_FONT_PATH)) {
    doc.font("Tamil").fontSize(9)
      .text("(விதிமுறைகள் மற்றும் நிபந்தனைகள்)", PAGE_MARGIN, termsY, { width: termsW });
    termsY = doc.y + 6;
  }

  doc.font("Helvetica").fontSize(9)
    .text("Goods once sold cannot be taken back", PAGE_MARGIN, termsY, { width: termsW });
  termsY = doc.y + 2;
  if (fs.existsSync(TAMIL_FONT_PATH)) {
    doc.font("Tamil").fontSize(9)
      .text("(விற்பனை செய்யப்பட்ட பொருட்கள் திரும்ப பெறப்படமாட்டாது)", PAGE_MARGIN, termsY, { width: termsW });
    termsY = doc.y + 6;
  }

  doc.font("Helvetica").fontSize(9)
    .text("This is a computer generated invoice", PAGE_MARGIN, termsY, { width: termsW });
  termsY = doc.y + 2;
  if (fs.existsSync(TAMIL_FONT_PATH)) {
    doc.font("Tamil").fontSize(9)
      .text("(இது கணினி மூலம் உருவாக்கப்பட்ட விலைப்பட்டியல்)", PAGE_MARGIN, termsY, { width: termsW });
  }

  // Signature block, right-aligned, roughly level with terms start
  const signX = PAGE_MARGIN + termsW + 15;
  const signW = contentWidth - termsW - 15;
  const signY = y + 60;
  doc.moveTo(signX, signY).lineTo(signX + signW, signY).strokeColor("#000000").lineWidth(1).stroke();
  doc.font("Helvetica-Bold").fontSize(10)
    .text("Authorized Signatory", signX, signY + 4, { width: signW, align: "center" });
}

module.exports = {
  renderInvoice,
  amountInWords,
  amountInWordsTamil,
  computeRows
};
