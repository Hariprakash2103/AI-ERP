import { Component, OnInit, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule, Calculator, Check, X, PackageCheck, RefreshCw, Info, Filter } from 'lucide-angular';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { AiIntelligenceService } from '../ai-intelligence.service';
import { CanDirective } from '../../auth/permission.directive';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';

@Component({
  selector: 'app-mrp-planning',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, CanDirective, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './mrp-planning.html'
})
export class MrpPlanningComponent implements OnInit {
  private aiService = inject(AiIntelligenceService);
  private cdr = inject(ChangeDetectorRef);
  guard = new RequestGuard(this.cdr);

  readonly icons = { Calculator, Check, X, PackageCheck, RefreshCw, Info, Filter };

  loading = true;
  get calculating(): boolean {
    return this.guard.isBusy('calculate');
  }
  message = '';
  error = '';

  activeTab: 'mrp' | 'recommendations' = 'mrp';

  // Filters
  search = '';
  categoryFilter = '';
  supplierFilter = '';
  statusFilter = '';
  riskFilter = '';

  categories = ['Seed', 'Fertilizer', 'Pesticide'];
  suppliers: any[] = [];
  items: any[] = [];
  summary: any = {};
  recommendations: any[] = [];
  workflowFilter = '';

  // Approval modal state
  reviewTarget: any = null;
  reviewQty = 0;
  reviewSupplierId = '';
  reviewNotes = '';
  createPO = true;

  ngOnInit(): void {
    this.loadAll();
  }

  loadAll(): void {
    this.loading = true;
    forkJoin({
      mrp: this.aiService.getMrp({
        search: this.search,
        category: this.categoryFilter,
        supplierId: this.supplierFilter,
        status: this.statusFilter,
        risk: this.riskFilter
      }).pipe(catchError(() => of(null))),
      recs: this.aiService.getRecommendations({ workflowStatus: this.workflowFilter }).pipe(catchError(() => of([]))),
      suppliers: this.aiService.getSuppliers().pipe(catchError(() => of([])))
    }).subscribe({
      next: ({ mrp, recs, suppliers }) => {
        this.items = mrp?.items || [];
        this.summary = mrp?.summary || {};
        this.recommendations = recs || [];
        this.suppliers = suppliers || [];
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.error = err?.error?.error || 'Failed to load MRP data';
        this.loading = false;
        this.cdr.detectChanges();
      }
    });
  }

  applyFilters(): void {
    this.aiService.getMrp({
      search: this.search,
      category: this.categoryFilter,
      supplierId: this.supplierFilter,
      status: this.statusFilter,
      risk: this.riskFilter
    }).subscribe({
      next: (res) => {
        this.items = res.items || [];
        this.summary = res.summary || {};
        this.cdr.detectChanges();
      }
    });
  }

  runCalculate(): void {
    if (this.guard.isBusy('calculate')) return;
    this.message = '';
    this.error = '';
    this.guard.run('calculate', this.aiService.calculateMrp(true)).subscribe({
      next: (res) => {
        this.message = `${res.message}. Recommendations saved and intelligent alerts dispatched where needed.`;
        this.loadAll();
      },
      error: (err) => {
        this.error = err?.error?.error || 'Failed to run MRP calculation.';
        this.cdr.detectChanges();
      }
    });
  }

  openApproveModal(rec: any): void {
    this.reviewTarget = rec;
    this.reviewQty = rec.recommendedQuantity > 0 ? rec.recommendedQuantity : 1;
    this.reviewSupplierId = rec.supplierId?._id || rec.supplierId || (this.suppliers[0]?._id || '');
    this.reviewNotes = '';
    this.createPO = true;
  }

  confirmApprove(): void {
    if (this.guard.isBusy('approve') || !this.reviewTarget) return;
    this.error = '';
    if (Number(this.reviewQty) <= 0) {
      this.error = 'Approved quantity must be greater than 0.';
      return;
    }
    this.guard.run('approve', this.aiService.approveRecommendation(this.reviewTarget._id, {
      approvedQuantity: this.reviewQty,
      createPurchaseOrder: this.createPO,
      supplierId: this.reviewSupplierId,
      reviewNotes: this.reviewNotes
    })).subscribe({
      next: (res) => {
        this.message = res.purchaseOrder
          ? `Approved & created Purchase Order ${res.purchaseOrder.invoiceNumber} (Pending Receipt).`
          : 'Purchase recommendation approved.';
        this.reviewTarget = null;
        this.loadAll();
      },
      error: (err) => {
        this.error = err?.error?.error || 'Approval failed.';
        this.cdr.detectChanges();
      }
    });
  }

  rejectRec(rec: any): void {
    const key = 'reject:' + rec._id;
    if (this.guard.isBusy(key)) return;
    const reason = prompt('Enter rejection reason (optional):') ?? 'Rejected by manager';
    this.guard.run(key, this.aiService.rejectRecommendation(rec._id, reason)).subscribe({
      next: () => {
        this.message = 'Recommendation rejected.';
        this.loadAll();
      },
      error: (err) => {
        this.error = err?.error?.error || 'Rejection failed.';
        this.cdr.detectChanges();
      }
    });
  }

  receiveGoods(rec: any): void {
    const poId = rec.purchaseOrderId?._id || rec.purchaseOrderId;
    if (!poId) return;
    const key = 'receive:' + rec._id;
    if (this.guard.isBusy(key)) return;
    if (!confirm('Confirm goods receipt? This will mark the PO as RECEIVED and increment Product stock.')) return;
    this.guard.run(key, this.aiService.receivePurchaseOrder(poId)).subscribe({
      next: () => {
        this.message = 'Goods received and inventory stock updated!';
        this.loadAll();
      },
      error: (err) => {
        this.error = err?.error?.error || 'Failed to receive goods.';
        this.cdr.detectChanges();
      }
    });
  }

  getMrpStatusClass(status: string): string {
    switch (status) {
      case 'URGENT_REORDER': return 'bg-red-500/15 text-red-500 border border-red-500/30';
      case 'REORDER_REQUIRED': return 'bg-amber-500/15 text-amber-500 border border-amber-500/30';
      case 'MONITOR': return 'bg-cyan-500/15 text-cyan-500 border border-cyan-500/30';
      case 'SUFFICIENT_STOCK': return 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30';
      default: return 'bg-slate-500/15 text-slate-400 border border-slate-500/30';
    }
  }
}
