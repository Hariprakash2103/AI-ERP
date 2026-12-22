const Permission = require('../models/permission.model');
const Role = require('../models/role.model');
const User = require('../models/user.model');

const SYSTEM_PERMISSIONS = [
  // Dashboard
  { key: 'dashboard.view', module: 'DASHBOARD', resource: 'dashboard', action: 'view', displayName: 'View Dashboard', category: 'Read', description: 'Access to main dashboard metrics and charts' },

  // Products
  { key: 'product.view', module: 'PRODUCTS', resource: 'product', action: 'view', displayName: 'View Products', category: 'Read', description: 'Read product catalog' },
  { key: 'product.create', module: 'PRODUCTS', resource: 'product', action: 'create', displayName: 'Create Product', category: 'Write', description: 'Add new products' },
  { key: 'product.update', module: 'PRODUCTS', resource: 'product', action: 'update', displayName: 'Update Product', category: 'Write', description: 'Modify product specifications' },
  { key: 'product.delete', module: 'PRODUCTS', resource: 'product', action: 'delete', displayName: 'Delete Product', category: 'Write', description: 'Remove products from catalog' },
  { key: 'product.export', module: 'PRODUCTS', resource: 'product', action: 'export', displayName: 'Export Products', category: 'Export', description: 'Export product list to CSV/Excel' },
  { key: 'product.download', module: 'PRODUCTS', resource: 'product', action: 'download', displayName: 'Download Products Data', category: 'Export', description: 'Download bulk product data' },
  { key: 'product.print', module: 'PRODUCTS', resource: 'product', action: 'print', displayName: 'Print Barcodes/Details', category: 'Print', description: 'Print barcodes and labels' },

  // Inventory / Stock
  { key: 'inventory.view', module: 'INVENTORY', resource: 'inventory', action: 'view', displayName: 'View Inventory', category: 'Read', description: 'View stock levels' },
  { key: 'inventory.create', module: 'INVENTORY', resource: 'inventory', action: 'create', displayName: 'Add Inventory', category: 'Write', description: 'Manually increment inventory' },
  { key: 'inventory.update', module: 'INVENTORY', resource: 'inventory', action: 'update', displayName: 'Edit Stock Entries', category: 'Write', description: 'Modify stock counts' },
  { key: 'inventory.delete', module: 'INVENTORY', resource: 'inventory', action: 'delete', displayName: 'Delete Stock Entries', category: 'Write', description: 'Remove stock records' },
  { key: 'inventory.adjust', module: 'INVENTORY', resource: 'inventory', action: 'adjust', displayName: 'Adjust Stock (Requires Approval)', category: 'Write', description: 'Propose stock modifications' },
  { key: 'inventory.export', module: 'INVENTORY', resource: 'inventory', action: 'export', displayName: 'Export Inventory', category: 'Export', description: 'Export stock logs' },
  { key: 'inventory.download', module: 'INVENTORY', resource: 'inventory', action: 'download', displayName: 'Download Inventory PDF', category: 'Export', description: 'Download stock levels PDF' },
  { key: 'inventory.print', module: 'INVENTORY', resource: 'inventory', action: 'print', displayName: 'Print Inventory', category: 'Print', description: 'Print stock levels' },

  // Purchases
  { key: 'purchase.view', module: 'PURCHASES', resource: 'purchase', action: 'view', displayName: 'View Purchases', category: 'Read', description: 'Read purchase logs' },
  { key: 'purchase.create', module: 'PURCHASES', resource: 'purchase', action: 'create', displayName: 'Create Purchase', category: 'Write', description: 'Record a new purchase order' },
  { key: 'purchase.update', module: 'PURCHASES', resource: 'purchase', action: 'update', displayName: 'Update Purchase', category: 'Write', description: 'Modify purchase records' },
  { key: 'purchase.delete', module: 'PURCHASES', resource: 'purchase', action: 'delete', displayName: 'Delete Purchase', category: 'Write', description: 'Remove purchase orders' },
  { key: 'purchase.approve', module: 'PURCHASES', resource: 'purchase', action: 'approve', displayName: 'Approve Purchase', category: 'Workflow', description: 'Approve pending purchase requests' },
  { key: 'purchase.reject', module: 'PURCHASES', resource: 'purchase', action: 'reject', displayName: 'Reject Purchase', category: 'Workflow', description: 'Reject purchase requests' },
  { key: 'purchase.export', module: 'PURCHASES', resource: 'purchase', action: 'export', displayName: 'Export Purchases', category: 'Export', description: 'Export purchases data' },
  { key: 'purchase.download', module: 'PURCHASES', resource: 'purchase', action: 'download', displayName: 'Download Purchase Bills', category: 'Export', description: 'Download supplier invoice copies' },
  { key: 'purchase.print', module: 'PURCHASES', resource: 'purchase', action: 'print', displayName: 'Print Purchase Receipts', category: 'Print', description: 'Print purchases summary' },

  // Invoices / Sales
  { key: 'invoice.view', module: 'INVOICES', resource: 'invoice', action: 'view', displayName: 'View Invoices', category: 'Read', description: 'Read sales invoices' },
  { key: 'invoice.create', module: 'INVOICES', resource: 'invoice', action: 'create', displayName: 'Create Invoice', category: 'Write', description: 'Generate a sales invoice' },
  { key: 'invoice.update', module: 'INVOICES', resource: 'invoice', action: 'update', displayName: 'Update Invoice', category: 'Write', description: 'Edit sales invoices details' },
  { key: 'invoice.delete', module: 'INVOICES', resource: 'invoice', action: 'delete', displayName: 'Delete Invoice', category: 'Write', description: 'Hard delete invoice' },
  { key: 'invoice.cancel', module: 'INVOICES', resource: 'invoice', action: 'cancel', displayName: 'Cancel Invoice (Requires Approval)', category: 'Write', description: 'Cancel an invoice (soft-delete)' },
  { key: 'invoice.export', module: 'INVOICES', resource: 'invoice', action: 'export', displayName: 'Export Invoices', category: 'Export', description: 'Export sales reports to CSV/Excel' },
  { key: 'invoice.download', module: 'INVOICES', resource: 'invoice', action: 'download', displayName: 'Download Invoices PDF', category: 'Export', description: 'Download PDF bills' },
  { key: 'invoice.print', module: 'INVOICES', resource: 'invoice', action: 'print', displayName: 'Print Invoices', category: 'Print', description: 'Print POS/Thermal receipts' },

  // Suppliers
  { key: 'supplier.view', module: 'SUPPLIERS', resource: 'supplier', action: 'view', displayName: 'View Suppliers', category: 'Read', description: 'Read supplier profiles' },
  { key: 'supplier.create', module: 'SUPPLIERS', resource: 'supplier', action: 'create', displayName: 'Create Supplier', category: 'Write', description: 'Add new supplier profiles' },
  { key: 'supplier.update', module: 'SUPPLIERS', resource: 'supplier', action: 'update', displayName: 'Update Supplier', category: 'Write', description: 'Modify supplier profiles' },
  { key: 'supplier.delete', module: 'SUPPLIERS', resource: 'supplier', action: 'delete', displayName: 'Delete Supplier', category: 'Write', description: 'Remove supplier accounts' },
  { key: 'supplier.export', module: 'SUPPLIERS', resource: 'supplier', action: 'export', displayName: 'Export Suppliers', category: 'Export', description: 'Export suppliers list' },
  { key: 'supplier.download', module: 'SUPPLIERS', resource: 'supplier', action: 'download', displayName: 'Download Supplier Info', category: 'Export', description: 'Download profile files' },
  { key: 'supplier.print', module: 'SUPPLIERS', resource: 'supplier', action: 'print', displayName: 'Print Supplier List', category: 'Print', description: 'Print profiles' },

  // Customers
  { key: 'customer.view', module: 'CUSTOMERS', resource: 'customer', action: 'view', displayName: 'View Customers', category: 'Read', description: 'Read customer database' },
  { key: 'customer.create', module: 'CUSTOMERS', resource: 'customer', action: 'create', displayName: 'Create Customer', category: 'Write', description: 'Add new customers' },
  { key: 'customer.update', module: 'CUSTOMERS', resource: 'customer', action: 'update', displayName: 'Update Customer', category: 'Write', description: 'Modify customer profiles' },
  { key: 'customer.delete', module: 'CUSTOMERS', resource: 'customer', action: 'delete', displayName: 'Delete Customer', category: 'Write', description: 'Remove customer accounts' },
  { key: 'customer.export', module: 'CUSTOMERS', resource: 'customer', action: 'export', displayName: 'Export Customers', category: 'Export', description: 'Export customer details' },
  { key: 'customer.download', module: 'CUSTOMERS', resource: 'customer', action: 'download', displayName: 'Download Customer Details', category: 'Export', description: 'Download customer profile files' },
  { key: 'customer.print', module: 'CUSTOMERS', resource: 'customer', action: 'print', displayName: 'Print Customer List', category: 'Print', description: 'Print customer details' },

  // Delivery Challans
  { key: 'challan.view', module: 'CHALLANS', resource: 'challan', action: 'view', displayName: 'View Challans', category: 'Read', description: 'Read Delivery Challans' },
  { key: 'challan.create', module: 'CHALLANS', resource: 'challan', action: 'create', displayName: 'Create Challan', category: 'Write', description: 'Add Delivery Challan' },
  { key: 'challan.update', module: 'CHALLANS', resource: 'challan', action: 'update', displayName: 'Update Challan', category: 'Write', description: 'Edit Delivery Challan' },
  { key: 'challan.delete', module: 'CHALLANS', resource: 'challan', action: 'delete', displayName: 'Delete Challan', category: 'Write', description: 'Remove Delivery Challan' },

  // Quotations
  { key: 'quotation.view', module: 'QUOTATIONS', resource: 'quotation', action: 'view', displayName: 'View Quotations', category: 'Read', description: 'Read Quotations' },
  { key: 'quotation.create', module: 'QUOTATIONS', resource: 'quotation', action: 'create', displayName: 'Create Quotation', category: 'Write', description: 'Add Quotations' },
  { key: 'quotation.update', module: 'QUOTATIONS', resource: 'quotation', action: 'update', displayName: 'Update Quotation', category: 'Write', description: 'Edit Quotations' },
  { key: 'quotation.delete', module: 'QUOTATIONS', resource: 'quotation', action: 'delete', displayName: 'Delete Quotation', category: 'Write', description: 'Remove Quotations' },

  // Used Items
  { key: 'useditems.view', module: 'USED_ITEMS', resource: 'useditems', action: 'view', displayName: 'View Used Items', category: 'Read', description: 'View used items' },
  { key: 'useditems.create', module: 'USED_ITEMS', resource: 'useditems', action: 'create', displayName: 'Record Used Item', category: 'Write', description: 'Log used item usage' },
  { key: 'useditems.update', module: 'USED_ITEMS', resource: 'useditems', action: 'update', displayName: 'Edit Used Items', category: 'Write', description: 'Modify usage logs' },
  { key: 'useditems.delete', module: 'USED_ITEMS', resource: 'useditems', action: 'delete', displayName: 'Delete Used Items', category: 'Write', description: 'Remove usage logs' },

  // Wasted Items
  { key: 'wasteditems.view', module: 'WASTED_ITEMS', resource: 'wasteditems', action: 'view', displayName: 'View Wasted Items', category: 'Read', description: 'View wasted items' },
  { key: 'wasteditems.create', module: 'WASTED_ITEMS', resource: 'wasteditems', action: 'create', displayName: 'Record Wasted Item', category: 'Write', description: 'Log waste item details' },
  { key: 'wasteditems.update', module: 'WASTED_ITEMS', resource: 'wasteditems', action: 'update', displayName: 'Edit Wasted Items', category: 'Write', description: 'Modify waste records' },
  { key: 'wasteditems.delete', module: 'WASTED_ITEMS', resource: 'wasteditems', action: 'delete', displayName: 'Delete Wasted Items', category: 'Write', description: 'Remove waste records' },

  // Reports
  { key: 'report.view', module: 'REPORTS', resource: 'report', action: 'view', displayName: 'View Reports', category: 'Read', description: 'View financial and stock reports' },
  { key: 'report.create', module: 'REPORTS', resource: 'report', action: 'create', displayName: 'Generate Reports', category: 'Write', description: 'Compile new reports' },
  { key: 'report.update', module: 'REPORTS', resource: 'report', action: 'update', displayName: 'Modify Reports Settings', category: 'Write', description: 'Change report parameters' },
  { key: 'report.export', module: 'REPORTS', resource: 'report', action: 'export', displayName: 'Export Reports', category: 'Export', description: 'Export sales reports to Excel' },
  { key: 'report.download', module: 'REPORTS', resource: 'report', action: 'download', displayName: 'Download Reports PDF', category: 'Export', description: 'Save reports as PDF' },
  { key: 'report.print', module: 'REPORTS', resource: 'report', action: 'print', displayName: 'Print Reports', category: 'Print', description: 'Print reports details' },

  // GST
  { key: 'gst.view', module: 'GST', resource: 'gst', action: 'view', displayName: 'View GST Reports', category: 'Read', description: 'Read GST logs' },
  { key: 'gst.create', module: 'GST', resource: 'gst', action: 'create', displayName: 'Add GST Settings', category: 'Write', description: 'Configure taxes' },
  { key: 'gst.update', module: 'GST', resource: 'gst', action: 'update', displayName: 'Update GST Settings', category: 'Write', description: 'Edit tax details' },
  { key: 'gst.delete', module: 'GST', resource: 'gst', action: 'delete', displayName: 'Delete GST Logs', category: 'Write', description: 'Remove tax records' },
  { key: 'gst.export', module: 'GST', resource: 'gst', action: 'export', displayName: 'Export GST Reports', category: 'Export', description: 'Export GSTR reports' },
  { key: 'gst.download', module: 'GST', resource: 'gst', action: 'download', displayName: 'Download GST Details', category: 'Export', description: 'Download tax forms' },
  { key: 'gst.print', module: 'GST', resource: 'gst', action: 'print', displayName: 'Print GST Details', category: 'Print', description: 'Print tax reports' },

  // HSN Reports
  { key: 'hsn.view', module: 'HSN', resource: 'hsn', action: 'view', displayName: 'View HSN Codes', category: 'Read', description: 'Read HSN summaries' },
  { key: 'hsn.export', module: 'HSN', resource: 'hsn', action: 'export', displayName: 'Export HSN Reports', category: 'Export', description: 'Export HSN spreadsheets' },
  { key: 'hsn.download', module: 'HSN', resource: 'hsn', action: 'download', displayName: 'Download HSN Reports', category: 'Export', description: 'Download HSN summaries' },
  { key: 'hsn.print', module: 'HSN', resource: 'hsn', action: 'print', displayName: 'Print HSN Reports', category: 'Print', description: 'Print HSN details' },

  // User Management
  { key: 'user.view', module: 'USERS', resource: 'user', action: 'view', displayName: 'View Users', category: 'Security', description: 'View user lists and user profiles' },
  { key: 'user.create', module: 'USERS', resource: 'user', action: 'create', displayName: 'Create User', category: 'Security', description: 'Register new accounts' },
  { key: 'user.update', module: 'USERS', resource: 'user', action: 'update', displayName: 'Update User', category: 'Security', description: 'Edit user accounts' },
  { key: 'user.delete', module: 'USERS', resource: 'user', action: 'delete', displayName: 'Delete User', category: 'Security', description: 'Hard delete users' },
  { key: 'user.activate', module: 'USERS', resource: 'user', action: 'activate', displayName: 'Activate User', category: 'Security', description: 'Re-enable user login' },
  { key: 'user.deactivate', module: 'USERS', resource: 'user', action: 'deactivate', displayName: 'Deactivate User', category: 'Security', description: 'Revoke login privilege (active status)' },
  { key: 'user.suspend', module: 'USERS', resource: 'user', action: 'suspend', displayName: 'Suspend User', category: 'Security', description: 'Put account on temporary hold' },
  { key: 'user.unlock', module: 'USERS', resource: 'user', action: 'unlock', displayName: 'Unlock User Account', category: 'Security', description: 'Release account lockout' },
  { key: 'user.reset_password', module: 'USERS', resource: 'user', action: 'reset_password', displayName: 'Reset Passwords', category: 'Security', description: 'Change user passwords' },
  { key: 'user.force_logout', module: 'USERS', resource: 'user', action: 'force_logout', displayName: 'Force User Logout', category: 'Security', description: 'Revoke active sessions for a user' },
  { key: 'user.view_sessions', module: 'USERS', resource: 'user', action: 'view_sessions', displayName: 'View Active Sessions', category: 'Security', description: 'View active logins' },
  { key: 'user.revoke_sessions', module: 'USERS', resource: 'user', action: 'revoke_sessions', displayName: 'Revoke Active Sessions', category: 'Security', description: 'Revoke specific user sessions' },

  // Role Management
  { key: 'role.view', module: 'ROLES', resource: 'role', action: 'view', displayName: 'View Roles', category: 'Security', description: 'View active roles' },
  { key: 'role.create', module: 'ROLES', resource: 'role', action: 'create', displayName: 'Create Custom Role', category: 'Security', description: 'Create dynamic roles' },
  { key: 'role.update', module: 'ROLES', resource: 'role', action: 'update', displayName: 'Update Role Settings', category: 'Security', description: 'Modify roles list' },
  { key: 'role.delete', module: 'ROLES', resource: 'role', action: 'delete', displayName: 'Delete Unused Roles', category: 'Security', description: 'Remove custom roles' },
  { key: 'role.clone', module: 'ROLES', resource: 'role', action: 'clone', displayName: 'Clone Role', category: 'Security', description: 'Duplicate roles with pre-selected configurations' },
  { key: 'role.assign', module: 'ROLES', resource: 'role', action: 'assign', displayName: 'Assign Roles to Users', category: 'Security', description: 'Configure user-role associations' },

  // Permission Configuration
  { key: 'permission.view', module: 'PERMISSIONS', resource: 'permission', action: 'view', displayName: 'View Permission Registry', category: 'Security', description: 'View available permissions' },
  { key: 'permission.assign', module: 'PERMISSIONS', resource: 'permission', action: 'assign', displayName: 'Configure Overrides', category: 'Security', description: 'Assign custom permission overrides' },

  // Audit Logs
  { key: 'audit.view', module: 'AUDIT', resource: 'audit', action: 'view', displayName: 'View Audit Logs', category: 'Security', description: 'Access append-only logs' },
  { key: 'audit.export', module: 'AUDIT', resource: 'audit', action: 'export', displayName: 'Export Audit Logs', category: 'Security', description: 'Export log spreadsheets' },
  { key: 'audit.download', module: 'AUDIT', resource: 'audit', action: 'download', displayName: 'Download Audit Log PDFs', category: 'Security', description: 'Download logs' },

  // Security Dashboard
  { key: 'security.view', module: 'SECURITY', resource: 'security', action: 'view', displayName: 'View Security Dashboard', category: 'Security', description: 'View failed logins, locked accounts, and security events' },
  { key: 'security.manage', module: 'SECURITY', resource: 'security', action: 'manage', displayName: 'Manage Security Policies', category: 'Security', description: 'Revoke active sessions globally' },

  // AI Demand Forecasting
  { key: 'forecast.view', module: 'FORECAST', resource: 'forecast', action: 'view', displayName: 'View Demand Forecasts', category: 'Read', description: 'View AI demand forecasts and historical trends' },
  { key: 'forecast.train', module: 'FORECAST', resource: 'forecast', action: 'train', displayName: 'Train AI Forecast Models', category: 'Write', description: 'Train Random Forest demand forecasting models' },
  { key: 'forecast.run', module: 'FORECAST', resource: 'forecast', action: 'run', displayName: 'Generate Demand Forecasts', category: 'Write', description: 'Run demand forecast generation across products' },
  { key: 'forecast.evaluate', module: 'FORECAST', resource: 'forecast', action: 'evaluate', displayName: 'Evaluate Forecast Models', category: 'Read', description: 'Compare Random Forest vs baseline MAE, RMSE, and sMAPE' },

  // MRP Planning
  { key: 'mrp.view', module: 'MRP', resource: 'mrp', action: 'view', displayName: 'View MRP & Risk Analytics', category: 'Read', description: 'View safety stock, reorder points, stockout risk, overstock, and dead stock' },
  { key: 'mrp.calculate', module: 'MRP', resource: 'mrp', action: 'calculate', displayName: 'Calculate MRP Plan', category: 'Write', description: 'Run MRP net requirement calculations and configure planning policies' },

  // Purchase Recommendations
  { key: 'purchaseRecommendation.view', module: 'PURCHASE_RECOMMENDATION', resource: 'purchaseRecommendation', action: 'view', displayName: 'View Purchase Recommendations', category: 'Read', description: 'View MRP-generated procurement recommendations' },
  { key: 'purchaseRecommendation.create', module: 'PURCHASE_RECOMMENDATION', resource: 'purchaseRecommendation', action: 'create', displayName: 'Create Purchase Recommendations', category: 'Write', description: 'Generate and convert purchase recommendations into Purchase Orders' },
  { key: 'purchaseRecommendation.approve', module: 'PURCHASE_RECOMMENDATION', resource: 'purchaseRecommendation', action: 'approve', displayName: 'Approve Purchase Recommendations', category: 'Workflow', description: 'Approve, modify, or reject MRP purchase recommendations' },

  // Sustainability Analytics
  { key: 'sustainability.view', module: 'SUSTAINABILITY', resource: 'sustainability', action: 'view', displayName: 'View Sustainability Analytics', category: 'Read', description: 'View wastage rate, dead stock, overstock, and excess inventory value' },

  // Business Settings
  { key: 'settings.view', module: 'SETTINGS', resource: 'settings', action: 'view', displayName: 'View Business Settings', category: 'Read', description: 'View global business details and logo configuration' },
  { key: 'settings.update', module: 'SETTINGS', resource: 'settings', action: 'update', displayName: 'Update Business Settings', category: 'Security', description: 'Edit business details, select or upload business logo' }
];

async function seed() {
  try {
    console.log('[RBAC Seeder] Starting database seeding...');

    // 1. Sync Permission Registry
    for (const p of SYSTEM_PERMISSIONS) {
      await Permission.findOneAndUpdate(
        { key: p.key },
        p,
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }
    console.log(`[RBAC Seeder] Synced ${SYSTEM_PERMISSIONS.length} permissions.`);

    // Helper to extract keys by module
    const getKeysByModule = (...modules) => {
      return SYSTEM_PERMISSIONS.filter(p => modules.includes(p.module)).map(p => p.key);
    };

    // Helper to get all keys except specific modules/actions
    const getKeysFiltered = (excludeKeys = [], excludeModules = []) => {
      return SYSTEM_PERMISSIONS
        .filter(p => !excludeKeys.includes(p.key) && !excludeModules.includes(p.module))
        .map(p => p.key);
    };

    // 2. Define default roles with permission bindings
    const defaultRoles = [
      {
        name: 'Super Admin',
        code: 'SUPER_ADMIN',
        description: 'Full system control. Access to all modules, security logs, settings, and user accounts.',
        permissions: SYSTEM_PERMISSIONS.map(p => p.key),
        isSystemRole: true
      },
      {
        name: 'Admin',
        code: 'ADMIN',
        description: 'Administrative controls over business workflows and user accounts. Cannot modify the primary Super Admin.',
        permissions: getKeysFiltered(['role.delete']), // has almost all
        isSystemRole: true
      },
      {
        name: 'Manager',
        code: 'MANAGER',
        description: 'Manages sales, purchasing, inventory, and can approve transactions.',
        permissions: [
          ...getKeysByModule('PRODUCTS', 'INVENTORY', 'PURCHASES', 'INVOICES', 'SUPPLIERS', 'CUSTOMERS', 'CHALLANS', 'QUOTATIONS', 'USED_ITEMS', 'WASTED_ITEMS', 'REPORTS', 'GST', 'HSN', 'DASHBOARD', 'FORECAST', 'MRP', 'PURCHASE_RECOMMENDATION', 'SUSTAINABILITY'),
          'invoice.cancel', 'purchase.approve', 'purchase.reject', 'inventory.adjust'
        ],
        isSystemRole: true
      },
      {
        name: 'Inventory Manager',
        code: 'INVENTORY_MANAGER',
        description: 'Manages inventory levels, products list, and warehouse purchases.',
        permissions: [
          ...getKeysByModule('PRODUCTS', 'INVENTORY', 'PURCHASES', 'SUPPLIERS', 'USED_ITEMS', 'WASTED_ITEMS', 'DASHBOARD', 'FORECAST', 'MRP', 'SUSTAINABILITY'),
          'purchaseRecommendation.view', 'purchaseRecommendation.create',
          'inventory.adjust'
        ],
        isSystemRole: true
      },
      {
        name: 'Sales Manager',
        code: 'SALES_MANAGER',
        description: 'Manages sales activities, invoices, challans, quotations, and customer accounts.',
        permissions: [
          ...getKeysByModule('PRODUCTS', 'INVOICES', 'CUSTOMERS', 'CHALLANS', 'QUOTATIONS', 'DASHBOARD'),
          'invoice.cancel'
        ],
        isSystemRole: true
      },
      {
        name: 'Sales Staff',
        code: 'SALES_STAFF',
        description: 'Generates sales invoices, records customer accounts, and views stock levels.',
        permissions: [
          'dashboard.view',
          'product.view',
          'inventory.view',
          'invoice.view', 'invoice.create', 'invoice.print', 'invoice.download',
          'customer.view', 'customer.create', 'customer.update',
          'challan.view', 'challan.create',
          'quotation.view', 'quotation.create'
        ],
        isSystemRole: true
      },
      {
        name: 'Inventory Staff',
        code: 'INVENTORY_STAFF',
        description: 'Logs stock usage, wasted materials, and views products lists.',
        permissions: [
          'dashboard.view',
          'product.view',
          'inventory.view',
          'useditems.view', 'useditems.create',
          'wasteditems.view', 'wasteditems.create'
        ],
        isSystemRole: true
      },
      {
        name: 'Accountant',
        code: 'ACCOUNTANT',
        description: 'Access to financial statements, reports, and tax configurations.',
        permissions: [
          'dashboard.view',
          'invoice.view', 'invoice.export', 'invoice.download',
          'purchase.view', 'purchase.export',
          ...getKeysByModule('REPORTS', 'GST', 'HSN')
        ],
        isSystemRole: true
      },
      {
        name: 'Auditor',
        code: 'AUDITOR',
        description: 'Read-only access to audit logs, business transactions, and performance charts.',
        permissions: [
          'dashboard.view',
          'product.view',
          'inventory.view',
          'purchase.view',
          'invoice.view',
          'supplier.view',
          'customer.view',
          'report.view',
          'gst.view',
          'hsn.view',
          'audit.view',
          'forecast.view',
          'forecast.evaluate',
          'mrp.view',
          'purchaseRecommendation.view',
          'sustainability.view'
        ],
        isSystemRole: true
      }
    ];

    // Seed default roles
    const createdRoles = {};
    for (const r of defaultRoles) {
      const savedRole = await Role.findOneAndUpdate(
        { code: r.code },
        r,
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      createdRoles[r.code] = savedRole._id;
    }
    console.log(`[RBAC Seeder] Seeded default system roles.`);

    // 3. Upgrade or Create default Admin user
    const superAdminRoleId = createdRoles['SUPER_ADMIN'];
    
    // Find existing 'admin' user
    let adminUser = await User.findOne({ username: 'admin' });
    if (adminUser) {
      // Upgrade existing admin user to SUPER_ADMIN role
      adminUser.roles = [superAdminRoleId];
      adminUser.role = 'admin'; // legacy support
      adminUser.status = 'ACTIVE';
      await adminUser.save();
      console.log(`[RBAC Seeder] Upgraded existing 'admin' user to SUPER_ADMIN role.`);
    } else {
      // If no admin user exists, create a default one
      const newUser = new User({
        username: 'admin',
        email: 'admin@wigrogreentech.com',
        password: 'admin123', // Will be hashed via pre-save hook
        role: 'admin',
        name: 'Wigro Admin',
        phone: '0000000000',
        status: 'ACTIVE',
        roles: [superAdminRoleId]
      });
      await newUser.save();
      console.log(`[RBAC Seeder] Created default 'admin' user with SUPER_ADMIN role.`);
    }

    // 4. Seed sample demo users (upsert — safe to re-run, won't duplicate)
    const sampleUsers = [
      {
        username: 'manager1',
        email: 'manager1@wigrogreentech.com',
        password: 'Manager@123',
        name: 'Ravi Kumar',
        phone: '9000000001',
        roleCode: 'MANAGER'
      },
      {
        username: 'staff1',
        email: 'staff1@wigrogreentech.com',
        password: 'Staff@123',
        name: 'Priya Sharma',
        phone: '9000000002',
        roleCode: 'SALES_STAFF'
      },
      {
        username: 'inventory1',
        email: 'inventory1@wigrogreentech.com',
        password: 'Inventory@123',
        name: 'Arjun Nair',
        phone: '9000000003',
        roleCode: 'INVENTORY_STAFF'
      },
      {
        username: 'accountant1',
        email: 'accountant1@wigrogreentech.com',
        password: 'Account@123',
        name: 'Deepa Menon',
        phone: '9000000004',
        roleCode: 'ACCOUNTANT'
      }
    ];

    for (const su of sampleUsers) {
      const roleId = createdRoles[su.roleCode];
      if (!roleId) continue;

      const existing = await User.findOne({ username: su.username });
      if (existing) {
        // Update roles only — don't overwrite password or name if user already exists
        if (!existing.roles || existing.roles.length === 0) {
          existing.roles = [roleId];
          await existing.save();
          console.log(`[RBAC Seeder] Assigned ${su.roleCode} role to existing user '${su.username}'.`);
        }
      } else {
        const newStaff = new User({
          username: su.username,
          email: su.email,
          password: su.password,
          name: su.name,
          phone: su.phone,
          status: 'ACTIVE',
          roles: [roleId],
          role: su.roleCode.toLowerCase()
        });
        await newStaff.save();
        console.log(`[RBAC Seeder] Created sample user '${su.username}' with role ${su.roleCode}.`);
      }
    }

    console.log('[RBAC Seeder] Database seeding completed successfully.');
  } catch (err) {
    console.error('[RBAC Seeder] Failed to seed database:', err);
  }
}

module.exports = {
  seed,
  SYSTEM_PERMISSIONS
};
