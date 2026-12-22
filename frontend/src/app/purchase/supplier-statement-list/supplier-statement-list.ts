import { Component, OnInit, OnDestroy, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Router } from '@angular/router';
import { NgxPaginationModule } from 'ngx-pagination';
import { StatementService, SupplierSummary, StatementFilters } from '../statement.service';
import { BusinessSettingsService } from '../../services/business-settings.service';

@Component({
  selector: 'app-supplier-statement-list',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, NgxPaginationModule],
  templateUrl: './supplier-statement-list.html',
  styleUrls: ['./supplier-statement-list.css']
})
export class SupplierStatementListComponent implements OnInit, OnDestroy {

  suppliers: SupplierSummary[] = [];
  totalCount = 0;
  loading = false;
  error = '';
  toast = '';
  toastType: 'success' | 'error' | 'info' = 'success';
  private toastTimer: any;
  now = new Date();

  // Filters
  search = '';
  statusFilter = '';
  selectedRange = 'all';
  customFrom = '';
  customTo = '';

  // Pagination
  page = 1;
  limit = 10;
  pageSizes = [5, 10, 25, 50];

  // Global download menu state
  showGlobalMenu = false;

  // Bulk loading flags
  loadingPdf  = false;
  loadingCsv  = false;
  loadingZip  = false;

  dateOptions = [
    { label: 'All Time',    value: 'all'       },
    { label: 'Today',       value: 'today'     },
    { label: 'This Week',   value: 'thisWeek'  },
    { label: 'This Month',  value: 'thisMonth' },
    { label: 'Last Month',  value: 'lastMonth' },
    { label: 'Custom',      value: 'custom'    }
  ];

  constructor(
    private svc: StatementService,
    private router: Router,
    public businessSettings: BusinessSettingsService
  ) {}

  ngOnInit() { this.load(); }
  ngOnDestroy() { clearTimeout(this.toastTimer); }

  // ── Close dropdown when clicking outside
  @HostListener('document:click', ['$event'])
  onDocClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    if (!target.closest('.global-menu-wrapper')) this.showGlobalMenu = false;
  }

  load() {
    this.loading = true;
    this.error = '';
    const filters = this.buildFilters();
    this.svc.getSuppliers(filters).subscribe({
      next: res => {
        this.suppliers = res.suppliers;
        this.totalCount = res.total;
        this.loading = false;
      },
      error: err => {
        this.error = err?.error?.error || 'Failed to load suppliers';
        this.loading = false;
        this.showToast(this.error, 'error');
      }
    });
  }

  buildFilters(): StatementFilters {
    const { from, to } = this.getDateRange();
    return {
      from: from ? from.toISOString().slice(0, 10) : undefined,
      to:   to   ? to.toISOString().slice(0, 10)   : undefined,
      status: this.statusFilter || undefined,
      search: this.search || undefined,
      page: this.page,
      limit: this.limit
    };
  }

  getDateRange(): { from: Date | null; to: Date | null } {
    const now = new Date();
    switch (this.selectedRange) {
      case 'today':
        return { from: new Date(now.getFullYear(), now.getMonth(), now.getDate()),
                 to:   new Date(now.getFullYear(), now.getMonth(), now.getDate()) };
      case 'thisWeek': {
        const day = now.getDay();
        return { from: new Date(now.getFullYear(), now.getMonth(), now.getDate() - day),
                 to:   new Date(now.getFullYear(), now.getMonth(), now.getDate() - day + 6) };
      }
      case 'thisMonth':
        return { from: new Date(now.getFullYear(), now.getMonth(), 1),
                 to:   new Date(now.getFullYear(), now.getMonth() + 1, 0) };
      case 'lastMonth':
        return { from: new Date(now.getFullYear(), now.getMonth() - 1, 1),
                 to:   new Date(now.getFullYear(), now.getMonth(), 0) };
      case 'custom':
        return {
          from: this.customFrom ? new Date(this.customFrom) : null,
          to:   this.customTo   ? new Date(this.customTo)   : null
        };
      default:
        return { from: null, to: null };
    }
  }

  applyFilters() { this.page = 1; this.load(); }
  onPageChange(p: number) { this.page = p; this.load(); }
  onLimitChange() { this.page = 1; this.load(); }

  viewStatement(supplierId: string) {
    this.router.navigate(['/supplier-statements', supplierId]);
  }

  downloadPdf(supplierId: string, name: string) {
    this.showToast(`Generating PDF for ${name}…`, 'info');
    this.svc.downloadPdf(supplierId, this.buildFilters());
  }

  downloadCsv(supplierId: string, name: string) {
    this.showToast(`Generating CSV for ${name}…`, 'info');
    this.svc.downloadCsv(supplierId, this.buildFilters());
  }

  printStatement(supplierId: string) {
    this.router.navigate(['/supplier-statements', supplierId], { queryParams: { print: '1' } });
  }

  toggleGlobalMenu() { this.showGlobalMenu = !this.showGlobalMenu; }

  downloadAllPdf() {
    this.showGlobalMenu = false;
    if (this.loadingPdf) return;
    this.loadingPdf = true;
    this.showToast('Generating all-suppliers PDF…', 'info');
    const filters = this.buildFilters();
    this.svc.downloadAllPdf(filters);
    setTimeout(() => { this.loadingPdf = false; }, 4000);
  }

  downloadAllCsv() {
    this.showGlobalMenu = false;
    if (this.loadingCsv) return;
    this.loadingCsv = true;
    this.showToast('Generating all-suppliers CSV…', 'info');
    this.svc.downloadAllCsv(this.buildFilters());
    setTimeout(() => { this.loadingCsv = false; }, 4000);
  }

  downloadAllZip() {
    this.showGlobalMenu = false;
    if (this.loadingZip) return;
    this.loadingZip = true;
    this.showToast('Building ZIP — this may take a moment…', 'info');
    this.svc.downloadAllZip(this.buildFilters());
    setTimeout(() => { this.loadingZip = false; }, 8000);
  }

  printAll() {
    this.showGlobalMenu = false;
    window.print();
  }

  showToast(msg: string, type: 'success' | 'error' | 'info' = 'success') {
    clearTimeout(this.toastTimer);
    this.toast = msg;
    this.toastType = type;
    this.toastTimer = setTimeout(() => { this.toast = ''; }, 3500);
  }
  getMin(a: number, b: number): number {
  return Math.min(a, b);
}

  getStatusClass(status: string): string {
    switch (status) {
      case 'Paid':    return 'status paid';
      case 'Partial': return 'status partial';
      default:        return 'status pending';
    }
  }

  getPeriodLabel(): string {
    if (this.selectedRange === 'custom' && this.customFrom && this.customTo) {
      return `${this.customFrom} to ${this.customTo}`;
    }
    return this.dateOptions.find(o => o.value === this.selectedRange)?.label || 'All Time';
  }

  trackById(_: number, s: SupplierSummary) { return s._id; }
}
