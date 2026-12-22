import { Component, OnInit, AfterViewInit, OnDestroy, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../auth';
import { Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import { CursorEffects } from './cursor-effects';
import { BusinessSettingsService } from '../../services/business-settings.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, CommonModule],
  templateUrl: './login.html',
  styleUrls: ['./login.css']
})
export class LoginComponent implements OnInit, AfterViewInit, OnDestroy {
  username = '';
  password = '';
  error = '';
  private cursor!: CursorEffects;
  businessSettings = inject(BusinessSettingsService);

  constructor(private auth: AuthService, private router: Router) {}

  ngOnInit(): void {
    this.businessSettings.loadPublicBranding().subscribe();
  }

  ngAfterViewInit(): void {
    this.cursor = new CursorEffects();
  }

  ngOnDestroy(): void {
    this.cursor?.destroy();
  }

  login() {
    this.auth.login(this.username, this.password).subscribe({
      next: (res: any) => {
        if (res.token) {
          // ✅ Navigate to dashboard which is accessible to all authenticated roles
          this.router.navigate(['/dashboard']);
        } else {
          this.error = res.error?.message || 'Login failed';
        }
      },
      error: () => {
        this.error = 'Server not reachable, please try again later!';
      }
    });
  }

  currentYear: number = new Date().getFullYear();
}
