const nodemailer = require('nodemailer');
const Supplier = require('../models/supplier.model'); // adjust path if needed for your project structure
const Purchase = require('../models/purchase.model'); // adjust path if needed for your project structure
require('dotenv').config();

// Reuse a single transporter instead of creating a new one on every call.
// Same fix as the invoice mailer: use EMAIL_USER / EMAIL_PASS (set both
// locally in .env AND in Render's dashboard -> Environment -- Render never
// reads your local .env file).
//
// Explicit host/port/secure (instead of `service: 'gmail'`) + short timeouts
// avoid the "Connection timeout" hangs some hosts (Render included) cause
// when blocking/throttling Gmail's default SMTP connection handling.
const transporter = nodemailer.createTransport({
  host: 'smtp.gmail.com',
  port: 465,
  secure: true,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
  connectionTimeout: 15000,
  greetingTimeout: 15000,
  socketTimeout: 15000,
});

transporter.verify((err) => {
  if (err) {
    console.error('❌ Mail transporter verification failed:', err.message);
  } else {
    console.log('✅ Mail transporter is ready to send emails');
  }
});

async function checkLowStock(product) {
  if (product.qty > product.minQty) {
    return; // stock is fine, nothing to do
  }

  try {
    // 1️⃣ Find purchases for this product
    const purchases = await Purchase.find({ 'products.productId': product._id })
      .sort({ 'products.purchasePrice': 1 }) // sort by purchase price ascending
      .limit(5)
      .lean();

    // 2️⃣ Extract supplier IDs and price
    const supplierData = [];
    for (const p of purchases) {
      const prodItem = p.products.find(pr => pr.productId.toString() === product._id.toString());
      if (prodItem) {
        supplierData.push({ supplierId: p.supplierId, price: prodItem.purchasePrice });
      }
    }

    // 3️⃣ Fetch supplier details
    const supplierList = await Supplier.find({ _id: { $in: supplierData.map(s => s.supplierId) } })
      .select('name contact')
      .lean();

    // 4️⃣ Combine supplier info with price
    const topSuppliers = supplierData
      .map(s => {
        const supplier = supplierList.find(sup => sup._id.toString() === s.supplierId.toString());
        return supplier ? `${supplier.name} - ₹${s.price} - ${supplier.contact}` : null;
      })
      .filter(Boolean);

    const supplierListHtml = topSuppliers.length
      ? topSuppliers.map(s => `<li>${s}</li>`).join('')
      : '<li>No purchase history found for this product yet.</li>';

    // 5️⃣ Build professional HTML email
    const htmlMessage = `
<div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; color: #333;">
  <div style="background-color: #D32F2F; color: #fff; padding: 15px; border-radius: 5px 5px 0 0;">
    <h2 style="margin: 0; font-size: 24px;">⚠️ Low Stock Alert: ${product.itemName}</h2>
  </div>

  <div style="padding: 20px; background-color: #f9f9f9; border-radius: 0 0 5px 5px;">
    <p>Dear Inventory Manager,</p>

    <p>The stock for the following product has reached its minimum threshold:</p>

    <table style="border-collapse: collapse; width: 100%; margin-top: 15px; font-size: 14px;">
      <thead>
        <tr style="background-color: #eeeeee; text-align: left;">
          <th style="padding: 10px; border-bottom: 1px solid #ddd;">Product Name</th>
          <th style="padding: 10px; border-bottom: 1px solid #ddd;">Product Code</th>
          <th style="padding: 10px; border-bottom: 1px solid #ddd;">Current Qty</th>
          <th style="padding: 10px; border-bottom: 1px solid #ddd;">Minimum Qty</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td style="padding: 10px; border-bottom: 1px solid #ddd;">${product.itemName}</td>
          <td style="padding: 10px; border-bottom: 1px solid #ddd;">${product.code}</td>
          <td style="padding: 10px; border-bottom: 1px solid #ddd; color: #D32F2F; font-weight: bold;">${product.qty}</td>
          <td style="padding: 10px; border-bottom: 1px solid #ddd;">${product.minQty}</td>
        </tr>
      </tbody>
    </table>

    <h3 style="margin-top: 25px; font-size: 18px; color: #1976D2;">Top Supplier Recommendations:</h3>
    <ul style="padding-left: 20px; font-size: 14px; line-height: 1.6;">
      ${supplierListHtml}
    </ul>

    <p style="margin-top: 20px;">Please take immediate action to replenish the stock.</p>

    <p>Best regards,<br/>
    <strong>Inventory Management System</strong></p>

    <hr style="border: none; border-top: 1px solid #ccc; margin: 20px 0;">
    <small style="color: #777;">This is an automated message. Please do not reply directly to this email.</small>
  </div>
</div>
`;

    // 6️⃣ Send email
    const info = await transporter.sendMail({
      from: `"Inventory Alerts" <${process.env.EMAIL_USER}>`,
      to: 'wigrogreentechinvoice@gmail.com',
      subject: `Low Stock Alert: ${product.itemName}`,
      html: htmlMessage,
    });

    console.log(`✅ Low stock alert sent for ${product.itemName} (messageId: ${info.messageId})`);
  } catch (err) {
    console.error(`❌ Failed to send low stock alert for ${product.itemName}:`, err.message);
    // Don't rethrow — a failed alert email shouldn't crash whatever
    // inventory-update flow triggered this check.
  }
}

module.exports = checkLowStock;
