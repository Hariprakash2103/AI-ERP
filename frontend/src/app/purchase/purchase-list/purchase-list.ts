import { Component, OnInit, OnDestroy, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router, ActivatedRoute, NavigationEnd } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { PurchaseService } from '../purchase';
import { StatementService } from '../statement.service';
import { NgxPaginationModule } from 'ngx-pagination';
import { Subject, Subscription } from 'rxjs';
import { filter, takeUntil } from 'rxjs/operators';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CanDirective } from '../../auth/permission.directive';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';

@Component({
  selector: 'app-purchase-list',
  standalone: true,
  imports: [CommonModule, RouterModule, FormsModule, NgxPaginationModule, CanDirective, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './purchase-list.html',
  styleUrls: ['./purchase-list.css']
})
export class PurchaseListComponent implements OnInit, OnDestroy {
  purchases: any[] = [];
  filteredPurchases: any[] = [];
  suppliers: any[] = [];

  searchText: string = '';
  sortBy: string = '';
  totalAmount: number = 0;

  selectedRange: string = 'all';
  customStart: string = '';
  customEnd: string = '';
  editingId: string | null = null;
  backupPurchase: any = null;
  expandedId: string | null = null;

  // Added to support downloadSupplierStatement()
  selectedSupplierId: string = '';
  businessName: string = 'Your Company Name';

  // Pagination
  page: number = 1;
  itemsPerPage: number = 5;
  pageSizes: number[] = [5, 10, 20, 50, 100];


  // Dropdown options like Salesforce/QuickBooks
  dateOptions = [
    { label: 'This Month', value: 'thisMonth' },
    { label: 'Last Month', value: 'lastMonth' },
    { label: 'This Quarter', value: 'thisQuarter' },
    { label: 'Last Quarter', value: 'lastQuarter' },
    { label: 'This Financial Year', value: 'thisFY' },
    { label: 'Last Financial Year', value: 'lastFY' },
    { label: 'Custom Range', value: 'custom' }
  ];

  statementTypes = [
    { label: 'Today', value: 'today', icon: 'today' },
    { label: 'Yesterday', value: 'yesterday', icon: 'event_repeat' },
    { label: 'Last 7 Days', value: 'last7days', icon: 'date_range' },
    { label: 'This Month', value: 'thisMonth', icon: 'calendar_month' },
    { label: 'Last Month', value: 'lastMonth', icon: 'history' },
    { label: 'This Year', value: 'thisYear', icon: 'calendar_today' },
    { label: 'Custom Range', value: 'custom', icon: 'edit_calendar' },
    { label: 'Supplier-wise Statement', value: 'supplier-wise', icon: 'person_search' },
    { label: 'All Suppliers Statement', value: 'all-suppliers', icon: 'groups' }
  ];

  targetPurchaseId: string | null = null;
  private routerSub!: Subscription;
  private destroy$ = new Subject<void>();
  readonly guard: RequestGuard;

  constructor(
    private service: PurchaseService,
    private router: Router,
    private route: ActivatedRoute,
    private statementService: StatementService,
    private cdr: ChangeDetectorRef
  ) {
    this.guard = new RequestGuard(this.cdr);
  }

  ngOnInit() {
    this.route.queryParams.pipe(takeUntil(this.destroy$)).subscribe(params => {
      if (params['id']) {
        this.targetPurchaseId = params['id'];
        this.expandedId = params['id'];
      }
      if (params['invoiceNumber']) {
        this.searchText = params['invoiceNumber'];
      }
    });

    this.service.getPurchases().pipe(takeUntil(this.destroy$)).subscribe((res: any) => {
      this.purchases = res || [];
      this.applyFilters();
      if (this.targetPurchaseId) {
        this.expandedId = this.targetPurchaseId;
        const targetIdx = this.filteredPurchases.findIndex(p => p._id === this.targetPurchaseId);
        if (targetIdx !== -1) {
          this.page = Math.floor(targetIdx / this.itemsPerPage) + 1;
        }
      }

    });
  }

  ngOnDestroy() {
    this.routerSub?.unsubscribe();
    this.destroy$.next();
    this.destroy$.complete();
  }

  addPurchase() {
    this.router.navigate(['/add-purchase']);
  }

  toggleExpand(id: string) {
    this.expandedId = this.expandedId === id ? null : id;
  }

  markPaid(purchase: any) {
    purchase.paymentStatus = 'Paid';
    this.saveEdit(purchase);
  }

  startEdit(id: string) {
    this.editingId = id;
    const original = this.purchases.find(p => p._id === id);
    this.backupPurchase = JSON.parse(JSON.stringify(original));
  }

  cancelEdit() {
    if (this.editingId && this.backupPurchase) {
      const idx = this.purchases.findIndex(p => p._id === this.editingId);
      this.purchases[idx] = this.backupPurchase;
      this.applyFilters();
      if (this.targetPurchaseId) {
        this.expandedId = this.targetPurchaseId;
        const targetIdx = this.filteredPurchases.findIndex(p => p._id === this.targetPurchaseId);
        if (targetIdx !== -1) {
          this.page = Math.floor(targetIdx / this.itemsPerPage) + 1;
        }
      }

    }
    this.editingId = null;
    this.backupPurchase = null;
  }

  saveEdit(purchase: any) {
    const key = 'save:' + purchase._id;
    if (this.guard.isBusy(key)) return;

    purchase.totalValue = purchase.products.reduce(
      (sum: number, prod: any) => sum + (prod.qty * prod.purchasePrice), 0
    );

    const discount = Number(purchase.discount || 0);
    const netPayable = Math.max(0, purchase.totalValue - discount);

    if (purchase.paymentStatus === 'Paid') {
      purchase.paidAmount = netPayable;
      purchase.balanceAmount = 0;
    } else if (purchase.paymentStatus === 'Pending') {
      purchase.paidAmount = 0;
      purchase.balanceAmount = netPayable;
    } else {
      purchase.paidAmount = Number(purchase.paidAmount || 0);
      purchase.balanceAmount = Math.max(0, netPayable - purchase.paidAmount);
    }

    this.guard.run(key, this.service.updatePurchase(purchase._id, purchase)).subscribe({
      next: () => {
        this.editingId = null;
        this.backupPurchase = null;
        this.applyFilters();
        if (this.targetPurchaseId) {
          this.expandedId = this.targetPurchaseId;
          const targetIdx = this.filteredPurchases.findIndex(p => p._id === this.targetPurchaseId);
          if (targetIdx !== -1) {
            this.page = Math.floor(targetIdx / this.itemsPerPage) + 1;
          }
        }
      },
      error: (err: any) => {
        console.error('Update failed:', err);
        alert(err?.error?.error || err?.error?.message || 'Failed to update purchase.');
      }
    });
  }

  deletePurchase(id: string) {
    const key = 'delete:' + id;
    if (this.guard.isBusy(key)) return;
    if (confirm('Are you sure you want to delete this purchase?')) {
      this.guard.run(key, this.service.deletePurchase(id)).subscribe({
        next: () => {
          this.purchases = this.purchases.filter(p => p._id !== id);
          this.applyFilters();
          if (this.targetPurchaseId) {
            this.expandedId = this.targetPurchaseId;
            const targetIdx = this.filteredPurchases.findIndex(p => p._id === this.targetPurchaseId);
            if (targetIdx !== -1) {
              this.page = Math.floor(targetIdx / this.itemsPerPage) + 1;
            }
          }
        },
        error: (err: any) => {
          console.error('Delete failed:', err);
          alert(err?.error?.error || err?.error?.message || 'Failed to delete purchase.');
        }
      });
    }
  }

  applyFilters() {
    let data = [...this.purchases];

    if (this.searchText) {
      const lower = this.searchText.toLowerCase().trim();
      data = data.filter(p =>
        (p.invoiceNumber && p.invoiceNumber.toLowerCase().includes(lower)) ||
        (p.supplierId?.name && p.supplierId.name.toLowerCase().includes(lower)) ||
        p.products?.some((prod: any) =>
          (prod.productId?.itemName && prod.productId.itemName.toLowerCase().includes(lower)) ||
          (prod.itemName && prod.itemName.toLowerCase().includes(lower))
        )
      );
    }

    let { start, end } = this.getDateRange();
    if (start && end) {
      data = data.filter(p => {
        const date = new Date(p.invoiceDate);
        return date >= start && date <= end;
      });
    }

    if (this.sortBy) {
      data.sort((a, b) => {
        if (this.sortBy === 'dateAsc') return new Date(a.invoiceDate).getTime() - new Date(b.invoiceDate).getTime();
        if (this.sortBy === 'dateDesc') return new Date(b.invoiceDate).getTime() - new Date(a.invoiceDate).getTime();
        if (this.sortBy === 'amountAsc' || this.sortBy === 'valueAsc') return (a.totalValue || 0) - (b.totalValue || 0);
        if (this.sortBy === 'amountDesc' || this.sortBy === 'valueDesc') return (b.totalValue || 0) - (a.totalValue || 0);
        if (this.sortBy === 'supplier') return String(a.supplierId?.name || '').localeCompare(String(b.supplierId?.name || ''));
        return 0;
      });
    }

    this.filteredPurchases = data;
    this.totalAmount = data.reduce((sum, p) => sum + (p.totalValue || 0), 0);
    const totalPages = Math.max(1, Math.ceil(this.filteredPurchases.length / this.itemsPerPage));
    if (this.page > totalPages) { this.page = totalPages; }
  }

  onPageSizeChange(size: number | string) {
    const parsed = Number(size);
    if (!this.pageSizes.includes(parsed)) return;
    this.itemsPerPage = parsed;
    this.page = 1;
  }

  getDateRange() {
    let start: Date | null = null;
    let end: Date | null = null;
    const now = new Date();


    switch (this.selectedRange) {
      case 'thisMonth':
        start = new Date(now.getFullYear(), now.getMonth(), 1);
        end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
        break;
      case 'lastMonth':
        start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
        break;
      case 'thisYear':
        start = new Date(now.getFullYear(), 0, 1);
        end = new Date(now.getFullYear(), 11, 31, 23, 59, 59);
        break;
      case 'custom':
        if (this.customStart && this.customEnd) {
          start = new Date(this.customStart);
          end = new Date(this.customEnd);
          end.setHours(23, 59, 59);
        }
        break;
    }

    return { start, end };
  }

  // =====================================================
  // STATEMENT DROPDOWN & MULTI-FORMAT EXPORT
  // =====================================================
  downloadSupplierStatement(purchase: any) {
    const supplier = purchase.supplierId;
    if (!supplier?._id) {
      alert('This purchase has no supplier linked.');
      return;
    }

    // Download official high-fidelity statement PDF from backend with real Wigro Green Tech data
    this.statementService.downloadPdf(supplier._id, {}, supplier.name);
  }
}