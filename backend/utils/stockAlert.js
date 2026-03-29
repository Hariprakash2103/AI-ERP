const nodemailer = require('nodemailer');
const Supplier = require('../models/supplier.model');
const Purchase = require('../models/purchase.model');
require('dotenv').config();

async function checkLowStock(product) {
  if (product.qty <= product.minQty) {
    // 1️⃣ Find purchases for this product
    const purchases = await Purchase.find({ 'products.productId': product._id })
      .sort({ 'products.purchasePrice': 1 }) // sort by purchase price ascending
      .limit(5)
      .lean();

    // 2️⃣ Extract supplier IDs and price
    const supplierData = [];
    for (let p of purchases) {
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
    const topSuppliers = supplierData.map(s => {
      const supplier = supplierList.find(sup => sup._id.toString() === s.supplierId.toString());
      return supplier ? `${supplier.name} - ₹${s.price} - ${supplier.contact}` : null;
    }).filter(Boolean);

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
      ${topSuppliers.map(s => `<li>${s}</li>`).join('')}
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
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: process.env.USER,
        pass: process.env.PASS,
      },
    });

    await transporter.sendMail({
      from: process.env.USER,
      to: 'wigrogreentechinvoice@gmail.com',
      subject: `Low Stock Alert: ${product.itemName}`,
      html: htmlMessage,
    });

    console.log(`Low stock alert sent for ${product.itemName}`);
  }
}

module.exports = checkLowStock;
