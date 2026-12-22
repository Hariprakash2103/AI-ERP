import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, BehaviorSubject, of } from 'rxjs';
import { tap, catchError } from 'rxjs/operators';
import { environment } from '../../environments/environment';

export interface CurrentUser {
  _id: string;
  id: string;
  username: string;
  name?: string;
  email?: string;
  phone?: string;
  role?: string;
  roleCode?: string;
  roleName?: string;
  roles?: any[];
}

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private apiUrl = environment.apiUrl + '/auth';
  private token: string | null = localStorage.getItem('inv_token');

  private currentUserSubject = new BehaviorSubject<CurrentUser | null>(this.getStoredUser());
  public currentUser$: Observable<CurrentUser | null> = this.currentUserSubject.asObservable();

  private permissionsSubject = new BehaviorSubject<any>(this.getStoredPermissions());
  public permissions$: Observable<any> = this.permissionsSubject.asObservable();

  constructor(private http: HttpClient, private router: Router) {
    if (this.isLoggedIn()) {
      this.loadCurrentUser().subscribe();
      this.loadPermissions().subscribe();
    }
  }

  login(username: string, password: string): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/login`, { username, password })
      .pipe(
        tap(res => {
          if (res && res.token) {
            this.token = res.token;
            localStorage.setItem('inv_token', res.token);

            if (res.user) {
              this.setCurrentUser(res.user);
            }
            if (res.permissions) {
              this.setPermissions(res.permissions);
            } else {
              this.loadPermissions().subscribe();
            }
          }
        }),
        catchError(err => {
          console.error('Login failed', err);
          return of(err);
        })
      );
  }

  loadCurrentUser(): Observable<CurrentUser | null> {
    if (!this.getToken()) {
      this.setCurrentUser(null);
      return of(null);
    }

    return this.http.get<CurrentUser>(`${this.apiUrl}/me`, { headers: this.getAuthHeaders() })
      .pipe(
        tap(user => {
          if (user) {
            this.setCurrentUser(user);
          }
        }),
        catchError(err => {
          console.error('Failed to load current user profile', err);
          return of(null);
        })
      );
  }

  loadPermissions(): Observable<any> {
    if (!this.getToken()) {
      this.setPermissions(null);
      return of(null);
    }

    return this.http.get<any>(`${environment.apiUrl}/users/me/effective-permissions`, { headers: this.getAuthHeaders() })
      .pipe(
        tap(res => {
          this.setPermissions(res);
        }),
        catchError(err => {
          console.error('Failed to load permissions', err);
          return of(null);
        })
      );
  }

  hasPermission(permissionKey: string): boolean {
    if (!permissionKey) return true;

    const current = this.permissionsSubject.value;

    // 1. Super Admin privileges check
    if (current && (current.allAllowed === true || current.isSuperAdmin === true)) {
      return true;
    }

    const user = this.currentUserSubject.value;
    if (user) {
      if (user.roleCode === 'SUPER_ADMIN' || (user.roles && user.roles.some((r: any) => r.code === 'SUPER_ADMIN'))) {
        return true;
      }
    }

    // 2. Fallback check JWT token payload
    const token = this.getToken();
    if (token) {
      try {
        const payload = JSON.parse(atob(token.split('.')[1]));
        if (payload.roleCode === 'SUPER_ADMIN') {
          return true;
        }
      } catch {
        // ignore JWT decode errors
      }
    }

    // 3. Permission matrix evaluation
    if (current) {
      if (Array.isArray(current)) {
        return current.includes(permissionKey);
      }

      const permsMap = current.permissions || current;
      if (permsMap && typeof permsMap === 'object') {
        const val = permsMap[permissionKey];
        if (typeof val === 'boolean') {
          return val;
        }
        if (val && typeof val === 'object') {
          return !!val.allowed;
        }
        if (Array.isArray(permsMap)) {
          return permsMap.includes(permissionKey);
        }
      }
    }

    return false;
  }

  getCurrentUser(): CurrentUser | null {
    return this.currentUserSubject.value;
  }

  private setCurrentUser(user: CurrentUser | null): void {
    this.currentUserSubject.next(user);
    if (user) {
      localStorage.setItem('inv_user', JSON.stringify(user));
    } else {
      localStorage.removeItem('inv_user');
    }
  }

  private getStoredUser(): CurrentUser | null {
    try {
      const stored = localStorage.getItem('inv_user');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  }

  private setPermissions(perms: any): void {
    this.permissionsSubject.next(perms);
    if (perms) {
      localStorage.setItem('inv_permissions', JSON.stringify(perms));
    } else {
      localStorage.removeItem('inv_permissions');
    }
  }

  private getStoredPermissions(): any {
    try {
      const stored = localStorage.getItem('inv_permissions');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  }

  getToken(): string | null {
    return this.token || localStorage.getItem('inv_token');
  }

  isLoggedIn(): boolean {
    return !!this.getToken();
  }

  logout(): void {
    this.token = null;
    localStorage.removeItem('inv_token');
    localStorage.removeItem('token');
    localStorage.removeItem('inv_user');
    localStorage.removeItem('inv_permissions');
    this.setCurrentUser(null);
    this.setPermissions(null);
    this.router.navigate(['/login']);
  }

  getAuthHeaders(): HttpHeaders {
    return new HttpHeaders({
      'Authorization': `Bearer ${this.getToken()}`,
      'Content-Type': 'application/json'
    });
  }
}
