import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from '../auth/auth';

@Injectable({
  providedIn: 'root'
})
export class AiIntelligenceService {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private apiUrl = environment.apiUrl;

  private headers() {
    return { headers: this.auth.getAuthHeaders() };
  }

  // --- Forecasting ---
  getForecasts(granularity: 'WEEKLY' | 'MONTHLY' = 'WEEKLY'): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/forecast`, {
      ...this.headers(),
      params: new HttpParams().set('granularity', granularity)
    });
  }

  getProductForecast(productId: string, granularity: 'WEEKLY' | 'MONTHLY' = 'WEEKLY'): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/forecast/${productId}`, {
      ...this.headers(),
      params: new HttpParams().set('granularity', granularity)
    });
  }

  trainModel(granularity: 'WEEKLY' | 'MONTHLY' = 'WEEKLY'): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/forecast/train`, { granularity }, this.headers());
  }

  generateForecasts(horizonDays = 30, granularity: 'WEEKLY' | 'MONTHLY' = 'WEEKLY'): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/forecast/generate`, { horizonDays, granularity }, this.headers());
  }

  getEvaluations(): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/forecast/evaluation`, this.headers());
  }

  // --- MRP & Policy ---
  getMrp(filters: { category?: string; supplierId?: string; status?: string; risk?: string; search?: string } = {}): Observable<any> {
    let params = new HttpParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (v) params = params.set(k, v);
    });
    return this.http.get<any>(`${this.apiUrl}/mrp`, { ...this.headers(), params });
  }

  calculateMrp(triggerAlerts = true): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/mrp/calculate`, { triggerAlerts }, this.headers());
  }

  getPolicy(): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/mrp/policy`, this.headers());
  }

  updatePolicy(policy: any): Observable<any> {
    return this.http.put<any>(`${this.apiUrl}/mrp/policy`, policy, this.headers());
  }

  // --- Purchase Recommendations ---
  getRecommendations(filters: { status?: string; workflowStatus?: string } = {}): Observable<any[]> {
    let params = new HttpParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (v) params = params.set(k, v);
    });
    return this.http.get<any[]>(`${this.apiUrl}/purchase-recommendations`, { ...this.headers(), params });
  }

  approveRecommendation(id: string, payload: { approvedQuantity?: number; createPurchaseOrder?: boolean; supplierId?: string; reviewNotes?: string }): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/purchase-recommendations/${id}/approve`, payload, this.headers());
  }

  rejectRecommendation(id: string, reviewNotes: string): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/purchase-recommendations/${id}/reject`, { reviewNotes }, this.headers());
  }

  receivePurchaseOrder(purchaseId: string): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/purchases/${purchaseId}/receive`, {}, this.headers());
  }

  cancelPurchaseOrder(purchaseId: string): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/purchases/${purchaseId}/cancel-po`, {}, this.headers());
  }

  // --- Risk, Overstock, Dead Stock & Sustainability ---
  getStockoutRisk(): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/inventory/stockout-risk`, this.headers());
  }

  getOverstock(): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/inventory/overstock`, this.headers());
  }

  getDeadStock(days?: number): Observable<any> {
    let params = new HttpParams();
    if (days) params = params.set('days', String(days));
    return this.http.get<any>(`${this.apiUrl}/inventory/dead-stock`, { ...this.headers(), params });
  }

  getSustainability(): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/inventory/sustainability`, this.headers());
  }

  getNotifications(): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/inventory/notifications`, this.headers());
  }

  markNotificationRead(id: string): Observable<any> {
    return this.http.patch<any>(`${this.apiUrl}/inventory/notifications/${id}/read`, {}, this.headers());
  }

  getSuppliers(): Observable<any[]> {
    return this.http.get<any[]>(`${this.apiUrl}/suppliers`, this.headers());
  }
}
