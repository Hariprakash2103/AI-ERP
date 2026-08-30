import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router, NavigationEnd } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { PurchaseService } from '../purchase';
import { StatementService } from '../statement.service';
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
  pageSizes: number[] = [5, 10, 25, 50];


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

  private routerSub!: Subscription;

  constructor(
    private service: PurchaseService,
    private statementService: StatementService,
    private router: Router
  ) {}

  ngOnInit() {
    this.service.getPurchases().subscribe((res: any) => {
      this.purchases = res || [];
      this.applyFilters();
    });
  }
  ngOnDestroy() {
  this.routerSub?.unsubscribe();
}

  loadSuppliers() {
    this.statementService.getSuppliers({ limit: 1000 }).subscribe({
      next: (res: any) => {
        this.suppliers = res.suppliers || [];
        if (this.suppliers.length && !this.selectedSupplierId) {
          this.selectedSupplierId = this.suppliers[0]._id;
        }
      },
     error: (err: any) => console.error('Failed to load suppliers:', err)
    });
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
    }
    this.editingId = null;
    this.backupPurchase = null;
  }

  savingId: string | null = null;

  saveEdit(purchase: any) {
    if (this.savingId === purchase._id) return;
    this.savingId = purchase._id;

    purchase.totalValue = purchase.products.reduce(
      (sum: number, prod: any) => sum + (prod.qty * prod.purchasePrice), 0
    );

    this.service.updatePurchase(purchase._id, purchase).subscribe({
      next: () => {
        this.savingId = null;
        this.editingId = null;
        this.backupPurchase = null;
        this.applyFilters();
      },
      error: (err) => { this.savingId = null; console.error('Update failed:', err); }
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

  applyFilters() {
    let data = [...this.purchases];

    if (this.searchText) {
      const lower = this.searchText.toLowerCase();
      data = data.filter(p =>
        p.supplierId?.name?.toLowerCase().includes(lower) ||
        p.products?.some((prod: any) =>
          prod.productId?.itemName?.toLowerCase().includes(lower)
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
        if (this.sortBy === 'valueAsc') return (a.totalValue || 0) - (b.totalValue || 0);
        if (this.sortBy === 'valueDesc') return (b.totalValue || 0) - (a.totalValue || 0);
        return 0;
      });
    }

    this.filteredPurchases = data;
    this.totalAmount = data.reduce((sum, p) => sum + (p.totalValue || 0), 0);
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

    const supplierPurchases = this.purchases.filter(p => p.supplierId?._id === supplier._id);

    if (!supplierPurchases.length) {
      alert('No purchase records found for this supplier.');
      return;
    }

    const doc = new jsPDF();

    doc.setFontSize(16);
    doc.setTextColor(30);
    doc.text(this.businessName, 14, 16);

    doc.setFontSize(12);
    doc.setTextColor(60);
    doc.text('Supplier Account Statement', 14, 24);

    doc.setFontSize(10);
    doc.setTextColor(80);
    doc.text(`Supplier: ${supplier.name || '-'}`, 14, 32);
    if (supplier.contact) doc.text(`Contact: ${supplier.contact}`, 14, 38);

    doc.setFontSize(9);
    doc.setTextColor(110);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 14, supplier.contact ? 44 : 38);

    const tableData = supplierPurchases.map(p => [
      p.invoiceDate ? new Date(p.invoiceDate).toLocaleDateString() : '-',
      p.paymentStatus || 'Pending',
      (p.products || []).map((prod: any) =>
        `${prod.productId?.itemName || prod.itemName || 'Item'} x${prod.qty}`
      ).join(', '),
      (p.totalValue || 0).toFixed(2)
    ]);

    const totalAmount = supplierPurchases.reduce((sum, p) => sum + (p.totalValue || 0), 0);

    autoTable(doc, {
      startY: supplier.contact ? 50 : 44,
      head: [['Date', 'Status', 'Products', 'Total (INR)']],
      body: tableData,
      theme: 'grid',
      headStyles: { fillColor: [99, 102, 241], textColor: 255, fontStyle: 'bold' },
      styles: { fontSize: 9, cellPadding: 4 },
      columnStyles: { 3: { halign: 'right' } }
    });

    const finalY = (doc as any).lastAutoTable?.finalY || 50;
    doc.setFontSize(10);
    doc.setTextColor(30);
    doc.text(`Total Purchases: ${supplierPurchases.length}`, 14, finalY + 10);
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text(`Total Amount: INR ${totalAmount.toFixed(2)}`, 14, finalY + 18);
    doc.setFont('helvetica', 'normal');

    const safeSupplierName = (supplier.name || 'supplier').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    doc.save(`statement-${safeSupplierName}-${new Date().toISOString().slice(0, 10)}.pdf`);
  }
}