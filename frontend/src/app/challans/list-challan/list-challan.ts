// challans/list-challan.component.ts
import { Component, OnInit, OnDestroy, ChangeDetectorRef } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { NgxPaginationModule } from 'ngx-pagination';
import { ChallanService } from '../challan';
import { BusinessSettingsService } from '../../services/business-settings.service';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';

import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

@Component({
  selector: 'app-challan-list',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, NgxPaginationModule, DatePipe, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './list-challan.html',
  styleUrls: ['./list-challan.css']
})
export class ChallanListComponent implements OnInit, OnDestroy {
  challans: any[] = [];
  total = 0;
  page = 1;
  pageSize = 10;
  pageSizes = [5, 10, 25, 50];
  search = '';
  loading = false;
  private loadSub?: Subscription;
  readonly guard: RequestGuard;

  constructor(
    private svc: ChallanService,
    private router: Router,
    private businessSettings: BusinessSettingsService,
    private cdr: ChangeDetectorRef
  ) {
    this.guard = new RequestGuard(this.cdr);
  }

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this.loadSub?.unsubscribe();
  }

  load() {
    this.loadSub?.unsubscribe();
    this.loading = true;
    this.loadSub = this.svc.list(this.page, this.pageSize, this.search).subscribe({
      next: (res: any) => {
        this.challans = res.challans || [];
        this.total = res.total || 0;
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('[ChallanList] Failed to load challans:', err);
        this.loading = false;
        this.cdr.detectChanges();
      }
    });
  }

  onSearch() {
    this.page = 1;
    this.load();
  }

  onPageChange(p: number) {
    this.page = p;
    this.load();
  }

  onPageSizeChange() {
    this.page = 1;
    this.load();
  }

  add() {
    this.router.navigate(['/challans/new']);
  }

  edit(c: any) {
    this.router.navigate(['/challans', c._id, 'edit']);
  }

  del(c: any) {
    const key = 'delete:' + c._id;
    if (this.guard.isBusy(key)) return;
    if (!confirm(`Delete challan ${c.challanNo || c._id}?`)) return;
    this.guard.run(key, this.svc.delete(c._id)).subscribe({
      next: () => this.load(),
      error: (err) => {
        console.error('[ChallanList] Delete failed:', err);
        alert(err?.error?.error || err?.error?.message || 'Failed to delete challan.');
      }
    });
  }

  // === PDF Download ===
  async download(c: any) {
    const biz = this.businessSettings.settings();
    const logoDataUrl = await this.businessSettings.loadLogoAsDataUrl();
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();

    // Header
    if (logoDataUrl) {
      try {
        doc.addImage(logoDataUrl, 'PNG', 14, 10, 18, 16);
      } catch (e) {
        console.warn('Challan logo render failed:', e);
      }
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(biz.businessName.toUpperCase(), pageWidth / 2, 16, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    if (biz.address) {
      doc.text(biz.address, pageWidth / 2, 21, { align: 'center' });
    }
    const meta = [biz.gstin ? `GSTIN: ${biz.gstin}` : '', biz.phone ? `Phone: ${biz.phone}` : ''].filter(Boolean).join('  |  ');
    if (meta) {
      doc.text(meta, pageWidth / 2, 25.5, { align: 'center' });
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text('DELIVERY CHALLAN', pageWidth / 2, 34, { align: 'center' });

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`Challan No: ${c.challanNo || c._id}`, 14, 41);
    doc.text(`Date: ${new Date(c.date).toLocaleDateString('en-IN')}`, pageWidth - 14, 41, { align: 'right' });

    // Items Table
    const body = (c.items || []).map((it: any, idx: number) => [
      String(idx + 1),
      it.description || '—',
      String(it.quantity || 0)
    ]);

    autoTable(doc, {
  startY: 47,
  head: [['S.No', 'Item Description', 'Quantity']],
  body,
  theme: 'grid',
  styles: { font: 'helvetica', fontSize: 10, cellPadding: 3 },
  headStyles: { fillColor: [41, 128, 185], textColor: 255, halign: 'center' },
  columnStyles: {
    0: { halign: 'center', cellWidth: 15 }, // small column
    1: { halign: 'left' },                  // auto width
    2: { halign: 'center', cellWidth: 30 }  // compact qty col
  }
});


// ✅ Smart placement of signatures
const pageHeight = doc.internal.pageSize.getHeight();
let y = (doc as any).lastAutoTable.finalY + 20;

if (y > pageHeight - 60) {
  y = pageHeight - 60;
}

// 🔹 Fetch from challan.footer
const authorizedByName = c.footer?.authorizedBy;
const receivedByName   = c.footer?.receivedBy;

// === Authorized By ===
doc.text('Authorized By:', 14, y);

// draw line
doc.line(40, y, 90, y);

// print name below line if present, else placeholder
if (authorizedByName) {
  doc.setFontSize(9);
  doc.text(authorizedByName, 40, y + 6); // name just under line
} else {
  doc.setFontSize(9);
  doc.text('____________', 40, y + 6);
}

// === Received By ===
doc.setFontSize(10);
doc.text('Received By:', pageWidth - 80, y);

// draw line
doc.line(pageWidth - 55, y, pageWidth - 15, y);

// print name below line if present, else placeholder
if (receivedByName) {
  doc.setFontSize(9);
  doc.text(receivedByName, pageWidth - 55, y + 6);
} else {
  doc.setFontSize(9);
  doc.text('____________', pageWidth - 55, y + 6);
}


    // Footer note
    doc.setFontSize(9);
    doc.setTextColor(120);
    doc.text('This is a system-generated challan.', pageWidth / 2, 290, { align: 'center' });

    doc.save(`Challan_${c.challanNo || c._id}.pdf`);
  }
}
