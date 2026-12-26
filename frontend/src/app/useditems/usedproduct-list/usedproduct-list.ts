import { ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NgxPaginationModule } from 'ngx-pagination';
import { Subscription } from 'rxjs';
import { UseditemsService } from '../useditems';
import { Router, RouterModule } from '@angular/router';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';

@Component({
  selector: 'app-usedproduct-list',
  standalone: true,
  imports: [CommonModule, FormsModule, NgxPaginationModule, RouterModule, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './usedproduct-list.html',
  styleUrls: ['./usedproduct-list.css']
})
export class UsedproductListComponent implements OnInit, OnDestroy {
  usedItems: any[] = [];
  filteredItems: any[] = [];

  searchTerm: string = '';
  selectedCategories: string[] = [];
  sortDirection: 'asc' | 'desc' = 'asc';
  errorMsg = '';
  guard!: RequestGuard;
  private loadSub?: Subscription;

  // edit mode
  editIndex: number | null = null;
  editData: any = {};

  // Pagination
  page: number = 1;
  pageSize: number = 5;

  constructor(
    private usedService: UseditemsService,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {
    this.guard = new RequestGuard(this.cdr);
  }

  ngOnInit() {
    this.loadItems();
  }

  ngOnDestroy() {
    this.loadSub?.unsubscribe();
  }

  loadItems() {
    this.loadSub?.unsubscribe();
    this.errorMsg = '';
    this.loadSub = this.usedService.getUsedItems().subscribe({
      next: (res: any) => {
        this.usedItems = res;
        this.applyFilters();
        this.cdr.markForCheck();
      },
      error: (err) => {
        this.errorMsg = err?.error?.error || 'Failed to load used products';
        this.cdr.markForCheck();
      }
    });
  }

  addUsedProduct() {
    this.router.navigate(['/add-used-item']);
  }

  toggleCategory(category: string) {
    if (this.selectedCategories.includes(category)) {
      this.selectedCategories = this.selectedCategories.filter(c => c !== category);
    } else {
      this.selectedCategories.push(category);
    }
    this.applyFilters();
  }

  applyFilters() {
    let items = [...this.usedItems];

    // search filter
    if (this.searchTerm) {
      items = items.filter(u =>
        u.product?.itemName?.toLowerCase().includes(this.searchTerm.toLowerCase())
      );
    }

    // category filter
    if (this.selectedCategories.length > 0) {
      items = items.filter(u => this.selectedCategories.includes(u.category));
    }

    // sorting
    items = items.sort((a, b) =>
      this.sortDirection === 'asc' ? a.qty - b.qty : b.qty - a.qty
    );

    this.filteredItems = items;
  }

  changeSort(dir: 'asc' | 'desc') {
    this.sortDirection = dir;
    this.applyFilters();
  }

  changePageSize(event: any) {
    this.pageSize = +event.target.value;
    this.page = 1; // reset to first page
  }

  // inline edit
  enableEdit(i: number, item: any) {
    this.errorMsg = '';
    this.editIndex = i;
    this.editData = {
      ...item,
      product: item.product ? { ...item.product } : {}
    };
  }

  cancelEdit() {
    this.editIndex = null;
    this.editData = {};
  }

  saveEdit(item: any) {
    const key = 'save:' + item._id;
    if (this.guard.isBusy(key)) return;
    this.errorMsg = '';

    if (!this.editData?.product?._id || Number(this.editData.qty) <= 0) {
      this.errorMsg = 'Please enter a valid quantity greater than 0.';
      return;
    }

    const payload = {
      productId: this.editData.product._id, // productId required by backend
      qty: Number(this.editData.qty)
    };
    this.guard.run(key, this.usedService.updateUsedItem(item._id, payload)).subscribe({
      next: () => {
        this.cancelEdit();
        this.loadItems();
      },
      error: (err) => {
        this.errorMsg = err?.error?.error || 'Failed to update used product';
        this.cdr.markForCheck();
      }
    });
  }

  deleteUsedProduct(id: string) {
    const key = 'delete:' + id;
    if (this.guard.isBusy(key)) return;
    if (confirm('Are you sure you want to delete this used item?')) {
      this.errorMsg = '';
      this.guard.run(key, this.usedService.deleteUsedItem(id)).subscribe({
        next: () => {
          this.usedItems = this.usedItems.filter(u => u._id !== id);
          this.applyFilters();
          this.cdr.markForCheck();
        },
        error: (err) => {
          this.errorMsg = err?.error?.error || 'Failed to delete used product';
          this.cdr.markForCheck();
        }
      });
    }
  }
}
