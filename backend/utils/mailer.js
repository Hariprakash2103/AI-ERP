const { google } = require('googleapis');
const crypto = require('crypto');
const { getBusinessSettings, getDefaultSettings } = require('../services/businessSettings.service');
require('dotenv').config();

// Gmail API OAuth2 configuration (uses HTTPS — works on Render where outbound SMTP is blocked).
// Required environment variables:
//   EMAIL_USER=youraccount@gmail.com          (sender Gmail address; do NOT name it USER on Linux/Render)
//   GMAIL_CLIENT_ID=<OAuth 2.0 Client ID>
//   GMAIL_CLIENT_SECRET=<OAuth 2.0 Client Secret>
//   GMAIL_REFRESH_TOKEN=<OAuth 2.0 Refresh Token scoped to https://www.googleapis.com/auth/gmail.send>
// Optional:
//   GMAIL_REDIRECT_URI=https://developers.google.com/oauthplayground
//   COMPANY_LOGO_URL=https://res.cloudinary.com/.../logo.png
const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const DEFAULT_REDIRECT_URI = 'https://developers.google.com/oauthplayground';

function isEmailConfigured() {
  return Boolean(
    process.env.EMAIL_USER &&
    process.env.GMAIL_CLIENT_ID &&
    process.env.GMAIL_CLIENT_SECRET &&
    process.env.GMAIL_REFRESH_TOKEN
  );
}

let cachedGmailClient = null;

function getGmailClient() {
  if (!isEmailConfigured()) {
    throw new Error(
      'Gmail API credentials not configured (required: EMAIL_USER, GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN)'
    );
  }
  if (!cachedGmailClient) {
    const oauth2Client = new google.auth.OAuth2(
      process.env.GMAIL_CLIENT_ID,
      process.env.GMAIL_CLIENT_SECRET,
      process.env.GMAIL_REDIRECT_URI || DEFAULT_REDIRECT_URI
    );
    oauth2Client.setCredentials({
      refresh_token: process.env.GMAIL_REFRESH_TOKEN,
    });
    cachedGmailClient = google.gmail({ version: 'v1', auth: oauth2Client });
  }
  return cachedGmailClient;
}

function encodeHeaderValue(str) {
  const value = String(str ?? '').replace(/[\r\n]+/g, ' ');
  return /^[\x20-\x7E]*$/.test(value)
    ? value
    : `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}

function wrapBase64(b64) {
  return b64.replace(/(.{76})/g, '$1\r\n').trim();
}

function buildRawMimeMessage({ from, to, subject, html, text, attachments = [] }) {
  const cleanTo = String(to).replace(/[\r\n]+/g, '');
  const cleanFrom = from || `"Wigro Green Tech" <${process.env.EMAIL_USER}>`;
  const headers = [
    `From: ${cleanFrom}`,
    `To: ${cleanTo}`,
    `Subject: ${encodeHeaderValue(subject)}`,
    'MIME-Version: 1.0',
  ];

  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
  const bodyContent = html != null ? String(html) : String(text || '');
  const bodyContentType = html != null ? 'text/html; charset=UTF-8' : 'text/plain; charset=UTF-8';

  if (!hasAttachments) {
    headers.push(`Content-Type: ${bodyContentType}`);
    headers.push('Content-Transfer-Encoding: base64');
    return `${headers.join('\r\n')}\r\n\r\n${wrapBase64(Buffer.from(bodyContent, 'utf8').toString('base64'))}`;
  }

  const boundary = `boundary_${crypto.randomBytes(12).toString('hex')}`;
  headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);

  const parts = [
    `--${boundary}\r\n` +
      `Content-Type: ${bodyContentType}\r\n` +
      `Content-Transfer-Encoding: base64\r\n\r\n` +
      `${wrapBase64(Buffer.from(bodyContent, 'utf8').toString('base64'))}`,
  ];

  for (const att of attachments) {
    if (!att || !att.content) continue;
    const filename = String(att.filename || 'attachment').replace(/["\r\n]/g, '_');
    const contentType = att.contentType || 'application/octet-stream';
    const contentBuffer = Buffer.isBuffer(att.content)
      ? att.content
      : Buffer.from(att.content, att.encoding || 'base64');
    parts.push(
      `--${boundary}\r\n` +
        `Content-Type: ${contentType}; name="${filename}"\r\n` +
        `Content-Disposition: attachment; filename="${filename}"\r\n` +
        `Content-Transfer-Encoding: base64\r\n\r\n` +
        `${wrapBase64(contentBuffer.toString('base64'))}`
    );
  }

  return `${headers.join('\r\n')}\r\n\r\n${parts.join('\r\n')}\r\n--${boundary}--`;
}

async function sendEmail({ from, to, subject, html, text, attachments = [] }) {
  if (!to) {
    throw new Error('sendEmail: "to" address is required');
  }
  const gmail = getGmailClient();
  const rawMessage = buildRawMimeMessage({ from, to, subject, html, text, attachments });
  const encodedRaw = Buffer.from(rawMessage, 'utf8').toString('base64url');

  const res = await gmail.users.messages.send({
    userId: 'me',
    requestBody: { raw: encodedRaw },
  });

  return { messageId: res.data?.id || '' };
}

if (process.env.NODE_ENV !== 'test') {
  if (isEmailConfigured()) {
    console.log(`✅ Gmail API email client configured (scope: ${GMAIL_SCOPE})`);
  } else {
    console.warn('⚠️ Gmail API credentials incomplete (EMAIL_USER, GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN). Outgoing emails will be skipped.');
  }
}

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

  const biz = { ...getDefaultSettings(), ...(invoice.businessSnapshot?.businessName ? invoice.businessSnapshot : await getBusinessSettings()) };
  const logoSrc = (biz.logoSource === 'cloudinary' && biz.logoUrl) ? biz.logoUrl : (process.env.COMPANY_LOGO_URL || '');
  const senderName = String(biz.businessName || 'Wigro Green Tech').replace(/["\r\n]/g, '');

  const mailOptions = {
    from: `"${senderName}" <${process.env.EMAIL_USER}>`,
    to,
    subject: `Invoice #${invoice.invoiceNo} - ${senderName}`,
    html: `
      <div style="font-family: Arial, sans-serif; background:#f5f6fa; padding:20px;">
        <table style="max-width:700px; margin:auto; background:#fff; border-radius:10px; overflow:hidden; box-shadow:0 4px 20px rgba(0,0,0,0.1); width:100%;">
          <!-- Header -->
          <tr>
            <td style="background:#0d6efd; padding:20px; text-align:center; color:#fff;">
              ${logoSrc ? `<img src="${logoSrc}" alt="${senderName}" style="max-height:50px; margin-bottom:10px;">` : ''}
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
              <a href="mailto:${biz.email || 'wigrogreentechinvoice@gmail.com'}" style="color:#0d6efd; text-decoration:none;">${biz.email || 'wigrogreentechinvoice@gmail.com'}</a>.
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#f0f2f5; padding:15px; text-align:center; font-size:12px; color:#777;">
              © ${new Date().getFullYear()} ${biz.businessName} · ${biz.address}<br>
              This is an automated invoice email. Please do not reply.
            </td>
          </tr>
        </table>
      </div>
    `
  };

  try {
    const info = await sendEmail(mailOptions);
    console.log(`✅ Invoice email sent to ${to} (messageId: ${info.messageId})`);
    return info;
  } catch (err) {
    console.error(`❌ Failed to send invoice email to ${to}:`, err.message);
    throw err;
  }
}

module.exports = { sendInvoiceEmail, sendEmail, isEmailConfigured };
