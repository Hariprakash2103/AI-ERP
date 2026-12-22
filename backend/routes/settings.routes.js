const express = require('express');
const router = express.Router();
const multer = require('multer');
const auth = require('../middleware/auth.middleware');
const authorizePermission = require('../middleware/rbac.middleware');
const auditService = require('../services/audit.service');
const { getClientIp } = require('../utils/clientIp');
const BusinessSettings = require('../models/businessSettings.model');
const {
  CLOUDINARY_FOLDER,
  DEFAULT_LOGO_PUBLIC_URL,
  getBusinessSettings,
  getPublicBranding,
  invalidateCache,
  isCloudinaryConfigured,
  listAvailableLogos,
  isValidImageBuffer,
  uploadLogoToCloudinary,
} = require('../services/businessSettings.service');

const MAX_LOGO_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GSTIN_REGEX = /^[0-9A-Za-z]{15}$/;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_LOGO_SIZE_BYTES },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      return cb(new Error('Invalid file type. Allowed formats: PNG, JPG, JPEG, WEBP.'));
    }
    cb(null, true);
  },
});

function sanitizeSettingsResponse(settings) {
  return {
    businessName: settings.businessName,
    businessSubtitle: settings.businessSubtitle || '',
    address: settings.address,
    phone: settings.phone,
    email: settings.email,
    gstin: settings.gstin,
    logoUrl: settings.logoUrl || '',
    logoPublicId: settings.logoPublicId || '',
    logoSource: settings.logoSource || 'default',
    defaultLogoUrl: DEFAULT_LOGO_PUBLIC_URL,
    effectiveLogoUrl:
      settings.logoSource === 'cloudinary' && settings.logoUrl
        ? settings.logoUrl
        : DEFAULT_LOGO_PUBLIC_URL,
    updatedAt: settings.updatedAt || null,
  };
}

// 1. Public branding endpoint (strictly limited fields for Login page; no GSTIN/address/phone/email/secrets)
router.get('/public', async (req, res) => {
  try {
    const settings = await getBusinessSettings();
    res.json(getPublicBranding(settings));
  } catch (err) {
    console.error('[Settings] GET /public error:', err.message);
    res.status(500).json({ error: 'Failed to load public branding' });
  }
});

// 2. Authenticated read (needed by all logged-in roles for pages, PDFs, and print views)
router.get('/', auth, async (req, res) => {
  try {
    const settings = await getBusinessSettings();
    res.json(sanitizeSettingsResponse(settings));
  } catch (err) {
    console.error('[Settings] GET / error:', err.message);
    res.status(500).json({ error: 'Failed to load business settings' });
  }
});

// 3. List selectable logos (local default + existing business Cloudinary logos)
router.get('/logos', auth, authorizePermission('settings.view'), async (req, res) => {
  try {
    const settings = await getBusinessSettings({ forceRefresh: true });
    const logos = await listAvailableLogos(settings);
    res.json({
      logos,
      cloudinaryConfigured: isCloudinaryConfigured(),
    });
  } catch (err) {
    console.error('[Settings] GET /logos error:', err.message);
    res.status(500).json({ error: 'Failed to list available logos' });
  }
});

// 4. Update business details & active logo selection
router.put('/', auth, authorizePermission('settings.update'), async (req, res) => {
  try {
    const {
      businessName,
      businessSubtitle,
      address,
      phone,
      email,
      gstin,
      logoUrl,
      logoPublicId,
      logoSource,
    } = req.body || {};

    const cleanName = String(businessName ?? '').trim();
    const cleanAddress = String(address ?? '').trim();
    const cleanPhone = String(phone ?? '').trim();
    const cleanEmail = String(email ?? '').trim();
    const cleanGstin = String(gstin ?? '').trim().toUpperCase();

    if (!cleanName || cleanName.length < 2 || cleanName.length > 120) {
      return res.status(400).json({ error: 'Business name is required (2–120 characters).' });
    }
    if (!cleanAddress || cleanAddress.length < 5 || cleanAddress.length > 300) {
      return res.status(400).json({ error: 'Business address is required (5–300 characters).' });
    }
    if (!cleanPhone || cleanPhone.length < 6 || cleanPhone.length > 60) {
      return res.status(400).json({ error: 'Valid phone number is required.' });
    }
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ error: 'Valid email address is required.' });
    }
    if (cleanGstin && !GSTIN_REGEX.test(cleanGstin)) {
      return res.status(400).json({ error: 'GSTIN must be exactly 15 alphanumeric characters.' });
    }

    const existing = await BusinessSettings.findOne({ key: 'DEFAULT' }).lean();
    const update = {
      businessName: cleanName,
      address: cleanAddress,
      phone: cleanPhone,
      email: cleanEmail,
      gstin: cleanGstin,
      updatedBy: req.user._id,
    };

    if (businessSubtitle !== undefined) {
      update.businessSubtitle = String(businessSubtitle ?? '').trim().slice(0, 160);
    }

    // Optional logo selection update (default project logo or an existing authorized Cloudinary logo)
    if (logoSource !== undefined || logoUrl !== undefined) {
      const requestedSource = logoSource === 'cloudinary' ? 'cloudinary' : 'default';
      if (requestedSource === 'default') {
        update.logoSource = 'default';
        update.logoUrl = '';
        update.logoPublicId = '';
      } else {
        const cleanLogoUrl = String(logoUrl ?? '').trim();
        const cleanPublicId = String(logoPublicId ?? '').trim();
        if (!/^https:\/\/res\.cloudinary\.com\//i.test(cleanLogoUrl)) {
          return res.status(400).json({ error: 'Selected logo must be a valid HTTPS Cloudinary image URL.' });
        }
        // Restrict selection to this business's logo folder / existing history to prevent cross-asset misuse
        const historyMatch = (existing?.logoHistory || []).some(
          (h) => h.url === cleanLogoUrl || (cleanPublicId && h.publicId === cleanPublicId)
        );
        const inBusinessFolder = cleanPublicId.startsWith(`${CLOUDINARY_FOLDER}/`);
        const isCurrentLogo = existing?.logoUrl === cleanLogoUrl;
        if (!historyMatch && !inBusinessFolder && !isCurrentLogo) {
          return res.status(403).json({ error: 'Selected logo is not authorized for this business.' });
        }
        update.logoSource = 'cloudinary';
        update.logoUrl = cleanLogoUrl;
        update.logoPublicId = cleanPublicId;
      }
    }

    const updated = await BusinessSettings.findOneAndUpdate(
      { key: 'DEFAULT' },
      { $set: update, $setOnInsert: { key: 'DEFAULT' } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();

    invalidateCache();

    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'SETTINGS_UPDATED',
      module: 'SETTINGS',
      description: `Updated business settings for ${cleanName}`,
      status: 'SUCCESS',
      severity: 'MEDIUM',
      ipAddress: getClientIp(req),
      userAgent: req.headers['user-agent'],
    });

    res.json(sanitizeSettingsResponse(updated));
  } catch (err) {
    console.error('[Settings] PUT / error:', err.message);
    res.status(500).json({ error: 'Failed to save business settings' });
  }
});

// 5. Upload a new logo to Cloudinary and activate it only after both upload & DB save succeed
router.post('/logo/upload', auth, authorizePermission('settings.update'), (req, res) => {
  upload.single('logo')(req, res, async (multerErr) => {
    if (multerErr) {
      const msg =
        multerErr.code === 'LIMIT_FILE_SIZE'
          ? 'Logo file must be 2 MB or smaller.'
          : multerErr.message || 'Invalid logo upload.';
      return res.status(400).json({ error: msg });
    }

    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Please choose an image file to upload.' });
    }

    if (!isCloudinaryConfigured()) {
      return res.status(503).json({
        error:
          'Cloudinary is not configured on the backend. Please configure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.',
      });
    }

    const detectedType = isValidImageBuffer(req.file.buffer);
    if (!detectedType) {
      return res.status(400).json({ error: 'Uploaded file is not a valid PNG, JPEG, or WEBP image.' });
    }

    try {
      const uploaded = await uploadLogoToCloudinary(req.file.buffer, req.file.originalname);

      const current = await BusinessSettings.findOne({ key: 'DEFAULT' }).lean();
      const history = Array.isArray(current?.logoHistory) ? [...current.logoHistory] : [];
      if (!history.some((h) => h.publicId === uploaded.publicId || h.url === uploaded.url)) {
        history.unshift({
          url: uploaded.url,
          publicId: uploaded.publicId,
          name: uploaded.name,
          uploadedAt: new Date(),
        });
      }

      const updated = await BusinessSettings.findOneAndUpdate(
        { key: 'DEFAULT' },
        {
          $set: {
            logoUrl: uploaded.url,
            logoPublicId: uploaded.publicId,
            logoSource: 'cloudinary',
            logoHistory: history.slice(0, 20),
            updatedBy: req.user._id,
          },
          $setOnInsert: { key: 'DEFAULT' },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      ).lean();

      invalidateCache();

      await auditService.log({
        actorUserId: req.user._id,
        actorName: req.user.username,
        action: 'BUSINESS_LOGO_UPLOADED',
        module: 'SETTINGS',
        description: `Uploaded new business logo (${uploaded.publicId})`,
        status: 'SUCCESS',
        severity: 'MEDIUM',
        ipAddress: getClientIp(req),
        userAgent: req.headers['user-agent'],
      });

      res.json({
        settings: sanitizeSettingsResponse(updated),
        logo: {
          id: uploaded.publicId,
          name: uploaded.name,
          url: uploaded.url,
          publicId: uploaded.publicId,
          source: 'cloudinary',
        },
      });
    } catch (err) {
      console.error('[Settings] POST /logo/upload error:', err.message);
      const code = err.statusCode || 500;
      res.status(code).json({
        error: code === 503 ? err.message : 'Failed to upload logo. Existing active logo was kept.',
      });
    }
  });
});

module.exports = router;
