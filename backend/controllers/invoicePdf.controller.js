const PDFDocument = require("pdfkit");
const { renderInvoice } = require("../services/invoicePdf.service");
const { getBusinessSettings, loadLogoBuffer } = require("../services/businessSettings.service");

exports.generateInvoicePDF = async (req, res) => {
  const t0 = Date.now();
  try {
    const inv = req.body;
    console.log(`[PDF] request body received at +${Date.now() - t0}ms, products: ${(inv.products || []).length}`);

    // Preserve historical business details when invoice carries a snapshot; otherwise use current settings
    const settings =
      inv && inv.businessSnapshot && inv.businessSnapshot.businessName
        ? inv.businessSnapshot
        : await getBusinessSettings();
    const logoBuffer = await loadLogoBuffer(settings);

    const doc = new PDFDocument({
      size: "A4",
      margin: 40,
      bufferPages: true // lets us fix up page numbers etc. later if needed
    });

    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename=invoice_${inv.invoiceNo || "draft"}.pdf`
    });

    // Stream straight to the response — no browser process, no temp files,
    // and a bad invoice payload can only ever fail this one request.
    doc.pipe(res);

    doc.on("error", (err) => {
      console.error("PDF STREAM ERROR:", err);
      if (!res.headersSent) {
        res.status(500).send("PDF generation failed");
      }
    });

    console.log(`[PDF] starting renderInvoice at +${Date.now() - t0}ms`);
    renderInvoice(doc, inv, { settings, logoBuffer });
    console.log(`[PDF] renderInvoice returned at +${Date.now() - t0}ms`);

    doc.end();

    res.on("finish", () => {
      console.log(`[PDF] response fully sent at +${Date.now() - t0}ms`);
    });
  } catch (err) {
    console.error("PDF ERROR:", err, `at +${Date.now() - t0}ms`);
    if (!res.headersSent) {
      res.status(500).send("PDF generation failed");
    }
  }
};
