const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const cloudinary = require('cloudinary').v2;
const BusinessSettings = require('../models/businessSettings.model');

const DEFAULT_LOGO_LOCAL_PATH = path.join(__dirname, '../public/logo.jpeg');
const DEFAULT_LOGO_PUBLIC_URL = 'assets/logo.png';
const CLOUDINARY_FOLDER = 'ai-erp/business-logos';
const DEFAULT_BUSINESS_NAME = 'WIGRO GREEN TECH';

let cachedSettings = null;
let cachedAt = 0;
const CACHE_TTL_MS = 30 * 1000;
const logoBufferCache = new Map();

function getDefaultSettings() {
  return {
    key: 'DEFAULT',
    businessName: process.env.COMPANY_NAME || DEFAULT_BUSINESS_NAME,
    businessSubtitle: process.env.COMPANY_SUBTITLE || '(Your One-Stop, Well Equipped Agro Clinic)',
    address:
      process.env.COMPANY_ADDRESS ||
      '310E, AA Builders Complex, Sivakasi Road, Malli, Srivilliputtur - 626141',
    phone: process.env.COMPANY_PHONE || '63830 26582, 94882 35216',
    email: process.env.COMPANY_EMAIL || 'wigrogreentech@gmail.com',
    gstin: process.env.COMPANY_GST || '33GFTPP1334G1Z9',
    logoUrl: '',
    logoPublicId: '',
    logoSource: 'default',
    logoHistory: [],
    defaultLogoUrl: DEFAULT_LOGO_PUBLIC_URL,
  };
}

function invalidateCache() {
  cachedSettings = null;
  cachedAt = 0;
}

function getCloudinaryCredentials() {
  return {
    cloud_name: String(process.env.CLOUDINARY_CLOUD_NAME || '').trim(),
    api_key: String(process.env.CLOUDINARY_API_KEY || '').trim(),
    api_secret: String(process.env.CLOUDINARY_API_SECRET || '').trim(),
  };
}

function isCloudinaryConfigured() {
  const { cloud_name, api_key, api_secret } = getCloudinaryCredentials();
  return Boolean(cloud_name && api_key && api_secret);
}

function configureCloudinary() {
  const { cloud_name, api_key, api_secret } = getCloudinaryCredentials();
  if (!cloud_name || !api_key || !api_secret) return false;
  cloudinary.config({
    cloud_name,
    api_key,
    api_secret,
    secure: true,
  });
  return true;
}

function normalizeSettingsDoc(doc) {
  const defaults = getDefaultSettings();
  if (!doc) return defaults;
  return {
    key: doc.key || 'DEFAULT',
    businessName: doc.businessName || defaults.businessName,
    businessSubtitle:
      doc.businessSubtitle !== undefined && doc.businessSubtitle !== null
        ? doc.businessSubtitle
        : defaults.businessSubtitle,
    address: doc.address || defaults.address,
    phone: doc.phone || defaults.phone,
    email: doc.email || defaults.email,
    gstin: doc.gstin !== undefined && doc.gstin !== null ? doc.gstin : defaults.gstin,
    logoUrl: doc.logoUrl || '',
    logoPublicId: doc.logoPublicId || '',
    logoSource: doc.logoSource === 'cloudinary' && doc.logoUrl ? 'cloudinary' : 'default',
    logoHistory: Array.isArray(doc.logoHistory) ? doc.logoHistory : [],
    defaultLogoUrl: DEFAULT_LOGO_PUBLIC_URL,
    updatedAt: doc.updatedAt || null,
  };
}

async function getBusinessSettings({ forceRefresh = false } = {}) {
  if (!forceRefresh && cachedSettings && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedSettings;
  }

  // Safely fall back when MongoDB isn't connected (e.g., unit tests or startup race)
  if (mongoose.connection.readyState !== 1) {
    return getDefaultSettings();
  }

  try {
    const doc = await BusinessSettings.findOne({ key: 'DEFAULT' }).lean();
    cachedSettings = normalizeSettingsDoc(doc);
    cachedAt = Date.now();
    return cachedSettings;
  } catch (err) {
    console.error('[BusinessSettings] Failed to read settings from DB:', err.message);
    return getDefaultSettings();
  }
}

function getPublicBranding(settings) {
  const s = settings || getDefaultSettings();
  return {
    businessName: s.businessName || DEFAULT_BUSINESS_NAME,
    logoUrl: s.logoSource === 'cloudinary' && s.logoUrl ? s.logoUrl : DEFAULT_LOGO_PUBLIC_URL,
    logoSource: s.logoSource === 'cloudinary' && s.logoUrl ? 'cloudinary' : 'default',
    defaultLogoUrl: DEFAULT_LOGO_PUBLIC_URL,
  };
}

function toSnapshot(settings) {
  const s = settings || getDefaultSettings();
  return {
    businessName: s.businessName || DEFAULT_BUSINESS_NAME,
    businessSubtitle: s.businessSubtitle || '',
    address: s.address || '',
    phone: s.phone || '',
    email: s.email || '',
    gstin: s.gstin || '',
    logoUrl: s.logoSource === 'cloudinary' && s.logoUrl ? s.logoUrl : '',
    logoPublicId: s.logoSource === 'cloudinary' ? s.logoPublicId || '' : '',
    logoSource: s.logoSource === 'cloudinary' && s.logoUrl ? 'cloudinary' : 'default',
  };
}

async function listAvailableLogos(settings) {
  const s = settings || (await getBusinessSettings());
  const items = [
    {
      id: 'default-local',
      name: 'Default Project Logo',
      url: DEFAULT_LOGO_PUBLIC_URL,
      publicId: '',
      source: 'default',
    },
  ];
  const seen = new Set([DEFAULT_LOGO_PUBLIC_URL]);

  // Add previously uploaded business logos recorded in MongoDB
  for (const h of s.logoHistory || []) {
    if (!h?.url) continue;
    const key = h.publicId || h.url;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      id: h.publicId || h.url,
      name: h.name || 'Uploaded Business Logo',
      url: h.url,
      publicId: h.publicId || '',
      source: 'cloudinary',
      uploadedAt: h.uploadedAt || null,
    });
  }

  // Optionally enrich with Cloudinary assets strictly inside business-logos folder
  if (configureCloudinary()) {
    try {
      const result = await cloudinary.api.resources({
        type: 'upload',
        prefix: `${CLOUDINARY_FOLDER}/`,
        max_results: 30,
        resource_type: 'image',
      });
      for (const r of result.resources || []) {
        const key = r.public_id || r.secure_url;
        if (!r.secure_url || seen.has(key)) continue;
        seen.add(key);
        items.push({
          id: r.public_id,
          name: r.display_name || path.basename(r.public_id || 'Business Logo'),
          url: r.secure_url,
          publicId: r.public_id,
          source: 'cloudinary',
          uploadedAt: r.created_at || null,
        });
      }
    } catch (err) {
      // Non-fatal: still return local + MongoDB history
      console.warn('[BusinessSettings] Cloudinary logo list unavailable:', err.message);
    }
  }

  return items;
}

function isValidImageBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // JPEG magic bytes: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }
  // WEBP magic bytes: RIFF....WEBP
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function getImageDimensionsFromBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24) return null;

  // PNG: IHDR chunk width/height at offset 16..24 (big-endian uint32)
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    const width = buffer.readUInt32BE(16);
    const height = buffer.readUInt32BE(20);
    if (width > 0 && height > 0) return { width, height };
  }

  // JPEG: scan SOF markers
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset < buffer.length - 9) {
      if (buffer[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = buffer[offset + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        const height = buffer.readUInt16BE(offset + 5);
        const width = buffer.readUInt16BE(offset + 7);
        if (width > 0 && height > 0) return { width, height };
        return null;
      }
      const segLen = buffer.readUInt16BE(offset + 2);
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
  }
  return null;
}

function getLocalDefaultLogoBuffer() {
  if (fs.existsSync(DEFAULT_LOGO_LOCAL_PATH)) {
    return fs.readFileSync(DEFAULT_LOGO_LOCAL_PATH);
  }
  return null;
}

async function loadLogoBuffer(settings) {
  const s = settings || {};
  const logoUrl = s.logoSource === 'cloudinary' && s.logoUrl ? String(s.logoUrl) : '';

  if (logoUrl && /^https?:\/\//i.test(logoUrl)) {
    // Request PNG/JPEG format from Cloudinary so PDFKit can always decode WebP uploads cleanly
    let fetchUrl = logoUrl;
    if (fetchUrl.includes('res.cloudinary.com') && /\.webp(\?|$)/i.test(fetchUrl)) {
      fetchUrl = fetchUrl.replace(/\.webp(\?|$)/i, '.png$1');
    }

    const cached = logoBufferCache.get(fetchUrl);
    if (cached && Date.now() - cached.at < 10 * 60 * 1000) {
      return cached.buffer;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const resp = await fetch(fetchUrl, { signal: controller.signal });
      clearTimeout(timeout);
      if (resp.ok) {
        const arr = await resp.arrayBuffer();
        const buf = Buffer.from(arr);
        const kind = isValidImageBuffer(buf);
        if (kind === 'png' || kind === 'jpeg') {
          logoBufferCache.set(fetchUrl, { buffer: buf, at: Date.now() });
          return buf;
        }
      }
    } catch (err) {
      console.warn('[BusinessSettings] Remote logo fetch failed, falling back to local logo:', err.message);
    }
  }

  return getLocalDefaultLogoBuffer();
}

async function uploadLogoToCloudinary(buffer, originalName) {
  if (!configureCloudinary()) {
    const err = new Error(
      'Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET on the backend.'
    );
    err.statusCode = 503;
    throw err;
  }

  const baseName = path
    .parse(String(originalName || 'logo')).name
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 40) || 'logo';

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: CLOUDINARY_FOLDER,
        resource_type: 'image',
        public_id: `logo_${Date.now()}_${baseName}`,
        overwrite: false,
        format: 'png', // ensures universal PDFKit + jsPDF + browser compatibility
        transformation: [{ width: 600, height: 600, crop: 'limit' }],
      },
      (error, result) => {
        if (error) return reject(error);
        resolve({
          url: result.secure_url,
          publicId: result.public_id,
          name: originalName || 'Business Logo',
        });
      }
    );
    stream.end(buffer);
  });
}

module.exports = {
  CLOUDINARY_FOLDER,
  DEFAULT_BUSINESS_NAME,
  DEFAULT_LOGO_LOCAL_PATH,
  DEFAULT_LOGO_PUBLIC_URL,
  getDefaultSettings,
  getBusinessSettings,
  getPublicBranding,
  toSnapshot,
  invalidateCache,
  isCloudinaryConfigured,
  listAvailableLogos,
  isValidImageBuffer,
  getImageDimensionsFromBuffer,
  loadLogoBuffer,
  uploadLogoToCloudinary,
};
