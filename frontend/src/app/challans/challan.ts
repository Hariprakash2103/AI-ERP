import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from '../auth/auth';

@Injectable({ providedIn: 'root' })
export class ChallanService {
  private api = environment.apiUrl + '/challans';

  constructor(private http: HttpClient, private auth: AuthService) {}

  private getAuthOptions(): { headers?: HttpHeaders } {
    const token = this.auth.getToken();
    return token ? { headers: this.auth.getAuthHeaders() } : {};
  }

  list(page: number, pageSize: number, search: string): Observable<any> {
    const params = new HttpParams()
      .set('page', String(page))
      .set('pageSize', String(pageSize))
      .set('search', search || '');
    return this.http.get<any>(this.api, { ...this.getAuthOptions(), params });
  }

  get(id: string) {
    return this.http.get(`${this.api}/${id}`, this.getAuthOptions());
  }

  create(payload: any) {
    return this.http.post(this.api, payload, this.getAuthOptions());
  }

  update(id: string, payload: any) {
    return this.http.put(`${this.api}/${id}`, payload, this.getAuthOptions());
  }

  delete(id: string) {
    return this.http.delete(`${this.api}/${id}`, this.getAuthOptions());
  }

  downloadPdf(id: string) {
    return this.http.get(`${this.api}/${id}/pdf`, { ...this.getAuthOptions(), responseType: 'blob' });
  }
}
