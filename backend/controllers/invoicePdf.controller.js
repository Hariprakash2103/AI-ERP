const PDFDocument = require("pdfkit");
const { renderInvoice } = require("../services/invoicePdf.service.js");

exports.generateInvoicePDF = async (req, res) => {
  try {
    const inv = req.body;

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

    renderInvoice(doc, inv);

    doc.end();
  } catch (err) {
    console.error("PDF ERROR:", err);
    if (!res.headersSent) {
      res.status(500).send("PDF generation failed");
    }
  }
};
