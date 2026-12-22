import { Injectable, inject } from '@angular/core';
import { CanActivate, ActivatedRouteSnapshot, RouterStateSnapshot, Router } from '@angular/router';
import { AuthService } from './auth';

@Injectable({
  providedIn: 'root'
})
export class PermissionGuard implements CanActivate {
  private auth = inject(AuthService);
  private router = inject(Router);

  canActivate(route: ActivatedRouteSnapshot, state: RouterStateSnapshot): boolean {
    // 1. Basic login authentication check
    if (!this.auth.isLoggedIn()) {
      this.router.navigate(['/login']);
      return false;
    }

    // 2. Granular permission check
    const requiredPermission = route.data['requiredPermission'] as string;
    if (!requiredPermission) {
      return true; // No specific permission required, allow access
    }

    if (this.auth.hasPermission(requiredPermission)) {
      return true; // Authorized
    }

    // Unauthorized - redirect to dashboard with warning
    alert(`Access Denied: You do not have the required permission [${requiredPermission}] to view this page.`);
    this.router.navigate(['/dashboard']);
    return false;
  }
}
