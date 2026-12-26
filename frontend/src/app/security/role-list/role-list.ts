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
  LucideAngularModule, Shield, Plus, Copy, Trash2, Edit, Save, X, 
  Check, Info, CheckSquare, Square, ChevronRight, AlertTriangle 
} from 'lucide-angular';

@Component({
  selector: 'app-role-list',
  standalone: true,
  imports: [CommonModule, FormsModule, LucideAngularModule, CanDirective, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './role-list.html',
  styleUrl: './role-list.css'
})
export class RoleListComponent implements OnInit {
  private rbacService = inject(RbacService);
  private authService = inject(AuthService);
  private cdr = inject(ChangeDetectorRef);
  guard = new RequestGuard(this.cdr);

  readonly icons = {
    Shield, Plus, Copy, Trash2, Edit, Save, X, Check, Info, CheckSquare, 
    Square, ChevronRight, AlertTriangle
  };

  roles: any[] = [];
  permissionsList: any[] = [];
  assignedUsersCounts: { [roleId: string]: number } = {};
  loading = true;

  // Editor drawer/modal state
  showEditor = false;
  isEditing = false;
  editingRoleId = '';

  // Form Fields
  formRole = {
    name: '',
    code: '',
    description: '',
    status: 'ACTIVE',
    permissions: [] as string[]
  };

  // Clone modal state
  showCloneModal = false;
  sourceRoleToClone: any = null;
  cloneName = '';
  cloneCode = '';

  ngOnInit() {
    this.loadData();
  }

  loadData() {
    this.loading = true;
    this.rbacService.getRoles().subscribe({
      next: (roles) => {
        this.roles = roles;
        this.loading = false;
        
        // Load assigned users count for each role
        roles.forEach(r => {
          this.rbacService.getRoleUsers(r._id).subscribe({
            next: (users) => {
              this.assignedUsersCounts[r._id] = users.filter(u => u.status === 'ACTIVE').length;
              this.cdr.detectChanges();
            }
          });
        });

        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Failed to fetch roles', err);
        this.loading = false;
      }
    });

    this.rbacService.getPermissions().subscribe(perms => {
      this.permissionsList = perms;
    });
  }

  openCreateRole() {
    this.isEditing = false;
    this.editingRoleId = '';
    this.formRole = {
      name: '',
      code: '',
      description: '',
      status: 'ACTIVE',
      permissions: []
    };
    this.showEditor = true;
  }

  openEditRole(role: any) {
    this.isEditing = true;
    this.editingRoleId = role._id;
    this.formRole = {
      name: role.name,
      code: role.code,
      description: role.description || '',
      status: role.status || 'ACTIVE',
      permissions: [...(role.permissions || [])]
    };
    this.showEditor = true;
  }

  togglePermission(key: string) {
    if (this.isEditing && this.formRole.code === 'SUPER_ADMIN') {
      alert('Forbidden: Cannot modify permissions of the Super Admin role');
      return;
    }
    const idx = this.formRole.permissions.indexOf(key);
    if (idx !== -1) {
      this.formRole.permissions.splice(idx, 1);
    } else {
      this.formRole.permissions.push(key);
    }
  }

  isPermissionChecked(key: string): boolean {
    return this.formRole.permissions.includes(key);
  }

  // Categories helper
  getPermissionCategories() {
    const modules: { [key: string]: any[] } = {};
    this.permissionsList.forEach(p => {
      if (!modules[p.module]) modules[p.module] = [];
      modules[p.module].push(p);
    });
    return Object.keys(modules).map(mod => ({
      moduleName: mod,
      permissions: modules[mod]
    }));
  }

  // Toggle all permissions inside a category
  toggleCategoryAll(categoryName: string, state: boolean) {
    if (this.isEditing && this.formRole.code === 'SUPER_ADMIN') {
      alert('Forbidden: Cannot modify permissions of the Super Admin role');
      return;
    }
    const categoryPerms = this.permissionsList.filter(p => p.module === categoryName);
    categoryPerms.forEach(p => {
      const idx = this.formRole.permissions.indexOf(p.key);
      if (state && idx === -1) {
        this.formRole.permissions.push(p.key);
      } else if (!state && idx !== -1) {
        this.formRole.permissions.splice(idx, 1);
      }
    });
  }

  isCategoryAllChecked(categoryName: string): boolean {
    const categoryPerms = this.permissionsList.filter(p => p.module === categoryName);
    if (!categoryPerms.length) return false;
    return categoryPerms.every(p => this.formRole.permissions.includes(p.key));
  }

  saveRole() {
    if (this.guard.isBusy('saveRole')) return;
    if (!this.formRole.name.trim() || !this.formRole.code.trim()) {
      alert('Role Name and unique Code are required.');
      return;
    }

    const payload = {
      name: this.formRole.name,
      description: this.formRole.description,
      status: this.formRole.status,
      permissions: this.formRole.permissions
    };

    if (this.isEditing) {
      this.guard.run('saveRole', this.rbacService.updateRole(this.editingRoleId, payload)).subscribe({
        next: () => {
          this.showEditor = false;
          this.loadData();
          // Update client permission caches if logged in user's roles got modified
          this.authService.loadPermissions().subscribe();
        },
        error: (err) => alert(err.error?.error || 'Failed to update role')
      });
    } else {
      const createPayload = { ...payload, code: this.formRole.code };
      this.guard.run('saveRole', this.rbacService.createRole(createPayload)).subscribe({
        next: () => {
          this.showEditor = false;
          this.loadData();
        },
        error: (err) => alert(err.error?.error || 'Failed to create role')
      });
    }
  }

  deleteRole(role: any) {
    const key = 'delete:' + role._id;
    if (this.guard.isBusy(key)) return;
    if (role.isSystemRole) {
      alert(`System Role '${role.name}' cannot be deleted.`);
      return;
    }
    const activeUsers = this.assignedUsersCounts[role._id] || 0;
    if (activeUsers > 0) {
      alert(`Forbidden: Cannot delete role '${role.name}' because it is assigned to ${activeUsers} active users.`);
      return;
    }

    if (!confirm(`Are you sure you want to delete the role: ${role.name}? This cannot be undone.`)) return;

    this.guard.run(key, this.rbacService.deleteRole(role._id)).subscribe({
      next: (res) => {
        alert(res.message || 'Role deleted successfully');
        this.loadData();
      },
      error: (err) => alert(err.error?.error || 'Deletion failed')
    });
  }

  // Cloning Roles
  openCloneModal(role: any) {
    this.sourceRoleToClone = role;
    this.cloneName = `Copy of ${role.name}`;
    this.cloneCode = `${role.code}_COPY`;
    this.showCloneModal = true;
  }

  closeCloneModal() {
    if (this.guard.isBusy('cloneRole')) return;
    this.showCloneModal = false;
  }

  confirmClone() {
    if (this.guard.isBusy('cloneRole')) return;
    if (!this.cloneName.trim() || !this.cloneCode.trim()) {
      alert('Please fill out all clone parameters.');
      return;
    }

    this.guard.run('cloneRole', this.rbacService.cloneRole(this.sourceRoleToClone._id, this.cloneName, this.cloneCode)).subscribe({
      next: () => {
        this.showCloneModal = false;
        this.loadData();
      },
      error: (err) => alert(err.error?.error || 'Failed to clone role')
    });
  }

  getRoleUsersCount(roleId: string): number {
    return this.assignedUsersCounts[roleId] || 0;
  }
}
