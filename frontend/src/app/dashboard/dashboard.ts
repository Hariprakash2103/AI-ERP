import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { RouterModule } from '@angular/router';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './dashboard.html',
  styleUrls: ['./dashboard.css']
})
export class Dashboard implements OnInit {

  totalSales: number = 0;
  totalPurchase: number = 0;
  profit: number = 0;

  loading: boolean = false;
  error: string = '';

  constructor(private http: HttpClient) {}

  ngOnInit(): void {
    this.loadProfit();
  }

  loadProfit(): void {
    this.loading = true;
    this.error = '';

    this.http.get('http://localhost:4000/api/reports/profit').subscribe({
      next: (res: any) => {
        this.totalSales = res.totalSales || 0;
        this.totalPurchase = res.totalPurchase || 0;
        this.profit = res.profit || 0;
        this.loading = false;
      },
      error: (err) => {
        console.error('Profit API error:', err);
        this.error = 'Failed to load profit data. Check backend API.';
        this.loading = false;
      }
    });
  }
}