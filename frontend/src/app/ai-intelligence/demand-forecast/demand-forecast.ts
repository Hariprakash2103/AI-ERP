import { Component, OnInit, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { BaseChartDirective } from 'ng2-charts';
import { Chart, ChartConfiguration, ChartOptions, registerables } from 'chart.js';
import { LucideAngularModule, TrendingUp, Play, RefreshCw, Info, BarChart2 } from 'lucide-angular';
import { forkJoin, of } from 'rxjs';
import { catchError, finalize } from 'rxjs/operators';
import { AiIntelligenceService } from '../ai-intelligence.service';
import { CanDirective } from '../../auth/permission.directive';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';

@Component({
  selector: 'app-demand-forecast',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, BaseChartDirective, LucideAngularModule, CanDirective, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './demand-forecast.html'
})
export class DemandForecastComponent implements OnInit {
  private aiService = inject(AiIntelligenceService);
  private cdr = inject(ChangeDetectorRef);

  readonly icons = { TrendingUp, Play, RefreshCw, Info, BarChart2 };

  loading = true;
  generating = false;
  message = '';
  error = '';
  granularity: 'WEEKLY' | 'MONTHLY' = 'WEEKLY';
  horizonDays = 30;

  rows: any[] = [];
  selectedRow: any = null;

  public chartData: ChartConfiguration<'line'>['data'] = { labels: [], datasets: [] };
  public chartOptions: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: true, labels: { color: '#94A3B8' } }
    },
    scales: {
      y: { beginAtZero: true, grid: { color: 'rgba(148,163,184,0.15)' }, ticks: { color: '#94A3B8' } },
      x: { grid: { display: false }, ticks: { color: '#94A3B8' } }
    }
  };

  constructor() {
    Chart.register(...registerables);
  }

  ngOnInit(): void {
    this.loadData();
  }

  loadData(): void {
    this.loading = true;
    forkJoin({
      forecast: this.aiService.getForecasts(this.granularity).pipe(catchError(() => of(null))),
      mrp: this.aiService.getMrp().pipe(catchError(() => of(null)))
    }).subscribe({
      next: ({ forecast, mrp }) => {
        const mrpMap = new Map<string, any>();
        for (const m of (mrp?.items || [])) {
          mrpMap.set(m.productId, m);
        }
        this.rows = (forecast?.items || []).map((item: any) => ({
          ...item,
          mrp: mrpMap.get(item.productId) || null
        }));
        if (this.rows.length > 0) {
          const prevId = this.selectedRow?.productId;
          const match = this.rows.find(r => r.productId === prevId) || this.rows[0];
          this.selectProduct(match);
        }
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.error = err?.error?.error || 'Failed to load forecasts';
        this.loading = false;
        this.cdr.detectChanges();
      }
    });
  }

  generate(): void {
    if (this.generating) return;
    this.generating = true;
    this.message = '';
    this.error = '';
    this.aiService
      .generateForecasts(this.horizonDays, this.granularity)
      .pipe(
        finalize(() => {
          this.generating = false;
          this.cdr.detectChanges();
        })
      )
      .subscribe({
        next: (res) => {
          this.message = res.message || 'Forecasts updated.';
          this.loadData();
        },
        error: (err) => {
          this.error = err?.error?.error || 'Failed to generate forecasts.';
        }
      });
  }

  selectProduct(row: any): void {
    this.selectedRow = row;
    const series = row.historicalSeries || [];
    const labels = series.map((s: any) => s.period);
    const histValues = series.map((s: any) => s.qty);

    const periodDays = this.granularity === 'MONTHLY' ? 30 : 7;
    const forecastPerPeriod = row.forecast?.forecastQuantity !== null && row.forecast?.forecastQuantity !== undefined
      ? Number(((row.forecast.forecastQuantity / (row.forecast.horizonDays || this.horizonDays)) * periodDays).toFixed(2))
      : null;

    if (forecastPerPeriod !== null && labels.length > 0) {
      const nextLabel = `Next (${this.granularity === 'MONTHLY' ? 'Month' : 'Week'} Eq.)`;
      const allLabels = [...labels, nextLabel];
      const histPlot = [...histValues, null];
      const forecastPlot = new Array(labels.length - 1).fill(null);
      forecastPlot.push(histValues[histValues.length - 1]);
      forecastPlot.push(forecastPerPeriod);

      this.chartData = {
        labels: allLabels,
        datasets: [
          {
            label: 'Historical Demand',
            data: histPlot as any,
            borderColor: '#6366F1',
            backgroundColor: 'rgba(99,102,241,0.15)',
            fill: true,
            tension: 0.3
          },
          {
            label: `Forecast (${row.forecast?.modelName || 'Model'})`,
            data: forecastPlot as any,
            borderColor: '#10B981',
            borderDash: [6, 4],
            backgroundColor: 'rgba(16,185,129,0.15)',
            pointRadius: 5,
            tension: 0.2
          }
        ]
      };
    } else {
      this.chartData = {
        labels,
        datasets: [
          {
            label: 'Historical Demand',
            data: histValues,
            borderColor: '#6366F1',
            backgroundColor: 'rgba(99,102,241,0.15)',
            fill: true,
            tension: 0.3
          }
        ]
      };
    }
  }

  getStatusBadgeClass(status: string | undefined): string {
    switch (status) {
      case 'ML_FORECAST':
        return 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30';
      case 'BASELINE_FORECAST':
        return 'bg-cyan-500/15 text-cyan-500 border border-cyan-500/30';
      default:
        return 'bg-amber-500/15 text-amber-500 border border-amber-500/30';
    }
  }

  getStatusLabel(status: string | undefined): string {
    switch (status) {
      case 'ML_FORECAST': return 'ML Forecast';
      case 'BASELINE_FORECAST': return 'Baseline Forecast';
      default: return 'Insufficient Data';
    }
  }
}
