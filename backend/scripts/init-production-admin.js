/**
 * Safe one-time production bootstrap script (Option B).
 *
 * Initializes ONLY:
 *   1. SYSTEM_PERMISSIONS (from utils/rbacSeeder.js)
 *   2. SUPER_ADMIN role (status: ACTIVE, isSystemRole: true)
 *   3. Single admin user linked to SUPER_ADMIN
 *
 * Does NOT create demo users (manager1, staff1, inventory1, accountant1).
 * Does NOT hardcode or print passwords, hashes, MONGO_URI, JWT_SECRET, or tokens.
 *
 * Usage (Render -> ai-erp-mx15 -> Shell):
 *   read -s -p "Enter new admin password: " ADMIN_PASSWORD && echo
 *   export ADMIN_USERNAME=admin
 *   export ADMIN_EMAIL=admin@wigrogreentech.com
 *   export ADMIN_PASSWORD
 *   node scripts/init-production-admin.js
 *   unset ADMIN_PASSWORD
 */

require('dotenv').config();
const mongoose = require('mongoose');
const Permission = require('../models/permission.model');
const Role = require('../models/role.model');
const User = require('../models/user.model');
const { SYSTEM_PERMISSIONS } = require('../utils/rbacSeeder');

const EXPECTED_DB_NAME = 'Ai-ERP';

async function main() {
  const mongoUri = (process.env.MONGO_URI || '').trim();
  if (!mongoUri) {
    console.error('STOP: MONGO_URI environment variable is missing.');
    process.exit(1);
  }

  const username = (process.env.ADMIN_USERNAME || 'admin').trim();
  const email = (process.env.ADMIN_EMAIL || 'admin@wigrogreentech.com').trim();
  const password = process.env.ADMIN_PASSWORD;

  if (!username) {
    console.error('STOP: ADMIN_USERNAME must not be empty.');
    process.exit(1);
  }
  if (!email) {
    console.error('STOP: ADMIN_EMAIL must not be empty.');
    process.exit(1);
  }
  if (typeof password !== 'string' || password.length === 0) {
    console.error('STOP: ADMIN_PASSWORD environment variable is required.');
    process.exit(1);
  }

  // Verify User and Role schemas match expected RBAC contract
  if (!User.schema.path('roles') || !User.schema.path('password') || !Role.schema.path('code')) {
    console.error('STOP: Incompatible User or Role schema.');
    process.exit(1);
  }

  try {
    await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 10000 });

    const dbName = mongoose.connection.name;
    if (dbName !== EXPECTED_DB_NAME) {
      console.error(
        `STOP: Connected database is "${dbName}", expected "${EXPECTED_DB_NAME}". No changes made.`
      );
      process.exitCode = 1;
      return;
    }
    console.log(`Connected DB: ${dbName}`);

    // 1. Upsert SYSTEM_PERMISSIONS only (do NOT call rbacSeeder.seed() — avoids creating demo users)
    for (const perm of SYSTEM_PERMISSIONS) {
      await Permission.findOneAndUpdate(
        { key: perm.key },
        { ...perm, status: perm.status || 'ACTIVE' },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }
    console.log(`Permissions initialized: ${SYSTEM_PERMISSIONS.length}`);

    // 2. Upsert SUPER_ADMIN role
    const superAdminRole = await Role.findOneAndUpdate(
      { code: 'SUPER_ADMIN' },
      {
        name: 'Super Admin',
        code: 'SUPER_ADMIN',
        description: 'Full system control. Access to all modules, security logs, settings, and user accounts.',
        permissions: SYSTEM_PERMISSIONS.map((p) => p.key),
        status: 'ACTIVE',
        isSystemRole: true,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    console.log('SUPER_ADMIN role: ready');

    // 3. Create or update the single admin user (password hashed once by User pre('save') hook)
    let user = await User.findOne({ username });
    let action = 'updated';

    if (!user) {
      user = new User({
        username,
        email,
        password,
        name: 'Administrator',
        role: 'admin',
        status: 'ACTIVE',
        failedLoginAttempts: 0,
        lockedUntil: null,
        roles: [superAdminRole._id],
      });
      action = 'created';
    } else {
      user.email = email;
      user.password = password;
      user.name = 'Administrator';
      user.role = 'admin';
      user.status = 'ACTIVE';
      user.failedLoginAttempts = 0;
      user.lockedUntil = null;
      user.roles = [superAdminRole._id];
    }

    await user.save();

    console.log(`Admin user: ${action}`);
    console.log(`Admin status: ${user.status}`);
    console.log(`Admin RBAC role: ${superAdminRole.code}`);
  } catch (err) {
    // Print only error message to avoid accidentally dumping connection strings or sensitive fields
    console.error('Initialization failed:', err && err.message ? err.message : 'Unknown error');
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect().catch(() => {});
    }
  }
}

main();
