import { ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { Subject, takeUntil } from 'rxjs';
import { UseditemsService } from '../useditems';
import { AuthService } from '../../auth/auth';
import { environment } from '../../../environments/environment';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';

@Component({
  selector: 'app-add-usedproduct',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './add-usedproduct.html',
  styleUrls: ['./add-usedproduct.css']
})
export class AddUsedproductComponent implements OnInit, OnDestroy {
  products: any[] = [];
  selectedProduct: any = null;
  qty: number = 1;
  errorMsg = '';
  guard!: RequestGuard;
  private destroy$ = new Subject<void>();

  constructor(
    private http: HttpClient,
    private usedService: UseditemsService,
    private router: Router,
    private auth: AuthService,
    private cdr: ChangeDetectorRef
  ) {
    this.guard = new RequestGuard(this.cdr);
  }

  ngOnInit() {
    this.http
      .get(`${environment.apiUrl}/products`, { headers: this.auth.getAuthHeaders() })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res: any) => {
          this.products = res;
          this.cdr.markForCheck();
        },
        error: (err) => {
          this.errorMsg = err?.error?.error || 'Failed to load products';
          this.cdr.markForCheck();
        }
      });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  save() {
    if (this.guard.isBusy('save')) return;
    this.errorMsg = '';

    if (!this.selectedProduct?._id || Number(this.qty) <= 0) {
      this.errorMsg = 'Please select a product and enter a quantity greater than 0.';
      return;
    }

    const data = {
      productId: this.selectedProduct._id,
      qty: Number(this.qty)
    };
    this.guard.run('save', this.usedService.addUsedItem(data)).subscribe({
      next: () => this.router.navigate(['/used-items']),
      error: (err) => {
        this.errorMsg = err?.error?.error || 'Failed to save used product';
        this.cdr.markForCheck();
      }
    });
  }
}
