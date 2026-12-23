/**
 * Single, explicit production administrator & RBAC seeding script.
 *
 * Run explicitly via:
 *   npm run seed:admin
 *
 * Environment variables (source of truth on every execution):
 *   MONGO_URI       - MongoDB Atlas connection string (must target database "Ai-ERP")
 *   ADMIN_USERNAME  - Desired admin username
 *   ADMIN_PASSWORD  - Desired admin password (hashed once via User pre-save hook)
 *   ADMIN_NAME      - Desired admin display name
 *   ADMIN_EMAIL     - Desired admin email
 *
 * Guarantees:
 *   - Refuses to modify any database whose name is not exactly "Ai-ERP".
 *   - Reuses SYSTEM_PERMISSIONS from utils/rbacSeeder.js without creating demo users.
 *   - Upserts the single SUPER_ADMIN role (ACTIVE, isSystemRole: true) with all permissions.
 *   - Safely migrates the existing production admin when username/name/email/password change.
 *   - Stops on ambiguity or conflict with non-admin users.
 *   - Never prints passwords, hashes, MONGO_URI, JWT_SECRET, or tokens.
 */

require('dotenv').config();
const mongoose = require('mongoose');
const Permission = require('./models/permission.model');
const Role = require('./models/role.model');
const User = require('./models/user.model');
const { SYSTEM_PERMISSIONS } = require('./utils/rbacSeeder');

const EXPECTED_DB_NAME = 'Ai-ERP';

function isAdminAccount(userDoc, superAdminRoleId) {
  if (!userDoc) return false;
  if (userDoc.role === 'admin') return true;
  if (Array.isArray(userDoc.roles)) {
    return userDoc.roles.some((r) => String(r && r._id ? r._id : r) === String(superAdminRoleId));
  }
  return false;
}

function getRequiredConfig(env = process.env) {
  const mongoUri = (env.MONGO_URI || '').trim();
  const username = (env.ADMIN_USERNAME || '').trim();
  const password = env.ADMIN_PASSWORD;
  const name = (env.ADMIN_NAME || '').trim();
  const email = (env.ADMIN_EMAIL || '').trim();

  const missing = [];
  if (!mongoUri) missing.push('MONGO_URI');
  if (!username) missing.push('ADMIN_USERNAME');
  if (typeof password !== 'string' || password.length === 0) missing.push('ADMIN_PASSWORD');
  if (!name) missing.push('ADMIN_NAME');
  if (!email) missing.push('ADMIN_EMAIL');

  if (missing.length > 0) {
    throw new Error(`Missing required environment variable(s): ${missing.join(', ')}`);
  }

  return { mongoUri, username, password, name, email };
}

async function resolveExistingAdmin({ username, email, superAdminRoleId }) {
  // 1. Exact match by configured username
  const byUsername = await User.findOne({ username });
  if (byUsername) {
    if (!isAdminAccount(byUsername, superAdminRoleId)) {
      throw new Error(
        `STOP: Username "${username}" already belongs to a non-admin user. Refusing to promote automatically.`
      );
    }
    return { user: byUsername, matchedBy: 'username' };
  }

  // 2. Match by configured email (e.g., when ADMIN_USERNAME was renamed)
  const byEmail = await User.findOne({ email });
  if (byEmail) {
    if (!isAdminAccount(byEmail, superAdminRoleId)) {
      throw new Error(
        `STOP: Email "${email}" already belongs to a non-admin user. Refusing to overwrite or promote automatically.`
      );
    }
    return { user: byEmail, matchedBy: 'email' };
  }

  // 3. Match existing SUPER_ADMIN holder (when both username and email changed)
  const superAdmins = await User.find({ roles: superAdminRoleId });
  if (superAdmins.length > 1) {
    throw new Error(
      `STOP: Found ${superAdmins.length} existing SUPER_ADMIN accounts (${superAdmins.map((u) => u.username).join(', ')}). Refusing to migrate ambiguously.`
    );
  }
  if (superAdmins.length === 1) {
    return { user: superAdmins[0], matchedBy: 'SUPER_ADMIN role' };
  }

  // 4. Fallback: match single legacy admin account (role === 'admin')
  const legacyAdmins = await User.find({ role: 'admin' });
  if (legacyAdmins.length > 1) {
    throw new Error(
      `STOP: Found ${legacyAdmins.length} existing admin accounts (${legacyAdmins.map((u) => u.username).join(', ')}). Refusing to migrate ambiguously.`
    );
  }
  if (legacyAdmins.length === 1) {
    return { user: legacyAdmins[0], matchedBy: 'legacy admin role' };
  }

  return { user: null, matchedBy: null };
}

async function seedProductionAdmin() {
  let config;
  try {
    config = getRequiredConfig(process.env);
  } catch (err) {
    console.error(`STOP: ${err.message}`);
    process.exit(1);
  }

  if (!User.schema.path('roles') || !User.schema.path('password') || !Role.schema.path('code')) {
    console.error('STOP: Incompatible User or Role schema.');
    process.exit(1);
  }

  try {
    await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10000 });

    const dbName = mongoose.connection.name;
    if (dbName !== EXPECTED_DB_NAME) {
      console.error(
        `STOP: Connected database is "${dbName}", expected "${EXPECTED_DB_NAME}". No changes made.`
      );
      process.exitCode = 1;
      return;
    }
    console.log(`Connected DB: ${dbName}`);

    // 1. Upsert canonical SYSTEM_PERMISSIONS by unique key (no demo users)
    for (const perm of SYSTEM_PERMISSIONS) {
      await Permission.findOneAndUpdate(
        { key: perm.key },
        { ...perm, status: perm.status || 'ACTIVE' },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }
    console.log(`Permissions initialized: ${SYSTEM_PERMISSIONS.length}`);

    // 2. Upsert the single SUPER_ADMIN role
    const superAdminRole = await Role.findOneAndUpdate(
      { code: 'SUPER_ADMIN' },
      {
        name: 'Super Admin',
        code: 'SUPER_ADMIN',
        description:
          'Full system control. Access to all modules, security logs, settings, and user accounts.',
        permissions: SYSTEM_PERMISSIONS.map((p) => p.key),
        status: 'ACTIVE',
        isSystemRole: true,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    console.log('SUPER_ADMIN role: ready');

    // 3. Resolve existing production admin safely (supports username/name/email/password migration)
    const { user: existingAdmin, matchedBy } = await resolveExistingAdmin({
      username: config.username,
      email: config.email,
      superAdminRoleId: superAdminRole._id,
    });

    if (existingAdmin) {
      // Ensure new username / email do not collide with any other user document
      const usernameConflict = await User.findOne({
        username: config.username,
        _id: { $ne: existingAdmin._id },
      });
      if (usernameConflict) {
        throw new Error(
          `STOP: Username "${config.username}" already belongs to another user. No changes made.`
        );
      }

      const emailConflict = await User.findOne({
        email: config.email,
        _id: { $ne: existingAdmin._id },
      });
      if (emailConflict) {
        throw new Error(
          `STOP: Email "${config.email}" already belongs to another user. No changes made.`
        );
      }

      const renamed = existingAdmin.username !== config.username;
      const previousUsername = existingAdmin.username;

      existingAdmin.username = config.username;
      existingAdmin.email = config.email;
      existingAdmin.name = config.name;
      existingAdmin.password = config.password; // hashed ONCE by User pre('save') hook
      existingAdmin.role = 'admin';
      existingAdmin.status = 'ACTIVE';
      existingAdmin.roles = [superAdminRole._id];
      existingAdmin.failedLoginAttempts = 0;
      existingAdmin.lockedUntil = null;

      await existingAdmin.save();

      console.log(
        renamed
          ? `Admin user: migrated (${previousUsername} -> ${config.username}, matched by ${matchedBy})`
          : `Admin user: updated (${config.username}, matched by ${matchedBy})`
      );
      console.log(`Admin status: ${existingAdmin.status}`);
      console.log(`Admin role: ${existingAdmin.role}`);
      console.log(`Admin RBAC role: ${superAdminRole.code}`);
    } else {
      const newAdmin = new User({
        username: config.username,
        email: config.email,
        name: config.name,
        password: config.password, // hashed ONCE by User pre('save') hook
        role: 'admin',
        status: 'ACTIVE',
        roles: [superAdminRole._id],
        failedLoginAttempts: 0,
        lockedUntil: null,
      });

      await newAdmin.save();

      console.log(`Admin user: created (${config.username})`);
      console.log(`Admin status: ${newAdmin.status}`);
      console.log(`Admin role: ${newAdmin.role}`);
      console.log(`Admin RBAC role: ${superAdminRole.code}`);
    }
  } catch (err) {
    console.error(err && err.message ? err.message : 'Admin seeding failed');
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect().catch(() => {});
    }
  }
}

if (require.main === module) {
  seedProductionAdmin();
}

module.exports = {
  EXPECTED_DB_NAME,
  getRequiredConfig,
  isAdminAccount,
  resolveExistingAdmin,
  seedProductionAdmin,
};
