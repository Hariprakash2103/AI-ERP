import { Component, OnInit, OnDestroy, NgZone, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ProductService } from '../product';
import { RouterModule, Router, NavigationEnd } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { NgxPaginationModule } from 'ngx-pagination';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { CanDirective } from '../../auth/permission.directive';
import { LucideAngularModule, Search, Mic, Plus, Edit2, Trash2, X, Check, Filter, SlidersHorizontal, ArrowUpDown, Package, MapPin, TrendingUp } from 'lucide-angular';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';

@Component({
  selector: 'app-product-list',
  standalone: true,
  imports: [CommonModule, RouterModule, NgxPaginationModule, FormsModule, LucideAngularModule, CanDirective, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './product-list.html'
})
export class ProductListComponent implements OnInit, OnDestroy {
  readonly icons: any = { 
    Search, 
    Mic, 
    Plus, 
    Edit2, 
    Trash2, 
    X, 
    Check, 
    Filter, 
    SlidersHorizontal, 
    ArrowUpDown, 
    Package, 
    MapPin, 
    TrendingUp 
  };

  products: any[] = [];
  filteredProducts: any[] = [];
  categories: string[] = [];
  editingId: string | null = null;
  editCache: any = {};

  searchText = '';
  selectedCategories: string[] = [];
  sortKey = '';
  sortOrder: 'asc' | 'desc' = 'asc';
  itemsPerPage: number = 10;
  pageSizes: number[] = [5, 10, 25, 50];
  page: number = 1;

  isListening = false;
  recognition: any;
  showFilters = false;

  private routerSub!: Subscription;
  private loadSub?: Subscription;
  readonly guard: RequestGuard;

  constructor(
    private service: ProductService,
    private router: Router,
    private zone: NgZone,
    private cdr: ChangeDetectorRef
  ) {
    this.guard = new RequestGuard(this.cdr);
  }

  ngOnInit() {
    this.loadProducts();

    // Listen for navigation events so cached route updates data when navigated back to
    this.routerSub = this.router.events.pipe(
      filter(event => event instanceof NavigationEnd)
    ).subscribe((event: any) => {
      if (event.urlAfterRedirects?.includes('/products') || event.url?.includes('/products')) {
        this.loadProducts();
      }
    });
  }

  ngOnDestroy() {
    if (this.routerSub) {
      this.routerSub.unsubscribe();
    }
    this.loadSub?.unsubscribe();
  }

  loadProducts() {
    this.loadSub?.unsubscribe();
    this.loadSub = this.service.getProducts().subscribe((res: any) => {
      this.products = res || [];
      this.categories = [...new Set(this.products.map((p: any) => p.category))].filter(Boolean) as string[];
      this.applyFilters();
    }, (error) => {
      // Mock data for UI demonstration
      this.products = [
        { _id: '1', itemName: 'MacBook Pro 16"', category: 'Electronics', qty: 15, rate: 250000, minQty: 5, place: 'A1' },
        { _id: '2', itemName: 'Office Chair', category: 'Furniture', qty: 4, rate: 8500, minQty: 10, place: 'B2' },
        { _id: '3', itemName: 'Wireless Mouse', category: 'Electronics', qty: 45, rate: 1200, minQty: 20, place: 'A2' },
        { _id: '4', itemName: 'Notebook A4', category: 'Stationery', qty: 120, rate: 50, minQty: 50, place: 'C1' },
      ];
      this.categories = ['Electronics', 'Furniture', 'Stationery'];
      this.applyFilters();
    });
  }

  addProduct() {
    this.router.navigate(['/add-product']);
  }

  toggleFilters() {
    this.showFilters = !this.showFilters;
  }

  startVoiceSearch() {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert('Voice search not supported 🚫');
      return;
    }

    if (this.isListening) {
      this.recognition.stop();
      this.isListening = false;
      return;
    }

    this.searchText = '';
    this.applyFilters();

    this.recognition = new SpeechRecognition();
    this.recognition.lang = 'en-IN';
    this.recognition.interimResults = false;
    this.recognition.maxAlternatives = 1;

    this.isListening = true;
    this.recognition.start();

    this.recognition.onresult = (event: any) => {
      let transcript = event.results[0][0].transcript;
      transcript = transcript.replace(/\s+/g, ' ').trim();
      this.zone.run(() => {
        this.searchText = transcript;
        this.applyFilters();
        this.isListening = false;
      });
    };

    this.recognition.onerror = (event: any) => {
      this.zone.run(() => {
        console.warn('Speech recognition error:', event.error);
        if (event.error !== 'no-speech') {
          alert('Voice search failed. Please try typing instead. 🎤❌');
        }
        this.isListening = false;
        this.recognition.stop();
      });
    };

    this.recognition.onend = () => {
      this.zone.run(() => {
        this.isListening = false;
      });
    };
  }

  editProduct(product: any) {
    this.editingId = product._id;
    this.editCache = JSON.parse(JSON.stringify(product)); // Deep copy to prevent reference mutation
  }

  cancelEdit() {
    this.editingId = null;
    this.editCache = {};
  }

  saveEdit(product: any) {
    const key = 'save:' + product._id;
    if (this.guard.isBusy(key)) return;

    // 1. Inputs validation
    if (!this.editCache.itemName || !this.editCache.itemName.trim()) {
      alert('Product Name is required!');
      return;
    }
    if (!this.editCache.category || !this.editCache.category.trim()) {
      alert('Product Category is required!');
      return;
    }
    if (this.editCache.qty === null || this.editCache.qty === undefined || this.editCache.qty < 0) {
      alert('Stock Quantity must be 0 or greater!');
      return;
    }
    if (this.editCache.rate === null || this.editCache.rate === undefined || this.editCache.rate < 0) {
      alert('Unit Rate must be 0 or greater!');
      return;
    }
    if (this.editCache.minQty === null || this.editCache.minQty === undefined || this.editCache.minQty < 0) {
      alert('Min Quantity Alert limit must be 0 or greater!');
      return;
    }

    this.guard.run(key, this.service.updateProduct(product._id, this.editCache)).subscribe({
      next: () => {
        Object.assign(product, this.editCache); // Update reference with edited values
        this.cancelEdit();
        this.applyFilters();
      },
      error: (err) => {
        console.error('[ProductList] Update failed:', err);
        alert(err?.error?.error || err?.error?.message || 'Failed to update product. Please try again.');
      }
    });
  }

  deleteProduct(product: any) {
    const key = 'delete:' + product._id;
    if (this.guard.isBusy(key)) return;

    if (confirm(`Delete product "${product.itemName}"?`)) {
      this.guard.run(key, this.service.deleteProduct(product._id)).subscribe({
        next: () => {
          this.products = this.products.filter((p) => p._id !== product._id);
          this.applyFilters();
        },
        error: (err) => {
          console.error('[ProductList] Delete failed:', err);
          alert(err?.error?.error || err?.error?.message || 'Failed to delete product. Please try again.');
        }
      });
    }
  }

  applyFilters() {
    let data = [...this.products];

    if (this.searchText.trim()) {
      data = data.filter((p) =>
        p.itemName?.toLowerCase().includes(this.searchText.toLowerCase())
      );
    }

    if (this.selectedCategories.length > 0) {
      data = data.filter((p) => this.selectedCategories.includes(p.category));
    }

    if (this.sortKey) {
      data.sort((a, b) => {
        let valA = a[this.sortKey];
        let valB = b[this.sortKey];

        if (this.sortKey === 'value') {
          valA = a.qty * a.rate;
          valB = b.qty * b.rate;
        }

        return this.sortOrder === 'asc' ? valA - valB : valB - valA;
      });
    }

    this.filteredProducts = data;
    // reset page to 1 on filter
    this.page = 1;
  }

  toggleCategory(cat: string) {
    if (this.selectedCategories.includes(cat)) {
      this.selectedCategories = this.selectedCategories.filter((c) => c !== cat);
    } else {
      this.selectedCategories.push(cat);
    }
    this.applyFilters();
  }

  setSort(event: Event) {
    const target = event.target as HTMLSelectElement;
    this.sortKey = target.value;
    this.applyFilters();
  }

  toggleSortOrder() {
    this.sortOrder = this.sortOrder === 'asc' ? 'desc' : 'asc';
    this.applyFilters();
  }

  get totalProducts() {
    return this.filteredProducts.length;
  }

  get totalValue() {
    return this.filteredProducts.reduce(
      (sum, p) => sum + p.qty * p.rate,
      0
    );
  }
}
