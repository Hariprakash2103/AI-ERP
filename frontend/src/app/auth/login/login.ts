import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../auth';
import { Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import { AfterViewInit, OnDestroy } from '@angular/core';
import { CursorEffects } from './cursor-effects';
@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, CommonModule],
  templateUrl: './login.html',
  styleUrls: ['./login.css']
})
export class LoginComponent implements AfterViewInit, OnDestroy {
  username = '';
  password = '';
  error = '';
private cursor!: CursorEffects;
  constructor(private auth: AuthService, private router: Router) {}
ngAfterViewInit(): void {
  console.log('Starting cursor engine');
  this.cursor = new CursorEffects();
}
ngOnDestroy(): void {
  this.cursor?.destroy();
}
  login() {
  this.auth.login(this.username, this.password).subscribe({
    next: (res: any) => {
      if (res.token) {
        // ✅ success case
        this.router.navigate(['/products']);
      } else {
        // ❌ error case (backend sent error JSON instead of 200)
        this.error = res.error?.message || 'Login failed';
      }
    },
    error: () => {
      // this will only trigger if the request totally fails (like server down)
      this.error = 'Server not reachable, please try again later!';
    }
  });
}
currentYear: number = new Date().getFullYear();
}
