import { ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subject, takeUntil } from 'rxjs';
import { WastedItemService } from '../wasteditem';
import { RouterModule } from '@angular/router';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';

@Component({
  selector: 'app-add-wasteditem',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './add-wasteditem.html',
  styleUrls: ['./add-wasteditem.css']
})
export class AddWastedItemComponent implements OnInit, OnDestroy {
  products: any[] = [];
  selectedProductId = '';
  selectedProduct: any = null;
  wastedQty: number = 0;
  errorMsg = '';
  successMsg = '';
  guard!: RequestGuard;
  private destroy$ = new Subject<void>();

  constructor(private wastedItemService: WastedItemService, private cdr: ChangeDetectorRef) {
    this.guard = new RequestGuard(this.cdr);
  }

  ngOnInit(): void {
    this.loadProducts();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  loadProducts() {
    this.wastedItemService.getProducts().pipe(takeUntil(this.destroy$)).subscribe({
      next: data => {
        this.products = data;
        this.cdr.markForCheck();
      },
      error: err => {
        this.errorMsg = err?.error?.error || 'Failed to load products';
        this.cdr.markForCheck();
      }
    });
  }

  onProductChange(event: any) {
    const productId = event.target.value;
    this.selectedProductId = productId;
    this.selectedProduct = this.products.find(p => p._id === productId);
  }

  addItem() {
    if (this.guard.isBusy('add')) return;
    this.errorMsg = '';
    this.successMsg = '';

    if (!this.selectedProduct || Number(this.wastedQty) <= 0) {
      this.errorMsg = 'Select a product & enter a valid wasted quantity greater than 0.';
      return;
    }

    this.guard.run('add', this.wastedItemService.addWastedItem({
      productId: this.selectedProduct._id,
      wastedQty: Number(this.wastedQty)
    })).subscribe({
      next: () => {
        this.successMsg = 'Wasted item added successfully.';
        this.selectedProductId = '';
        this.selectedProduct = null;
        this.wastedQty = 0;
        this.loadProducts();
        this.cdr.markForCheck();
      },
      error: err => {
        this.errorMsg = err?.error?.error || 'Failed to add wasted item';
        this.cdr.markForCheck();
      }
    });
  }
}
