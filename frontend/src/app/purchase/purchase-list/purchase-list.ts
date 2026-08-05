import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router, NavigationEnd } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { PurchaseService } from '../purchase';
import { NgxPaginationModule } from 'ngx-pagination';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

@Component({
  selector: 'app-purchase-list',
  standalone: true,
  imports: [CommonModule, RouterModule, FormsModule, NgxPaginationModule],
  templateUrl: './purchase-list.html',
  styleUrls: ['./purchase-list.css']
})
export class PurchaseListComponent implements OnInit, OnDestroy {
  purchases: any[] = [];
  filteredPurchases: any[] = [];

  searchText: string = '';
  sortBy: string = '';
  totalAmount: number = 0;

  selectedRange: string = 'thisMonth';
  customStart: string = '';
  customEnd: string = '';
  editingId: string | null = null;
  backupPurchase: any = null;
  expandedId: string | null = null;

  // Pagination
  page: number = 1;
  itemsPerPage: number = 5;
  pageSizes: number[] = [5, 10, 25, 50];

  // Download statement dropdown state
  showDownloadMenu: boolean = false;

  // Business name shown on the statement header/footer.
  businessName: string = 'Your Business Name';

  dateOptions = [
    { label: 'This Month', value: 'thisMonth' },
    { label: 'Last Month', value: 'lastMonth' },
    { label: 'This Quarter', value: 'thisQuarter' },
    { label: 'Last Quarter', value: 'lastQuarter' },
    { label: 'This Financial Year', value: 'thisFY' },
    { label: 'Last Financial Year', value: 'lastFY' },
    { label: 'Custom Range', value: 'custom' }
  ];

  private routerSub!: Subscription;

  constructor(private service: PurchaseService, private router: Router) {}

  ngOnInit() {
    this.loadPurchases();

    this.routerSub = this.router.events.pipe(
      filter(event => event instanceof NavigationEnd)
    ).subscribe((event: any) => {
      if (event.urlAfterRedirects?.includes('/purchases') || event.url?.includes('/purchases')) {
        this.loadPurchases();
      }
    });
  }

  ngOnDestroy() {
    if (this.routerSub) {
      this.routerSub.unsubscribe();
    }
  }

  loadPurchases() {
    this.service.getPurchases().subscribe((res: any) => {
      this.purchases = res || [];
      this.applyFilters();
    });
  }

  addPurchase() {
    this.router.navigate(['/add-purchase']);
  }


  toggleExpand(id: string) {
  this.expandedId =
    this.expandedId === id ? null : id;
}

markPaid(purchase: any) {
  purchase.paymentStatus = 'Paid';
  this.saveEdit(purchase);
}
   

startEdit(id: string) {
  this.editingId = id;
  // Deep copy backup in case user cancels
  const original = this.purchases.find(p => p._id === id);
  this.backupPurchase = JSON.parse(JSON.stringify(original));
}

cancelEdit() {
  if (this.editingId && this.backupPurchase) {
    // restore old state
    const idx = this.purchases.findIndex(p => p._id === this.editingId);
    this.purchases[idx] = this.backupPurchase;
    this.applyFilters();
  }
  this.editingId = null;
  this.backupPurchase = null;
}

saveEdit(purchase: any) {
  // recalc totalValue before sending to backend
  purchase.totalValue = purchase.products.reduce(
    (sum: number, prod: any) => sum + (prod.qty * prod.purchasePrice),
    0
  );

  this.service.updatePurchase(purchase._id, purchase).subscribe({
    next: () => {
      this.editingId = null;
      this.backupPurchase = null;
      this.applyFilters(); // refresh totals
    },
    error: (err) => console.error('Update failed:', err)
  });
}


deletePurchase(id: string) {
  if (confirm('Are you sure you want to delete this purchase?')) {
    this.service.deletePurchase(id).subscribe({
      next: () => {
        this.purchases = this.purchases.filter(p => p._id !== id);
        this.applyFilters();
      },
      error: (err) => console.error('Delete failed:', err)
    });
  }
}



  // Main filter method
  applyFilters() {
    let data = [...this.purchases];

    // 1. Search
    if (this.searchText) {
      const lower = this.searchText.toLowerCase();
      data = data.filter(p =>
        p.supplierId?.name?.toLowerCase().includes(lower) ||
        p.products.some((prod: any) =>
          prod.productId?.itemName?.toLowerCase().includes(lower)
        )
      );
    }

    // 2. Date filter
    let { start, end } = this.getDateRange();
    if (start && end) {
      data = data.filter(p => {
        const date = new Date(p.invoiceDate);
        return date >= start && date <= end;
      });
    }

    // 3. Sorting
    if (this.sortBy) {
      data.sort((a, b) => {
        if (this.sortBy === 'dateAsc') return new Date(a.invoiceDate).getTime() - new Date(b.invoiceDate).getTime();
        if (this.sortBy === 'dateDesc') return new Date(b.invoiceDate).getTime() - new Date(a.invoiceDate).getTime();
        if (this.sortBy === 'valueAsc') return a.totalValue - b.totalValue;
        if (this.sortBy === 'valueDesc') return b.totalValue - a.totalValue;
        return 0;
      });
    }

    // 4. Assign filtered data + totals
    this.filteredPurchases = data;
    this.totalAmount = data.reduce((sum, p) => sum + (p.totalValue || 0), 0);
  }

  // Helper: calculate date ranges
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
      case 'thisQuarter':
        const q = Math.floor(now.getMonth() / 3);
        start = new Date(now.getFullYear(), q * 3, 1);
        end = new Date(now.getFullYear(), q * 3 + 3, 0);
        break;
      case 'lastQuarter':
        let lastQ = Math.floor(now.getMonth() / 3) - 1;
        let year = now.getFullYear();
        if (lastQ < 0) { lastQ = 3; year--; }
        start = new Date(year, lastQ * 3, 1);
        end = new Date(year, lastQ * 3 + 3, 0);
        break;
      case 'thisFY':
        start = new Date(now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1, 3, 1);
        end = new Date(start.getFullYear() + 1, 2, 31);
        break;
      case 'lastFY':
        start = new Date(now.getMonth() >= 3 ? now.getFullYear() - 1 : now.getFullYear() - 2, 3, 1);
        end = new Date(start.getFullYear() + 1, 2, 31);
        break;
      case 'custom':
        if (this.customStart && this.customEnd) {
          start = new Date(this.customStart);
          end = new Date(this.customEnd);
        }
        break;
    }

    return { start, end };
  }

  // =====================================================
  // ACCOUNT STATEMENT DOWNLOAD (PDF / CSV)
  // =====================================================

  toggleDownloadMenu() {
    this.showDownloadMenu = !this.showDownloadMenu;
  }

  closeDownloadMenu() {
    this.showDownloadMenu = false;
  }

  downloadStatement(format: 'csv' | 'pdf') {
    this.showDownloadMenu = false;

    if (!this.filteredPurchases.length) {
      alert('No purchase records found for the selected filters.');
      return;
    }

    if (format === 'csv') {
      this.downloadCsvStatement();
    } else {
      this.downloadPdfStatement();
    }
  }

  private getStatementPeriodLabel(): string {
    if (this.selectedRange === 'custom' && this.customStart && this.customEnd) {
      return `${this.customStart} to ${this.customEnd}`;
    }
    const opt = this.dateOptions.find(o => o.value === this.selectedRange);
    return opt ? opt.label : 'All Time';
  }

  private getFileDateStamp(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private downloadCsvStatement() {
    const rows: string[][] = [];

    rows.push([`${this.businessName} - Purchase Account Statement`]);
    rows.push([`Period: ${this.getStatementPeriodLabel()}`]);
    rows.push([`Generated: ${new Date().toLocaleString()}`]);
    rows.push([]);
    rows.push(['Date', 'Supplier', 'Payment Status', 'Total Value (INR)', 'Products (Name x Qty @ Rate)']);

    this.filteredPurchases.forEach(p => {
      const products = (p.products || [])
        .map((prod: any) => `${prod.productId?.itemName || 'Item'} x${prod.qty} @ ${prod.purchasePrice}`)
        .join(' | ');

      rows.push([
        p.invoiceDate ? new Date(p.invoiceDate).toLocaleDateString() : '-',
        p.supplierId?.name || '-',
        p.paymentStatus || 'Pending',
        (p.totalValue || 0).toFixed(2),
        products
      ]);
    });

    rows.push([]);
    rows.push(['Total Purchases', String(this.filteredPurchases.length)]);
    rows.push(['Total Amount (INR)', this.totalAmount.toFixed(2)]);

    const csvContent = rows.map(r => r.map(cell => this.escapeCsvCell(cell)).join(',')).join('\r\n');

    // Prefix with BOM so Excel opens UTF-8 correctly (e.g. ₹ symbols, accented supplier names)
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    this.triggerBlobDownload(blob, `purchase-statement-${this.getFileDateStamp()}.csv`);
  }

  private escapeCsvCell(value: any): string {
    const str = String(value ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  private downloadPdfStatement() {
    const doc = new jsPDF();

    // Header
    doc.setFontSize(16);
    doc.setTextColor(30);
    doc.text(this.businessName, 14, 16);

    doc.setFontSize(12);
    doc.setTextColor(60);
    doc.text('Purchase Account Statement', 14, 24);

    doc.setFontSize(9);
    doc.setTextColor(110);
    doc.text(`Period: ${this.getStatementPeriodLabel()}`, 14, 31);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 36);

    const tableData = this.filteredPurchases.map(p => [
      p.invoiceDate ? new Date(p.invoiceDate).toLocaleDateString() : '-',
      p.supplierId?.name || '-',
      p.paymentStatus || 'Pending',
      (p.totalValue || 0).toFixed(2)
    ]);

    autoTable(doc, {
      startY: 42,
      head: [['Date', 'Supplier', 'Status', 'Total (INR)']],
      body: tableData,
      theme: 'grid',
      headStyles: { fillColor: [99, 102, 241], textColor: 255, fontStyle: 'bold' },
      styles: { fontSize: 9, cellPadding: 4 },
      columnStyles: { 3: { halign: 'right' } }
    });

    // Footer summary
    const finalY = (doc as any).lastAutoTable?.finalY || 42;
    doc.setFontSize(10);
    doc.setTextColor(30);
    doc.text(`Total Purchases: ${this.filteredPurchases.length}`, 14, finalY + 10);
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text(`Total Amount: INR ${this.totalAmount.toFixed(2)}`, 14, finalY + 18);
    doc.setFont('helvetica', 'normal');

    doc.save(`purchase-statement-${this.getFileDateStamp()}.pdf`);
  }

  private triggerBlobDownload(blob: Blob, filename: string) {
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
  }
}
