import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule, ActivatedRoute, Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import { ChallanService } from '../challan';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';

@Component({
  selector: 'app-add-challan',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './add-challan.html',
  styleUrls: ['./add-challan.css']
  
})
export class AddChallanComponent implements OnInit {
  isEdit = false;
  id: string | null = null;
  readonly guard: RequestGuard;
  challan: any = {
    challanNo: '',
    date: new Date().toISOString().substring(0, 10),
    items: [{ description: '', quantity: 1 }],
    footer: { authorizedBy: '', receivedBy: '' }
  };

  constructor(
    private svc: ChallanService,
    private route: ActivatedRoute,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {
    this.guard = new RequestGuard(this.cdr);
  }

  get isSaving(): boolean {
    return this.guard.isBusy('save');
  }

  ngOnInit(): void {
    this.id = this.route.snapshot.paramMap.get('id');
    this.isEdit = !!this.id;
    if (this.isEdit && this.id) {
      this.guard.run('load', this.svc.get(this.id)).subscribe({
        next: (res: any) => {
          this.challan = {
            ...res,
            date: res.date ? new Date(res.date).toISOString().substring(0, 10) : this.challan.date,
            items: res.items?.length ? res.items : [{ description: '', quantity: 1 }],
            footer: res.footer || { authorizedBy: '', receivedBy: '' }
          };
        },
        error: (err) => {
          console.error('[AddChallan] Load failed:', err);
          alert(err?.error?.error || err?.error?.message || 'Failed to load challan.');
          this.router.navigate(['/challans']);
        }
      });
    }
  }

  addItem() {
    this.challan.items.push({ description: '', quantity: 1 });
  }

  removeItem(i: number) {
    if (this.challan.items.length === 1) return;
    this.challan.items.splice(i, 1);
  }

  save() {
    if (this.isSaving) return;

    const validItems = (this.challan.items || []).filter(
      (it: any) => String(it?.description || '').trim() && Number(it?.quantity) > 0
    );
    if (validItems.length === 0) {
      alert('Please enter at least one item with a description and quantity greater than 0.');
      return;
    }

    const payload = {
      ...this.challan,
      items: validItems.map((it: any) => ({
        description: String(it.description).trim(),
        quantity: Number(it.quantity)
      })),
      date: new Date(this.challan.date)
    };
    const obs = this.isEdit && this.id ? this.svc.update(this.id, payload) : this.svc.create(payload);
    this.guard.run('save', obs).subscribe({
      next: () => {
        this.router.navigate(['/challans']);
      },
      error: (err) => {
        console.error('[AddChallan] Save failed:', err);
        alert(err?.error?.error || err?.error?.message || 'Failed to save challan.');
      }
    });
  }

  cancel() {
    this.router.navigate(['/challans']);
  }
}
