import { Component, inject, HostListener, OnInit, OnDestroy, ChangeDetectorRef } from '@angular/core';
import { RouterModule, Router } from '@angular/router';
import { ThemeService } from '../services/theme.service';
import { LucideAngularModule, LayoutDashboard, Package, Truck, Receipt, ShoppingCart, FileText, Trash2, QrCode, LogOut, Sun, Moon, Bell, Menu, X, User, ArrowLeftRight, Plus, Shield, Users, Key, History, ShieldAlert, BrainCircuit, TrendingUp, Calculator, Award, Leaf, Settings } from 'lucide-angular';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { AuthService, CurrentUser } from '../auth/auth';
import { BusinessSettingsService } from '../services/business-settings.service';
import { CanDirective } from '../auth/permission.directive';
import { forkJoin, interval, Subscription, of } from 'rxjs';
import { switchMap, startWith, catchError } from 'rxjs/operators';

@Component({
  selector: 'app-layout',
  standalone: true,
  imports: [RouterModule, LucideAngularModule, CommonModule, CanDirective],
  templateUrl: './layout.html',
  styleUrl: './layout.css',
})
export class LayoutComponent implements OnInit, OnDestroy {
  router = inject(Router);
  themeService = inject(ThemeService);
  http = inject(HttpClient);
  authService = inject(AuthService);
  businessSettings = inject(BusinessSettingsService);
  cdr = inject(ChangeDetectorRef);

  readonly icons = {
    LayoutDashboard, Package, Truck, Receipt, ShoppingCart, FileText, Trash2, QrCode, LogOut, Sun, Moon, Bell, Menu, X, User, ArrowLeftRight, Plus, Shield, Users, Key, History, ShieldAlert, BrainCircuit, TrendingUp, Calculator, Award, Leaf, Settings
  };

  isSidebarCollapsed = false;
  isMobile = false;

  currentUser: CurrentUser | null = null;
  private userSub?: Subscription;

  showNotificationDropdown = false;
  activityFeed: any[] = [];
  private pollSub?: Subscription;
  private readonly POLL_INTERVAL = 30000; // 30 seconds

  ngOnInit() {
    this.checkScreenSize();
    this.startPolling();
    this.businessSettings.loadSettings().subscribe();

    this.userSub = this.authService.currentUser$.subscribe(user => {
      this.currentUser = user;
      this.cdr.detectChanges();
    });

    if (this.authService.isLoggedIn() && !this.currentUser) {
      this.authService.loadCurrentUser().subscribe(user => {
        this.currentUser = user;
        this.cdr.detectChanges();
      });
    }
  }

  ngOnDestroy() {
    this.pollSub?.unsubscribe();
    this.userSub?.unsubscribe();
  }

  getUserInitials(): string {
    if (!this.currentUser) return 'AU';
    const name = this.currentUser.name || this.currentUser.username || 'User';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }

  getUserDisplayName(): string {
    if (!this.currentUser) return 'Admin User';
    return this.currentUser.name || this.currentUser.username || 'User';
  }

  getUserRoleTitle(): string {
    if (!this.currentUser) return 'Super Admin';
    if (this.currentUser.roles && this.currentUser.roles.length > 0) {
      const first = this.currentUser.roles[0];
      return first.name || first.code || 'User';
    }
    if (this.currentUser.roleName) return this.currentUser.roleName;
    if (this.currentUser.roleCode === 'SUPER_ADMIN') return 'Super Admin';
    if (this.currentUser.role === 'admin') return 'Super Admin';
    return this.currentUser.role || 'Staff';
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
    this.authService.logout();
  }

  private getHeaders() {
    return { headers: new HttpHeaders({ Authorization: 'Bearer ' + this.authService.getToken() }) };
  }

  private fetchRecentActivities() {
    if (!this.authService.getToken()) return of({ invoices: [], purchases: [], audits: [], wasted: [], notifications: [] });
    const h = this.getHeaders();
    const canInvoices = this.authService.hasPermission('invoice.view');
    const canPurchases = this.authService.hasPermission('purchase.view');
    const canAudits = this.authService.hasPermission('audit.view') || this.authService.hasPermission('security.view');
    const canWasted = this.authService.hasPermission('inventory.view');

    return forkJoin({
      invoices: canInvoices ? this.http.get<any[]>(environment.apiUrl + '/invoices', h).pipe(catchError(() => of([]))) : of([]),
      purchases: canPurchases ? this.http.get<any[]>(environment.apiUrl + '/purchases', h).pipe(catchError(() => of([]))) : of([]),
      audits: canAudits ? this.http.get<any[]>(environment.apiUrl + '/audits', h).pipe(catchError(() => of([]))) : of([]),
      wasted: (!canInvoices && !canPurchases && canWasted) ? this.http.get<any[]>(environment.apiUrl + '/wasteditems', h).pipe(catchError(() => of([]))) : of([]),
      notifications: canWasted ? this.http.get<any>(environment.apiUrl + '/inventory/notifications', h).pipe(catchError(() => of({ notifications: [] }))) : of({ notifications: [] })
    });
  }

  startPolling(): void {
    if (!this.authService.getToken()) return;
    this.pollSub = interval(this.POLL_INTERVAL).pipe(
      startWith(0),
      switchMap(() => this.fetchRecentActivities())
    ).subscribe({
      next: (res: any) => {
        this.buildActivityFeed(res.invoices, res.purchases, res.audits, res.wasted, res.notifications?.notifications || []);
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Layout notifications polling error:', err);
      }
    });
  }

  buildActivityFeed(invoices: any[] = [], purchases: any[] = [], audits: any[] = [], wasted: any[] = [], alerts: any[] = []) {
    const activities: any[] = [];

    if (Array.isArray(alerts)) {
      alerts.slice(0, 6).forEach(al => {
        activities.push({
          type: 'alert',
          title: al.title || `Stock Alert: ${al.productName}`,
          subtitle: al.message || '',
          amount: 0,
          showAmount: false,
          time: new Date(al.createdAt || Date.now()),
          status: al.metadata?.stockoutRisk || 'ALERT'
        });
      });
    }

    if (this.authService.hasPermission('invoice.view') && Array.isArray(invoices)) {
      invoices.slice(0, 8).forEach(inv => {
        activities.push({
          type: 'invoice',
          title: `Invoice: ${inv.name || 'Customer'}`,
          subtitle: inv.invoiceNumber ? `Invoice #${inv.invoiceNumber}` : 'Sale Transaction',
          amount: this.computeInvoiceTotal(inv),
          showAmount: true,
          time: new Date(inv.date || inv.createdAt || Date.now()),
          status: inv.status || 'Active'
        });
      });
    }

    if (this.authService.hasPermission('purchase.view') && Array.isArray(purchases)) {
      purchases.slice(0, 8).forEach(pur => {
        activities.push({
          type: 'purchase',
          title: `Purchase: ${pur.supplierId?.name || 'Supplier'}`,
          subtitle: pur.invoiceNumber ? `Bill #${pur.invoiceNumber}` : 'Purchase Order',
          amount: pur.totalValue || 0,
          showAmount: true,
          time: new Date(pur.invoiceDate || pur.createdAt || Date.now()),
          status: pur.paymentStatus || 'Purchase'
        });
      });
    }

    if ((this.authService.hasPermission('audit.view') || this.authService.hasPermission('security.view')) && Array.isArray(audits)) {
      audits.slice(0, 8).forEach(aud => {
        activities.push({
          type: 'audit',
          title: `Audit: ${aud.action || 'System Action'}`,
          subtitle: `${aud.resource || 'Security'} by ${aud.performedBy?.username || 'user'}`,
          amount: 0,
          showAmount: false,
          time: new Date(aud.timestamp || aud.createdAt || Date.now()),
          status: aud.status || 'Logged'
        });
      });
    }

    if (!this.authService.hasPermission('invoice.view') && !this.authService.hasPermission('purchase.view') && this.authService.hasPermission('inventory.view') && Array.isArray(wasted)) {
      wasted.slice(0, 8).forEach(w => {
        activities.push({
          type: 'inventory',
          title: `Wasted: ${w.productId?.itemName || w.itemName || 'Inventory Item'}`,
          subtitle: `Qty: ${w.quantity || w.qty || 1} units`,
          amount: 0,
          showAmount: false,
          time: new Date(w.createdAt || Date.now()),
          status: w.reason || 'Recorded'
        });
      });
    }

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
      this.fetchRecentActivities().subscribe((res: any) => {
        this.buildActivityFeed(res.invoices, res.purchases, res.audits, res.wasted, res.notifications?.notifications || []);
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
      case 'paid':
      case 'success':
        return 'text-emerald-500 bg-emerald-500/10 border border-emerald-500/20';
      case 'pending':
        return 'text-amber-500 bg-amber-500/10 border border-amber-500/20';
      case 'cancelled':
      case 'rejected':
      case 'failed':
        return 'text-red-500 bg-red-500/10 border border-red-500/20';
      case 'purchase':
        return 'text-cyan-500 bg-cyan-500/10 border border-cyan-500/20';
      case 'logged':
      case 'audit':
        return 'text-purple-500 bg-purple-500/10 border border-purple-500/20';
      default:
        return 'text-slate-400 bg-slate-400/10 border border-slate-500/20';
    }
  }

  formatCurrency(v: number): string {
    return '₹' + v.toLocaleString('en-IN');
  }
}
