import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { finalize } from 'rxjs';
import {
  BusinessSettingsService,
  LogoOption,
  DEFAULT_LOGO_URL,
} from '../../services/business-settings.service';
import { AuthService } from '../../auth/auth';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';

@Component({
  selector: 'app-business-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './business-settings.html',
  styleUrls: ['./business-settings.css'],
})
export class BusinessSettingsComponent implements OnInit {
  private settingsService = inject(BusinessSettingsService);
  private auth = inject(AuthService);
  private cdr = inject(ChangeDetectorRef);

  readonly defaultLogoUrl = DEFAULT_LOGO_URL;

  loading = true;
  saving = false;
  uploading = false;
  cloudinaryConfigured = false;

  successMsg = '';
  errorMsg = '';
  uploadSuccessMsg = '';
  uploadErrorMsg = '';

  form = {
    businessName: '',
    address: '',
    phone: '',
    email: '',
    gstin: '',
  };

  logos: LogoOption[] = [];
  selectedLogo: LogoOption = {
    id: 'default-local',
    name: 'Default Project Logo',
    url: DEFAULT_LOGO_URL,
    publicId: '',
    source: 'default',
  };

  selectedFile: File | null = null;
  selectedFilePreview: string | null = null;

  get canUpdate(): boolean {
    return this.auth.hasPermission('settings.update');
  }

  get activeLogoUrl(): string {
    return this.settingsService.getEffectiveLogoUrl();
  }

  ngOnInit(): void {
    this.loadAll();
  }

  loadAll(): void {
    this.loading = true;
    this.errorMsg = '';

    this.settingsService.loadSettings().subscribe({
      next: (s) => {
        this.form = {
          businessName: s.businessName || '',
          address: s.address || '',
          phone: s.phone || '',
          email: s.email || '',
          gstin: s.gstin || '',
        };
        this.selectedLogo = {
          id: s.logoPublicId || 'default-local',
          name: s.logoSource === 'cloudinary' ? 'Active Cloudinary Logo' : 'Default Project Logo',
          url: s.effectiveLogoUrl || DEFAULT_LOGO_URL,
          publicId: s.logoPublicId || '',
          source: s.logoSource || 'default',
        };
        this.loadLogos();
      },
      error: () => {
        this.errorMsg = 'Failed to load business settings.';
        this.loading = false;
      },
    });
  }

  private loadLogos(): void {
    this.settingsService.getAvailableLogos().subscribe({
      next: (res) => {
        this.logos = res.logos || [];
        this.cloudinaryConfigured = Boolean(res.cloudinaryConfigured);
        const match = this.logos.find((l) =>
          this.selectedLogo.source === 'cloudinary'
            ? (this.selectedLogo.publicId && l.publicId === this.selectedLogo.publicId) ||
              l.url === this.selectedLogo.url
            : l.source === 'default'
        );
        if (match) {
          this.selectedLogo = match;
        }
        this.loading = false;
      },
      error: (err) => {
        this.logos = [
          {
            id: 'default-local',
            name: 'Default Project Logo',
            url: DEFAULT_LOGO_URL,
            publicId: '',
            source: 'default',
          },
        ];
        if (!this.errorMsg) {
          this.errorMsg = err?.error?.error || err?.error?.message || 'Failed to load logo configuration.';
        }
        this.loading = false;
      },
    });
  }

  selectLogo(logo: LogoOption): void {
    if (!this.canUpdate) return;
    this.selectedLogo = logo;
    this.successMsg = '';
    this.errorMsg = '';
  }

  isLogoSelected(logo: LogoOption): boolean {
    if (this.selectedLogo.source === 'default' && logo.source === 'default') return true;
    if (this.selectedLogo.publicId && logo.publicId) {
      return this.selectedLogo.publicId === logo.publicId;
    }
    return this.selectedLogo.url === logo.url;
  }

  onLogoImgError(event: Event): void {
    this.settingsService.onLogoError(event);
  }

  saveSettings(): void {
    if (!this.canUpdate || this.saving) return;

    this.successMsg = '';
    this.errorMsg = '';

    const name = this.form.businessName.trim();
    const address = this.form.address.trim();
    const phone = this.form.phone.trim();
    const email = this.form.email.trim();
    const gstin = this.form.gstin.trim().toUpperCase();

    if (name.length < 2) {
      this.errorMsg = 'Business name must be at least 2 characters.';
      return;
    }
    if (address.length < 5) {
      this.errorMsg = 'Business address must be at least 5 characters.';
      return;
    }
    if (phone.length < 6) {
      this.errorMsg = 'Please enter a valid phone number.';
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.errorMsg = 'Please enter a valid email address.';
      return;
    }
    if (gstin && !/^[0-9A-Za-z]{15}$/.test(gstin)) {
      this.errorMsg = 'GSTIN must be exactly 15 alphanumeric characters.';
      return;
    }

    this.saving = true;
    this.settingsService
      .updateSettings({
        businessName: name,
        address,
        phone,
        email,
        gstin,
        logoSource: this.selectedLogo.source,
        logoUrl: this.selectedLogo.source === 'cloudinary' ? this.selectedLogo.url : '',
        logoPublicId: this.selectedLogo.source === 'cloudinary' ? this.selectedLogo.publicId : '',
      })
      .pipe(
        finalize(() => {
          this.saving = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (updated) => {
          this.form = {
            businessName: updated.businessName,
            address: updated.address,
            phone: updated.phone,
            email: updated.email,
            gstin: updated.gstin,
          };
          this.successMsg = 'Business settings saved and applied across the application.';
        },
        error: (err) => {
          this.errorMsg = err?.error?.error || 'Failed to save business settings.';
        },
      });
  }

  onFileSelected(event: Event): void {
    this.uploadErrorMsg = '';
    this.uploadSuccessMsg = '';
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
      this.selectedFile = null;
      this.selectedFilePreview = null;
      return;
    }

    const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (!allowed.includes(file.type)) {
      this.uploadErrorMsg = 'Only PNG, JPG, JPEG, and WEBP images are allowed.';
      this.selectedFile = null;
      this.selectedFilePreview = null;
      input.value = '';
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      this.uploadErrorMsg = 'Image file must be 2 MB or smaller.';
      this.selectedFile = null;
      this.selectedFilePreview = null;
      input.value = '';
      return;
    }

    this.selectedFile = file;
    const reader = new FileReader();
    reader.onload = () => {
      this.selectedFilePreview = reader.result as string;
    };
    reader.readAsDataURL(file);
  }

  uploadNewLogo(): void {
    if (!this.canUpdate || !this.selectedFile || this.uploading) return;

    this.uploading = true;
    this.uploadErrorMsg = '';
    this.uploadSuccessMsg = '';

    this.settingsService
      .uploadLogo(this.selectedFile)
      .pipe(
        finalize(() => {
          this.uploading = false;
          this.cdr.markForCheck();
        })
      )
      .subscribe({
        next: (res) => {
          this.selectedLogo = res.logo;
          if (!this.logos.some((l) => l.publicId === res.logo.publicId || l.url === res.logo.url)) {
            this.logos = [this.logos[0], res.logo, ...this.logos.slice(1)];
          }
          this.selectedFile = null;
          this.selectedFilePreview = null;
          this.uploadSuccessMsg = 'Logo uploaded to Cloudinary and set as active logo.';
        },
        error: (err) => {
          this.uploadErrorMsg =
            err?.error?.error || 'Logo upload failed. Your current active logo was retained.';
        },
      });
  }
}
