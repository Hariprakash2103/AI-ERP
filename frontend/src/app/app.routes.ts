import { Routes } from '@angular/router';
import { LoginComponent } from './auth/login/login';
import { ProductListComponent } from './inventory/product-list/product-list';
import { AddProductComponent } from './inventory/add-product/add-product';
import { PurchaseListComponent } from './purchase/purchase-list/purchase-list';
import { AddPurchaseComponent } from './purchase/add-purchase/add-purchase';
import { InvoiceListComponent } from './invoice/invoice-list/invoice-list';
import { AddInvoiceComponent } from './invoice/add-invoice/add-invoice';
import { AuthGuard } from './auth/auth-guard';
import { PermissionGuard } from './auth/permission.guard';
import { UsedproductListComponent } from './useditems/usedproduct-list/usedproduct-list';
import { AddUsedproductComponent } from './useditems/add-usedproduct/add-usedproduct';
import { WastedItemListComponent } from './wasteditems/wasteditem-list/wasteditem-list';
import { AddWastedItemComponent } from './wasteditems/add-wasteditem/add-wasteditem';
import { SupplierListComponent } from './supplier/supplier-list/supplier-list';
import { QuotationListComponent } from './quotations/quotation-list/quotation-list';
import { QuotationFormComponent } from './quotations/quotation-form/quotation-form';
import { ChallanListComponent } from './challans/list-challan/list-challan';
import { AddChallanComponent } from './challans/add-challan/add-challan';
import { Dashboard } from './dashboard/dashboard';
import { BarcodePrintComponent } from './inventory/barcode-print/barcode-print';
import { LayoutComponent } from './layout/layout';
import { SecurityDashboardComponent } from './security/security-dashboard/security-dashboard';
import { UserListComponent } from './security/user-list/user-list';
import { RoleListComponent } from './security/role-list/role-list';
import { WorkflowListComponent } from './security/workflows/workflows';
import { AuditLogsComponent } from './security/audit-logs/audit-logs';
import { SupplierStatementListComponent } from './purchase/supplier-statement-list/supplier-statement-list';
import { SupplierStatementDetailComponent } from './purchase/supplier-statement-detail/supplier-statement-detail';
import { AiDashboardComponent } from './ai-intelligence/ai-dashboard/ai-dashboard';
import { DemandForecastComponent } from './ai-intelligence/demand-forecast/demand-forecast';
import { MrpPlanningComponent } from './ai-intelligence/mrp-planning/mrp-planning';
import { InventoryRiskComponent } from './ai-intelligence/inventory-risk/inventory-risk';
import { ForecastEvaluationComponent } from './ai-intelligence/forecast-evaluation/forecast-evaluation';
import { SustainabilityAnalyticsComponent } from './ai-intelligence/sustainability-analytics/sustainability-analytics';
import { BusinessSettingsComponent } from './settings/business-settings/business-settings';

export const routes: Routes = [
  { path: 'login', component: LoginComponent, data: { title: 'Login' } },
  {
    path: '',
    component: LayoutComponent,
    canActivate: [AuthGuard],
    children: [
      { path: 'dashboard', component: Dashboard, data: { title: 'Dashboard' } },
      { path: 'products', component: ProductListComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'product.view', title: 'Products' } },
      { path: 'add-product', component: AddProductComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'product.create', title: 'Add Product' } },
      { path: 'purchases', component: PurchaseListComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'purchase.view', title: 'Purchases' } },
      { path: 'add-purchase', component: AddPurchaseComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'purchase.create', title: 'Add Purchase' } },
      { path: 'invoices', component: InvoiceListComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'invoice.view', title: 'Invoices' } },
      { path: 'add-invoice', component: AddInvoiceComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'invoice.create', title: 'Add Invoice' } },
      { path: 'used-items', component: UsedproductListComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'useditems.view', title: 'Used Items' } },
      { path: 'add-used-item', component: AddUsedproductComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'useditems.create', title: 'Add Used Item' } },
      { path: 'wasted-items', component: WastedItemListComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'inventory.view', title: 'Wasted Items' } },
      { path: 'add-wasted-item', component: AddWastedItemComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'inventory.update', title: 'Add Wasted Item' } },
      { path: 'supplier-list', component: SupplierListComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'supplier.view', title: 'Suppliers' } },
      { path: 'quotations', component: QuotationListComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'quotation.view', title: 'Quotations' } },
      { path: 'quotations/new', component: QuotationFormComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'quotation.create', title: 'New Quotation' } },
      { path: 'quotations/:id/edit', component: QuotationFormComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'quotation.update', title: 'Edit Quotation' } },
      { path: 'challans', component: ChallanListComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'challan.view', title: 'Delivery Challans' } },
      { path: 'challans/new', component: AddChallanComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'challan.create', title: 'New Delivery Challan' } },
      { path: 'challans/:id/edit', component: AddChallanComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'challan.update', title: 'Edit Delivery Challan' } },
      { path: 'challans/:id', component: AddChallanComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'challan.view', title: 'Delivery Challan' } },
      { path: 'barcode', component: BarcodePrintComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'product.print', title: 'Print Barcodes' } },
      // Security & RBAC routes
      { path: 'security', component: SecurityDashboardComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'security.view', title: 'Security Dashboard' } },
      { path: 'security/dashboard', component: SecurityDashboardComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'security.view', title: 'Security Dashboard' } },
      { path: 'security/users', component: UserListComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'user.view', title: 'User Management' } },
      { path: 'security/roles', component: RoleListComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'role.view', title: 'Roles & Permissions' } },
      { path: 'security/workflows', component: WorkflowListComponent, data: { title: 'Approval Workflows' } },
      { path: 'security/audit-logs', component: AuditLogsComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'audit.view', title: 'Audit Logs' } },
      { path: 'settings', component: BusinessSettingsComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'settings.view', title: 'Business Settings' } },
      { path: 'users', redirectTo: 'security/users', pathMatch: 'full' },
      { path: 'roles', redirectTo: 'security/roles', pathMatch: 'full' },
      { path: 'workflows', redirectTo: 'security/workflows', pathMatch: 'full' },
      { path: 'audit-logs', redirectTo: 'security/audit-logs', pathMatch: 'full' },
      // Supplier Statements
      { path: 'supplier-statements', component: SupplierStatementListComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'purchase.view', title: 'Supplier Statements' } },
      { path: 'supplier-statements/:id', component: SupplierStatementDetailComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'purchase.view', title: 'Supplier Statement' } },
      // AI & Inventory Intelligence
      { path: 'ai-intelligence', component: AiDashboardComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'forecast.view', title: 'AI Intelligence' } },
      { path: 'ai-intelligence/forecast', component: DemandForecastComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'forecast.view', title: 'Demand Forecast' } },
      { path: 'ai-intelligence/mrp', component: MrpPlanningComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'mrp.view', title: 'MRP Planning' } },
      { path: 'ai-intelligence/risk', component: InventoryRiskComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'mrp.view', title: 'Inventory Risk' } },
      { path: 'ai-intelligence/evaluation', component: ForecastEvaluationComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'forecast.evaluate', title: 'Forecast Evaluation' } },
      { path: 'ai-intelligence/sustainability', component: SustainabilityAnalyticsComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'sustainability.view', title: 'Sustainability' } },
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' }
    ]
  },
  { path: '**', redirectTo: '/login' }
];
