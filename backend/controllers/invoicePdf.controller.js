




const fs = require("fs");
const path = require("path");
const { getBrowser } = require("../services/puppeteer.service");
const numberToWords = require("number-to-words");

exports.generateInvoicePDF = async (req, res) => {
  let page;

  try {
    const inv = req.body;

    const browser = await getBrowser();
    page = await browser.newPage();

    const html = generateHTML(inv);

    await page.setContent(html, {
      waitUntil: "domcontentloaded"
    });

    const pdfBuffer = await page.pdf({
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true
    });

    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename=invoice_${inv.invoiceNo}.pdf`
    });

    return res.send(pdfBuffer);

  } catch (err) {
    console.error("PDF ERROR:", err);
    return res.status(500).send("PDF generation failed");

  } finally {
    if (page) await page.close(); // ⚠️ ALWAYS SAFE CLEANUP
  }
};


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

// -------------------- Generate HTML Invoice --------------------
function generateHTML(inv) {
  const fs = require("fs");
  const path = require("path");

  const rupee = "₹";

  // Load logo as base64
  const logoPath = path.join(__dirname, "../public/logo.png");
  const logoBase64 = fs.readFileSync(logoPath, "base64");

  let subTotal = 0;
  let totalGST = 0;

  // ===== MAIN ITEMS TABLE ROWS =====
  const rows = (inv.products || []).map((p, i) => {
    const qty = Number(p.qty || 0);
    const rate = Number(p.rate || 0);
    const amount = qty * rate;
const gstPercent = (p.gst !== undefined && p.gst !== null) ? Number(p.gst) : 18;    const gst = amount * gstPercent / 100;
    const cgst = gst / 2;
    const sgst = gst / 2;
    const total = amount + gst;

    subTotal += amount;
    totalGST += gst;

    return `
      <tr>
        <td>${i + 1}</td>
        <td class="left">${p.itemName || ""}</td>
        <td>${p.hsn || ""}</td>
        <td>${qty}</td>
        <td>${rupee} ${rate.toFixed(2)}</td>
        <td>${rupee} ${amount.toFixed(2)}</td>
        <td>${gstPercent}%</td>
        <td>${rupee} ${cgst.toFixed(2)}</td>
        <td>${rupee} ${sgst.toFixed(2)}</td>
        <td>${rupee} ${gst.toFixed(2)}</td>
        <td>${rupee} ${total.toFixed(2)}</td>
      </tr>
    `;
  }).join("");

  const grandTotal = subTotal + totalGST;

  // ===== GST SUMMARY BY TAX % =====
 const taxSummary = {};
(inv.products || []).forEach(p => {
  // Correctly handle 0% GST
  const taxPercent = (p.gst !== undefined && p.gst !== null) ? Number(p.gst) : 18;
  const qty = Number(p.qty || 0);
  const rate = Number(p.rate || 0);
  const amount = qty * rate;
  const gst = amount * taxPercent / 100;
  const cgst = gst / 2;
  const sgst = gst / 2;

  if (!taxSummary[taxPercent]) taxSummary[taxPercent] = { taxable: 0, cgst: 0, sgst: 0, gst: 0 };
  taxSummary[taxPercent].taxable += amount;
  taxSummary[taxPercent].cgst += cgst;
  taxSummary[taxPercent].sgst += sgst;
  taxSummary[taxPercent].gst += gst;
});

const taxRows = Object.entries(taxSummary)
  .sort((a, b) => Number(a[0]) - Number(b[0]))
  .map(([tax, g]) => `
    <tr>
      <td>${tax}%</td>
      <td>${rupee} ${g.taxable.toFixed(2)}</td>
      <td>${rupee} ${g.cgst.toFixed(2)}</td>
      <td>${rupee} ${g.sgst.toFixed(2)}</td>
      <td>${rupee} ${g.gst.toFixed(2)}</td>
    </tr>
  `).join("");

  return `
<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
body{
  font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
  padding:30px;
  font-size:12px;
  color:#333;
  background:#fff;
}

/* HEADER */
.header{
  display:flex;
  align-items:center;
  border-bottom:3px solid #2a2a2a;
  padding-bottom:15px;
  margin-bottom:20px;
}
.logo img { 
  width: 140px;  /* adjust width as needed */
  border-radius: 5px;  /* small rounded corners for a modern look */
  height: auto;  /* keeps aspect ratio */
}
.company{
  flex:1;
  text-align:center;
}
.company h1{
  margin:0;
  font-size:24px;
  color:#1a1a1a;
  letter-spacing:1px;
}
.company h2{
  margin:2px 0;
  font-size:16px;
  color:#555;
}
.company p{
  margin:2px;
  font-size:12px;
  color:#555;
}

/* TITLE */
.title{
  text-align:center;
  font-size:20px;
  font-weight:bold;
  margin:20px 0;
  padding:8px;
  
  color:#1a1a1a;
}
  .company h2.tamil-name {
  margin:4px 0;
  font-size:20px;      /* larger size to match English */
  color:#1a1a1a;       /* same color as English name */
  font-weight:bold;
  letter-spacing:0.5px;
}

/* DETAILS */
.details{
  display:flex;
  justify-content:space-between;
  margin-top:10px;
}
.details div{ font-size:12px; }

/* BILLING */
.billing{
  margin-top:15px;
  border:1px solid #ccc;
  padding:10px;
  border-radius:5px;
  background:#fafafa;
  font-size:12px;
}

/* TABLE */
table{
  width:100%;
  border-collapse:collapse;
  margin-top:20px;
  font-size:11px;
}
th, td{
  border:1px solid #ccc;
  padding:6px;
  text-align:center;
}
th{
  background:#1a73e8;
  color:white;
  font-size:12px;
}
.left{ text-align:left; }

/* SUMMARY */
.summary-container{
  display:flex;
  justify-content:space-between;
  margin-top:20px;
}
.summary-left{
  width:55%;
  font-size:11px;
}
.summary-left table{
  width:100%;
  border-collapse:collapse;
}
.summary-left th, .summary-left td{
  border:1px solid #ccc;
  padding:4px;
  text-align:center;
  font-size:11px;
}
.summary-right{
  width:40%;
  font-size:12px;
}
.summary-right div{
  display:flex;
  justify-content:space-between;
  padding:4px 0;
}
.grand{
  font-size:14px;
  font-weight:bold;
  border-top:2px solid #000;
  padding-top:5px;
}

/* FOOTER */
.footer{
  margin-top:40px;
  display:flex;
  justify-content:space-between;
  font-size:12px;
}
.terms{
  width:60%;
  font-size:11px;
}
.sign{
  text-align:right;
  width:40%;
}
.sign-line{
  margin-top:60px;
  border-top:1px solid #000;
  display:inline-block;
  padding-top:5px;
  font-weight:bold;
}
</style>
</head>
<body>

<div class="header">
  <div class="logo"><img src="data:image/png;base64,${logoBase64}" /></div>
  <div class="company">
    <h1>WIGRO GREEN TECH</h1>
    <h2 class="tamil-name">விக்ரோ உரக்கடை</h2>
    <p>(Your One-Stop, Well Equipped Agro Clinic)</p>
    <p>310E, AA Builders Complex, Sivakasi Road, Malli, Srivilliputtur - 626141</p>
    <p>PL.NO: TN/2025-26/VNGR/SVPR/RL0006; FL.NO: 465/RS/VNR/SVPR/2025-2030; SL.NO: 2432/VNR/2025</p>
    <p>Email: wigrogreentech@gmail.com | Phone: 63830 26582, 94882 35216</p>
    <p><b>GSTIN: 33GFTPP1334G1Z9</b></p>
  </div>
</div>

<div class="title">TAX INVOICE</div>

<div class="details">
  <div><b>Invoice No:</b> ${inv.invoiceNo || "-"}</div>
  <div><b>Date:</b> ${inv.date || ""}</div>
</div>

<div class="billing">
<b>Billing Address</b><br>
${inv.billingAddress?.name || ""}<br>
${inv.billingAddress?.address || ""}<br>
${inv.billingAddress?.city || ""}, ${inv.billingAddress?.state || ""}
</div>

<table>
<tr>
<th>S.No</th><th>Item</th><th>HSN</th><th>Qty</th><th>Rate</th><th>Amount</th><th>Tax%</th><th>CGST</th><th>SGST</th><th>Total GST</th><th>Total</th>
</tr>
${rows}
</table>

<div class="summary-container">
  <div class="summary-left">
    <table>
      <tr>
        <th>Tax %</th>
        <th>Taxable Value</th>
        <th>CGST</th>
        <th>SGST</th>
        <th>Total GST</th>
      </tr>
      ${taxRows}
    </table>
    <p><b>Amount in Words (English):</b> ${amountInWords(grandTotal)} Only</p>
    <p><b>Amount in Words (Tamil):</b> ${amountInWordsTamil(grandTotal)} மட்டும்</p>
  </div>
  <div class="summary-right">
    <div><span>Sub Total</span><span>${rupee} ${subTotal.toFixed(2)}</span></div>
    <div><span>Total GST</span><span>${rupee} ${totalGST.toFixed(2)}</span></div>
    <div class="grand"><span>Grand Total</span><span>${rupee} ${grandTotal.toFixed(2)}</span></div>
  </div>
</div>

<div class="footer">
  <div class="terms">
    <h3 style="margin-bottom:5px;">Terms and Conditions (விதிமுறைகள் மற்றும் நிபந்தனைகள்)</h3>
    Goods once sold cannot be taken back (விற்பனை செய்யப்பட்ட பொருட்கள் திரும்ப பெறப்படமாட்டாது)<br><br>
    This is a computer generated invoice (இது கணினி மூலம் உருவாக்கப்பட்ட விலைப்பட்டியல்)
  </div>
  <div class="sign">
    <div class="sign-line">Authorized Signatory</div>
  </div>
</div>

</body>
</html>
`;
}