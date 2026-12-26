import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RbacService } from '../../services/rbac.service';
import { AuthService } from '../../auth/auth';
import { CanDirective } from '../../auth/permission.directive';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';
import { 
  LucideAngularModule, CheckSquare, Plus, Check, X, 
  Trash2, AlertTriangle, 
  Info, User, Clock, FileText, ShoppingBag
} from 'lucide-angular';

@Component({
  selector: 'app-workflow-list',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, CanDirective, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './workflows.html',
  styleUrl: './workflows.css'
})
export class WorkflowListComponent implements OnInit {
  private rbacService = inject(RbacService);
  private authService = inject(AuthService);
  private cdr = inject(ChangeDetectorRef);
  guard = new RequestGuard(this.cdr);

  readonly icons = {
    CheckSquare, Plus, Check, X, Trash2,
    AlertTriangle, Info, User, Clock, FileText, ShoppingBag
  };

  workflows: any[] = [];
  filteredWorkflows: any[] = [];
  products: any[] = [];
  currentTab = 'PENDING';
  loading = true;

  currentUserId = '';

  // Stock Adjustment Form
  showAdjustmentModal = false;
  selectedProductId = '';
  newQty = 0;
  adjustmentReason = '';

  // Comments state
  commentModal = {
    show: false,
    workflowId: '',
    action: 'APPROVE' as 'APPROVE' | 'REJECT',
    comment: ''
  };

  ngOnInit() {
    this.currentUserId = this.getCurrentUserId();
    this.loadWorkflows();
  }

  loadWorkflows() {
    this.loading = true;
    this.rbacService.getWorkflows().subscribe({
      next: (list) => {
        this.workflows = list;
        this.applyTabFilter();
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Failed to load workflows', err);
        this.loading = false;
      }
    });
  }

  getCurrentUserId(): string {
    const token = this.authService.getToken();
    if (!token) return '';
    try {
      const payload = token.split('.')[1];
      return JSON.parse(atob(payload)).id;
    } catch (e) {
      return '';
    }
  }

  applyTabFilter() {
    if (this.currentTab === 'HISTORY') {
      this.filteredWorkflows = this.workflows.filter(w => w.status !== 'PENDING');
    } else {
      this.filteredWorkflows = this.workflows.filter(w => w.status === 'PENDING');
    }
  }

  setTab(tab: string) {
    this.currentTab = tab;
    this.applyTabFilter();
  }

  openAdjustmentModal() {
    this.selectedProductId = '';
    this.newQty = 0;
    this.adjustmentReason = '';
    this.showAdjustmentModal = true;
    
    // Fetch products list
    this.rbacService.getProductsForDropdown().subscribe({
      next: (products) => {
        this.products = products;
        this.cdr.detectChanges();
      },
      error: (err) => console.error('Failed to load products', err)
    });
  }

  submitAdjustmentRequest() {
    if (this.guard.isBusy('adjust')) return;
    if (!this.selectedProductId || this.newQty < 0 || !this.adjustmentReason.trim()) {
      alert('Please select product, quantity and provide adjustment reason.');
      return;
    }

    const details = {
      productId: this.selectedProductId,
      newQty: this.newQty
    };

    this.guard.run('adjust', this.rbacService.createWorkflowRequest('STOCK_ADJUSTMENT', details, this.adjustmentReason)).subscribe({
      next: () => {
        alert('Stock adjustment request submitted successfully for manager approval.');
        this.showAdjustmentModal = false;
        this.loadWorkflows();
      },
      error: (err) => alert(err.error?.error || 'Failed to submit adjustment request')
    });
  }

  openCommentModal(id: string, action: 'APPROVE' | 'REJECT') {
    this.commentModal = {
      show: true,
      workflowId: id,
      action,
      comment: ''
    };
  }

  closeCommentModal() {
    if (this.guard.isBusy('action')) return;
    this.commentModal.show = false;
  }

  submitAction() {
    if (this.guard.isBusy('action')) return;
    const { workflowId, action, comment } = this.commentModal;
    
    if (action === 'APPROVE') {
      this.guard.run('action', this.rbacService.approveWorkflow(workflowId, comment)).subscribe({
        next: () => {
          this.commentModal.show = false;
          this.loadWorkflows();
        },
        error: (err) => alert(err.error?.error || 'Approval failed')
      });
    } else {
      this.guard.run('action', this.rbacService.rejectWorkflow(workflowId, comment)).subscribe({
        next: () => {
          this.commentModal.show = false;
          this.loadWorkflows();
        },
        error: (err) => alert(err.error?.error || 'Rejection failed')
      });
    }
  }

  cancelWorkflow(id: string) {
    const key = 'cancel:' + id;
    if (this.guard.isBusy(key)) return;
    if (!confirm('Are you sure you want to cancel your approval request?')) return;
    this.guard.run(key, this.rbacService.cancelWorkflow(id)).subscribe({
      next: () => {
        this.loadWorkflows();
      },
      error: (err) => alert(err.error?.error || 'Cancellation failed')
    });
  }

  canUserApprove(workflow: any): boolean {
    // Cannot self-approve
    if (workflow.requestedBy?._id === this.currentUserId) return false;

    // Must have appropriate permissions
    if (workflow.type === 'INVOICE_CANCELLATION') {
      return this.authService.hasPermission('invoice.cancel');
    }
    if (workflow.type === 'STOCK_ADJUSTMENT') {
      return this.authService.hasPermission('inventory.update'); // inventory managers approve adjustment
    }
    return this.authService.hasPermission('role.assign');
  }

  getStatusBadgeClass(status: string): string {
    switch (status) {
      case 'PENDING': return 'bg-yellow-500/10 text-yellow-500 border-yellow-500/20';
      case 'APPROVED': return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
      case 'REJECTED': return 'bg-red-500/10 text-red-400 border-red-500/20';
      case 'CANCELLED': return 'bg-slate-500/10 text-slate-400 border-slate-500/20';
      default: return 'bg-slate-500/10 text-slate-400 border-slate-500/20';
    }
  }
}
