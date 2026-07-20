import { Routes } from '@angular/router';
import { LoginComponent } from './auth/login/login';
import { ProductListComponent } from './inventory/product-list/product-list';
import { AddProductComponent } from './inventory/add-product/add-product';
import { PurchaseListComponent } from './purchase/purchase-list/purchase-list';
import { AddPurchaseComponent } from './purchase/add-purchase/add-purchase';
import { InvoiceListComponent } from './invoice/invoice-list/invoice-list';
import { AddInvoiceComponent } from './invoice/add-invoice/add-invoice';
import { AuthGuard } from './auth/auth-guard';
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

export const routes: Routes = [
  { path: 'login', component: LoginComponent },
  {
    path: '',
    component: LayoutComponent,
    canActivate: [AuthGuard],
    children: [
      { path: 'products', component: ProductListComponent },
      { path: 'add-product', component: AddProductComponent },
      { path: 'purchases', component: PurchaseListComponent },
      { path: 'add-purchase', component: AddPurchaseComponent },
      { path: 'invoices', component: InvoiceListComponent },
      { path: 'add-invoice', component: AddInvoiceComponent },
      { path: 'used-items', component: UsedproductListComponent },
      { path: 'add-used-item', component: AddUsedproductComponent },
      { path: 'wasted-items', component: WastedItemListComponent },
      { path: 'add-wasted-item', component: AddWastedItemComponent },
      { path: 'supplier-list', component: SupplierListComponent },
      { path: 'quotations', component: QuotationListComponent },
      { path: 'quotations/new', component: QuotationFormComponent },
      { path: 'quotations/:id/edit', component: QuotationFormComponent },
      { path: 'challans', component: ChallanListComponent },
      { path: 'challans/new', component: AddChallanComponent },
      { path: 'challans/:id/edit', component: AddChallanComponent },
      { path: 'challans/:id', component: AddChallanComponent },
      { path: 'dashboard', component: Dashboard },
      { path: 'barcode', component: BarcodePrintComponent },
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' }
    ]
  },
  { path: '**', redirectTo: '/login' }
];
