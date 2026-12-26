import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RbacService } from '../../services/rbac.service';
import { AuthService } from '../../auth/auth';
import { CanDirective } from '../../auth/permission.directive';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';
import { 
  LucideAngularModule, Shield, ShieldAlert, Lock, Unlock, Users, 
  History, AlertTriangle, CheckCircle, RefreshCw, XCircle, LogOut 
} from 'lucide-angular';

@Component({
  selector: 'app-security-dashboard',
  standalone: true,
  imports: [CommonModule, LucideAngularModule, CanDirective, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './security-dashboard.html',
  styleUrl: './security-dashboard.css'
})
export class SecurityDashboardComponent implements OnInit {
  private rbacService = inject(RbacService);
  private authService = inject(AuthService);
  private cdr = inject(ChangeDetectorRef);
  guard = new RequestGuard(this.cdr);

  readonly icons = {
    Shield, ShieldAlert, Lock, Unlock, Users, History, AlertTriangle, 
    CheckCircle, RefreshCw, XCircle, LogOut
  };

  summary: any = null;
  activeSessions: any[] = [];
  lockedUsers: any[] = [];
  loading = true;

  ngOnInit() {
    this.refreshDashboard();
  }

  refreshDashboard() {
    this.loading = true;
    
    // Fetch security summary
    this.rbacService.getSecuritySummary().subscribe({
      next: (summary) => {
        this.summary = summary;
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Failed to load security summary', err);
        this.loading = false;
      }
    });

    // Fetch active sessions
    this.rbacService.getActiveSessions().subscribe({
      next: (sessions) => {
        this.activeSessions = sessions;
        this.cdr.detectChanges();
      },
      error: (err) => console.error('Failed to load active sessions', err)
    });

    // Fetch locked users
    this.rbacService.getUsers().subscribe({
      next: (users) => {
        const now = new Date();
        this.lockedUsers = users.filter(u => 
          u.status === 'LOCKED' || 
          (u.lockedUntil && new Date(u.lockedUntil) > now)
        );
        this.cdr.detectChanges();
      },
      error: (err) => console.error('Failed to load users list', err)
    });
  }

  unlockUser(user: any) {
    const key = 'unlock:' + user._id;
    if (this.guard.isBusy(key)) return;
    if (!confirm(`Are you sure you want to unlock user account: ${user.username}?`)) return;

    // Build roles array references
    const roleIds = (user.roles || []).map((r: any) => typeof r === 'string' ? r : r._id);

    this.guard.run(key, this.rbacService.updateUser(user._id, {
      name: user.name,
      phone: user.phone,
      roles: roleIds,
      directPermissionOverrides: user.directPermissionOverrides,
      status: 'ACTIVE'
    })).subscribe({
      next: () => {
        alert(`User account ${user.username} has been unlocked.`);
        this.refreshDashboard();
      },
      error: (err) => alert(err.error?.error || 'Unlock operation failed')
    });
  }

  revokeSession(sid: string, username: string) {
    const key = 'revoke:' + sid;
    if (this.guard.isBusy(key)) return;
    if (!confirm(`Are you sure you want to revoke this session for ${username}? The client will be logged out instantly.`)) return;

    this.guard.run(key, this.rbacService.revokeSessionBySid(sid)).subscribe({
      next: () => {
        alert('Session terminated.');
        this.refreshDashboard();
      },
      error: (err) => alert(err.error?.error || 'Failed to revoke session')
    });
  }

  getAlertSeverityClass(severity: string): string {
    switch (severity) {
      case 'CRITICAL': return 'bg-red-500/10 text-red-500 border-red-500/25';
      case 'HIGH': return 'bg-orange-500/10 text-orange-500 border-orange-500/25';
      case 'MEDIUM': return 'bg-amber-500/10 text-amber-500 border-amber-500/25';
      default: return 'bg-slate-500/10 text-slate-400 border-slate-500/25';
    }
  }

  getTimeAgo(timeStr: string): string {
    const d = new Date(timeStr);
    const diff = Date.now() - d.getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return d.toLocaleDateString();
  }
}
