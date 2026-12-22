import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from '../auth/auth';

@Injectable({
  providedIn: 'root'
})
export class RbacService {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private baseUrl = environment.apiUrl;

  private getHeaders() {
    return { headers: this.auth.getAuthHeaders() };
  }

  // --- Users API ---
  getUsers(): Observable<any[]> {
    return this.http.get<any[]>(`${this.baseUrl}/users`, this.getHeaders());
  }

  getUser(id: string): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/users/${id}`, this.getHeaders());
  }

  createUser(payload: any): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/users`, payload, this.getHeaders());
  }

  updateUser(id: string, payload: any): Observable<any> {
    return this.http.put<any>(`${this.baseUrl}/users/${id}`, payload, this.getHeaders());
  }

  resetPassword(id: string, password: string): Observable<any> {
    return this.http.put<any>(`${this.baseUrl}/users/${id}/reset-password`, { password }, this.getHeaders());
  }

  forceLogout(id: string): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/users/${id}/force-logout`, {}, this.getHeaders());
  }

  getUserSessions(id: string): Observable<any[]> {
    return this.http.get<any[]>(`${this.baseUrl}/users/${id}/sessions`, this.getHeaders());
  }

  revokeUserSession(userId: string, sid: string): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/users/${userId}/sessions/${sid}/revoke`, {}, this.getHeaders());
  }

  getUserEffectivePermissions(id: string): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/users/${id}/effective-permissions`, this.getHeaders());
  }

  // --- Roles API ---
  getRoles(): Observable<any[]> {
    return this.http.get<any[]>(`${this.baseUrl}/roles`, this.getHeaders());
  }

  getRole(id: string): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/roles/${id}`, this.getHeaders());
  }

  createRole(payload: any): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/roles`, payload, this.getHeaders());
  }

  updateRole(id: string, payload: any): Observable<any> {
    return this.http.put<any>(`${this.baseUrl}/roles/${id}`, payload, this.getHeaders());
  }

  cloneRole(id: string, newName: string, newCode: string): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/roles/${id}/clone`, { newName, newCode }, this.getHeaders());
  }

  deleteRole(id: string): Observable<any> {
    return this.http.delete<any>(`${this.baseUrl}/roles/${id}`, this.getHeaders());
  }

  getRoleUsers(id: string): Observable<any[]> {
    return this.http.get<any[]>(`${this.baseUrl}/roles/${id}/users`, this.getHeaders());
  }

  // --- Permissions API ---
  getPermissions(): Observable<any[]> {
    return this.http.get<any[]>(`${this.baseUrl}/permissions`, this.getHeaders());
  }

  // --- Audits API ---
  getAuditLogs(params: any): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/audits`, { ...this.getHeaders(), params });
  }

  // --- Security API ---
  getSecuritySummary(): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/security/summary`, this.getHeaders());
  }

  getActiveSessions(): Observable<any[]> {
    return this.http.get<any[]>(`${this.baseUrl}/security/sessions`, this.getHeaders());
  }

  revokeSessionBySid(sid: string): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/security/sessions/${sid}/revoke`, {}, this.getHeaders());
  }

  // --- Workflows API ---
  getWorkflows(): Observable<any[]> {
    return this.http.get<any[]>(`${this.baseUrl}/workflows`, this.getHeaders());
  }

  createWorkflowRequest(type: string, details: any, reason: string): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/workflows`, { type, details, reason }, this.getHeaders());
  }

  approveWorkflow(id: string, comment?: string): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/workflows/${id}/approve`, { comment }, this.getHeaders());
  }

  rejectWorkflow(id: string, comment?: string): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/workflows/${id}/reject`, { comment }, this.getHeaders());
  }

  cancelWorkflow(id: string): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/workflows/${id}/cancel`, {}, this.getHeaders());
  }

  getProductsForDropdown(): Observable<any[]> {
    return this.http.get<any[]>(`${this.baseUrl}/wasteditems/products/list`, this.getHeaders());
  }
}
