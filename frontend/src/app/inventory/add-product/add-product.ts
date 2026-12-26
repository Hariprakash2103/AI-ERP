// add-product.ts
import { Component, ChangeDetectorRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ProductService } from '../product';
import { Router, RouterModule } from '@angular/router';
import { CommonModule } from '@angular/common';
import { NgxBarcode6Module } from 'ngx-barcode6';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';

@Component({
  selector: 'app-add-product',
  standalone: true,
  imports: [FormsModule, CommonModule, NgxBarcode6Module, RouterModule, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './add-product.html',
  styleUrls: ['./add-product.css']
})
export class AddProductComponent {

  // ✅ Added GST default
  product: any = { rate: 0, qty: 0, gst: 0 };

  savedProduct: any = null;
  categories = ['Seed', 'Fertilizer', 'Pesticide'];

  // ✅ GST options added
  gstOptions = [0, 5, 18];
  readonly guard: RequestGuard;

  constructor(private service: ProductService, private router: Router, private cdr: ChangeDetectorRef) {
    this.guard = new RequestGuard(this.cdr);
  }

  get isSaving(): boolean {
    return this.guard.isBusy('save');
  }

  save() {
    if (this.isSaving) return;

    if (!String(this.product.itemName || '').trim()) {
      alert('Item Name is required.');
      return;
    }
    if (!this.product.category) {
      alert('Category is required.');
      return;
    }
    if (this.product.hsn === undefined || this.product.hsn === null || this.product.hsn === '') {
      alert('HSN Code is required.');
      return;
    }
    if (this.product.rate === undefined || this.product.rate === null || Number(this.product.rate) < 0) {
      alert('Selling Price must be 0 or greater.');
      return;
    }
    if (this.product.minQty === undefined || this.product.minQty === null || Number(this.product.minQty) < 0) {
      alert('Minimum Quantity must be 0 or greater.');
      return;
    }

    this.guard.run('save', this.service.addProduct(this.product)).subscribe({
      next: (res) => {
        this.savedProduct = res; // keep saved product with code
      },
      error: (err) => {
        console.error('[AddProduct] Save failed:', err);
        alert(err?.error?.error || err?.error?.message || 'Failed to save product.');
      }
    });
  }

  printBarcode() {
    const barcodeElement = document.querySelector('.barcode-container') as HTMLElement;
    const newWindow = window.open('', '_blank');
    newWindow?.document.write(`
      <html>
        <head><title>Print Barcode</title></head>
        <body>${barcodeElement?.innerHTML}</body>
      </html>
    `);
    newWindow?.document.close();
    newWindow?.print();
  }

}