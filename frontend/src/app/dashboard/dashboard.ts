import { Component, OnInit, OnDestroy, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { environment } from '../../environments/environment';
import { BaseChartDirective } from 'ng2-charts';
import {
  LucideAngularModule,
  TrendingUp, TrendingDown, ShoppingBag, Wallet, AlertCircle, ArrowUpRight,
  ArrowDownRight, Download, FileText, FileSpreadsheet, Package, Users, Tag,
  RefreshCw, Activity, Clock, AlertTriangle, CheckCircle, BarChart2,
  ShoppingCart, Receipt, Truck, Zap, Eye, Plus, DollarSign, Box
} from 'lucide-angular';
import { ChartConfiguration, ChartOptions } from 'chart.js';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { forkJoin, interval, Subscription, of } from 'rxjs';
import { switchMap, startWith, catchError } from 'rxjs/operators';
import { Chart, registerables } from 'chart.js';
import { AuthService } from '../auth/auth';
import { BusinessSettingsService } from '../services/business-settings.service';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, RouterModule, FormsModule, BaseChartDirective, LucideAngularModule],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.css'
})
export class Dashboard implements OnInit, OnDestroy {
  readonly icons = {
    TrendingUp, TrendingDown, ShoppingBag, Wallet, AlertCircle, ArrowUpRight,
    ArrowDownRight, Download, FileText, FileSpreadsheet, Package, Users, Tag,
    RefreshCw, Activity, Clock, AlertTriangle, CheckCircle, BarChart2,
    ShoppingCart, Receipt, Truck, Zap, Eye, Plus, DollarSign, Box
  };

  // Live data
  totalSales = 0;
  totalPurchase = 0;
  profit = 0;
  profitMargin = 0;
  totalProducts = 0;
  totalInvoices = 0;
  totalPurchases = 0;
  totalSuppliers = 0;
  totalPending = 0;
  pendingInvoicesCount = 0;
  lowStockProducts: any[] = [];
  recentInvoices: any[] = [];
  recentPurchases: any[] = [];
  activityFeed: any[] = [];

  // NEW: pending aging breakdown (all-time, not scoped to dateRange)
  pendingAging: { current: number; d30: number; d60: number; d90plus: number } =
    { current: 0, d30: 0, d60: 0, d90plus: 0 };

  loading = true;
  refreshing = false;
  error = '';
  lastUpdated: Date = new Date();

  // Previous values for delta animation
  prevSales = 0;
  prevProfit = 0;

  productAnalysis: any[] = [];
  categoryAnalysis: any[] = [];
  customerAnalysis: any[] = [];

  // Date filter
  dateRange: 'all' | 'today' | 'week' | 'month' | 'year' = 'all';
  dateRangeOptions: Array<'all' | 'today' | 'week' | 'month' | 'year'> = ['all', 'today', 'week', 'month', 'year'];

  showExportMenu = false;

  private pollSub?: Subscription;
  private readonly POLL_INTERVAL = 30000; // 30 seconds

  // Chart
  public areaChartData: ChartConfiguration<'line'>['data'] = {
    labels: [],
    datasets: [
      {
        data: [], label: 'Revenue',
        borderColor: '#818CF8',
        backgroundColor: 'rgba(129,140,248,0.12)',
        fill: true, tension: 0.45, pointRadius: 4,
        pointBackgroundColor: '#818CF8',
        pointBorderColor: '#fff', pointBorderWidth: 2
      },
      {
        data: [], label: 'Cost',
        borderColor: '#06B6D4',
        backgroundColor: 'rgba(6,182,212,0.08)',
        fill: true, tension: 0.45, pointRadius: 4,
        pointBackgroundColor: '#06B6D4',
        pointBorderColor: '#fff', pointBorderWidth: 2
      }
    ]
  };

  public areaChartOptions: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: '#161B2E',
        titleColor: '#94A3B8',
        bodyColor: '#F1F5F9',
        borderColor: '#2D3748',
        borderWidth: 1,
        padding: 12,
        callbacks: {
          label: (ctx) => ` ${ctx.dataset.label}: ₹${(ctx.raw as number).toLocaleString('en-IN')}`
        }
      }
    },
    scales: {
      y: {
        grid: { color: 'rgba(45,55,72,0.5)' },
        ticks: { color: '#94A3B8', callback: (v) => '₹' + Number(v).toLocaleString('en-IN') }
      },
      x: { grid: { display: false }, ticks: { color: '#94A3B8' } }
    }
  };

  public barChartData: ChartConfiguration<'bar'>['data'] = {
    labels: [],
    datasets: [
      { data: [], label: 'Profit', backgroundColor: 'rgba(129,140,248,0.8)', borderRadius: 8, borderSkipped: false }
    ]
  };

  public barChartOptions: ChartOptions<'bar'> = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: '#161B2E',
        bodyColor: '#F1F5F9',
        borderColor: '#2D3748',
        borderWidth: 1,
        padding: 10
      }
    },
    scales: {
      y: { grid: { color: 'rgba(45,55,72,0.4)' }, ticks: { color: '#94A3B8' } },
      x: { grid: { display: false }, ticks: { color: '#94A3B8' } }
    }
  };

  constructor(
    private http: HttpClient,
    private cdr: ChangeDetectorRef,
    private authService: AuthService,
    private businessSettings: BusinessSettingsService
  ) {
    Chart.register(...registerables);
  }

  private getHeaders() {
    return { headers: new HttpHeaders({ Authorization: 'Bearer ' + this.authService.getToken() }) };
  }

  ngOnInit(): void {
    this.startPolling();
  }

  ngOnDestroy(): void {
    this.pollSub?.unsubscribe();
  }

  startPolling(): void {
    const h = this.getHeaders();
    this.pollSub = interval(this.POLL_INTERVAL).pipe(
      startWith(0),
      switchMap(() => forkJoin({
        products: this.http.get<any[]>(environment.apiUrl + '/products', h).pipe(catchError(() => of([]))),
        purchases: this.http.get<any[]>(environment.apiUrl + '/purchases', h).pipe(catchError(() => of([]))),
        invoices: this.http.get<any[]>(environment.apiUrl + '/invoices', h).pipe(catchError(() => of([]))),
        suppliers: this.http.get<any[]>(environment.apiUrl + '/suppliers', h).pipe(catchError(() => of([])))
      }))
    ).subscribe({
      next: (res) => {
        this.prevSales = this.totalSales;
        this.prevProfit = this.profit;
        this.processAll(res);
        this.lastUpdated = new Date();
        this.loading = false;
        this.refreshing = false;
        this.error = '';
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Dashboard error:', err);
        this.error = 'Unable to fetch live data. Retrying in 30s...';
        this.loading = false;
        this.refreshing = false;
        this.cdr.detectChanges();
      }
    });
  }

  manualRefresh(): void {
    this.refreshing = true;
    this.pollSub?.unsubscribe();
    this.startPolling();
  }

  setDateRange(r: 'all' | 'today' | 'week' | 'month' | 'year') {
    this.dateRange = r;
    this.manualRefresh();
  }

  processAll(res: { products: any[], purchases: any[], invoices: any[], suppliers: any[] }) {
    this.totalProducts = (res.products || []).length;
    this.totalPurchases = (res.purchases || []).length;
    this.totalSuppliers = (res.suppliers || []).length;
    // NOTE: totalInvoices is set inside processAnalytics using the
    // date-filtered invoice list, so the KPI card reflects "this {{ dateRange }}".

    // Low stock (qty <= minQty)
    this.lowStockProducts = (res.products || [])
      .filter(p => {
        const qty = p.quantity ?? p.qty ?? p.stock ?? 0;
        const minQty = p.minQty ?? p.minQuantity ?? 5;
        return qty <= minQty;
      })
      .slice(0, 8);

    // Recent invoices (last 5)
    this.recentInvoices = [...(res.invoices || [])]
      .sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime())
      .slice(0, 5);

    // Recent purchases (last 5)
    this.recentPurchases = [...(res.purchases || [])]
      .sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime())
      .slice(0, 5);

    // Build activity feed — sort by date DESC first, so we take the truly
    // most-recent invoices/purchases, not just whatever happened to be
    // first in the API's (unordered) response array.
    const sortedInvoicesForFeed = [...(res.invoices || [])].sort(
      (a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
    );
    const sortedPurchasesForFeed = [...(res.purchases || [])].sort(
      (a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
    );
    this.buildActivityFeed(sortedInvoicesForFeed, sortedPurchasesForFeed);

    // Analytics (revenue, cost, profit, pending, top customers, charts)
    this.processAnalytics(res);
  }

  buildActivityFeed(invoices: any[], purchases: any[]) {
    const activities: any[] = [];
    invoices.slice(0, 10).forEach(inv => {
      activities.push({
        type: 'invoice',
        icon: 'receipt',
        color: 'text-primary',
        bg: 'bg-primary/10',
        title: `Invoice to ${inv.name || 'Customer'}`,
        amount: this.computeInvoiceTotal(inv),
        time: new Date(inv.date || inv.createdAt),
        status: inv.status
      });
    });
    purchases.slice(0, 10).forEach(pur => {
      activities.push({
        type: 'purchase',
        icon: 'shopping-cart',
        color: 'text-accent',
        bg: 'bg-accent/10',
        title: `Purchase from ${pur.supplierId?.name || 'Supplier'}`,
        amount: pur.totalValue || 0,
        time: new Date(pur.invoiceDate || pur.createdAt),
        status: 'purchase'
      });
    });
    this.activityFeed = activities
      .sort((a, b) => b.time.getTime() - a.time.getTime())
      .slice(0, 8);
  }

  /**
   * Normalizes a productId reference to a plain string, no matter how the
   * API happens to serialize it. Backends commonly return this field as:
   *   - a plain string id                     -> "64f1..."
   *   - a Mongo ObjectId (stringifies fine)    -> ObjectId("64f1...")
   *   - a POPULATED sub-document               -> { _id: "64f1...", name: "Urea", category: "Fertilizers", ... }
   * If we don't normalize, Map.get() silently misses on the populated-object
   * case (object !== string key), buyPrice falls back to 0, and BOTH cost
   * and category lookups quietly break for those line items.
   */
  private normalizeId(ref: any): string {
    if (!ref) return '';
    if (typeof ref === 'string') return ref;
    if (typeof ref === 'object' && ref._id) return String(ref._id);
    return String(ref);
  }

  /**
   * Build a productId -> purchasePrice map using the MOST RECENT purchase
   * price for each product (sorted chronologically first), so whichever
   * purchase is genuinely most recent "wins" — not just whichever happened
   * to be last in the API's response order.
   */
  private buildPurchasePriceMap(purchases: any[]): Map<string, number> {
    const priceMap = new Map<string, number>();
    const sortedPurchases = [...(purchases || [])].sort(
      (a, b) => new Date(a.date || a.createdAt).getTime() - new Date(b.date || b.createdAt).getTime()
    );
    sortedPurchases.forEach(p => {
      (p.products || []).forEach((item: any) => {
        const id = this.normalizeId(item.productId);
        if (!id) return;
        const price = item.purchasePrice ?? item.price ?? item.rate ?? 0;
        priceMap.set(id, price);
      });
    });
    return priceMap;
  }

  /**
   * Computes an invoice's total amount. Prefers an explicit top-level field
   * if it's a genuine positive number, but falls back to summing the line
   * items (qty × rate) — the same calculation already used successfully for
   * Total Revenue elsewhere in this file. This matters because your data
   * shows Net Profit/margin computing correctly (which only happens via
   * line-item math) while `inv.total`/`inv.grandTotal` read as 0 in the
   * Live Activity feed — meaning the top-level field isn't reliable and the
   * line items are the actual source of truth for this invoice's value.
   */
  private computeInvoiceTotal(inv: any): number {
    const explicitTotal = Number(
      inv.total ?? inv.grandTotal ?? inv.invoiceTotal ?? inv.netTotal ?? inv.amount ?? 0
    ) || 0;
    if (explicitTotal > 0) return explicitTotal;

    return (inv.products || []).reduce(
      (sum: number, p: any) => sum + (p.qty || 0) * (p.rate || 0),
      0
    );
  }

  /**
   * Resolves the pending (outstanding) amount for a single invoice.
   *
   * Business rule: an invoice counts toward "Pending Amount" ONLY when its
   * status is literally "pending" (case-insensitive, trimmed). When it is,
   * the full invoice total counts — computed via computeInvoiceTotal() so
   * it works even when the top-level total field is missing/zero.
   */
  private resolvePendingAmount(inv: any): number {
    const statusLower = (inv.status || '').toString().trim().toLowerCase();
    if (statusLower !== 'pending') return 0;

    return this.computeInvoiceTotal(inv);
  }

  /**
   * One-time console diagnostic: if there ARE active invoices but the
   * computed pending total is still 0, dump the actual status values found
   * so it's obvious whether "pending" is being spelled/cased differently
   * than expected (e.g. "Pending ", "PENDING", "unpaid", "Due").
   */
  private debugPendingIfSuspicious(allActiveInvoices: any[], totalPendingAcc: number): void {
    if (allActiveInvoices.length === 0 || totalPendingAcc > 0) return;
    const statusCounts = new Map<string, number>();
    allActiveInvoices.forEach(inv => {
      const raw = inv.status === undefined || inv.status === null ? '(missing)' : `"${inv.status}"`;
      statusCounts.set(raw, (statusCounts.get(raw) || 0) + 1);
    });
    console.warn(
      '[Dashboard] Pending Amount computed as ₹0 across',
      allActiveInvoices.length,
      'active invoices. None matched status === "pending". Actual status values found:'
    );
    console.table(Array.from(statusCounts.entries()).map(([status, count]) => ({ status, count })));
    console.table(
      allActiveInvoices.slice(0, 5).map(inv => ({
        name: inv.name,
        status: inv.status,
        total: inv.total,
        grandTotal: inv.grandTotal
      }))
    );
  }

  processAnalytics(res: { products: any[], purchases: any[], invoices: any[], suppliers: any[] }) {
    const { start, end } = this.getDateRangeDates();

    const purchasePriceMap = this.buildPurchasePriceMap(res.purchases);
    const productsById = new Map<string, any>(
      (res.products || []).map(p => [this.normalizeId(p._id), p])
    );

    // All non-cancelled invoices — used for PENDING, which is a running
    // balance and must NOT be scoped to the selected date range. Otherwise
    // switching to "Today"/"This Week" would make old unpaid invoices
    // silently disappear from the pending total.
    const allActiveInvoices = (res.invoices || []).filter(
      inv => (inv.status || '').toString().toLowerCase() !== 'cancelled'
    );

    // Date-filtered invoices — used for revenue/cost/profit/top-products/
    // charts, which SHOULD reset based on the selected period.
    const filteredInvoices = allActiveInvoices.filter(inv => {
      const d = new Date(inv.date || inv.createdAt);
      return d >= start && d <= end;
    });

    this.totalInvoices = filteredInvoices.length;

    // ---------------- PENDING (all-time, single source of truth) ----------------
    let totalPendingAcc = 0;
    let pendingInvoiceCountAcc = 0;
    const custPendingMap = new Map<string, { pending: number; oldestDueDate: Date | null; overdueCount: number }>();
    const aging = { current: 0, d30: 0, d60: 0, d90plus: 0 };
    const now = new Date();

    allActiveInvoices.forEach(inv => {
      const custName = inv.name || 'Unknown';
      const pendingAmt = this.resolvePendingAmount(inv);

      totalPendingAcc += pendingAmt;
      if (pendingAmt > 0) pendingInvoiceCountAcc++;

      if (!custPendingMap.has(custName)) {
        custPendingMap.set(custName, { pending: 0, oldestDueDate: null, overdueCount: 0 });
      }
      const cp = custPendingMap.get(custName)!;
      cp.pending += pendingAmt;

      if (pendingAmt > 0) {
        cp.overdueCount++;
        const invDate = new Date(inv.date || inv.createdAt);
        if (!cp.oldestDueDate || invDate < cp.oldestDueDate) cp.oldestDueDate = invDate;

        // Aging buckets by invoice age. If your schema has a dedicated
        // dueDate field, swap `inv.date || inv.createdAt` below for
        // `inv.dueDate` to bucket by actual due date instead.
        const ageDays = (now.getTime() - invDate.getTime()) / (1000 * 60 * 60 * 24);
        if (ageDays <= 30) aging.current += pendingAmt;
        else if (ageDays <= 60) aging.d30 += pendingAmt;
        else if (ageDays <= 90) aging.d60 += pendingAmt;
        else aging.d90plus += pendingAmt;
      }
    });

    this.totalPending = totalPendingAcc;
    this.pendingInvoicesCount = pendingInvoiceCountAcc;
    this.pendingAging = aging;

    // Remove this line once pending is confirmed correct — it only logs
    // when there are invoices but the computed pending total is still 0.
    this.debugPendingIfSuspicious(allActiveInvoices, totalPendingAcc);

    // ---------------- REVENUE / COST / PROFIT (period-filtered) ----------------
    let totalRev = 0, totalCost = 0;
    const prodMap = new Map<string, any>();
    const catMap = new Map<string, any>();
    const custMap = new Map<string, any>();

    filteredInvoices.forEach(inv => {
      const custName = inv.name || 'Unknown';
      if (!custMap.has(custName)) custMap.set(custName, { revenue: 0, cost: 0, count: 0 });
      const cData = custMap.get(custName);
      cData.count++;

      (inv.products || []).forEach((p: any) => {
        const qty = p.qty || 0;
        const sellPrice = p.rate || 0;

        const id = this.normalizeId(p.productId);
        const product = productsById.get(id);

        // Resolve buy price: purchase-time price first (most accurate),
        // then the product's current purchasePrice, then 0 as last resort.
        const buyPrice = purchasePriceMap.get(id) ?? product?.purchasePrice ?? 0;

        const rev = qty * sellPrice;
        const cost = qty * buyPrice;

        totalRev += rev;
        totalCost += cost;
        cData.revenue += rev;
        cData.cost += cost;

        const pName = p.itemName || product?.name || 'Unnamed';
        if (!prodMap.has(pName)) prodMap.set(pName, { revenue: 0, cost: 0, qty: 0 });
        const prData = prodMap.get(pName);
        prData.revenue += rev;
        prData.cost += cost;
        prData.qty += qty;

        // Category comes from the product record first (most schemas store
        // category there, not on the invoice line item), falling back to
        // the invoice line / 'General' only if the product can't be resolved.
        const cat = product?.category || p.category || 'General';
        if (!catMap.has(cat)) catMap.set(cat, { revenue: 0, cost: 0 });
        const ctData = catMap.get(cat);
        ctData.revenue += rev;
        ctData.cost += cost;
      });
    });

    this.totalSales = totalRev;
    this.totalPurchase = totalCost;
    this.profit = totalRev - totalCost;
    this.profitMargin = totalRev > 0 ? (this.profit / totalRev) * 100 : 0;

    this.productAnalysis = Array.from(prodMap.entries())
      .map(([name, d]) => ({ name, ...d, profit: d.revenue - d.cost }))
      .sort((a, b) => b.profit - a.profit)
      .slice(0, 5);

    this.categoryAnalysis = Array.from(catMap.entries())
      .map(([name, d]) => ({ name, ...d, profit: d.revenue - d.cost }))
      .sort((a, b) => b.profit - a.profit);

    // ---------------- TOP CUSTOMERS ----------------
    // Ranked by REVENUE (what "top customer" conventionally means, and what
    // the card's headline number already shows) instead of profit, so the
    // ranking and the displayed number agree. Pending is merged in from the
    // all-time calculation above (not period-scoped).
    this.customerAnalysis = Array.from(custMap.entries())
      .map(([name, d]) => {
        const pendingInfo = custPendingMap.get(name);
        return {
          name,
          ...d,
          profit: d.revenue - d.cost,
          pending: pendingInfo?.pending ?? 0,
          oldestDueDate: pendingInfo?.oldestDueDate ?? null,
          overdueCount: pendingInfo?.overdueCount ?? 0
        };
      })
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    this.updateCharts(filteredInvoices, purchasePriceMap, productsById);
  }

  updateCharts(invoices: any[], purchasePriceMap: Map<string, number>, productsById: Map<string, any>) {
    const dateMap = new Map<string, { rev: number, cost: number }>();

    invoices.forEach(inv => {
      const d = new Date(inv.date || inv.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
      if (!dateMap.has(d)) dateMap.set(d, { rev: 0, cost: 0 });
      const entry = dateMap.get(d)!;

      (inv.products || []).forEach((p: any) => {
        const qty = p.qty || 0;
        const sellPrice = p.rate || 0;

        const id = this.normalizeId(p.productId);
        const product = productsById.get(id);
        const buyPrice = purchasePriceMap.get(id) ?? product?.purchasePrice ?? 0;

        entry.rev += qty * sellPrice;
        entry.cost += qty * buyPrice;
      });
    });

    const sortedDates = Array.from(dateMap.keys()).sort(
      (a, b) => new Date(a).getTime() - new Date(b).getTime()
    );

    this.areaChartData = {
      ...this.areaChartData,
      labels: sortedDates,
      datasets: [
        { ...this.areaChartData.datasets[0], data: sortedDates.map(d => dateMap.get(d)!.rev) },
        { ...this.areaChartData.datasets[1], data: sortedDates.map(d => dateMap.get(d)!.cost) }
      ]
    };

    this.barChartData = {
      labels: this.productAnalysis.map(p => p.name.length > 12 ? p.name.slice(0, 12) + '…' : p.name),
      datasets: [{
        data: this.productAnalysis.map(p => p.profit),
        label: 'Profit',
        backgroundColor: ['rgba(129,140,248,0.85)', 'rgba(35, 28, 226, 0.85)', 'rgba(16,185,129,0.85)', 'rgba(245,158,11,0.85)', 'rgba(236,72,153,0.85)'],
        borderRadius: 8,
        borderSkipped: false
      }]
    };
  }

  getDateRangeDates(): { start: Date, end: Date } {
    const end = new Date();
    const start = new Date();
    switch (this.dateRange) {
      case 'today': start.setHours(0, 0, 0, 0); end.setHours(23, 59, 59, 999); break;
      case 'week': start.setDate(end.getDate() - 7); break;
      case 'month': start.setMonth(end.getMonth() - 1); break;
      case 'year': start.setFullYear(end.getFullYear() - 1); break;
      case 'all': start.setFullYear(2000, 0, 1); break; // start of data
    }
    return { start, end };
  }

  toggleExportMenu() { this.showExportMenu = !this.showExportMenu; }

  exportToPDF() {
    this.showExportMenu = false;
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    const marginX = 14;

    // Brand colors (matches dashboard palette)
    const purple: [number, number, number] = [129, 140, 248];
    const dark: [number, number, number] = [22, 27, 46];
    const slate: [number, number, number] = [100, 116, 139];
    const green: [number, number, number] = [16, 185, 129];
    const red: [number, number, number] = [239, 68, 68];

    // ---------- Header banner ----------
    doc.setFillColor(...dark);
    doc.rect(0, 0, pageWidth, 32, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(18);
    doc.setFont('helvetica', 'bold');
    doc.text('Inventory & Sales Dashboard Report', marginX, 15);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(200, 205, 220);
    doc.text(
      `${this.businessSettings.settings().businessName}   |   Period: ${this.dateRange.toUpperCase()}   |   Generated: ${new Date().toLocaleString('en-IN')}`,
      marginX, 23
    );

    let cursorY = 42;

    // ---------- Executive Summary ----------
    doc.setTextColor(...dark);
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text('Executive Summary', marginX, cursorY);
    cursorY += 4;

    autoTable(doc, {
      startY: cursorY,
      theme: 'grid',
      head: [['Metric', 'Value']],
      body: [
        ['Total Revenue', `Rs ${this.totalSales.toLocaleString('en-IN')}`],
        ['Total Cost (COGS)', `Rs ${this.totalPurchase.toLocaleString('en-IN')}`],
        ['Net Profit', `Rs ${this.profit.toLocaleString('en-IN')}`],
        ['Profit Margin', `${this.profitMargin.toFixed(2)}%`],
        ['Total Invoices (this period)', this.totalInvoices.toString()],
        ['Total Products', this.totalProducts.toString()],
        ['Total Purchases Recorded', this.totalPurchases.toString()],
        ['Total Suppliers', this.totalSuppliers.toString()],
        ['Pending Amount (all-time)', `Rs ${this.totalPending.toLocaleString('en-IN')}`],
        ['Pending Invoices', this.pendingInvoicesCount.toString()],
        ['Low Stock Products', this.lowStockProducts.length.toString()]
      ],
      headStyles: { fillColor: purple, textColor: 255, fontStyle: 'bold' },
      styles: { fontSize: 9, cellPadding: 3 },
      alternateRowStyles: { fillColor: [245, 247, 250] },
      margin: { left: marginX, right: marginX }
    });
    cursorY = (doc as any).lastAutoTable.finalY + 10;

    // ---------- Pending Aging ----------
    if (this.totalPending > 0) {
      cursorY = this.sectionTitle(doc, 'Pending Amount Aging', marginX, cursorY);
      autoTable(doc, {
        startY: cursorY,
        theme: 'grid',
        head: [['Age Bucket', 'Amount', '% of Total Pending']],
        body: [
          ['0-30 days', `Rs ${this.pendingAging.current.toLocaleString('en-IN')}`, this.pctOfPending(this.pendingAging.current)],
          ['31-60 days', `Rs ${this.pendingAging.d30.toLocaleString('en-IN')}`, this.pctOfPending(this.pendingAging.d30)],
          ['61-90 days', `Rs ${this.pendingAging.d60.toLocaleString('en-IN')}`, this.pctOfPending(this.pendingAging.d60)],
          ['90+ days', `Rs ${this.pendingAging.d90plus.toLocaleString('en-IN')}`, this.pctOfPending(this.pendingAging.d90plus)]
        ],
        headStyles: { fillColor: red, textColor: 255, fontStyle: 'bold' },
        styles: { fontSize: 9, cellPadding: 3 },
        margin: { left: marginX, right: marginX }
      });
      cursorY = (doc as any).lastAutoTable.finalY + 12;
    }

    // ---------- Top Products by Profit ----------
    if (this.productAnalysis.length > 0) {
      cursorY = this.sectionTitle(doc, 'Top Products by Profit', marginX, cursorY);
      autoTable(doc, {
        startY: cursorY,
        theme: 'grid',
        head: [['#', 'Product', 'Qty Sold', 'Revenue', 'Profit']],
        body: this.productAnalysis.map((p, i) => [
          (i + 1).toString(), p.name, p.qty.toString(),
          `Rs ${p.revenue.toLocaleString('en-IN')}`, `Rs ${p.profit.toLocaleString('en-IN')}`
        ]),
        headStyles: { fillColor: purple, textColor: 255, fontStyle: 'bold' },
        styles: { fontSize: 9, cellPadding: 3 },
        alternateRowStyles: { fillColor: [245, 247, 250] },
        margin: { left: marginX, right: marginX }
      });
      cursorY = (doc as any).lastAutoTable.finalY + 12;
    }

    // ---------- Category Breakdown ----------
    if (this.categoryAnalysis.length > 0) {
      cursorY = this.sectionTitle(doc, 'Category Breakdown', marginX, cursorY);
      autoTable(doc, {
        startY: cursorY,
        theme: 'grid',
        head: [['Category', 'Revenue', 'Cost', 'Profit']],
        body: this.categoryAnalysis.map(c => [
          c.name, `Rs ${c.revenue.toLocaleString('en-IN')}`,
          `Rs ${c.cost.toLocaleString('en-IN')}`, `Rs ${c.profit.toLocaleString('en-IN')}`
        ]),
        headStyles: { fillColor: [6, 182, 212], textColor: 255, fontStyle: 'bold' },
        styles: { fontSize: 9, cellPadding: 3 },
        alternateRowStyles: { fillColor: [245, 247, 250] },
        margin: { left: marginX, right: marginX }
      });
      cursorY = (doc as any).lastAutoTable.finalY + 12;
    }

    // ---------- Top Customers ----------
    if (this.customerAnalysis.length > 0) {
      cursorY = this.sectionTitle(doc, 'Top Customers', marginX, cursorY);
      autoTable(doc, {
        startY: cursorY,
        theme: 'grid',
        head: [['#', 'Customer', 'Invoices', 'Revenue', 'Profit', 'Pending']],
        body: this.customerAnalysis.map((c, i) => [
          (i + 1).toString(), c.name, c.count.toString(),
          `Rs ${c.revenue.toLocaleString('en-IN')}`, `Rs ${c.profit.toLocaleString('en-IN')}`,
          c.pending > 0 ? `Rs ${c.pending.toLocaleString('en-IN')}` : '-'
        ]),
        headStyles: { fillColor: green, textColor: 255, fontStyle: 'bold' },
        styles: { fontSize: 9, cellPadding: 3 },
        alternateRowStyles: { fillColor: [245, 247, 250] },
        margin: { left: marginX, right: marginX }
      });
      cursorY = (doc as any).lastAutoTable.finalY + 12;
    }

    // ---------- Low Stock Alerts ----------
    if (this.lowStockProducts.length > 0) {
      cursorY = this.sectionTitle(doc, 'Low Stock Alerts', marginX, cursorY);
      autoTable(doc, {
        startY: cursorY,
        theme: 'grid',
        head: [['Product', 'Category', 'Qty Remaining']],
        body: this.lowStockProducts.map(p => [
          p.name || p.itemName || 'Product',
          p.category || 'General',
          (p.quantity ?? p.qty ?? p.stock ?? 0).toString()
        ]),
        headStyles: { fillColor: [245, 158, 11], textColor: 255, fontStyle: 'bold' },
        styles: { fontSize: 9, cellPadding: 3 },
        alternateRowStyles: { fillColor: [245, 247, 250] },
        margin: { left: marginX, right: marginX }
      });
    }

    // ---------- Footer with page numbers on every page ----------
    const pageCount = doc.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      const h = doc.internal.pageSize.getHeight();
      doc.setDrawColor(...slate);
      doc.setLineWidth(0.1);
      doc.line(marginX, h - 15, pageWidth - marginX, h - 15);
      doc.setFontSize(8);
      doc.setTextColor(...slate);
      doc.text('Confidential — Internal Business Report', marginX, h - 10);
      doc.text(`Page ${i} of ${pageCount}`, pageWidth - marginX, h - 10, { align: 'right' });
    }

    doc.save(`Dashboard_Report_${this.dateRange}_${new Date().toISOString().slice(0, 10)}.pdf`);
  }

  /**
   * Draws a section title, adding a new page first if there isn't enough
   * room left for a title + a few table rows. This is the SINGLE source of
   * truth for pagination — previously a separate ensureSpace() check and
   * this check both ran independently against the same (stale) cursorY,
   * which could trigger two page-breaks in a row and leave a blank page,
   * or fail to break at all and leave a large gap. Returns the Y position
   * to pass as the table's startY.
   */
  private sectionTitle(doc: jsPDF, title: string, marginX: number, y: number): number {
    const pageHeight = doc.internal.pageSize.getHeight();
    const MIN_SPACE_NEEDED = 45; // title + header row + a couple of body rows
    let cursorY = y;
    if (cursorY + MIN_SPACE_NEEDED > pageHeight - 20) {
      doc.addPage();
      cursorY = 20;
    }
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(22, 27, 46);
    doc.text(title, marginX, cursorY);
    return cursorY + 6;
  }

  private pctOfPending(amount: number): string {
    if (this.totalPending <= 0) return '0.0%';
    return ((amount / this.totalPending) * 100).toFixed(1) + '%';
  }

  exportToCSV() {
    this.showExportMenu = false;
    const rows: string[] = [];
    const esc = (v: any) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const addSection = (title: string, header: string[], data: (string | number)[][]) => {
      rows.push(`"${title}"`);
      rows.push(header.map(esc).join(','));
      data.forEach(r => rows.push(r.map(esc).join(',')));
      rows.push(''); // blank line between sections
    };

    rows.push(`"Inventory & Sales Dashboard Report"`);
    rows.push(`"Period: ${this.dateRange}","Generated: ${new Date().toLocaleString('en-IN')}"`);
    rows.push('');

    addSection('Executive Summary', ['Metric', 'Value'], [
      ['Total Revenue', this.totalSales],
      ['Total Cost (COGS)', this.totalPurchase],
      ['Net Profit', this.profit],
      ['Profit Margin (%)', this.profitMargin.toFixed(2)],
      ['Total Invoices (this period)', this.totalInvoices],
      ['Total Products', this.totalProducts],
      ['Total Purchases Recorded', this.totalPurchases],
      ['Total Suppliers', this.totalSuppliers],
      ['Pending Amount (all-time)', this.totalPending],
      ['Pending Invoices', this.pendingInvoicesCount],
      ['Low Stock Products', this.lowStockProducts.length]
    ]);

    if (this.totalPending > 0) {
      addSection('Pending Amount Aging', ['Age Bucket', 'Amount', '% of Total Pending'], [
        ['0-30 days', this.pendingAging.current, this.pctOfPending(this.pendingAging.current)],
        ['31-60 days', this.pendingAging.d30, this.pctOfPending(this.pendingAging.d30)],
        ['61-90 days', this.pendingAging.d60, this.pctOfPending(this.pendingAging.d60)],
        ['90+ days', this.pendingAging.d90plus, this.pctOfPending(this.pendingAging.d90plus)]
      ]);
    }

    if (this.productAnalysis.length > 0) {
      addSection('Top Products by Profit', ['Rank', 'Product', 'Qty Sold', 'Revenue', 'Profit'],
        this.productAnalysis.map((p, i) => [i + 1, p.name, p.qty, p.revenue, p.profit])
      );
    }

    if (this.categoryAnalysis.length > 0) {
      addSection('Category Breakdown', ['Category', 'Revenue', 'Cost', 'Profit'],
        this.categoryAnalysis.map(c => [c.name, c.revenue, c.cost, c.profit])
      );
    }

    if (this.customerAnalysis.length > 0) {
      addSection('Top Customers', ['Rank', 'Customer', 'Invoices', 'Revenue', 'Profit', 'Pending'],
        this.customerAnalysis.map((c, i) => [i + 1, c.name, c.count, c.revenue, c.profit, c.pending])
      );
    }

    if (this.lowStockProducts.length > 0) {
      addSection('Low Stock Alerts', ['Product', 'Category', 'Qty Remaining'],
        this.lowStockProducts.map(p => [
          p.name || p.itemName || 'Product',
          p.category || 'General',
          p.quantity ?? p.qty ?? p.stock ?? 0
        ])
      );
    }

    // BOM prefix so Excel opens UTF-8 (₹ etc.) correctly
    const csv = '\uFEFF' + rows.join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Dashboard_Report_${this.dateRange}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);
  }

  formatCurrency(v: number): string {
    if (v >= 1_00_00_000) return '₹' + (v / 1_00_00_000).toFixed(1) + 'Cr';
    if (v >= 1_00_000) return '₹' + (v / 1_00_000).toFixed(1) + 'L';
    if (v >= 1000) return '₹' + (v / 1000).toFixed(1) + 'K';
    return '₹' + v.toFixed(0);
  }

  timeAgo(date: Date | string): string {
    const d = new Date(date);
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return 'just now';
    if (diff < 3600) return Math.floor(diff / 60) + 'm ago';
    if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
    return Math.floor(diff / 86400) + 'd ago';
  }

  getStatusColor(status: string): string {
    switch (status?.toLowerCase()) {
      case 'paid': return 'text-emerald-400 bg-emerald-400/10';
      case 'pending': return 'text-amber-400 bg-amber-400/10';
      case 'cancelled': return 'text-red-400 bg-red-400/10';
      case 'purchase': return 'text-cyan-400 bg-cyan-400/10';
      default: return 'text-slate-400 bg-slate-400/10';
    }
  }

  get salesDelta(): number {
    if (!this.prevSales) return 0;
    return ((this.totalSales - this.prevSales) / this.prevSales) * 100;
  }

  get profitDelta(): number {
    if (!this.prevProfit) return 0;
    return ((this.profit - this.prevProfit) / Math.abs(this.prevProfit)) * 100;
  }
}