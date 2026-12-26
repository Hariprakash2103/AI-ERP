import { Component, OnInit, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import {
  LucideAngularModule, BrainCircuit, Play, RefreshCw, Calculator, AlertTriangle,
  PackageCheck, TrendingUp, Leaf, ShieldAlert, Settings, CheckCircle2, Info, ArrowRight
} from 'lucide-angular';
import { forkJoin, of } from 'rxjs';
import { catchError, finalize } from 'rxjs/operators';
import { AiIntelligenceService } from '../ai-intelligence.service';
import { AuthService } from '../../auth/auth';
import { CanDirective } from '../../auth/permission.directive';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';

@Component({
  selector: 'app-ai-dashboard',
  standalone: true,
  imports: [CommonModule, RouterModule, FormsModule, LucideAngularModule, CanDirective, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './ai-dashboard.html'
})
export class AiDashboardComponent implements OnInit {
  private aiService = inject(AiIntelligenceService);
  private cdr = inject(ChangeDetectorRef);
  public auth = inject(AuthService);
  guard = new RequestGuard(this.cdr);

  readonly icons = {
    BrainCircuit, Play, RefreshCw, Calculator, AlertTriangle,
    PackageCheck, TrendingUp, Leaf, ShieldAlert, Settings, CheckCircle2, Info, ArrowRight
  };

  loading = true;
  busyAction = '';
  actionMessage = '';
  actionError = '';

  granularity: 'WEEKLY' | 'MONTHLY' = 'WEEKLY';
  horizonDays = 30;

  modelState: any = null;
  forecastItems: any[] = [];
  mrpSummary: any = {};
  mrpItems: any[] = [];
  sustainabilitySummary: any = {};
  policy: any = null;
  showPolicyModal = false;
  policyDraft: any = {};

  ngOnInit(): void {
    this.loadAll();
  }

  loadAll(): void {
    this.loading = true;
    this.actionError = '';
    forkJoin({
      forecast: this.aiService.getForecasts(this.granularity).pipe(catchError(() => of(null))),
      mrp: this.aiService.getMrp().pipe(catchError(() => of(null))),
      sustainability: this.auth.hasPermission('sustainability.view')
        ? this.aiService.getSustainability().pipe(catchError(() => of(null)))
        : of(null)
    }).subscribe({
      next: (res) => {
        if (res.forecast) {
          this.modelState = res.forecast.modelState;
          this.forecastItems = res.forecast.items || [];
        }
        if (res.mrp) {
          this.mrpSummary = res.mrp.summary || {};
          this.mrpItems = res.mrp.items || [];
          this.policy = res.mrp.policy;
          if (this.policy?.planningHorizonDays) {
            this.horizonDays = this.policy.planningHorizonDays;
          }
        }
        if (res.sustainability) {
          this.sustainabilitySummary = res.sustainability.summary || {};
        }
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.actionError = err?.error?.error || 'Failed to load AI Intelligence overview';
        this.loading = false;
        this.cdr.detectChanges();
      }
    });
  }

  get mlCount(): number {
    return this.forecastItems.filter(i => i.forecast?.forecastStatus === 'ML_FORECAST').length;
  }

  get baselineCount(): number {
    return this.forecastItems.filter(i => i.forecast?.forecastStatus === 'BASELINE_FORECAST').length;
  }

  get insufficientCount(): number {
    return this.forecastItems.filter(i => !i.forecast || i.forecast.forecastStatus === 'INSUFFICIENT_DATA').length;
  }

  get missingLeadTimeCount(): number {
    return this.mrpItems.filter(i => i.leadTimeSource === 'UNCONFIGURED').length;
  }

  get wastedWarningCount(): number {
    return this.mrpItems.filter(i => (i.wastedQty || 0) > 0).length;
  }

  get deadStockCount(): number {
    return this.mrpItems.filter(i => i.isDeadStock).length;
  }

  get overstockCount(): number {
    return this.mrpItems.filter(i => i.isOverstock).length;
  }

  get topReorderItem(): any {
    return (
      this.mrpItems.find(i => i.status === 'URGENT_REORDER') ||
      this.mrpItems.find(i => i.status === 'REORDER_REQUIRED') ||
      this.mrpItems[0] ||
      null
    );
  }

  runTraining(): void {
    if (this.busyAction) return;
    this.busyAction = 'train';
    this.actionMessage = '';
    this.actionError = '';
    this.aiService
      .trainModel(this.granularity)
      .pipe(
        finalize(() => {
          this.busyAction = '';
          this.cdr.detectChanges();
        })
      )
      .subscribe({
        next: (res) => {
          this.actionMessage = res.message || 'Model training & chronological evaluation completed.';
          this.loadAll();
        },
        error: (err) => {
          this.actionError = err?.error?.error || 'Model training failed.';
        }
      });
  }

  runForecastGeneration(): void {
    if (this.busyAction) return;
    this.busyAction = 'generate';
    this.actionMessage = '';
    this.actionError = '';
    this.aiService
      .generateForecasts(this.horizonDays, this.granularity)
      .pipe(
        finalize(() => {
          this.busyAction = '';
          this.cdr.detectChanges();
        })
      )
      .subscribe({
        next: (res) => {
          this.actionMessage = res.message || 'Demand forecasts generated.';
          this.loadAll();
        },
        error: (err) => {
          this.actionError = err?.error?.error || 'Forecast generation failed.';
        }
      });
  }

  runMrpCalculation(): void {
    if (this.busyAction) return;
    this.busyAction = 'mrp';
    this.actionMessage = '';
    this.actionError = '';
    this.aiService
      .calculateMrp(true)
      .pipe(
        finalize(() => {
          this.busyAction = '';
          this.cdr.detectChanges();
        })
      )
      .subscribe({
        next: (res) => {
          this.actionMessage = `${res.message}. Purchase recommendations updated and low-stock alerts checked.`;
          this.loadAll();
        },
        error: (err) => {
          this.actionError = err?.error?.error || 'MRP calculation failed.';
        }
      });
  }

  openPolicyModal(): void {
    this.policyDraft = { ...(this.policy || {}) };
    this.showPolicyModal = true;
  }

  savePolicy(): void {
    if (this.guard.isBusy('savePolicy')) return;
    this.actionError = '';
    this.guard.run('savePolicy', this.aiService.updatePolicy(this.policyDraft)).subscribe({
      next: (updated) => {
        this.policy = updated;
        this.showPolicyModal = false;
        this.actionMessage = 'Planning policy updated.';
        this.loadAll();
      },
      error: (err) => {
        this.actionError = err?.error?.error || 'Failed to update policy.';
      }
    });
  }
}
