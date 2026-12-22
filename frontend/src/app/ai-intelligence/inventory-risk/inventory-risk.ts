import { Component, OnInit, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LucideAngularModule, ShieldAlert, AlertTriangle, Archive, RefreshCw } from 'lucide-angular';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { AiIntelligenceService } from '../ai-intelligence.service';

@Component({
  selector: 'app-inventory-risk',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  templateUrl: './inventory-risk.html'
})
export class InventoryRiskComponent implements OnInit {
  private aiService = inject(AiIntelligenceService);
  private cdr = inject(ChangeDetectorRef);

  readonly icons = { ShieldAlert, AlertTriangle, Archive, RefreshCw };

  loading = true;
  activeTab: 'stockout' | 'overstock' | 'deadstock' = 'stockout';
  deadStockDays = 90;

  stockoutData: any = { summary: {}, items: [] };
  overstockData: any = { summary: {}, items: [], policy: {} };
  deadStockData: any = { summary: {}, items: [], slowMovingItems: [] };

  ngOnInit(): void {
    this.loadAll();
  }

  loadAll(): void {
    this.loading = true;
    forkJoin({
      stockout: this.aiService.getStockoutRisk().pipe(catchError(() => of(null))),
      overstock: this.aiService.getOverstock().pipe(catchError(() => of(null))),
      deadstock: this.aiService.getDeadStock().pipe(catchError(() => of(null)))
    }).subscribe({
      next: ({ stockout, overstock, deadstock }) => {
        if (stockout) this.stockoutData = stockout;
        if (overstock) this.overstockData = overstock;
        if (deadstock) {
          this.deadStockData = deadstock;
          if (deadstock.deadStockDaysThreshold) this.deadStockDays = deadstock.deadStockDaysThreshold;
        }
        this.loading = false;
        this.cdr.detectChanges();
      }
    });
  }

  refreshDeadStock(): void {
    this.aiService.getDeadStock(this.deadStockDays).subscribe({
      next: (res) => {
        this.deadStockData = res;
        this.cdr.detectChanges();
      }
    });
  }
}
