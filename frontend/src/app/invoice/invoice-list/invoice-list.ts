import {
  Component,
  OnInit,
  OnDestroy,
  ViewEncapsulation,
  ChangeDetectorRef,
  ElementRef,
  Renderer2,
  ViewChild
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { NgxPaginationModule } from 'ngx-pagination';
import { InvoiceService } from '../invoice';
import { HttpClient } from '@angular/common/http';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { NotoSansTamilBase64 } from "../../../assets/fonts/font-base64";
import { environment } from '../../../environments/environment';
import { LucideAngularModule, Plus, Download, Search, FileText, ChevronUp, ChevronDown, Trash2, Phone, Edit2, Check, X } from 'lucide-angular';
import { forkJoin, Subject, takeUntil } from 'rxjs';
import { CanDirective } from '../../auth/permission.directive';
import { BusinessSettingsService } from '../../services/business-settings.service';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';

@Component({
  selector: 'app-invoice-list',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    FormsModule,
    NgxPaginationModule,
    // Icons for this component are registered globally in app.config.ts
    // (see LUCIDE_ICONS provider there).
    LucideAngularModule,
    CanDirective,
    NoDoubleClickDirective,
    BtnSpinnerComponent
  ],
  templateUrl: './invoice-list.html',
  styleUrls: ['./invoice-list.css'],
  encapsulation: ViewEncapsulation.None
})
export class InvoiceListComponent implements OnInit, OnDestroy {
  readonly icons = { Plus, Download, Search, FileText, ChevronUp, ChevronDown, Trash2, Phone, Edit2, Check, X };

  // Direct handle on the #addressModal element in the template. Used to
  // physically move the modal to a direct child of <body> while it's
  // open, so its `fixed inset-0` positioning can't be broken by any
  // ancestor with transform/filter/contain/animation CSS (e.g. a
  // page-transition wrapper around <router-outlet>).
  @ViewChild('addressModal')
  addressModalRef?: ElementRef<HTMLElement>;

  private destroy$ = new Subject<void>();

  invoices: any[] = [];
  filteredInvoices: any[] = [];

  // Filters
  searchTerm: string = '';
  statusFilter: string = 'all';
  selectedRange: string = 'all';
  customStart: string = '';
  customEnd: string = '';

  invoiceDate: string = '';

  // Density & Pagination
  page: number = 1;
  itemsPerPage: number = 5;
  densitySelection: string = 'compact';
  density: 'compact' | 'normal' | 'spacious' = 'compact';

  // Totals
  totalCount: number = 0;
  totalAmount: number = 0;
  paidCount: number = 0;
  pendingCount: number = 0;

  // Sorting (driven off `selectedSort`, which matches a label in `sortOptions`)
  selectedSort = 'All (Default)';

  sortOptions = [
    { label: 'All (Default)', field: 'all', dir: '' },
    { label: 'Date (Newest)', field: 'date', dir: 'desc' },
    { label: 'Date (Oldest)', field: 'date', dir: 'asc' },
    { label: 'Value (High → Low)', field: 'totalInvoiceValue', dir: 'desc' },
    { label: 'Value (Low → High)', field: 'totalInvoiceValue', dir: 'asc' },
    { label: 'Name (A → Z)', field: 'name', dir: 'asc' },
    { label: 'Name (Z → A)', field: 'name', dir: 'desc' },
  ];

  dateOptions = [
    { label: 'All Time', value: 'all' },
    { label: 'This Month', value: 'thisMonth' },
    { label: 'Last Month', value: 'lastMonth' },
    { label: 'This Quarter', value: 'thisQuarter' },
    { label: 'Last Quarter', value: 'lastQuarter' },
    { label: 'This Financial Year', value: 'thisFY' },
    { label: 'Last Financial Year', value: 'lastFY' },
    { label: 'Custom Range', value: 'custom' }
  ];

  showAddressForm = false;
  tempBilling: any = {};
  tempShipping: any = {};
  currentInvoice: any;
  pdfAction: 'existing' | 'custom' | null = null;
  readonly guard: RequestGuard;

  // Fields added onto every invoice by normalizeInvoice() for UI purposes only.
  // Anything sent back to the server must have these stripped first.
  private static readonly UI_ONLY_FIELDS = [
    'isEditing', 'showProducts', 'editDate', 'dateLabel', 'parsedDate', 'statusClass'
  ];

  constructor(
    private service: InvoiceService,
    private router: Router,
    private http: HttpClient,
    private cdr: ChangeDetectorRef,
    private renderer: Renderer2,
    private businessSettings: BusinessSettingsService
  ) {
    this.guard = new RequestGuard(this.cdr);
  }

  ngOnInit() {
    this.loadInvoices();
  }

  ngOnDestroy() {
    // Prevent an orphan modal node surviving on <body> if the user
    // navigates away while the modal is open.
    this.closeModalPortal();

    this.destroy$.next();
    this.destroy$.complete();
  }

  loadInvoices() {
    this.service.getInvoices()
      .pipe(takeUntil(this.destroy$))
      .subscribe((res: any) => {
        this.invoices = res.map((inv: any) => this.normalizeInvoice(inv));
        this.applyFilters();
        this.debugMissingFields();
        // Explicitly trigger change detection here. Without this, the table
        // can sit populated-but-unrendered until some unrelated DOM event
        // (e.g. a click) causes Angular to run change detection anyway.
        try {
          this.cdr.detectChanges();
        } catch (err) {
          console.error('[InvoiceList] detectChanges threw — a template binding is still throwing on some row. See error below:', err);
        }
      });
  }

  /**
   * Normalizes a raw invoice record ONCE, right when it's loaded, so every
   * field the template touches is guaranteed to be a safe, already-parsed
   * value.
   */
  private normalizeInvoice(inv: any): any {
    const parsedDate = this.safeParseDate(inv.date);

    return {
      ...inv,
      statusClass: (inv.status ?? '').trim().toLowerCase() || null,
      isEditing: false,
      showProducts: false,
      // Pre-formatted for the template — no pipe call on raw data needed.
      dateLabel: parsedDate ? this.formatDateLabel(parsedDate) : (inv.date ? 'Invalid date' : 'No date on record'),
      // Keep a real Date (or null) around for sorting/filtering.
      parsedDate,
      totalInvoiceValue: Number.isFinite(Number(inv.totalInvoiceValue)) ? Number(inv.totalInvoiceValue) : 0,
    };
  }

  /**
   * Parses a date value defensively; returns null instead of throwing or
   * producing an Invalid Date.
   *
   * IMPORTANT: date-only strings ("2026-07-31") are parsed as LOCAL midnight,
   * not UTC midnight. `new Date("2026-07-31")` parses as UTC, which — once
   * compared against range boundaries built with `new Date(y, m, d)` (local
   * time) — can push a record onto the wrong side of a month/quarter
   * boundary depending on the browser's timezone offset. Parsing everything
   * on the same local-time basis is what fixes the "July shows 31 days"
   * type of bug.
   */
  private safeParseDate(value: any): Date | null {
    if (!value) return null;

    if (typeof value === 'string') {
      const dateOnly = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (dateOnly) {
        const [, y, m, d] = dateOnly;
        return new Date(Number(y), Number(m) - 1, Number(d));
      }
    }

    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }

  /** Formats a known-valid Date the same way the template used to via `| date:'MMMM d, y'`. */
  private formatDateLabel(d: Date): string {
    return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  }

  /**
   * Formats a Date as YYYY-MM-DD using LOCAL time (for <input type="date">
   * binding). Do NOT use toISOString().substring(0,10) for this — that
   * converts to UTC first and can silently shift the date by a day.
   */
  private toDateInputValue(d: Date | null): string {
    if (!d) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  /** Strips the UI-only fields normalizeInvoice() adds, so the server never receives them. */
  private stripUiFields(inv: any): any {
    const clone = { ...inv };
    for (const field of InvoiceListComponent.UI_ONLY_FIELDS) {
      delete clone[field];
    }
    return clone;
  }

  /** trackBy for the invoice *ngFor — keeps Angular's DOM diffing keyed on a stable id
   * instead of object identity, so re-filtering/sorting/paginating can't leave stale
   * bindings behind on reused row elements. */
  trackByInvoiceId(_index: number, inv: any): string {
    return inv._id ?? _index;
  }

  /**
   * One-time console diagnostic: flags any invoice missing the fields the
   * table depends on (invoiceNo, date, name, status, totalInvoiceValue).
   */
  private debugMissingFields(): void {
    const criticalFields = ['invoiceNo', 'date', 'name', 'status', 'totalInvoiceValue'];
    const incomplete = this.invoices
      .map((inv, idx) => {
        const missing = criticalFields.filter(f => inv[f] === undefined || inv[f] === null || inv[f] === '');
        return { idx, id: inv._id, missing };
      })
      .filter(entry => entry.missing.length > 0);

    if (incomplete.length > 0) {
      console.warn(
        `[InvoiceList] ${incomplete.length} of ${this.invoices.length} invoices are missing one or more ` +
        `critical fields (invoiceNo/date/name/status/totalInvoiceValue). Details:`
      );
      console.table(incomplete.map(e => ({ index: e.idx, _id: e.id, missingFields: e.missing.join(', ') })));
    }
  }

  getDateRange() {
    let start: Date | null = null;
    let end: Date | null = null;
    const now = new Date();

    switch (this.selectedRange) {
      case 'thisMonth':
        start = new Date(now.getFullYear(), now.getMonth(), 1);
        end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        break;
      case 'lastMonth':
        start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        end = new Date(now.getFullYear(), now.getMonth(), 0);
        break;
      // Quarters are aligned to the April–March financial year used by
      // thisFY/lastFY below (Q1 = Apr–Jun, Q2 = Jul–Sep, Q3 = Oct–Dec,
      // Q4 = Jan–Mar), not the calendar year. Change this if the business
      // actually wants calendar-year quarters instead.
      case 'thisQuarter': {
        const fyMonth = (now.getMonth() + 9) % 12; // shift so April = 0
        const q = Math.floor(fyMonth / 3);
        const fyStartYear = now.getMonth() < 3 ? now.getFullYear() - 1 : now.getFullYear();
        const qStartMonth = (3 + q * 3) % 12;
        const qStartYear = qStartMonth < 3 && q === 3 ? fyStartYear + 1 : fyStartYear;
        start = new Date(qStartYear, qStartMonth, 1);
        end = new Date(qStartYear, qStartMonth + 3, 0);
        break;
      }
      case 'lastQuarter': {
        const fyMonth = (now.getMonth() + 9) % 12;
        const q = Math.floor(fyMonth / 3) - 1;
        const fyStartYear = now.getMonth() < 3 ? now.getFullYear() - 1 : now.getFullYear();
        let qIndex = q;
        let effFyStartYear = fyStartYear;
        if (qIndex < 0) { qIndex = 3; effFyStartYear -= 1; }
        const qStartMonth = (3 + qIndex * 3) % 12;
        const qStartYear = qStartMonth < 3 ? effFyStartYear + 1 : effFyStartYear;
        start = new Date(qStartYear, qStartMonth, 1);
        end = new Date(qStartYear, qStartMonth + 3, 0);
        break;
      }
      case 'thisFY': {
        const fyStartYear = now.getMonth() < 3 ? now.getFullYear() - 1 : now.getFullYear();
        start = new Date(fyStartYear, 3, 1);
        end = new Date(fyStartYear + 1, 2, 31);
        break;
      }
      case 'lastFY': {
        const lfyStartYear = (now.getMonth() < 3 ? now.getFullYear() - 1 : now.getFullYear()) - 1;
        start = new Date(lfyStartYear, 3, 1);
        end = new Date(lfyStartYear + 1, 2, 31);
        break;
      }
      case 'custom':
        // Parse the <input type="date"> strings ("YYYY-MM-DD") as LOCAL
        // dates, not via `new Date(string)` (which is UTC) — keeps this in
        // sync with safeParseDate() above.
        if (this.customStart && this.customEnd) {
          const [sy, sm, sd] = this.customStart.split('-').map(Number);
          const [ey, em, ed] = this.customEnd.split('-').map(Number);
          start = new Date(sy, sm - 1, sd, 0, 0, 0, 0);
          end = new Date(ey, em - 1, ed, 23, 59, 59, 999);
        }
        break;
      case 'all':
      default:
        start = null;
        end = null;
        break;
    }

    return { start, end };
  }

  applyFilters() {
    let data = [...this.invoices];

    if (this.searchTerm.trim()) {
      const term = this.searchTerm.toLowerCase();
      data = data.filter(inv =>
        (inv.name?.toLowerCase() || '').includes(term) ||
        (inv.address?.toLowerCase() || '').includes(term) ||
        (inv.phone?.toLowerCase() || '').includes(term)
      );
    }

    if (this.statusFilter !== 'all') {
      data = data.filter(inv => inv.statusClass === this.statusFilter);
    }

    const { start, end } = this.getDateRange();
    if (start && end) {
      data = data.filter(inv => {
        // Invoices with no valid date are kept visible (rather than
        // silently excluded) so a data gap shows up as an obviously
        // incomplete row instead of just vanishing from every
        // date-range filter without explanation.
        if (!inv.parsedDate) return true;
        return inv.parsedDate >= start && inv.parsedDate <= end;
      });
    }

    if (this.selectedSort && this.selectedSort !== 'all') {
      const opt = this.sortOptions.find(o => o.label === this.selectedSort);
      if (opt && opt.field !== 'all') {
        data.sort((a, b) => {
          if (opt.field === 'date') {
            const valA = a.parsedDate ? a.parsedDate.getTime() : 0;
            const valB = b.parsedDate ? b.parsedDate.getTime() : 0;
            return opt.dir === 'asc' ? valA - valB : valB - valA;
          }

          let valA = a[opt.field];
          let valB = b[opt.field];

          if (typeof valA === 'string') {
            valA = valA.toLowerCase();
            valB = (valB || '').toLowerCase();
            return opt.dir === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
          }

          return opt.dir === 'asc' ? (valA || 0) - (valB || 0) : (valB || 0) - (valA || 0);
        });
      }
    }

    this.totalCount = data.length;
    this.totalAmount = data.reduce((sum, inv) => sum + (inv.totalInvoiceValue || 0), 0);
    this.paidCount = data.filter(inv => inv.statusClass === 'paid').length;
    this.pendingCount = data.filter(inv => inv.statusClass === 'pending').length;

    this.filteredInvoices = data;
  }

  addInvoice() {
    this.router.navigate(['/add-invoice']);
  }

  editInvoice(invoice: any) {
    // Keep a per-row backup so cancelEdit() can restore just this row
    // instead of reloading (and discarding edits on) every other row.
    invoice._backup = this.stripUiFields(invoice);
    invoice.editDate = this.toDateInputValue(invoice.parsedDate);
    invoice.isEditing = true;
  }

  saveInvoice(invoice: any) {
    const key = 'save:' + invoice._id;
    if (this.guard.isBusy(key) || this.guard.isBusy('saveAll')) return;

    if (!invoice.name?.trim()) {
      alert('Customer name is required!');
      return;
    }
    if (!invoice.editDate) {
      alert('Invoice date is required!');
      return;
    }
    if (invoice.totalInvoiceValue === null || invoice.totalInvoiceValue === undefined || invoice.totalInvoiceValue < 0) {
      alert('Total amount must be 0 or greater!');
      return;
    }

    if (invoice.editDate) {
      invoice.date = invoice.editDate;
    }

    const payload = this.stripUiFields(invoice);
    delete payload._id;
    delete payload._backup;

    this.guard.run(key, this.service.updateInvoice(invoice._id, payload)).subscribe({
      next: () => {
        invoice.isEditing = false;
        delete invoice._backup;
        this.loadInvoices();
      },
      error: (err) => {
        console.error('[InvoiceList] Failed to save invoice:', err);
        alert(err?.error?.error || err?.error?.message || 'Failed to save changes. Please try again.');
      }
    });
  }

  /** Restores just this row from its pre-edit backup — does NOT touch any other editing rows. */
  cancelEdit(invoice: any) {
    if (invoice._backup) {
      Object.assign(invoice, invoice._backup);
      delete invoice._backup;
    }
    invoice.isEditing = false;
    invoice.editDate = '';
  }

  changeDensity() {
    switch (this.densitySelection) {
      case 'compact':
        this.itemsPerPage = 5;
        this.density = 'compact';
        break;
      case 'normal':
        this.itemsPerPage = 10;
        this.density = 'normal';
        break;
      case 'spacious':
        this.itemsPerPage = 20;
        this.density = 'spacious';
        break;
      case 'detailed':
        this.itemsPerPage = 50;
        this.density = 'compact';
        break;
      case 'max':
        this.itemsPerPage = 100;
        this.density = 'compact';
        break;
    }
    this.cdr.detectChanges();
  }

  isAnyEditing(): boolean {
    return this.invoices.some(inv => inv.isEditing);
  }

  editAll() {
    this.filteredInvoices.forEach(inv => {
      inv._backup = this.stripUiFields(inv);
      inv.editDate = this.toDateInputValue(inv.parsedDate);
      inv.isEditing = true;
    });
    this.cdr.detectChanges();
  }

  saveAll() {
    if (this.guard.isBusy('saveAll')) return;

    // Validate all editing invoices first
    const invalidInvoice = this.invoices.find(
      inv => inv.isEditing && (!inv.name?.trim() || !inv.editDate || inv.totalInvoiceValue === null || inv.totalInvoiceValue === undefined || inv.totalInvoiceValue < 0)
    );
    if (invalidInvoice) {
      alert(`Invalid inputs on invoice #${invalidInvoice.invoiceNo || 'N/A'}. Please ensure Name, Date, and positive Amount are entered.`);
      return;
    }

    const editRequests = this.invoices
      .filter(inv => inv.isEditing)
      .map(inv => {
        if (inv.editDate) {
          inv.date = inv.editDate;
        }
        const payload = this.stripUiFields(inv);
        delete payload._id;
        delete payload._backup;
        return this.service.updateInvoice(inv._id, payload);
      });

    if (editRequests.length === 0) return;

    this.guard.run('saveAll', forkJoin(editRequests)).subscribe({
      next: () => {
        this.loadInvoices();
      },
      error: (err) => {
        console.error('[InvoiceList] Failed to save some invoices:', err);
        alert('Failed to save some invoices. Please review your edits.');
        this.loadInvoices();
      }
    });
  }

  /** Restores every currently-editing row from its backup — no server round trip needed. */
  cancelAll() {
    this.invoices.forEach(inv => {
      if (inv.isEditing) {
        this.cancelEdit(inv);
      }
    });
    this.applyFilters();
    this.cdr.detectChanges();
  }

  deleteInvoice(id: string) {
    const key = 'delete:' + id;
    if (this.guard.isBusy(key)) return;
    if (confirm('Are you sure?')) {
      this.guard.run(key, this.service.deleteInvoice(id)).subscribe({
        next: () => {
          this.invoices = this.invoices.filter(inv => inv._id !== id);
          this.applyFilters();
          this.cdr.detectChanges();
        },
        error: (err) => {
          console.error('[InvoiceList] Failed to delete invoice:', err);
          alert(err?.error?.error || err?.error?.message || 'Failed to delete invoice.');
        }
      });
    }
  }

  printInvoice(invoice: any) {
    const key = 'print:' + invoice._id;
    if (this.guard.isBusy(key)) return;
    // NOTE: this previously hit a hardcoded http://localhost:5000/print
    // with an API key embedded directly in frontend code (visible to
    // anyone via devtools, and only ever reachable on a dev machine).
    // Route it through the real API and let the backend attach any
    // credentials server-side instead.
    this.guard.run(key, this.http.post(environment.apiUrl + '/print', { invoice: this.stripUiFields(invoice) }))
      .subscribe({
        next: () => alert('Printed!'),
        error: (err) => {
          console.error('[InvoiceList] Print failed:', err);
          alert('Failed to print. Please try again.');
        }
      });
  }

  printFormalInvoice(inv: any) {
    this.currentInvoice = inv;
    this.invoiceDate = inv.parsedDate ? this.toDateInputValue(inv.parsedDate) : this.toDateInputValue(new Date());
    this.tempBilling = {
      name: inv.name || '',
      address: inv.address || '',
      city: inv.billingAddress?.city || '',
      state: inv.billingAddress?.state || 'Tamil Nadu'
    };
    this.showAddressForm = true;

    // Move the modal to <body> after Angular renders it, so it isn't
    // affected by any ancestor's transform/filter/animation CSS.
    this.openModalPortal();
  }

  generateWithExisting() {
    if (this.guard.isBusy('pdf')) return;
    if (!this.invoiceDate) {
      this.invoiceDate = this.currentInvoice.parsedDate
        ? this.toDateInputValue(this.currentInvoice.parsedDate)
        : this.toDateInputValue(new Date());
    }

    // Set default billing address from invoice name and address if not already set
    const billingName = this.tempBilling.name || this.currentInvoice.name || 'Customer';
    const billingAddress = this.tempBilling.address || this.currentInvoice.address || 'N/A';
    const billingCity = this.tempBilling.city || 'N/A';
    const billingState = this.tempBilling.state || 'Tamil Nadu';

    this.currentInvoice.date = this.invoiceDate;
    this.currentInvoice.billingAddress = {
      name: billingName,
      address: billingAddress,
      city: billingCity,
      state: billingState
    };

    this.pdfAction = 'existing';
    this.generateInvoicePDF(this.currentInvoice);
  }

  confirmAddresses() {
    if (this.guard.isBusy('pdf')) return;
    if (!this.invoiceDate) {
      alert('Select invoice date');
      return;
    }

    this.currentInvoice.invoiceNo = this.currentInvoice.invoiceNo;
    this.currentInvoice.date = this.invoiceDate;
    this.currentInvoice.billingAddress = { ...this.tempBilling };

    this.pdfAction = 'custom';
    this.generateInvoicePDF(this.currentInvoice);
  }

  cancelAddressForm() {
    this.showAddressForm = false;
    this.closeModalPortal();
  }

  /**
   * Moves the #addressModal element directly under <body>.
   *
   * This prevents any ancestor container with transform/filter/contain/
   * animation CSS from breaking the modal's `fixed inset-0` positioning
   * (the classic "fixed element gets trapped inside a transformed
   * ancestor" issue).
   *
   * Wrapped in setTimeout so it runs after Angular has finished creating
   * the DOM node for the *ngIf="showAddressForm" this change detection
   * cycle — ViewChild refs to *ngIf'd elements aren't reliably available
   * in the same synchronous tick the flag flips to true.
   */
  private openModalPortal(): void {
    setTimeout(() => {
      const el = this.addressModalRef?.nativeElement;

      if (el && el.parentNode !== document.body) {
        this.renderer.appendChild(document.body, el);
      }
    });
  }

  /**
   * Removes the modal from <body> once it's closed, so it doesn't linger
   * as an orphan node outside Angular's component tree.
   */
  private closeModalPortal(): void {
    const el = this.addressModalRef?.nativeElement;

    if (el && el.parentNode === document.body) {
      this.renderer.removeChild(document.body, el);
    }
  }

  /** Converts an image URL to a base64 PNG data URI so jsPDF's addImage() can use it directly. */
  loadImage(url: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'Anonymous';
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        canvas.getContext('2d')?.drawImage(img, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = (err) => reject(err);
      img.src = url;
    });
  }

  numberToWords(num: number): string {
    const a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
      'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

    if (num === 0) return 'Zero';

    const numToWords = (n: number): string => {
      if (n < 20) return a[n];
      if (n < 100) return b[Math.floor(n / 10)] + (n % 10 ? ' ' + a[n % 10] : '');
      if (n < 1000) return a[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + numToWords(n % 100) : '');
      if (n < 1000000) return numToWords(Math.floor(n / 1000)) + ' Thousand' + (n % 1000 ? ' ' + numToWords(n % 1000) : '');
      return '';
    }

    return numToWords(num);
  }

  /** Registers the bundled Tamil font with jsPDF so Tamil names/addresses render correctly. */
  private registerTamilFont(doc: jsPDF): boolean {
    try {
      doc.addFileToVFS('NotoSansTamil-Regular.ttf', NotoSansTamilBase64);
      doc.addFont('NotoSansTamil-Regular.ttf', 'NotoSansTamil', 'normal');
      return true;
    } catch (e) {
      console.warn('[InvoiceList] Failed to register Tamil font, falling back to default font:', e);
      return false;
    }
  }

  async generateInvoicePDF(inv: any) {
    this.guard.run(
      'pdf',
      this.http.post(
        environment.apiUrl + '/invoices/pdf/generate',
        this.stripUiFields(inv),
        { responseType: "blob" }
      )
    ).subscribe({
      next: (res: Blob) => {
        this.pdfAction = null;
        this.showAddressForm = false;
        this.closeModalPortal();

        const url = window.URL.createObjectURL(res);
        const a = document.createElement("a");

        a.href = url;
        a.download = `Invoice_${inv.invoiceNo}.pdf`;

        a.click();

        window.URL.revokeObjectURL(url);
      },
      error: (err) => {
        this.pdfAction = null;
        console.error('[InvoiceList] Failed to generate invoice PDF:', err);
        alert('Failed to generate invoice PDF. Please try again.');
      }
    });
  }

  generateGSTReport() {

    const { start, end } = this.getDateRange();

    if (!start || !end) {
      alert('Please select valid date range');
      return;
    }

    const filtered = this.invoices.filter(inv => {
      if (!inv.parsedDate) return false;
      return inv.parsedDate >= start && inv.parsedDate <= end;
    });

    // Cancelled invoices still exist as records — they should count toward
    // the invoice-number range and NOT be reported as "missing/deleted".
    const isCancelled = (inv: any) => (inv.statusClass === 'cancelled' || inv.status?.toLowerCase() === 'cancelled');

    const sortedByInvoiceNo = [...filtered].sort((a, b) => {
      const pa = this.extractInvoiceNoParts(a.invoiceNo);
      const pb = this.extractInvoiceNoParts(b.invoiceNo);
      if (!pa || !pb) return 0;
      if (pa.prefix !== pb.prefix) return pa.prefix.localeCompare(pb.prefix);
      return pa.num - pb.num;
    });

    const firstInvoiceNo = sortedByInvoiceNo[0]?.invoiceNo || '-';
    const lastInvoiceNo = sortedByInvoiceNo[sortedByInvoiceNo.length - 1]?.invoiceNo || '-';

    // Numbers with no record at all in the range = deleted.
    const missingInvoiceNos = this.getMissingInvoiceNos(sortedByInvoiceNo);

    // Numbers with a record, but marked cancelled = cancelled (reported separately).
    const cancelledInvoiceNos = sortedByInvoiceNo
      .filter(isCancelled)
      .map(inv => inv.invoiceNo);

    // Cancelled invoices shouldn't contribute taxable value/GST to the summary.
    const summary: any = {};

    filtered.filter(inv => !isCancelled(inv)).forEach(inv => {

      (inv.products || []).forEach((p: any) => {

        const name = p.name || p.itemName || "Item";
        const hsn = p.hsn || p.hsnCode || "-";
        const gst = Number(p.gst ?? p.gstRate ?? 0);

        const qty = Number(p.qty || 0);
        const rate = Number(p.rate || 0);

        const taxable = qty * rate;
        const gstAmount = (taxable * gst) / 100;
        const cgst = gstAmount / 2;
        const sgst = gstAmount / 2;
        const total = taxable + gstAmount;

        const key = `${name}_${hsn}_${gst}`;

        if (!summary[key]) {
          summary[key] = {
            name,
            hsn,
            gst,
            qty: 0,
            rate,
            taxable: 0,
            cgst: 0,
            sgst: 0,
            total: 0
          };
        }

        summary[key].qty += qty;
        summary[key].taxable += taxable;
        summary[key].cgst += cgst;
        summary[key].sgst += sgst;
        summary[key].total += total;
      });

    });

    this.generateGSTPDF(summary, start, end, firstInvoiceNo, lastInvoiceNo, missingInvoiceNos, cancelledInvoiceNos);
  }

  /**
   * Splits an invoice number like "INV-0042" or "WGT2026-0007" into a
   * leading non-numeric prefix and a trailing numeric part, so invoice
   * numbers can be sorted/compared numerically instead of lexically
   * (lexical sort would put "10" before "2"). Returns null if the value
   * doesn't end in digits at all.
   */
  private extractInvoiceNoParts(invoiceNo: string | undefined | null): { prefix: string; num: number; digits: number } | null {
    if (!invoiceNo) return null;
    const match = String(invoiceNo).match(/^(.*?)(\d+)$/);
    if (!match) return null;
    const [, prefix, numStr] = match;
    return { prefix, num: Number(numStr), digits: numStr.length };
  }

  /**
   * Given invoices already sorted by invoice number (within a single
   * prefix), finds numeric gaps in the sequence — invoice numbers that
   * should exist between the first and last but have no record at all.
   * These represent deleted invoices (as opposed to cancelled ones, which
   * still have a record). Numbers are re-padded to match the original
   * digit width (e.g. "0007", not "7").
   */
  private getMissingInvoiceNos(sortedInvoices: any[]): string[] {
    const missing: string[] = [];
    const parts = sortedInvoices
      .map(inv => ({ inv, parsed: this.extractInvoiceNoParts(inv.invoiceNo) }))
      .filter(p => p.parsed !== null) as { inv: any; parsed: { prefix: string; num: number; digits: number } }[];

    if (parts.length < 2) return missing;

    // Group by prefix so gap-detection never crosses e.g. "INV-" vs "WGT-" numbering.
    const byPrefix = new Map<string, { num: number; digits: number }[]>();
    parts.forEach(({ parsed }) => {
      if (!byPrefix.has(parsed.prefix)) byPrefix.set(parsed.prefix, []);
      byPrefix.get(parsed.prefix)!.push({ num: parsed.num, digits: parsed.digits });
    });

    byPrefix.forEach((entries, prefix) => {
      entries.sort((a, b) => a.num - b.num);
      const digits = entries[0].digits;
      for (let i = 1; i < entries.length; i++) {
        const prev = entries[i - 1].num;
        const curr = entries[i].num;
        for (let n = prev + 1; n < curr; n++) {
          missing.push(`${prefix}${String(n).padStart(digits, '0')}`);
        }
      }
    });

    return missing;
  }

  async generateGSTPDF(
    summary: any,
    start: Date,
    end: Date,
    firstInvoiceNo: string,
    lastInvoiceNo: string,
    missingInvoiceNos: string[] = [],
    cancelledInvoiceNos: string[] = []
  ) {
    const biz = this.businessSettings.settings();
    const logoDataUrl = await this.businessSettings.loadLogoAsDataUrl();
    const doc = new jsPDF("p", "mm", "a4");
    const pageWidth = doc.internal.pageSize.getWidth();

    const formatDate = (d: Date) =>
      `${d.getDate()}-${d.getMonth() + 1}-${d.getFullYear()}`;

    let y = 15;

    // ================= HEADER BOX =================
    doc.setFillColor(32, 55, 100);
    doc.rect(0, 0, pageWidth, 32, "F");

    const logo = logoDataUrl;
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(12, 5, 26, 22, 2, 2, "F");

    try {
      if (logo) doc.addImage(logo, "PNG", 14, 7, 22, 18);
    } catch (e) {
      console.warn("Logo failed to load for PDF:", e);
      doc.setFontSize(8);
      doc.setTextColor(255);
      doc.text(biz.businessName.slice(0, 8).toUpperCase(), 25, 15, { align: "center" });
    }

    doc.setTextColor(255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.text(biz.businessName.toUpperCase(), pageWidth / 2, 14, { align: "center" });

    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    if (biz.address) doc.text(biz.address, pageWidth / 2, 21, { align: "center" });
    if (biz.gstin) doc.text(`GSTIN: ${biz.gstin}`, pageWidth / 2, 26, { align: "center" });

    doc.setTextColor(0);
    y = 42;

    // ================= REPORT TITLE =================
    doc.setFillColor(245, 247, 250);
    doc.rect(14, y - 6, pageWidth - 28, 12, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.text("SALES GST REPORT", pageWidth / 2, y, { align: "center" });
    y += 8;

    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text(
      `From ${formatDate(start)}  To  ${formatDate(end)}`,
      pageWidth / 2,
      y,
      { align: "center" }
    );
    y += 6;

    // Invoice number range for this period
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.text(
      `Invoice No: ${firstInvoiceNo}  to  ${lastInvoiceNo}`,
      pageWidth / 2,
      y,
      { align: "center" }
    );

    // Deleted invoice numbers (no record at all in the range)
    if (missingInvoiceNos.length > 0) {
      y += 5;
      doc.setFont("helvetica", "italic");
      doc.setFontSize(8);
      doc.setTextColor(180, 30, 30);

      const noteText = `Note: ${missingInvoiceNos.length} invoice number(s) missing from this range (deleted): ${missingInvoiceNos.join(', ')}`;
      const wrapped = doc.splitTextToSize(noteText, pageWidth - 28);
      doc.text(wrapped, pageWidth / 2, y, { align: "center" });

      y += wrapped.length * 4;
      doc.setTextColor(0);
      doc.setFont("helvetica", "normal");
    }

    // Cancelled invoice numbers (record exists, excluded from totals)
    if (cancelledInvoiceNos.length > 0) {
      y += 5;
      doc.setFont("helvetica", "italic");
      doc.setFontSize(8);
      doc.setTextColor(150, 100, 0);

      const cancelNoteText = `Note: ${cancelledInvoiceNos.length} invoice(s) cancelled (excluded from totals): ${cancelledInvoiceNos.join(', ')}`;
      const wrappedCancel = doc.splitTextToSize(cancelNoteText, pageWidth - 28);
      doc.text(wrappedCancel, pageWidth / 2, y, { align: "center" });

      y += wrappedCancel.length * 4;
      doc.setTextColor(0);
      doc.setFont("helvetica", "normal");
    }

    y += 6;

    // ================= PRODUCT TABLE =================
    const productRows: any[] = [];
    const gstSummary: any = {};

    Object.values(summary).forEach((p: any) => {
      productRows.push([
        p.name,
        p.hsn,
        p.qty,
        `Rs ${p.rate.toFixed(2)}`,
        `Rs ${p.taxable.toFixed(2)}`,
        `${p.gst}%`,
        `Rs ${p.cgst.toFixed(2)}`,
        `Rs ${p.sgst.toFixed(2)}`,
        `Rs ${p.total.toFixed(2)}`
      ]);
      if (!gstSummary[p.gst]) {
        gstSummary[p.gst] = { taxable: 0, cgst: 0, sgst: 0, totalGST: 0 };
      }
      gstSummary[p.gst].taxable += p.taxable;
      gstSummary[p.gst].cgst += p.cgst;
      gstSummary[p.gst].sgst += p.sgst;
      gstSummary[p.gst].totalGST += (p.cgst + p.sgst);
    });

    autoTable(doc, {
      startY: y,
      head: [[
        "Product", "HSN", "Qty", "Rate", "Taxable Value",
        "GST %", "CGST", "SGST", "Total Amount"
      ]],
      body: productRows,
      theme: "grid",
      styles: { fontSize: 9, cellPadding: 3, halign: "center" },
      headStyles: { fillColor: [32, 55, 100], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 249, 252] },
      tableLineColor: [200, 200, 200],
      tableLineWidth: 0.2
    });

    y = (doc as any).lastAutoTable.finalY + 12;

    // ================= GST RATE SUMMARY =================
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text("GST Rate Summary", 14, y);
    y += 4;

    const gstRows: any[] = [];
    Object.keys(gstSummary).forEach(gst => {
      const g = gstSummary[gst];
      gstRows.push([
        `${gst}%`,
        `Rs ${g.taxable.toFixed(2)}`,
        `Rs ${g.cgst.toFixed(2)}`,
        `Rs ${g.sgst.toFixed(2)}`,
        `Rs ${g.totalGST.toFixed(2)}`
      ]);
    });

    autoTable(doc, {
      startY: y,
      head: [["GST %", "Taxable Value", "CGST", "SGST", "Total GST"]],
      body: gstRows,
      theme: "grid",
      styles: { fontSize: 9, cellPadding: 3, halign: "center" },
      headStyles: { fillColor: [22, 163, 74], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [244, 252, 246] }
    });

    y = (doc as any).lastAutoTable.finalY + 14;

    // ================= GRAND TOTAL BOX =================
    doc.setFillColor(240, 240, 240);
    doc.roundedRect(14, y - 6, pageWidth - 28, 24, 3, 3, "F");

    let totalTaxable = 0;
    let totalGST = 0;
    let grandTotal = 0;
    Object.values(summary).forEach((p: any) => {
      totalTaxable += p.taxable;
      totalGST += (p.cgst + p.sgst);
      grandTotal += p.total;
    });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text(`Total Taxable Value : Rs ${totalTaxable.toFixed(2)}`, 18, y);
    doc.text(`Total GST : Rs ${totalGST.toFixed(2)}`, 18, y + 7);
    doc.setFontSize(14);
    doc.text(`Grand Total (Incl GST) : Rs ${grandTotal.toFixed(2)}`, 18, y + 15);

    // ================= FOOTER =================
    doc.setDrawColor(180);
    doc.line(14, 285, pageWidth - 14, 285);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(9);
    doc.text("Generated by GST Billing System", pageWidth / 2, 290, { align: "center" });

    const filename = `WGT_GST_Report-${formatDate(start)}-to-${formatDate(end)}.pdf`;
    doc.save(filename);
  }
}
