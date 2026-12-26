import { ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NgxPaginationModule } from 'ngx-pagination';
import { Router, RouterModule } from '@angular/router';
import { Subscription } from 'rxjs';
import { WastedItemService } from '../wasteditem';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';

type SortField = '' | 'qty' | 'date' | 'category';
type SortDir = 'asc' | 'desc';

@Component({
  selector: 'app-wasteditem-list',
  standalone: true,
  imports: [CommonModule, DatePipe, FormsModule, NgxPaginationModule, RouterModule, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './wasteditem-list.html',
  styleUrls: ['./wasteditem-list.css']
})
export class WastedItemListComponent implements OnInit, OnDestroy {
  wastedItems: any[] = [];
  filteredItems: any[] = [];
  editingItemId: string | null = null;
  errorMsg = '';
  guard!: RequestGuard;
  private loadSub?: Subscription;

  categories: string[] = [];
  selectedCategories: string[] = [];

  searchTerm: string = '';
  sortField: SortField = '';
  sortDirection: SortDir = 'asc';

  // pagination
  page: number = 1;
  itemsPerPage: number = 5;

  constructor(
    private wastedItemService: WastedItemService,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {
    this.guard = new RequestGuard(this.cdr);
  }

  ngOnInit(): void {
    this.loadItems();
  }

  ngOnDestroy(): void {
    this.loadSub?.unsubscribe();
  }

  loadItems() {
    this.loadSub?.unsubscribe();
    this.errorMsg = '';
    this.loadSub = this.wastedItemService.getWastedItems().subscribe({
      next: data => {
        this.wastedItems = data;
        this.filteredItems = [...this.wastedItems];
        this.categories = [...new Set(this.wastedItems.map(i => i.category))];
        this.applyFilters();
        this.cdr.markForCheck();
      },
      error: err => {
        this.errorMsg = err?.error?.error || 'Failed to load wasted items';
        this.cdr.markForCheck();
      }
    });
  }

  // ➕ Add wasted product
  addWastedProduct() {
    this.router.navigate(['/add-wasted-item']);
  }

  deleteItem(id: string) {
    const key = 'delete:' + id;
    if (this.guard.isBusy(key)) return;
    if (confirm('Delete this wasted item?')) {
      this.errorMsg = '';
      this.guard.run(key, this.wastedItemService.deleteWastedItem(id)).subscribe({
        next: () => this.loadItems(),
        error: err => {
          this.errorMsg = err?.error?.error || 'Failed to delete wasted item';
          this.cdr.markForCheck();
        }
      });
    }
  }

  // ✏️ Inline edit
  startEdit(item: any) {
    this.errorMsg = '';
    this.editingItemId = item._id;
  }

  saveEdit(item: any) {
    const key = 'save:' + item._id;
    if (this.guard.isBusy(key)) return;
    this.errorMsg = '';

    if (Number(item.wastedQty) <= 0) {
      this.errorMsg = 'Wasted quantity must be greater than 0.';
      return;
    }

    // 🔒 Do NOT send/modify `date` — keep original
    const payload = {
      productId: item.product._id,
      wastedQty: Number(item.wastedQty),
      category: item.category
    };

    this.guard.run(key, this.wastedItemService.updateWastedItem(item._id, payload)).subscribe({
      next: () => {
        this.editingItemId = null;
        this.loadItems();
      },
      error: err => {
        console.error('Update failed', err);
        this.errorMsg = err?.error?.error || 'Failed to update wasted item';
        this.cdr.markForCheck();
      }
    });
  }

  cancelEdit() {
    this.editingItemId = null;
    this.loadItems();
  }

  // 🔍 search + filter + sort
  applyFilters() {
    let items = [...this.wastedItems];

    // search
    if (this.searchTerm) {
      const term = this.searchTerm.toLowerCase();
      items = items.filter(item =>
        item.product.itemName.toLowerCase().includes(term)
      );
    }

    // category filter
    if (this.selectedCategories.length > 0) {
      items = items.filter(item => this.selectedCategories.includes(item.category));
    }

    // sorting (ASC/DESC)
    if (this.sortField) {
      const dir = this.sortDirection === 'asc' ? 1 : -1;
      items.sort((a, b) => {
        if (this.sortField === 'qty') {
          return (a.wastedQty - b.wastedQty) * dir;
        }
        if (this.sortField === 'date') {
          return (new Date(a.date).getTime() - new Date(b.date).getTime()) * dir;
        }
        if (this.sortField === 'category') {
          return a.category.localeCompare(b.category) * dir;
        }
        return 0;
      });
    }

    this.filteredItems = items;
    // reset to first page after filter/sort to avoid empty page confusion
    this.page = 1;
  }

  toggleCategory(cat: string) {
    if (this.selectedCategories.includes(cat)) {
      this.selectedCategories = this.selectedCategories.filter(c => c !== cat);
    } else {
      this.selectedCategories.push(cat);
    }
    this.applyFilters();
  }

  trackById(index: number, item: any): string {
  return item._id;
}

}
