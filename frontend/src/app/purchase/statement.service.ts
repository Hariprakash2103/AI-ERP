import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { AuthService } from '../auth/auth';
import { environment } from '../../environments/environment';

export interface SupplierSummary {
  _id: string;
  supplierName: string;
  contact: string;
  address: string;
  gstNo: string;
  totalPurchase: number;
  totalPaid: number;
  outstandingBalance: number;
  lastTransactionDate: string | null;
  invoiceCount: number;
  status: 'Paid' | 'Partial' | 'Pending';
}

export interface LedgerRow {
  _id: string;
  date: string;
  invoiceNumber: string;
  purchaseNumber: string;
  productCount: number;
  totalQty: number;
  itemsSummary?: string;
  purchaseAmount: number;
  paidAmount: number;
  discount: number;
  gstAmount: number;
  balanceAmount: number;
  runningBalance: number;
  paymentMethod: string;
  paymentStatus: 'Paid' | 'Partial' | 'Pending';
  notes: string;
}

export interface SupplierLedger {
  rows: LedgerRow[];
  allRows?: LedgerRow[];
  total: number;
  page: number;
  limit: number;
  openingBalance: number;
  totalPurchase: number;
  totalPaid: number;
  closingBalance: number;
  outstandingAmount: number;
}

export interface SupplierListResponse {
  suppliers: SupplierSummary[];
  total: number;
  page: number;
  limit: number;
}

export interface StatementFilters {
  from?: string;
  to?: string;
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}

@Injectable({ providedIn: 'root' })
export class StatementService {
  private base = environment.apiUrl + '/statements';

  constructor(private http: HttpClient, private auth: AuthService) {}

  private headers() {
    return { headers: this.auth.getAuthHeaders() };
  }

  private buildParams(filters: StatementFilters): HttpParams {
    let p = new HttpParams();
    if (filters.from)   p = p.set('from', filters.from);
    if (filters.to)     p = p.set('to', filters.to);
    if (filters.status) p = p.set('status', filters.status);
    if (filters.search) p = p.set('search', filters.search);
    if (filters.page)   p = p.set('page', String(filters.page));
    if (filters.limit)  p = p.set('limit', String(filters.limit));
    return p;
  }

  /** GET paginated supplier list with aggregated totals */
  getSuppliers(filters: StatementFilters = {}): Observable<SupplierListResponse> {
    return this.http.get<SupplierListResponse>(`${this.base}/suppliers`, {
      ...this.headers(),
      params: this.buildParams(filters)
    });
  }

  /** GET ledger for a single supplier */
  getStatement(supplierId: string, filters: StatementFilters = {}): Observable<{ supplier: any; ledger: SupplierLedger }> {
    return this.http.get<{ supplier: any; ledger: SupplierLedger }>(`${this.base}/supplier/${supplierId}`, {
      ...this.headers(),
      params: this.buildParams(filters)
    });
  }

  /** Trigger a file download from a Blob response */
  private triggerDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  downloadPdf(supplierId: string, filters: StatementFilters = {}, supplierName?: string) {
    const filename = supplierName ? `${supplierName.replace(/[^a-zA-Z0-9_-]/g, '_')}_Statement.pdf` : `Supplier_Statement_${supplierId}.pdf`;
    this.http.get(`${this.base}/supplier/${supplierId}/pdf`, {
      headers: this.auth.getAuthHeaders(),
      params: this.buildParams(filters),
      responseType: 'blob'
    }).subscribe(blob => this.triggerDownload(blob, filename));
  }

  downloadCsv(supplierId: string, filters: StatementFilters = {}, supplierName?: string) {
    const filename = supplierName ? `${supplierName.replace(/[^a-zA-Z0-9_-]/g, '_')}_Statement.csv` : `Supplier_Statement_${supplierId}.csv`;
    this.http.get(`${this.base}/supplier/${supplierId}/csv`, {
      headers: this.auth.getAuthHeaders(),
      params: this.buildParams(filters),
      responseType: 'blob'
    }).subscribe(blob => this.triggerDownload(blob, filename));
  }

  downloadAllPdf(filters: StatementFilters = {}) {
    this.http.get(`${this.base}/all/pdf`, {
      headers: this.auth.getAuthHeaders(),
      params: this.buildParams(filters),
      responseType: 'blob'
    }).subscribe(blob => this.triggerDownload(blob, 'All_Suppliers_Statement.pdf'));
  }

  downloadAllCsv(filters: StatementFilters = {}) {
    this.http.get(`${this.base}/all/csv`, {
      headers: this.auth.getAuthHeaders(),
      params: this.buildParams(filters),
      responseType: 'blob'
    }).subscribe(blob => this.triggerDownload(blob, 'All_Suppliers_Statement.csv'));
  }

  downloadAllZip(filters: StatementFilters = {}) {
    this.http.get(`${this.base}/all/zip`, {
      headers: this.auth.getAuthHeaders(),
      params: this.buildParams(filters),
      responseType: 'blob'
    }).subscribe(blob => this.triggerDownload(blob, 'All_Supplier_Statements.zip'));
  }

  /**
   * Optimized Purchase Statement Download (PDF, CSV, Excel)
   */
  exportStatement(params: {
    statementType?: string;
    scope?: 'supplier' | 'all';
    supplierId?: string;
    rangeType?: string;
    from?: string;
    to?: string;
    format: 'pdf' | 'csv' | 'excel' | 'print';
  }): Observable<Blob> {
    let httpParams = new HttpParams();
    Object.keys(params).forEach(key => {
      const val = (params as any)[key];
      if (val !== undefined && val !== null && val !== '') {
        httpParams = httpParams.set(key, String(val));
      }
    });

    return this.http.get(`${this.base}/export`, {
      headers: this.auth.getAuthHeaders(),
      params: httpParams,
      responseType: 'blob'
    });
  }

  /**
   * Fetch supplier-wise statement data JSON for print/view
   */
  getSupplierWiseStatement(supplierId: string, rangeType: string, from?: string, to?: string): Observable<any> {
    let p = new HttpParams().set('supplierId', supplierId).set('rangeType', rangeType);
    if (from) p = p.set('from', from);
    if (to) p = p.set('to', to);
    return this.http.get<any>(`${this.base}/supplier-wise`, {
      ...this.headers(),
      params: p
    });
  }

  /**
   * Fetch all-suppliers statement data JSON for print/view
   */
  getAllSuppliersStatement(rangeType: string, from?: string, to?: string): Observable<any> {
    let p = new HttpParams().set('rangeType', rangeType);
    if (from) p = p.set('from', from);
    if (to) p = p.set('to', to);
    return this.http.get<any>(`${this.base}/all-suppliers`, {
      ...this.headers(),
      params: p
    });
  }
}
