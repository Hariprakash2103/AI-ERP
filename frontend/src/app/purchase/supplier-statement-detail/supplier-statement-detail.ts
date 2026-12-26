import { ChangeDetectorRef, Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, ActivatedRoute, Router } from '@angular/router';
import { NgxPaginationModule } from 'ngx-pagination';
import { Subject, Subscription, takeUntil } from 'rxjs';
import { StatementService, LedgerRow, SupplierLedger, StatementFilters } from '../statement.service';
import { PurchaseService } from '../purchase';
import { BusinessSettingsService } from '../../services/business-settings.service';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';

@Component({
  selector: 'app-supplier-statement-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, NgxPaginationModule, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './supplier-statement-detail.html',
  styleUrls: ['./supplier-statement-detail.css']
})
export class SupplierStatementDetailComponent implements OnInit, OnDestroy {

  guard!: RequestGuard;
  private destroy$ = new Subject<void>();
  private loadSub?: Subscription;

  supplierId = '';
  supplier: any = null;
  ledger: SupplierLedger | null = null;

  loading = false;
  error = '';
  toast = '';
  toastType: 'success' | 'error' | 'info' = 'success';
  private toastTimer: any;

  // Filters
  selectedRange = 'all';
  customFrom = '';
  customTo = '';
  search = '';

  // Pagination + sort
  page = 1;
  limit = 15;
  pageSizes = [10, 15, 25, 50];
  sortCol = '';
  sortDir: 'asc' | 'desc' = 'desc';

  // Download state
  showDownloadMenu = false;
  loadingPdf = false;
  loadingCsv = false;

  dateOptions = [
    { label: 'All Time',   value: 'all'       },
    { label: 'Today',      value: 'today'     },
    { label: 'This Week',  value: 'thisWeek'  },
    { label: 'This Month', value: 'thisMonth' },
    { label: 'Last Month', value: 'lastMonth' },
    { label: 'Custom',     value: 'custom'    }
  ];

  generatedAt = new Date();

  // Payment Recording Modal State
  showPaymentModal = false;
  get savingPayment(): boolean {
    return this.guard.isBusy('savePayment');
  }
  activePaymentRow: LedgerRow | null = null;
  paymentForm = {
    invoiceNumber: '',
    purchaseAmount: 0,
    discount: 0,
    netPayable: 0,
    paidAmount: 0,
    balanceAmount: 0,
    paymentStatus: 'Pending' as 'Paid' | 'Partial' | 'Pending',
    paymentMethod: 'Cash',
    notes: ''
  };

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private svc: StatementService,
    private purchaseService: PurchaseService,
    public businessSettings: BusinessSettingsService,
    private cdr: ChangeDetectorRef
  ) {
    this.guard = new RequestGuard(this.cdr);
  }

  ngOnInit() {
    this.supplierId = this.route.snapshot.paramMap.get('id') || '';
    if (!this.supplierId) { this.router.navigate(['/supplier-statements']); return; }

    // Check if auto-print was requested
    this.route.queryParams.pipe(takeUntil(this.destroy$)).subscribe(params => {
      if (params['print'] === '1') {
        this.load(true);
      } else {
        this.load();
      }
    });
  }

  ngOnDestroy() {
    clearTimeout(this.toastTimer);
    this.loadSub?.unsubscribe();
    this.destroy$.next();
    this.destroy$.complete();
  }

  load(autoPrint = false) {
    this.loadSub?.unsubscribe();
    this.loading = true;
    this.error = '';
    this.generatedAt = new Date();
    const filters = this.buildFilters();
    this.loadSub = this.svc.getStatement(this.supplierId, filters).subscribe({
      next: res => {
        this.supplier = res.supplier;
        this.ledger = res.ledger;
        this.loading = false;
        this.cdr.markForCheck();
        if (autoPrint) setTimeout(() => window.print(), 600);
      },
      error: err => {
        this.error = err?.error?.error || 'Failed to load statement';
        this.loading = false;
        this.showToast(this.error, 'error');
        this.cdr.markForCheck();
      }
    });
  }

  buildFilters(): StatementFilters {
    const { from, to } = this.getDateRange();
    return {
      from: from ? from.toISOString().slice(0, 10) : undefined,
      to:   to   ? to.toISOString().slice(0, 10)   : undefined,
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

  sort(col: string) {
    if (this.sortCol === col) {
      this.sortDir = this.sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortCol = col;
      this.sortDir = 'desc';
    }
    // Client-side sort on current page rows
    if (!this.ledger) return;
    this.ledger.rows.sort((a: any, b: any) => {
      const va = a[col] ?? '';
      const vb = b[col] ?? '';
      const cmp = va < vb ? -1 : va > vb ? 1 : 0;
      return this.sortDir === 'asc' ? cmp : -cmp;
    });
  }

  sortIcon(col: string): string {
    if (this.sortCol !== col) return 'unfold_more';
    return this.sortDir === 'asc' ? 'arrow_upward' : 'arrow_downward';
  }

  downloadPdf() {
    if (this.loadingPdf) return;
    this.loadingPdf = true;
    this.showToast('Generating PDF…', 'info');
    this.svc.downloadPdf(this.supplierId, this.buildFilters(), this.supplier?.name);
    setTimeout(() => { this.loadingPdf = false; }, 5000);
  }

  downloadCsv() {
    if (this.loadingCsv) return;
    this.loadingCsv = true;
    this.showToast('Generating CSV…', 'info');
    this.svc.downloadCsv(this.supplierId, this.buildFilters(), this.supplier?.name);
    setTimeout(() => { this.loadingCsv = false; }, 5000);
  }

  printStatement() { window.print(); }

  navigateToPurchase(row: any) {
    if (row && row._id) {
      this.router.navigate(['/purchases'], {
        queryParams: {
          id: row._id,
          invoiceNumber: row.invoiceNumber
        }
      });
    }
  }

  // ══════════════ PAYMENT MODAL ACTIONS ══════════════
  openPaymentModal(row: LedgerRow) {
    this.activePaymentRow = row;
    const purchaseAmt = Number(row.purchaseAmount || 0);
    const disc = Number(row.discount || 0);
    const net = Math.max(0, purchaseAmt - disc);
    const paid = Number(row.paidAmount || 0);
    const status = (row.paymentStatus as 'Paid' | 'Partial' | 'Pending') || 'Pending';

    this.paymentForm = {
      invoiceNumber: row.invoiceNumber || '',
      purchaseAmount: purchaseAmt,
      discount: disc,
      netPayable: net,
      paidAmount: paid,
      balanceAmount: Math.max(0, net - paid),
      paymentStatus: status,
      paymentMethod: row.paymentMethod || 'Cash',
      notes: row.notes || ''
    };
    this.recalcPayment();
    this.showPaymentModal = true;
  }

  closePaymentModal() {
    this.showPaymentModal = false;
    this.activePaymentRow = null;
  }

  setPaymentStatus(status: 'Paid' | 'Partial' | 'Pending') {
    this.paymentForm.paymentStatus = status;
    this.recalcPayment();
  }

  onDiscountChange() {
    this.recalcPayment();
  }

  onPaidAmountChange() {
    const total = Math.max(0, Number(this.paymentForm.purchaseAmount || 0));
    const disc = Math.max(0, Number(this.paymentForm.discount || 0));
    const net = Math.max(0, total - disc);
    this.paymentForm.netPayable = net;

    const paid = Math.max(0, Number(this.paymentForm.paidAmount || 0));
    if (paid >= net && net > 0) {
      this.paymentForm.paymentStatus = 'Paid';
      this.paymentForm.balanceAmount = 0;
    } else if (paid <= 0) {
      this.paymentForm.paymentStatus = 'Pending';
      this.paymentForm.balanceAmount = net;
    } else {
      this.paymentForm.paymentStatus = 'Partial';
      this.paymentForm.balanceAmount = Math.max(0, net - paid);
    }
  }

  recalcPayment() {
    const total = Math.max(0, Number(this.paymentForm.purchaseAmount || 0));
    const disc = Math.max(0, Number(this.paymentForm.discount || 0));
    const net = Math.max(0, total - disc);
    this.paymentForm.netPayable = net;

    if (this.paymentForm.paymentStatus === 'Paid') {
      this.paymentForm.paidAmount = net;
      this.paymentForm.balanceAmount = 0;
    } else if (this.paymentForm.paymentStatus === 'Pending') {
      this.paymentForm.paidAmount = 0;
      this.paymentForm.balanceAmount = net;
    } else {
      // Partial
      const paid = Math.max(0, Number(this.paymentForm.paidAmount || 0));
      if (paid >= net && net > 0) {
        this.paymentForm.paidAmount = net;
        this.paymentForm.balanceAmount = 0;
      } else {
        this.paymentForm.balanceAmount = Math.max(0, net - paid);
      }
    }
  }

  savePaymentModal() {
    if (this.guard.isBusy('savePayment')) return;
    if (!this.activePaymentRow || !this.activePaymentRow._id) return;
    this.recalcPayment();

    const payload = {
      paymentStatus: this.paymentForm.paymentStatus,
      paidAmount: this.paymentForm.paidAmount,
      discount: this.paymentForm.discount,
      paymentMethod: this.paymentForm.paymentMethod,
      notes: this.paymentForm.notes,
      invoiceNumber: this.paymentForm.invoiceNumber
    };

    this.guard.run('savePayment', this.purchaseService.updatePayment(this.activePaymentRow._id, payload)).subscribe({
      next: () => {
        this.showPaymentModal = false;
        this.showToast('Payment & remarks saved successfully! Statement updated.', 'success');
        this.load(); // Refresh statement and recalculate balances
      },
      error: (err: any) => {
        this.showToast(err?.error?.error || 'Failed to save payment', 'error');
        this.cdr.markForCheck();
      }
    });
  }

  back() { this.router.navigate(['/supplier-statements']); }

  showToast(msg: string, type: 'success' | 'error' | 'info' = 'success') {
    clearTimeout(this.toastTimer);
    this.toast = msg;
    this.toastType = type;
    this.toastTimer = setTimeout(() => { this.toast = ''; }, 3500);
  }

  getRowClass(row: LedgerRow): string {
    switch (row.paymentStatus) {
      case 'Paid':    return 'row-paid';
      case 'Partial': return 'row-partial';
      default:        return 'row-pending';
    }
  }

  getStatusClass(s: string): string {
    switch (s) {
      case 'Paid':    return 'badge paid';
      case 'Partial': return 'badge partial';
      default:        return 'badge pending';
    }
  }

  getPeriodLabel(): string {
    if (this.selectedRange === 'custom' && this.customFrom && this.customTo) {
      return `${this.customFrom} to ${this.customTo}`;
    }
    return this.dateOptions.find(o => o.value === this.selectedRange)?.label || 'All Time';
  }
}
