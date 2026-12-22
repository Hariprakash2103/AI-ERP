const mongoose = require('mongoose');
const { Schema } = mongoose;

const logoHistoryItemSchema = new Schema(
  {
    url: { type: String, required: true },
    publicId: { type: String, default: '' },
    name: { type: String, default: 'Business Logo' },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const businessSettingsSchema = new Schema(
  {
    key: { type: String, unique: true, default: 'DEFAULT' },
    businessName: {
      type: String,
      trim: true,
      default: () => process.env.COMPANY_NAME || 'WIGRO GREEN TECH',
    },
    businessSubtitle: {
      type: String,
      trim: true,
      default: () => process.env.COMPANY_SUBTITLE || '(Your One-Stop, Well Equipped Agro Clinic)',
    },
    address: {
      type: String,
      trim: true,
      default: () =>
        process.env.COMPANY_ADDRESS ||
        '310E, AA Builders Complex, Sivakasi Road, Malli, Srivilliputtur - 626141',
    },
    phone: {
      type: String,
      trim: true,
      default: () => process.env.COMPANY_PHONE || '63830 26582, 94882 35216',
    },
    email: {
      type: String,
      trim: true,
      default: () => process.env.COMPANY_EMAIL || 'wigrogreentech@gmail.com',
    },
    gstin: {
      type: String,
      trim: true,
      default: () => process.env.COMPANY_GST || '33GFTPP1334G1Z9',
    },
    logoUrl: { type: String, trim: true, default: '' },
    logoPublicId: { type: String, trim: true, default: '' },
    logoSource: {
      type: String,
      enum: ['default', 'cloudinary'],
      default: 'default',
    },
    logoHistory: { type: [logoHistoryItemSchema], default: [] },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('BusinessSettings', businessSettingsSchema);
