import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RbacService } from '../../services/rbac.service';
import { AuthService } from '../../auth/auth';
import { CanDirective } from '../../auth/permission.directive';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';
import { 
  LucideAngularModule, Users, UserPlus, Shield, Lock, History, CheckSquare, 
  Search, Eye, Edit2, Key, LogOut, Check, X, ShieldAlert, AlertTriangle, 
  ChevronRight, ChevronLeft, CheckCircle, Trash2, Info
} from 'lucide-angular';

@Component({
  selector: 'app-user-list',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, CanDirective, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './user-list.html',
  styleUrl: './user-list.css'
})
export class UserListComponent implements OnInit {
  private rbacService = inject(RbacService);
  private authService = inject(AuthService);
  private cdr = inject(ChangeDetectorRef);
  guard = new RequestGuard(this.cdr);

  readonly icons = {
    Users, UserPlus, Shield, Lock, History, CheckSquare, Search, Eye, Edit2, 
    Key, LogOut, Check, X, ShieldAlert, AlertTriangle, ChevronRight, ChevronLeft, 
    CheckCircle, Trash2, Info
  };

  users: any[] = [];
  rolesList: any[] = [];
  permissionsList: any[] = [];
  filteredUsers: any[] = [];
  searchQuery = '';
  statusFilter = '';
  roleFilter = '';

  loading = true;

  // Wizard state
  showWizard = false;
  wizardStep = 1;
  isEditing = false;
  editingUserId = '';
  
  // Wizard Form Fields
  formUser = {
    username: '',
    email: '',
    password: '',
    name: '',
    phone: '',
    status: 'ACTIVE',
    roles: [] as string[],
    directPermissionOverrides: [] as Array<{ permissionKey: string, overrideType: 'ALLOW' | 'DENY' | 'INHERIT' }>
  };

  // UI state for password reset modal
  showPasswordResetModal = false;
  resetUserId = '';
  resetUserUsername = '';
  newPassword = '';

  // UI state for effective permissions preview
  showEffectivePreviewModal = false;
  previewUser: any = null;
  effectivePermissions: any = {};
  isSuperAdminPreview = false;
  permFilter = 'all'; // all, allowed, denied, role, override
  permSearch = '';

  // Sessions management
  showSessionsModal = false;
  selectedUserForSessions: any = null;
  userSessions: any[] = [];

  ngOnInit() {
    this.loadData();
  }

  loadData() {
    this.loading = true;
    this.rbacService.getUsers().subscribe({
      next: (users) => {
        this.users = users;
        this.applyFilters();
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Failed to load users', err);
        this.loading = false;
      }
    });

    this.rbacService.getRoles().subscribe(roles => this.rolesList = roles);
    this.rbacService.getPermissions().subscribe(perms => {
      this.permissionsList = perms;
      // Pre-initialize wizard overrides when registry is fetched
      this.initOverrideFields();
    });
  }

  applyFilters() {
    this.filteredUsers = this.users.filter(u => {
      const matchesSearch = 
        u.username?.toLowerCase().includes(this.searchQuery.toLowerCase()) ||
        u.email?.toLowerCase().includes(this.searchQuery.toLowerCase()) ||
        u.name?.toLowerCase().includes(this.searchQuery.toLowerCase());
      
      const matchesStatus = this.statusFilter ? u.status === this.statusFilter : true;
      
      const matchesRole = this.roleFilter 
        ? u.roles?.some((r: any) => r._id === this.roleFilter || r.code === this.roleFilter) 
        : true;

      return matchesSearch && matchesStatus && matchesRole;
    });
  }

  openAddWizard() {
    this.isEditing = false;
    this.editingUserId = '';
    this.wizardStep = 1;
    this.formUser = {
      username: '',
      email: '',
      password: '',
      name: '',
      phone: '',
      status: 'ACTIVE',
      roles: [],
      directPermissionOverrides: []
    };
    this.initOverrideFields();
    this.showWizard = true;
  }

  openEditWizard(user: any) {
    this.isEditing = true;
    this.editingUserId = user._id;
    this.wizardStep = 1;
    this.formUser = {
      username: user.username,
      email: user.email,
      password: '', // blank password during edits
      name: user.name || '',
      phone: user.phone || '',
      status: user.status || 'ACTIVE',
      roles: (user.roles || []).map((r: any) => typeof r === 'string' ? r : r._id),
      directPermissionOverrides: JSON.parse(JSON.stringify(user.directPermissionOverrides || []))
    };
    this.initOverrideFields();
    this.showWizard = true;
  }

  initOverrideFields() {
    // Ensure all registry permissions exist in directPermissionOverrides, defaulting to INHERIT
    const overrides = this.formUser.directPermissionOverrides;
    this.permissionsList.forEach(p => {
      const exists = overrides.some(o => o.permissionKey === p.key);
      if (!exists) {
        overrides.push({ permissionKey: p.key, overrideType: 'INHERIT' });
      }
    });
  }

  getOverrideType(key: string): 'ALLOW' | 'DENY' | 'INHERIT' {
    const item = this.formUser.directPermissionOverrides.find(o => o.permissionKey === key);
    return item ? item.overrideType : 'INHERIT';
  }

  setOverrideType(key: string, val: 'ALLOW' | 'DENY' | 'INHERIT') {
    const idx = this.formUser.directPermissionOverrides.findIndex(o => o.permissionKey === key);
    if (idx !== -1) {
      this.formUser.directPermissionOverrides[idx].overrideType = val;
    } else {
      this.formUser.directPermissionOverrides.push({ permissionKey: key, overrideType: val });
    }
  }

  toggleRole(roleId: string) {
    const idx = this.formUser.roles.indexOf(roleId);
    if (idx !== -1) {
      this.formUser.roles.splice(idx, 1);
    } else {
      this.formUser.roles.push(roleId);
    }
  }

  isRoleSelected(roleId: string): boolean {
    return this.formUser.roles.includes(roleId);
  }

  getStepTitle(step: number): string {
    const titles: { [key: number]: string } = {
      1: 'Account Info',
      2: 'Assign Roles',
      3: 'Permission Overrides',
      4: 'Review Effective Access',
      5: 'Confirm & Save'
    };
    return titles[step] || '';
  }

  // Stepper controls
  nextStep() {
    if (this.wizardStep === 1 && !this.isEditing) {
      // Validate step 1 fields
      if (!this.formUser.username.trim() || !this.formUser.email.trim() || !this.formUser.password) {
        alert('Please fill out username, email, and password');
        return;
      }
    }
    if (this.wizardStep < 5) {
      this.wizardStep++;
      if (this.wizardStep === 4) {
        this.calculatePreviewPermissions();
      }
    }
  }

  prevStep() {
    if (this.wizardStep > 1) {
      this.wizardStep--;
    }
  }

  calculatePreviewPermissions() {
    // Resolve temporary effective permissions for preview
    this.effectivePermissions = {};
    const selectedRoles = this.rolesList.filter(r => this.formUser.roles.includes(r._id));
    this.isSuperAdminPreview = selectedRoles.some(r => r.code === 'SUPER_ADMIN');

    if (this.isSuperAdminPreview) {
      this.permissionsList.forEach(p => {
        this.effectivePermissions[p.key] = {
          allowed: true,
          source: 'Super Admin',
          roleVal: 'ALLOW',
          overrideVal: 'INHERIT'
        };
      });
      return;
    }

    // Role permissions mapping
    this.permissionsList.forEach(p => {
      let allowed = false;
      let source = 'Default Deny';
      let roleVal = 'DENY';

      // Check if any selected role has it
      for (const role of selectedRoles) {
        if (role.permissions?.includes(p.key)) {
          allowed = true;
          source = role.name;
          roleVal = 'ALLOW';
          break;
        }
      }

      // Check overrides
      const override = this.formUser.directPermissionOverrides.find(o => o.permissionKey === p.key);
      let overrideVal: 'ALLOW' | 'DENY' | 'INHERIT' = 'INHERIT';
      if (override) {
        overrideVal = override.overrideType;
        if (overrideVal === 'ALLOW') {
          allowed = true;
          source = 'User Override';
        } else if (overrideVal === 'DENY') {
          allowed = false;
          source = 'User Override';
        }
      }

      this.effectivePermissions[p.key] = {
        allowed,
        source,
        roleVal,
        overrideVal
      };
    });
  }

  // Get categorized permissions list for step 4 review
  getCategoryPermissions() {
    const modules: { [key: string]: any[] } = {};
    this.permissionsList.forEach(p => {
      if (!modules[p.module]) modules[p.module] = [];
      const resolved = this.effectivePermissions[p.key] || { allowed: false, source: 'Default Deny' };
      modules[p.module].push({
        ...p,
        allowed: resolved.allowed,
        source: resolved.source
      });
    });
    return Object.keys(modules).map(mod => ({
      moduleName: mod,
      permissions: modules[mod]
    }));
  }

  saveUser() {
    if (this.guard.isBusy('saveUser')) return;

    // Filter overrides to remove INHERIT so database size is minimized
    const filteredOverrides = this.formUser.directPermissionOverrides.filter(o => o.overrideType !== 'INHERIT');
    const payload = {
      username: this.formUser.username,
      email: this.formUser.email,
      name: this.formUser.name,
      phone: this.formUser.phone,
      roles: this.formUser.roles,
      status: this.formUser.status,
      directPermissionOverrides: filteredOverrides
    };

    if (this.isEditing) {
      this.guard.run('saveUser', this.rbacService.updateUser(this.editingUserId, payload)).subscribe({
        next: () => {
          this.showWizard = false;
          this.loadData();
        },
        error: (err) => alert(err.error?.error || 'Failed to update user')
      });
    } else {
      const createPayload = { ...payload, password: this.formUser.password };
      this.guard.run('saveUser', this.rbacService.createUser(createPayload)).subscribe({
        next: () => {
          this.showWizard = false;
          this.loadData();
        },
        error: (err) => alert(err.error?.error || 'Failed to create user')
      });
    }
  }

  // Passwords Reset
  openPasswordReset(user: any) {
    this.resetUserId = user._id;
    this.resetUserUsername = user.username;
    this.newPassword = '';
    this.showPasswordResetModal = true;
  }

  closePasswordReset() {
    if (this.guard.isBusy('resetPassword')) return;
    this.showPasswordResetModal = false;
  }

  confirmPasswordReset() {
    if (this.guard.isBusy('resetPassword')) return;
    if (!this.newPassword || this.newPassword.trim().length < 6) {
      alert('Password must be at least 6 characters long.');
      return;
    }
    this.guard.run('resetPassword', this.rbacService.resetPassword(this.resetUserId, this.newPassword)).subscribe({
      next: (res) => {
        alert(res.message || 'Password reset successfully');
        this.showPasswordResetModal = false;
        this.loadData();
      },
      error: (err) => alert(err.error?.error || 'Password reset failed')
    });
  }

  // Session Viewer & Remote Session Revoker
  openSessions(user: any) {
    this.selectedUserForSessions = user;
    this.userSessions = [];
    this.showSessionsModal = true;
    this.rbacService.getUserSessions(user._id).subscribe({
      next: (sessions) => {
        this.userSessions = sessions;
        this.cdr.detectChanges();
      },
      error: (err) => console.error('Failed to load user sessions', err)
    });
  }

  closeSessions() {
    this.showSessionsModal = false;
  }

  revokeSession(sid: string) {
    const key = 'revoke:' + sid;
    if (this.guard.isBusy(key)) return;
    if (!confirm('Are you sure you want to terminate this session? The user will be instantly logged out.')) return;
    this.guard.run(key, this.rbacService.revokeUserSession(this.selectedUserForSessions._id, sid)).subscribe({
      next: () => {
        // Refresh active list
        this.openSessions(this.selectedUserForSessions);
      },
      error: (err) => alert(err.error?.error || 'Failed to revoke session')
    });
  }

  forceLogout(user: any) {
    const key = 'forceLogout:' + user._id;
    if (this.guard.isBusy(key)) return;
    if (!confirm(`Are you sure you want to force logout user ${user.username} from all devices? All active sessions will be terminated.`)) return;
    this.guard.run(key, this.rbacService.forceLogout(user._id)).subscribe({
      next: (res) => {
        alert(res.message || 'User logged out from all devices');
        this.loadData();
      },
      error: (err) => alert(err.error?.error || 'Force logout failed')
    });
  }

  // Effective Permissions matrix modal
  openEffectivePreview(user: any) {
    this.previewUser = user;
    this.effectivePermissions = {};
    this.isSuperAdminPreview = false;
    this.permFilter = 'all';
    this.permSearch = '';
    this.showEffectivePreviewModal = true;

    this.rbacService.getUserEffectivePermissions(user._id).subscribe({
      next: (matrix) => {
        this.effectivePermissions = matrix.permissions;
        this.isSuperAdminPreview = matrix.isSuperAdmin;
        this.cdr.detectChanges();
      },
      error: (err) => console.error('Failed to fetch effective permissions', err)
    });
  }

  closeEffectivePreview() {
    this.showEffectivePreviewModal = false;
  }

  getFilteredEffectivePermissions() {
    const list: any[] = [];
    this.permissionsList.forEach(p => {
      const resolved = this.effectivePermissions[p.key] || { allowed: false, source: 'Default Deny', roleVal: 'DENY', overrideVal: 'INHERIT' };
      
      const matchesSearch = 
        p.key.toLowerCase().includes(this.permSearch.toLowerCase()) ||
        p.displayName.toLowerCase().includes(this.permSearch.toLowerCase()) ||
        p.module.toLowerCase().includes(this.permSearch.toLowerCase());

      if (!matchesSearch) return;

      const hasOverride = resolved.overrideVal && resolved.overrideVal !== 'INHERIT';
      
      if (this.permFilter === 'allowed' && !resolved.allowed) return;
      if (this.permFilter === 'denied' && resolved.allowed) return;
      if (this.permFilter === 'override' && !hasOverride) return;
      if (this.permFilter === 'role' && hasOverride) return;

      list.push({
        ...p,
        allowed: resolved.allowed,
        source: resolved.source,
        roleVal: resolved.roleVal,
        overrideVal: resolved.overrideVal
      });
    });
    return list;
  }

  getStatusBadgeClass(status: string): string {
    switch (status) {
      case 'ACTIVE': return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
      case 'INACTIVE': return 'bg-slate-500/10 text-slate-400 border-slate-500/20';
      case 'SUSPENDED': return 'bg-orange-500/10 text-orange-400 border-orange-500/20';
      case 'LOCKED': return 'bg-red-500/10 text-red-400 border-red-500/20';
      default: return 'bg-slate-500/10 text-slate-400 border-slate-500/20';
    }
  }
}