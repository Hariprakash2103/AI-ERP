import { Component, inject, HostListener, OnInit, OnDestroy, ChangeDetectorRef } from '@angular/core';
import { RouterModule, Router } from '@angular/router';
import { ThemeService } from '../services/theme.service';
import { LucideAngularModule, LayoutDashboard, Package, Truck, Receipt, ShoppingCart, FileText, Trash2, QrCode, LogOut, Sun, Moon, Bell, Menu, X, User, ArrowLeftRight, Plus } from 'lucide-angular';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { AuthService } from '../auth/auth';
import { forkJoin, interval, Subscription, of } from 'rxjs';
import { switchMap, startWith, catchError } from 'rxjs/operators';

@Component({
  selector: 'app-layout',
  standalone: true,
  imports: [RouterModule, LucideAngularModule, CommonModule],
  templateUrl: './layout.html',
  styleUrl: './layout.css',
})
export class LayoutComponent implements OnInit, OnDestroy {
  router = inject(Router);
  themeService = inject(ThemeService);
  http = inject(HttpClient);
  authService = inject(AuthService);
  cdr = inject(ChangeDetectorRef);

  readonly icons = {
    LayoutDashboard, Package, Truck, Receipt, ShoppingCart, FileText, Trash2, QrCode, LogOut, Sun, Moon, Bell, Menu, X, User, ArrowLeftRight, Plus
  };

  isSidebarCollapsed = false;
  isMobile = false;

  showNotificationDropdown = false;
  activityFeed: any[] = [];
  private pollSub?: Subscription;
  private readonly POLL_INTERVAL = 30000; // 30 seconds

  ngOnInit() {
    this.checkScreenSize();
    this.startPolling();
  }

  ngOnDestroy() {
    this.pollSub?.unsubscribe();
  }

  @HostListener('window:resize')
  onResize() {
    this.checkScreenSize();
  }

  checkScreenSize() {
    this.isMobile = window.innerWidth < 768;
    if (this.isMobile) {
      this.isSidebarCollapsed = true; // start closed on mobile
    }
  }

  toggleSidebar() {
    this.isSidebarCollapsed = !this.isSidebarCollapsed;
  }

  toggleTheme() {
    this.themeService.toggleTheme();
  }

  logout() {
    localStorage.removeItem('token');
    this.router.navigate(['/login']);
  }

  private getHeaders() {
    return { headers: new HttpHeaders({ Authorization: 'Bearer ' + this.authService.getToken() }) };
  }

  startPolling(): void {
    if (!this.authService.getToken()) return;
    const h = this.getHeaders();
    this.pollSub = interval(this.POLL_INTERVAL).pipe(
      startWith(0),
      switchMap(() => forkJoin({
        purchases: this.http.get<any[]>(environment.apiUrl + '/purchases', h).pipe(catchError(() => of([]))),
        invoices: this.http.get<any[]>(environment.apiUrl + '/invoices', h).pipe(catchError(() => of([])))
      }))
    ).subscribe({
      next: (res) => {
        this.buildActivityFeed(res.invoices, res.purchases);
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Layout notifications polling error:', err);
      }
    });
  }

  buildActivityFeed(invoices: any[], purchases: any[]) {
    const activities: any[] = [];
    invoices.slice(0, 10).forEach(inv => {
      activities.push({
        type: 'invoice',
        title: `Invoice to ${inv.name || 'Customer'}`,
        amount: this.computeInvoiceTotal(inv),
        time: new Date(inv.date || inv.createdAt),
        status: inv.status
      });
    });
    purchases.slice(0, 10).forEach(pur => {
      activities.push({
        type: 'purchase',
        title: `Purchase from ${pur.supplierId?.name || 'Supplier'}`,
        amount: pur.totalValue || 0,
        time: new Date(pur.invoiceDate || pur.createdAt),
        status: 'purchase'
      });
    });
    this.activityFeed = activities
      .sort((a, b) => b.time.getTime() - a.time.getTime())
      .slice(0, 8);
  }

  private computeInvoiceTotal(inv: any): number {
    const explicitTotal = Number(
      inv.total ?? inv.grandTotal ?? inv.invoiceTotal ?? inv.netTotal ?? inv.amount ?? 0
    ) || 0;
    if (explicitTotal > 0) return explicitTotal;

    return (inv.products || []).reduce(
      (sum: number, p: any) => sum + (p.qty || 0) * (p.rate || 0),
      0
    );
  }

  toggleNotificationDropdown() {
    this.showNotificationDropdown = !this.showNotificationDropdown;
    if (this.showNotificationDropdown) {
      // Refresh immediately on open
      const h = this.getHeaders();
      forkJoin({
        purchases: this.http.get<any[]>(environment.apiUrl + '/purchases', h).pipe(catchError(() => of([]))),
        invoices: this.http.get<any[]>(environment.apiUrl + '/invoices', h).pipe(catchError(() => of([])))
      }).subscribe(res => {
        this.buildActivityFeed(res.invoices, res.purchases);
        this.cdr.detectChanges();
      });
    }
  }

  timeAgo(date: Date | string): string {
    const d = new Date(date);
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return 'just now';
    if (diff < 3600) return Math.floor(diff / 60) + 'm ago';
    if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
    return Math.floor(diff / 86400) + 'd ago';
  }

  getStatusColor(status: string): string {
    switch (status?.toLowerCase()) {
      case 'paid': return 'text-emerald-500 bg-emerald-500/10 border border-emerald-500/20';
      case 'pending': return 'text-amber-500 bg-amber-500/10 border border-amber-500/20';
      case 'cancelled': return 'text-red-500 bg-red-500/10 border border-red-500/20';
      case 'purchase': return 'text-cyan-500 bg-cyan-500/10 border border-cyan-500/20';
      default: return 'text-slate-400 bg-slate-400/10 border border-slate-500/20';
    }
  }

  formatCurrency(v: number): string {
    return '₹' + v.toLocaleString('en-IN');
  }
}

