const nodemailer = require('nodemailer');
require('dotenv').config();

// IMPORTANT: Your .env file (and your Render dashboard env vars) must use
// EMAIL_USER / EMAIL_PASS (not USER/PASS). "USER" is a reserved OS
// environment variable on Linux/Mac and will already be set to your system
// username, so dotenv silently ignores USER=... in your .env file.
//
// Locally (.env):
// EMAIL_USER=youraccount@gmail.com
// EMAIL_PASS=your16charapppassword   <-- Gmail App Password, no spaces
//
// On Render: Dashboard -> your service -> Environment -> add the same two
// keys there. Render does NOT read your local .env file at all.
//
// We use explicit host/port/secure config (instead of `service: 'gmail'`)
// because some hosts (Render included, especially free/starter tiers) block
// or are slow to resolve Gmail's connection pooling that `service: 'gmail'`
// relies on, causing "Connection timeout" even with correct credentials.
// Port 465 + secure:true (implicit TLS) tends to get through more reliably
// than port 587 (STARTTLS) on hosts that restrict outbound SMTP.
const transporter = nodemailer.createTransport({
  host: 'smtp.gmail.com',
  port: 465,
  secure: true, // true for port 465, false for port 587
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
  connectionTimeout: 15000, // fail fast (15s) instead of hanging forever
  greetingTimeout: 15000,
  socketTimeout: 15000,
});

// Fail fast on startup if credentials are wrong, instead of failing silently
// the first time someone tries to send an invoice.
transporter.verify((err, success) => {
  if (err) {
    console.error('❌ Mail transporter verification failed:', err.message);
  } else {
    console.log('✅ Mail transporter is ready to send emails');
  }
});

async function sendInvoiceEmail(to, invoice) {
  if (!to) {
    throw new Error('sendInvoiceEmail: "to" address is required');
  }
  if (!invoice) {
    throw new Error('sendInvoiceEmail: "invoice" object is required');
  }

  const formatPrice = (num) => Number(num || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 });
  const formatDate = (date) => new Date(date).toLocaleDateString('en-IN');

  // Generate product rows
  const productDetails = (invoice.products || []).map(p => `
    <tr>
      <td style="padding:10px; border-bottom:1px solid #eee;">${p.itemName}</td>
      <td style="padding:10px; text-align:center; border-bottom:1px solid #eee;">${p.hsn || '-'}</td>
      <td style="padding:10px; text-align:center; border-bottom:1px solid #eee;">${p.qty}</td>
      <td style="padding:10px; text-align:right; border-bottom:1px solid #eee;">₹${formatPrice(p.rate)}</td>
      <td style="padding:10px; text-align:right; border-bottom:1px solid #eee;">${p.gst || 0}%</td>
      <td style="padding:10px; text-align:right; border-bottom:1px solid #eee;">₹${formatPrice(p.cgst || 0)}</td>
      <td style="padding:10px; text-align:right; border-bottom:1px solid #eee;">₹${formatPrice(p.sgst || 0)}</td>
      <td style="padding:10px; text-align:right; border-bottom:1px solid #eee;">₹${formatPrice(p.totalValue || 0)}</td>
    </tr>
  `).join('');

  const mailOptions = {
    from: `"Wigro Green Tech" <${process.env.EMAIL_USER}>`,
    to,
    subject: `Invoice #${invoice.invoiceNo} - Wigro Green Tech`,
    html: `
      <div style="font-family: Arial, sans-serif; background:#f5f6fa; padding:20px;">
        <table style="max-width:700px; margin:auto; background:#fff; border-radius:10px; overflow:hidden; box-shadow:0 4px 20px rgba(0,0,0,0.1); width:100%;">
          <!-- Header -->
          <tr>
            <td style="background:#0d6efd; padding:20px; text-align:center; color:#fff;">
              <img src="https://yourcompany.com/logo.png" alt="Logo" style="max-height:50px; margin-bottom:10px;">
              <h1 style="margin:0; font-size:24px;">Invoice</h1>
            </td>
          </tr>

          <!-- Invoice Info -->
          <tr>
            <td style="padding:20px;">
              <table style="width:100%; font-size:14px;">
                <tr>
                  <td>
                    <strong>Billed To:</strong><br>
                    ${invoice.name}<br>
                    ${invoice.address}<br>
                    Phone: ${invoice.phone}<br>
                    Email: ${invoice.email}
                  </td>
                  <td style="text-align:right;">
                    <strong>Invoice No:</strong> ${invoice.invoiceNo}<br>
                    <strong>Date:</strong> ${formatDate(invoice.date)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Products Table -->
          <tr>
            <td style="padding:0 20px 20px 20px;">
              <table style="width:100%; border-collapse:collapse; font-size:14px;">
                <thead>
                  <tr style="background:#f0f2f5;">
                    <th style="padding:10px; text-align:left;">Item</th>
                    <th style="padding:10px; text-align:center;">HSN</th>
                    <th style="padding:10px; text-align:center;">Qty</th>
                    <th style="padding:10px; text-align:right;">Rate</th>
                    <th style="padding:10px; text-align:right;">GST%</th>
                    <th style="padding:10px; text-align:right;">CGST</th>
                    <th style="padding:10px; text-align:right;">SGST</th>
                    <th style="padding:10px; text-align:right;">Total</th>
                  </tr>
                </thead>
                <tbody>
                  ${productDetails}
                </tbody>
              </table>
            </td>
          </tr>

          <!-- Grand Total -->
          <tr>
            <td style="padding:20px; text-align:right; font-size:16px;">
              <strong>Grand Total: ₹${formatPrice(invoice.totalInvoiceValue)}</strong>
            </td>
          </tr>

          <!-- Notes -->
          <tr>
            <td style="padding:20px; font-size:14px; color:#555;">
              Thank you for your business! 🎉<br>
              For any queries, contact
              <a href="mailto:wigrogreentechinvoice@gmail.com" style="color:#0d6efd; text-decoration:none;">wigrogreentechinvoice@gmail.com</a>.
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#f0f2f5; padding:15px; text-align:center; font-size:12px; color:#777;">
              © ${new Date().getFullYear()} Wigro Green Tech· 310E, AA Builders Complex, Sivakasi Road, Malli, Srivilliputtur - 626141<br>
              This is an automated invoice email. Please do not reply.
            </td>
          </tr>
        </table>
      </div>
    `
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    console.log(`✅ Invoice email sent to ${to} (messageId: ${info.messageId})`);
    return info;
  } catch (err) {
    console.error(`❌ Failed to send invoice email to ${to}:`, err.message);
    throw err;
  }
}

module.exports = { sendInvoiceEmail };
