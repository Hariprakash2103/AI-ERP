import { Component, OnInit, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { BaseChartDirective } from 'ng2-charts';
import { Chart, ChartConfiguration, ChartOptions, registerables } from 'chart.js';
import { LucideAngularModule, Award, Play, Info, BarChart3 } from 'lucide-angular';
import { finalize } from 'rxjs/operators';
import { AiIntelligenceService } from '../ai-intelligence.service';
import { CanDirective } from '../../auth/permission.directive';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';

@Component({
  selector: 'app-forecast-evaluation',
  standalone: true,
  imports: [CommonModule, BaseChartDirective, LucideAngularModule, CanDirective, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './forecast-evaluation.html'
})
export class ForecastEvaluationComponent implements OnInit {
  private aiService = inject(AiIntelligenceService);
  private cdr = inject(ChangeDetectorRef);

  readonly icons = { Award, Play, Info, BarChart3 };

  loading = true;
  training = false;
  message = '';
  error = '';

  modelState: any = null;
  globalEvaluations: any[] = [];
  productEvaluations: any[] = [];

  public importanceChartData: ChartConfiguration<'bar'>['data'] = { labels: [], datasets: [] };
  public importanceChartOptions: ChartOptions<'bar'> = {
    indexAxis: 'y',
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      x: { grid: { color: 'rgba(148,163,184,0.15)' }, ticks: { color: '#94A3B8' } },
      y: { grid: { display: false }, ticks: { color: '#94A3B8' } }
    }
  };

  constructor() {
    Chart.register(...registerables);
  }

  ngOnInit(): void {
    this.loadEvaluations();
  }

  loadEvaluations(): void {
    this.loading = true;
    this.aiService.getEvaluations().subscribe({
      next: (res) => {
        this.modelState = res.modelState;
        this.globalEvaluations = res.globalEvaluations || [];
        this.productEvaluations = res.productEvaluations || [];

        const imp = this.modelState?.featureImportances || {};
        const entries = Object.entries(imp)
          .sort((a: any, b: any) => Number(b[1]) - Number(a[1]))
          .slice(0, 10);

        this.importanceChartData = {
          labels: entries.map(([k]) => k),
          datasets: [{
            label: 'Relative Importance',
            data: entries.map(([, v]) => Number(v)),
            backgroundColor: 'rgba(99, 102, 241, 0.8)',
            borderRadius: 6
          }]
        };
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.error = err?.error?.error || 'Failed to load model evaluations';
        this.loading = false;
        this.cdr.detectChanges();
      }
    });
  }

  runTrainAndEvaluate(): void {
    if (this.training) return;
    this.training = true;
    this.message = '';
    this.error = '';
    this.aiService
      .trainModel('WEEKLY')
      .pipe(
        finalize(() => {
          this.training = false;
          this.cdr.detectChanges();
        })
      )
      .subscribe({
        next: (res) => {
          this.message = res.message || 'Training and chronological evaluation complete.';
          this.loadEvaluations();
        },
        error: (err) => {
          this.error = err?.error?.error || 'Evaluation run failed.';
        }
      });
  }
}
