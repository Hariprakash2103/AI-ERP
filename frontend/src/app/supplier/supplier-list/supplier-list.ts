import { ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { SupplierService } from '../supplier';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NgxPaginationModule } from 'ngx-pagination';
import { RouterModule } from '@angular/router';
import { Subscription } from 'rxjs';
import { CanDirective } from '../../auth/permission.directive';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';

@Component({
  selector: 'app-supplier-list',
  standalone: true,
  templateUrl: './supplier-list.html',
  styleUrls: ['./supplier-list.css'],
  imports: [CommonModule, FormsModule, NgxPaginationModule, RouterModule, CanDirective, NoDoubleClickDirective, BtnSpinnerComponent],
})
export class SupplierListComponent implements OnInit, OnDestroy {
  suppliers: any[] = [];
  searchTerm: string = '';
  loading = true;
  errorMsg = '';
  guard!: RequestGuard;
  private loadSub?: Subscription;

  editSupplierId: string | null = null;
  editData: any = {};

  // pagination
  page: number = 1;
  itemsPerPage: number = 5;

  constructor(private supplierService: SupplierService, private cdr: ChangeDetectorRef) {
    this.guard = new RequestGuard(this.cdr);
  }

  ngOnInit(): void {
    this.loadSuppliers();
  }

  ngOnDestroy(): void {
    this.loadSub?.unsubscribe();
  }

  loadSuppliers(): void {
    this.loadSub?.unsubscribe();
    this.errorMsg = '';
    this.loadSub = this.supplierService.getSuppliers().subscribe({
      next: (res) => {
        this.suppliers = res;
        this.loading = false;
        this.cdr.markForCheck();
      },
      error: (err) => {
        console.error('Error fetching suppliers:', err);
        this.errorMsg = err?.error?.error || 'Failed to load suppliers';
        this.loading = false;
        this.cdr.markForCheck();
      },
    });
  }

  get filteredSuppliers() {
    if (!this.searchTerm.trim()) {
      return this.suppliers;
    }
    const term = this.searchTerm.toLowerCase();
    return this.suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(term) ||
        s.contact.toLowerCase().includes(term)
    );
  }

  deleteSupplier(id: string): void {
    const key = 'delete:' + id;
    if (this.guard.isBusy(key)) return;
    if (confirm('Are you sure you want to delete this supplier?')) {
      this.errorMsg = '';
      this.guard.run(key, this.supplierService.deleteSupplier(id)).subscribe({
        next: () => this.loadSuppliers(),
        error: (err) => {
          console.error('Delete failed:', err);
          this.errorMsg = err?.error?.error || 'Failed to delete supplier';
          this.cdr.markForCheck();
        },
      });
    }
  }

  startEdit(supplier: any): void {
    this.errorMsg = '';
    this.editSupplierId = supplier._id;
    this.editData = { ...supplier }; // clone supplier data
  }

  saveUpdate(id: string): void {
    const key = 'save:' + id;
    if (this.guard.isBusy(key)) return;
    this.errorMsg = '';

    if (!String(this.editData.name || '').trim() || !String(this.editData.contact || '').trim()) {
      this.errorMsg = 'Supplier name and contact are required.';
      return;
    }

    this.guard.run(key, this.supplierService.updateSupplier(id, this.editData)).subscribe({
      next: () => {
        this.editSupplierId = null;
        this.loadSuppliers();
      },
      error: (err) => {
        console.error('Update failed:', err);
        this.errorMsg = err?.error?.error || 'Failed to update supplier';
        this.cdr.markForCheck();
      },
    });
  }

  cancelEdit(): void {
    this.editSupplierId = null;
    this.editData = {};
  }

  // trackBy for performance
  trackById(index: number, supplier: any): string {
    return supplier._id;
  }
}
