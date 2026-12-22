import { Component, OnInit, ChangeDetectorRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LucideAngularModule, Leaf, Trash2, Archive, AlertTriangle, Package } from 'lucide-angular';
import { AiIntelligenceService } from '../ai-intelligence.service';

@Component({
  selector: 'app-sustainability-analytics',
  standalone: true,
  imports: [CommonModule, LucideAngularModule],
  templateUrl: './sustainability-analytics.html'
})
export class SustainabilityAnalyticsComponent implements OnInit {
  private aiService = inject(AiIntelligenceService);
  private cdr = inject(ChangeDetectorRef);

  readonly icons = { Leaf, Trash2, Archive, AlertTriangle, Package };

  loading = true;
  error = '';
  summary: any = {};
  policy: any = {};
  items: any[] = [];

  ngOnInit(): void {
    this.aiService.getSustainability().subscribe({
      next: (res) => {
        this.summary = res.summary || {};
        this.policy = res.policy || {};
        this.items = res.items || [];
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.error = err?.error?.error || 'Failed to load sustainability analytics';
        this.loading = false;
        this.cdr.detectChanges();
      }
    });
  }
}
