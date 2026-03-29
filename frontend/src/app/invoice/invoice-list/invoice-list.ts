import { Component, OnInit, ViewEncapsulation } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { NgxPaginationModule } from 'ngx-pagination';
import { InvoiceService } from '../invoice';
import { HttpClient, HttpClientModule } from '@angular/common/http';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { NotoSansTamilBase64 } from "../../../assets/fonts/font-base64";

@Component({
  selector: 'app-invoice-list',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    FormsModule,
    NgxPaginationModule,
    HttpClientModule
  ],
  templateUrl: './invoice-list.html',
  styleUrls: ['./invoice-list.css'],
  encapsulation: ViewEncapsulation.None
})
export class InvoiceListComponent implements OnInit {

  invoices: any[] = [];
  filteredInvoices: any[] = [];

  // Filters
  searchTerm: string = '';
  statusFilter: string = 'all';
  selectedRange: string = 'thisMonth';
  customStart: string = '';
  customEnd: string = '';

  invoiceDate: string = '';
  invoiceCounterKey = 'invoiceCounter';

  // Pagination
  page: number = 1;
  itemsPerPage: number = 5;

  // Totals
  totalCount: number = 0;
  totalAmount: number = 0;

  // Sorting
  sortField: string = '';
  sortDirection: string = 'asc';
  selectedSort = '';

  sortOptions = [
    { label: 'Date ↑', field: 'date', dir: 'asc' },
    { label: 'Date ↓', field: 'date', dir: 'desc' },
    { label: 'Total Value ↑', field: 'totalInvoiceValue', dir: 'asc' },
    { label: 'Total Value ↓', field: 'totalInvoiceValue', dir: 'desc' },
    { label: 'Name A → Z', field: 'name', dir: 'asc' },
    { label: 'Name Z → A', field: 'name', dir: 'desc' },
  ];

  dateOptions = [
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

  constructor(
    private service: InvoiceService,
    private router: Router,
    private http: HttpClient
  ) {}

  ngOnInit() {
    this.loadInvoices();
  }

  loadInvoices() {
    this.service.getInvoices().subscribe((res: any) => {
      this.invoices = res.map((inv: any) => ({
        ...inv,
        statusClass: inv.status?.trim().toLowerCase(),
        isEditing: false,
        showProducts: false
      }));
      this.applyFilters();
    });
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
      case 'custom':
        if (this.customStart && this.customEnd) {
          start = new Date(this.customStart);
          end = new Date(this.customEnd);
        }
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
        (inv.address?.toLowerCase() || '').includes(term)
      );
    }

    if (this.statusFilter !== 'all') {
      data = data.filter(inv => inv.statusClass === this.statusFilter);
    }

    const { start, end } = this.getDateRange();
    if (start && end) {
      data = data.filter(inv => {
        const d = new Date(inv.date);
        return d >= start && d <= end;
      });
    }

    if (this.selectedSort) {
      const opt = this.sortOptions.find(o => o.label === this.selectedSort);
      if (opt) {
        data.sort((a, b) => {
          let valA = a[opt.field];
          let valB = b[opt.field];

          if (opt.field === 'date') {
            valA = new Date(valA).getTime();
            valB = new Date(valB).getTime();
          }

          return opt.dir === 'asc' ? valA - valB : valB - valA;
        });
      }
    }

    this.totalCount = data.length;
    this.totalAmount = data.reduce((sum, inv) => sum + (inv.totalInvoiceValue || 0), 0);

    this.filteredInvoices = data;
  }

  addInvoice() {
    this.router.navigate(['/add-invoice']);
  }

  editInvoice(invoice: any) {
    invoice.isEditing = true;
  }

  saveInvoice(invoice: any) {
    this.service.updateInvoice(invoice._id, invoice).subscribe(() => {
      invoice.isEditing = false;
    });
  }

  cancelEdit(invoice: any) {
    invoice.isEditing = false;
    this.loadInvoices();
  }

  deleteInvoice(id: string) {
    if (confirm('Are you sure?')) {
      this.service.deleteInvoice(id).subscribe(() => {
        this.invoices = this.invoices.filter(inv => inv._id !== id);
        this.applyFilters();
      });
    }
  }

  printInvoice(invoice: any) {
    this.http.post('http://localhost:5000/print', { invoice }, {
      headers: {
        'x-api-key': 'strong_secret',
        'Content-Type': 'application/json'
      }
    }).subscribe(() => alert('Printed!'));
  }

  printFormalInvoice(inv: any) {
    this.currentInvoice = inv;
this.tempBilling = {
  name: '',
  address: '',
  city: '',
  state: 'Tamil Nadu'
};
    this.showAddressForm = true;
  }

  confirmAddresses() {
    if (!this.invoiceDate) {
      alert('Select invoice date');
      return;
    }

    
    this.currentInvoice.invoiceNo = this.currentInvoice.invoiceNo;
    this.currentInvoice.date = this.invoiceDate;
    this.currentInvoice.billingAddress = { ...this.tempBilling };

    this.showAddressForm = false;

    this.generateInvoicePDF(this.currentInvoice);
  }

  cancelAddressForm() {
    this.showAddressForm = false;
  }

  loadImage(url: string): Promise<string> {
    return new Promise(resolve => {
      const img = new Image();
      img.crossOrigin = 'Anonymous';
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.getContext('2d')?.drawImage(img, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      };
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

generateInvoicePDF(inv: any) {
  this.http.post(
    "http://localhost:4000/api/invoices/pdf/generate",
    inv,
    { responseType: "blob" }
  ).subscribe((res: Blob) => {
    const url = window.URL.createObjectURL(res);
    const a = document.createElement("a");

    a.href = url;
    a.download = `Invoice_${inv.invoiceNo}.pdf`;

    a.click();

    window.URL.revokeObjectURL(url);
  });
}

generateGSTReport() {

  const { start, end } = this.getDateRange();

  if (!start || !end) {
    alert('Please select valid date range');
    return;
  }

  const filtered = this.invoices.filter(inv => {
    const d = new Date(inv.date);
    return d >= start && d <= end;
  });

  const summary: any = {};

  filtered.forEach(inv => {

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

  this.generateGSTPDF(summary, start, end);
}

generateGSTPDF(summary: any, start: Date, end: Date) {

  const doc = new jsPDF("p", "mm", "a4");
  const pageWidth = doc.internal.pageSize.getWidth();

  const formatDate = (d: Date) =>
    `${d.getDate()}-${d.getMonth()+1}-${d.getFullYear()}`;

  let y = 15;

  // ================= HEADER BOX =================
  doc.setFillColor(32, 55, 100);
  doc.rect(0, 0, pageWidth, 32, "F");

  const logo = "/assets/logo.png";
// LOGO WHITE BOX
doc.setFillColor(255,255,255);
doc.roundedRect(12,5,26,22,2,2,"F");

// LOGO IMAGE
doc.addImage(logo,"PNG",14,7,22,18);
  doc.setTextColor(255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("WIGRO GREEN TECH", pageWidth / 2, 14, { align: "center" });

  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.text("310E, AA Builders Complex, Sivakasi Road, Malli, Srivilliputtur - 626141", pageWidth / 2, 20, { align: "center" });
  doc.text("GSTIN : 33GFTPP1334G1Z9", pageWidth / 2, 25, { align: "center" });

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

  y += 10;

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
      gstSummary[p.gst] = {
        taxable: 0,
        cgst: 0,
        sgst: 0,
        totalGST: 0
      };
    }

    gstSummary[p.gst].taxable += p.taxable;
    gstSummary[p.gst].cgst += p.cgst;
    gstSummary[p.gst].sgst += p.sgst;
    gstSummary[p.gst].totalGST += (p.cgst + p.sgst);
  });

  autoTable(doc, {
    startY: y,
    head: [[
      "Product",
      "HSN",
      "Qty",
      "Rate",
      "Taxable Value",
      "GST %",
      "CGST",
      "SGST",
      "Total Amount"
    ]],
    body: productRows,

    theme: "grid",

    styles: {
      fontSize: 9,
      cellPadding: 3,
      halign: "center"
    },

    headStyles: {
      fillColor: [32, 55, 100],
      textColor: 255,
      fontStyle: "bold"
    },

    alternateRowStyles: {
      fillColor: [248, 249, 252]
    },

    tableLineColor: [200,200,200],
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
    head: [[
      "GST %",
      "Taxable Value",
      "CGST",
      "SGST",
      "Total GST"
    ]],
    body: gstRows,

    theme: "grid",

    styles: {
      fontSize: 9,
      cellPadding: 3,
      halign: "center"
    },

    headStyles: {
      fillColor: [22, 163, 74],
      textColor: 255,
      fontStyle: "bold"
    },

    alternateRowStyles: {
      fillColor: [244, 252, 246]
    }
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
  doc.text(
    "Generated by GST Billing System",
    pageWidth / 2,
    290,
    { align: "center" }
  );

  doc.save("WGT_GST_Report.pdf");
}
}