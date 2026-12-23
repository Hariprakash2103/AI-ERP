import { Injectable, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Title } from '@angular/platform-browser';
import { Observable, tap, catchError, of } from 'rxjs';
import { environment } from '../../environments/environment';

export interface PublicBranding {
  businessName: string;
  logoUrl: string;
  logoSource: 'default' | 'cloudinary';
  defaultLogoUrl?: string;
}

export interface BusinessSettings {
  businessName: string;
  businessSubtitle?: string;
  address: string;
  phone: string;
  email: string;
  gstin: string;
  logoUrl: string;
  logoPublicId: string;
  logoSource: 'default' | 'cloudinary';
  defaultLogoUrl: string;
  effectiveLogoUrl: string;
  updatedAt?: string | null;
}

export interface LogoOption {
  id: string;
  name: string;
  url: string;
  publicId: string;
  source: 'default' | 'cloudinary';
  uploadedAt?: string | null;
}

export interface AvailableLogosResponse {
  logos: LogoOption[];
  cloudinaryConfigured: boolean;
}

export const SOFTWARE_NAME = 'Inventra';
export const DEFAULT_LOGO_URL = 'assets/logo.png';

const DEFAULT_SETTINGS: BusinessSettings = {
  businessName: 'WIGRO GREEN TECH',
  businessSubtitle: '(Your One-Stop, Well Equipped Agro Clinic)',
  address: '310E, AA Builders Complex, Sivakasi Road, Malli, Srivilliputtur - 626141',
  phone: '63830 26582, 94882 35216',
  email: 'wigrogreentech@gmail.com',
  gstin: '33GFTPP1334G1Z9',
  logoUrl: '',
  logoPublicId: '',
  logoSource: 'default',
  defaultLogoUrl: DEFAULT_LOGO_URL,
  effectiveLogoUrl: DEFAULT_LOGO_URL,
};

@Injectable({
  providedIn: 'root',
})
export class BusinessSettingsService {
  private readonly apiUrl = `${environment.apiUrl}/settings`;
  private currentPageTitle = '';
  private logoDataUrlCache = new Map<string, string>();

  readonly softwareName = SOFTWARE_NAME;
  readonly defaultLogoUrl = DEFAULT_LOGO_URL;

  publicBranding = signal<PublicBranding>({
    businessName: DEFAULT_SETTINGS.businessName,
    logoUrl: DEFAULT_LOGO_URL,
    logoSource: 'default',
    defaultLogoUrl: DEFAULT_LOGO_URL,
  });

  settings = signal<BusinessSettings>({ ...DEFAULT_SETTINGS });
  loaded = signal<boolean>(false);

  constructor(private http: HttpClient, private titleService: Title) {}

  private getToken(): string | null {
    return localStorage.getItem('inv_token');
  }

  private getAuthHeaders(): HttpHeaders {
    const token = this.getToken() || '';
    return new HttpHeaders({ Authorization: `Bearer ${token}` });
  }

  getEffectiveLogoUrl(): string {
    const s = this.settings();
    if (s.logoSource === 'cloudinary' && s.logoUrl) return s.logoUrl;
    const p = this.publicBranding();
    if (p.logoSource === 'cloudinary' && p.logoUrl) return p.logoUrl;
    return DEFAULT_LOGO_URL;
  }

  onLogoError(event: Event): void {
    const img = event.target as HTMLImageElement | null;
    if (img && !img.src.endsWith(DEFAULT_LOGO_URL)) {
      img.src = DEFAULT_LOGO_URL;
    }
  }

  loadPublicBranding(): Observable<PublicBranding> {
    return this.http.get<PublicBranding>(`${this.apiUrl}/public`).pipe(
      tap((res) => {
        if (res && res.businessName) {
          this.publicBranding.set({
            businessName: res.businessName,
            logoUrl: res.logoSource === 'cloudinary' && res.logoUrl ? res.logoUrl : DEFAULT_LOGO_URL,
            logoSource: res.logoSource === 'cloudinary' && res.logoUrl ? 'cloudinary' : 'default',
            defaultLogoUrl: DEFAULT_LOGO_URL,
          });
          if (!this.loaded()) {
            this.settings.update((cur) => ({
              ...cur,
              businessName: res.businessName,
              logoUrl: res.logoSource === 'cloudinary' ? res.logoUrl : '',
              logoSource: res.logoSource === 'cloudinary' && res.logoUrl ? 'cloudinary' : 'default',
              effectiveLogoUrl:
                res.logoSource === 'cloudinary' && res.logoUrl ? res.logoUrl : DEFAULT_LOGO_URL,
            }));
          }
          this.applyDocumentTitle();
        }
      }),
      catchError(() => of(this.publicBranding()))
    );
  }

  loadSettings(): Observable<BusinessSettings> {
    const token = this.getToken();
    if (!token) {
      return of(this.settings());
    }
    return this.http
      .get<BusinessSettings>(this.apiUrl, { headers: this.getAuthHeaders() })
      .pipe(
        tap((res) => {
          this.applySettings(res);
          this.loaded.set(true);
        }),
        catchError(() => of(this.settings()))
      );
  }

  getAvailableLogos(): Observable<AvailableLogosResponse> {
    return this.http.get<AvailableLogosResponse>(`${this.apiUrl}/logos`, {
      headers: this.getAuthHeaders(),
    });
  }

  updateSettings(payload: {
    businessName: string;
    businessSubtitle?: string;
    address: string;
    phone: string;
    email: string;
    gstin: string;
    logoUrl?: string;
    logoPublicId?: string;
    logoSource?: 'default' | 'cloudinary';
  }): Observable<BusinessSettings> {
    return this.http
      .put<BusinessSettings>(this.apiUrl, payload, { headers: this.getAuthHeaders() })
      .pipe(tap((res) => this.applySettings(res)));
  }

  uploadLogo(file: File): Observable<{ settings: BusinessSettings; logo: LogoOption }> {
    const formData = new FormData();
    formData.append('logo', file);
    return this.http
      .post<{ settings: BusinessSettings; logo: LogoOption }>(
        `${this.apiUrl}/logo/upload`,
        formData,
        { headers: this.getAuthHeaders() }
      )
      .pipe(
        tap((res) => {
          if (res?.settings) {
            this.applySettings(res.settings);
          }
        })
      );
  }

  private applySettings(res: BusinessSettings): void {
    const effective =
      res.logoSource === 'cloudinary' && res.logoUrl ? res.logoUrl : DEFAULT_LOGO_URL;
    const normalized: BusinessSettings = {
      ...DEFAULT_SETTINGS,
      ...res,
      defaultLogoUrl: DEFAULT_LOGO_URL,
      effectiveLogoUrl: effective,
    };
    this.settings.set(normalized);
    this.publicBranding.set({
      businessName: normalized.businessName,
      logoUrl: effective,
      logoSource: normalized.logoSource,
      defaultLogoUrl: DEFAULT_LOGO_URL,
    });
    this.logoDataUrlCache.clear();
    this.applyDocumentTitle();
  }

  updateDocumentTitle(pageTitle?: string): void {
    if (pageTitle !== undefined) {
      this.currentPageTitle = pageTitle;
    }
    this.applyDocumentTitle();
  }

  private applyDocumentTitle(): void {
    const bizName = (this.settings().businessName || this.publicBranding().businessName || '').trim();
    const parts = [this.currentPageTitle, bizName, SOFTWARE_NAME].filter(Boolean);
    this.titleService.setTitle(parts.length ? parts.join(' | ') : SOFTWARE_NAME);
  }

  /**
   * Loads the active business logo (or default local logo) as a PNG data URI
   * for client-side jsPDF documents. Falls back cleanly to local assets/logo.png.
   */
  async loadLogoAsDataUrl(url?: string): Promise<string | null> {
    const target = url || this.getEffectiveLogoUrl();
    const candidates =
      target && target !== DEFAULT_LOGO_URL ? [target, DEFAULT_LOGO_URL] : [DEFAULT_LOGO_URL];

    for (const candidate of candidates) {
      const cached = this.logoDataUrlCache.get(candidate);
      if (cached) return cached;

      const dataUrl = await this.fetchAsPngDataUrl(candidate);
      if (dataUrl) {
        this.logoDataUrlCache.set(candidate, dataUrl);
        return dataUrl;
      }
    }
    return null;
  }

  private fetchAsPngDataUrl(src: string): Promise<string | null> {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || img.width;
          canvas.height = img.naturalHeight || img.height;
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(null);
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }
}
