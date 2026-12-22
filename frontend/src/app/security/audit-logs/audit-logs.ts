import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RbacService } from '../../services/rbac.service';
import { AuthService } from '../../auth/auth';
import { environment } from '../../../environments/environment';
import { 
  LucideAngularModule, History, Search, Eye, X, RefreshCw, 
  ChevronLeft, ChevronRight, Filter, AlertTriangle, ShieldCheck 
} from 'lucide-angular';

@Component({
  selector: 'app-audit-logs',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule],
  templateUrl: './audit-logs.html',
  styleUrl: './audit-logs.css'
})
export class AuditLogsComponent implements OnInit, OnDestroy {
  private rbacService = inject(RbacService);
  private authService = inject(AuthService);
  private cdr = inject(ChangeDetectorRef);

  readonly icons = {
    History, Search, Eye, X, RefreshCw, ChevronLeft, ChevronRight, 
    Filter, AlertTriangle, ShieldCheck
  };

  // SSE Stream
  private eventSource: EventSource | null = null;
  liveFeed: any[] = [];
  isLiveConnected = false;

  // Paginated Logs
  logs: any[] = [];
  total = 0;
  page = 1;
  limit = 10;
  loading = false;

  // Filter Models
  filters = {
    actorName: '',
    action: '',
    module: '',
    severity: '',
    status: '',
    startDate: '',
    endDate: ''
  };

  // Detail Inspector Modal
  selectedLog: any = null;
  showInspectorModal = false;

  ngOnInit() {
    this.fetchLogs();
    this.connectLiveFeed();
  }

  ngOnDestroy() {
    this.disconnectLiveFeed();
  }

  fetchLogs() {
    this.loading = true;
    const params = {
      page: this.page,
      limit: this.limit,
      ...this.filters
    };

    this.rbacService.getAuditLogs(params).subscribe({
      next: (res) => {
        this.logs = res.logs;
        this.total = res.total;
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Failed to load audit logs', err);
        this.loading = false;
      }
    });
  }

  applyFilters() {
    this.page = 1;
    this.fetchLogs();
  }

  clearFilters() {
    this.filters = {
      actorName: '',
      action: '',
      module: '',
      severity: '',
      status: '',
      startDate: '',
      endDate: ''
    };
    this.page = 1;
    this.fetchLogs();
  }

  prevPage() {
    if (this.page > 1) {
      this.page--;
      this.fetchLogs();
    }
  }

  nextPage() {
    if (this.page * this.limit < this.total) {
      this.page++;
      this.fetchLogs();
    }
  }

  connectLiveFeed() {
    this.disconnectLiveFeed();
    const token = this.authService.getToken();
    if (!token) return;

    const sseUrl = `${environment.apiUrl}/security/live-activity?token=${token}`;
    this.eventSource = new EventSource(sseUrl);

    this.eventSource.onopen = () => {
      this.isLiveConnected = true;
      this.cdr.detectChanges();
    };

    this.eventSource.onerror = (e) => {
      console.warn('SSE connection interrupted. Reconnecting...', e);
      this.isLiveConnected = false;
      this.cdr.detectChanges();
    };

    this.eventSource.onmessage = (event) => {
      try {
        const audit = JSON.parse(event.data);
        // Prepend to feed and limit to 20 items to prevent leakage
        this.liveFeed.unshift(audit);
        if (this.liveFeed.length > 20) {
          this.liveFeed.pop();
        }
        // Also refresh page 1 if we're currently viewing the first page of history
        if (this.page === 1) {
          this.fetchLogs();
        }
        this.cdr.detectChanges();
      } catch (err) {
        console.error('Failed to parse SSE data', err);
      }
    };
  }

  disconnectLiveFeed() {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    this.isLiveConnected = false;
  }

  openInspector(log: any) {
    this.selectedLog = log;
    this.showInspectorModal = true;
  }

  closeInspector() {
    this.showInspectorModal = false;
    this.selectedLog = null;
  }

  getChangedKeys(log: any): string[] {
    if (!log || !log.changedFields) return [];
    return log.changedFields;
  }

  getSeverityClass(severity: string): string {
    switch (severity) {
      case 'CRITICAL': return 'bg-red-500/10 text-red-500 border-red-500/20';
      case 'HIGH': return 'bg-orange-500/10 text-orange-500 border-orange-500/20';
      case 'MEDIUM': return 'bg-amber-500/10 text-amber-500 border-amber-500/20';
      default: return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
    }
  }

  getStatusClass(status: string): string {
    return status === 'SUCCESS' 
      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' 
      : 'bg-red-500/10 text-red-400 border-red-500/20';
  }

  formatValue(val: any): string {
    if (val === null || val === undefined) return 'None';
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
  }
}