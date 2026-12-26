import { Component, OnInit, HostListener, ElementRef, ChangeDetectorRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { PurchaseService } from '../purchase';
import { ProductService } from '../../inventory/product';
import { SupplierService } from '../../purchase/supplier';
import { Router, RouterModule } from '@angular/router';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';

@Component({
  selector: 'app-add-purchase',
  standalone: true,
  imports: [FormsModule, CommonModule, RouterModule, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './add-purchase.html',
  styleUrls: ['./add-purchase.css']
})
export class AddPurchaseComponent implements OnInit {
  purchase: any = {
    supplierId: '',
    invoiceDate: new Date().toISOString().slice(0, 10),
    invoiceNumber: '',
    paymentStatus: 'Pending',
    paidAmount: 0,
    discount: 0,
    paymentMethod: 'Cash',
    notes: '',
    products: []
  };
  allProducts: any[] = [];
  suppliers: any[] = [];
  showSupplierForm = false;

  newSupplier: any = { name: '', contact: '', address: '', gstNo: '' };

  // Product search state (indexed by row)
  productSearch: string[] = [];
  filteredProducts: any[][] = [];
  activeRow: number | null = null;
  searchFocused = false;
  submitBtnClicked = false;
  readonly guard: RequestGuard;

  constructor(
    private service: PurchaseService,
    private productService: ProductService,
    private supplierService: SupplierService,
    private router: Router,
    private elRef: ElementRef,
    private cdr: ChangeDetectorRef
  ) {
    this.guard = new RequestGuard(this.cdr);
  }

  ngOnInit() {
    this.loadProducts();
    this.getSuppliers();
  }

  loadProducts() {
    this.productService.getProducts().subscribe((res: any) => this.allProducts = res);
  }

  getSuppliers() {
    this.supplierService.getSuppliers().subscribe((res: any) => this.suppliers = res);
  }

  addProduct() {
    this.purchase.products.push({
      productId: null,
      qty: 1,
      purchasePrice: 0,
      sellPrice: 0
    });
    this.productSearch.push('');
    this.filteredProducts.push([]);
  }

  removeProduct(i: number) {
    this.purchase.products.splice(i, 1);
    this.productSearch.splice(i, 1);
    this.filteredProducts.splice(i, 1);
  }

  // Called on typing in the product search box
  onProductSearch(i: number, term: string) {
    this.productSearch[i] = term;
    this.activeRow = i;
    const t = (term || '').trim().toLowerCase();
    this.filteredProducts[i] = t
      ? this.allProducts.filter(p => p.itemName?.toLowerCase().includes(t))
      : this.allProducts; // show all products when box is empty
  }

  // Called when user clicks a product from the dropdown
  selectProduct(i: number, product: any) {
    this.purchase.products[i].productId = product._id;
    if (product.rate != null) {
      this.purchase.products[i].sellPrice = product.rate;
    }
    this.productSearch[i] = product.itemName;
    this.activeRow = null;
  }

  // Close dropdown if user clicks outside the component
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    if (!this.elRef.nativeElement.contains(event.target)) {
      this.activeRow = null;
    }
  }

  // Helper for the template to show the currently selected product's name
  getSelectedProductName(i: number): string {
    const p = this.purchase.products[i];
    if (!p?.productId) return '';
    const match = this.allProducts.find(prod => prod._id === p.productId);
    return match ? match.itemName : '';
  }

    getTotalPurchaseValue(): number {
    if (!this.purchase?.products?.length) return 0;
    return this.purchase.products.reduce(
      (sum: number, p: any) => sum + (Number(p.qty || 0) * Number(p.purchasePrice || 0)),
      0
    );
  }

  getNetPayable(): number {
    const total = this.getTotalPurchaseValue();
    const discount = Number(this.purchase.discount || 0);
    return Math.max(0, total - discount);
  }

  getBalanceDue(): number {
    const net = this.getNetPayable();
    const paid = Number(this.purchase.paidAmount || 0);
    return Math.max(0, net - paid);
  }

  onPaymentStatusChange() {
    const net = this.getNetPayable();
    if (this.purchase.paymentStatus === 'Paid') {
      this.purchase.paidAmount = net;
    } else if (this.purchase.paymentStatus === 'Pending') {
      this.purchase.paidAmount = 0;
    }
  }

  onDiscountChange() {
    if (this.purchase.paymentStatus === 'Paid') {
      this.purchase.paidAmount = this.getNetPayable();
    }
  }

  onPaidAmountChange() {
    const net = this.getNetPayable();
    const paid = Number(this.purchase.paidAmount || 0);
    if (paid >= net && net > 0) {
      this.purchase.paymentStatus = 'Paid';
    } else if (paid <= 0) {
      this.purchase.paymentStatus = 'Pending';
    } else {
      this.purchase.paymentStatus = 'Partial';
    }
  }

  onFormSubmit() {
    const fromBtn = this.submitBtnClicked;
    this.submitBtnClicked = false;
    const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    if (!fromBtn && (this.searchFocused || active?.classList?.contains('product-search-input'))) {
      return;
    }
    this.save();
  }

  save() {
    if (this.guard.isBusy('save')) return;

    if (!this.purchase.supplierId) {
      alert('Please select a supplier before saving the purchase.');
      return;
    }
    if (!this.purchase.invoiceDate) {
      alert('Please select an invoice date.');
      return;
    }

    this.purchase.totalValue = this.getTotalPurchaseValue();
    const net = this.getNetPayable();
    if (this.purchase.paymentStatus === 'Paid') {
      this.purchase.paidAmount = net;
      this.purchase.balanceAmount = 0;
    } else if (this.purchase.paymentStatus === 'Pending') {
      this.purchase.paidAmount = 0;
      this.purchase.balanceAmount = net;
    } else {
      this.purchase.paidAmount = Number(this.purchase.paidAmount || 0);
      this.purchase.balanceAmount = Math.max(0, net - this.purchase.paidAmount);
    }

    this.guard.run('save', this.service.addPurchase(this.purchase)).subscribe({
      next: () => this.router.navigate(['/purchases']),
      error: (err) => {
        console.error('[AddPurchase] Save failed:', err);
        alert(err?.error?.error || err?.error?.message || 'Failed to save purchase.');
      }
    });
  }

  addSupplier() {
    if (this.guard.isBusy('addSupplier')) return;
    if (!String(this.newSupplier.name || '').trim()) {
      alert('Supplier name is required.');
      return;
    }
    this.guard.run('addSupplier', this.supplierService.addSupplier(this.newSupplier)).subscribe({
      next: (res: any) => {
        this.suppliers.push(res);
        this.purchase.supplierId = res._id;
        this.newSupplier = { name: '', contact: '', address: '', gstNo: '' };
        this.showSupplierForm = false;
      },
      error: (err) => {
        console.error('[AddPurchase] Add supplier failed:', err);
        alert(err?.error?.error || err?.error?.message || 'Failed to add supplier.');
      }
    });
  }
}
