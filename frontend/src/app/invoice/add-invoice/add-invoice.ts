import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { InvoiceService } from '../invoice';
import { ProductService } from '../../inventory/product';
import { Router, RouterModule } from '@angular/router';
import { ZXingScannerModule } from '@zxing/ngx-scanner';
import { BarcodeFormat } from '@zxing/library';
import { NoDoubleClickDirective } from '../../shared/no-double-click.directive';
import { BtnSpinnerComponent } from '../../shared/btn-spinner.component';
import { RequestGuard } from '../../shared/request-guard';

@Component({
  selector: 'app-add-invoice',
  standalone: true,
  imports: [FormsModule, CommonModule, ZXingScannerModule, RouterModule, NoDoubleClickDirective, BtnSpinnerComponent],
  templateUrl: './add-invoice.html',
  styleUrls: ['./add-invoice.css']
})
export class AddInvoiceComponent implements OnInit {
  invoice: any = { products: [], status: 'pending', email: 'hariprakash212006@gmail.com' };
  allProducts: any[] = [];
  statuses = ['pending', 'paid', 'cancelled'];
  selectedDevice: MediaDeviceInfo | undefined;
  scannerEnabled = false; // initially off
  scannerStartedOnce = false; // to only unlock audio once

scannerMode: 'hardware' | 'camera' = 'hardware'; // default to hardware

toggleScanner() {
  if (this.scannerMode !== 'camera') return; // only allow if camera mode
  this.scannerEnabled = !this.scannerEnabled;

  if (this.scannerEnabled && !this.scannerStartedOnce) {
    this.unlockAudio();
    this.scannerStartedOnce = true;
  }
}


  // Supported barcode formats
  formats: BarcodeFormat[] = [BarcodeFormat.EAN_13, BarcodeFormat.CODE_128];
  nonSubmitSearchFocused = false;
  submitBtnClicked = false;
  readonly guard: RequestGuard;

  constructor(
    private service: InvoiceService,
    private productService: ProductService,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {
    this.guard = new RequestGuard(this.cdr);
  }

  ngOnInit() {
     this.beep.load();
      this.unlockAudio();
    this.productService.getProducts().subscribe({
      next: (res: any) => {
        this.allProducts = res || [];
        console.log('Fetched Products:', this.allProducts);
      },
      error: (err) => console.error('Failed to fetch products', err)
    });
  }

  onCamerasFound(devices: MediaDeviceInfo[]) {
  // Try to pick back camera if available
  const backCam = devices.find(d => d.label.toLowerCase().includes('back'))
                  || devices[devices.length - 1]; // fallback to last
  this.selectedDevice = backCam || devices[0];
  console.log('Selected Camera:', this.selectedDevice?.label);
}

  
  beep = new Audio('assets/beep.mp3');
  notFoundBeep = new Audio('assets/error.mp3');
  unlockAudio() {
  this.beep.play().then(() => {
    this.beep.pause();
    this.beep.currentTime = 0;
    console.log('Audio unlocked ✅');
  }).catch(err => console.log('Unlock failed', err));
}
 barcodeValue: string = ''; // works for hardware scanner + manual entry

// When hardware scanner/manual input fires Enter key
handleBarcode(code: string) {
  if (!code?.trim()) return;
  console.log("Hardware/Manual Barcode:", code);
  this.processBarcode(code);
  this.barcodeValue = ''; // clear input

  // Auto-focus for next scan
  setTimeout(() => {
    const inputEl = document.querySelector<HTMLInputElement>('input[placeholder*="Scan barcode"]');
    inputEl?.focus();
  }, 50);
}

// When camera scanner (ZXing) detects barcode
onBarcodeScanned(code: string) {
  console.log("Camera Barcode:", code);

  // play beep
  this.beep.currentTime = 0;
  this.beep.play().catch(err => console.warn('Play blocked', err));

  this.processBarcode(code);
}

// Common method to handle barcode logic (used by both scanner types)
processBarcode(code: string) {
  this.productService.getProductByCode(code).subscribe({
    next: (prod: any) => {
      const existing = this.invoice.products.find((p: any) => p.productId === prod._id);
      if (existing) {
        existing.qty += 1;
      } else {
        this.invoice.products.push({
          productId: prod._id,
          itemName: prod.itemName,
          hsn: prod.hsn,
          stockQty: prod.qty,
          qty: 1,
          rate: prod.rate,
          place: prod.place || 'N/A' 
        });
      }
    },
    error: () => {
      const unknown = this.invoice.products.find((p: any) => p.itemName === 'Unknown Product');
      if (unknown) {
        unknown.qty += 1;
      } else {
        this.invoice.products.push({ itemName: `Unknown Product`, qty: 1, rate: 0 });
      }

      this.notFoundBeep.currentTime = 0;
      this.notFoundBeep.play().catch(err => console.warn('Play blocked', err));
    }
  });
}


  addProduct() {
    this.invoice.products.push({ itemName: '', qty: 1, rate: 0, place: '',hsn: 0, filteredProducts: [] });
  }

  removeProduct(index: number) {
    this.invoice.products.splice(index, 1);
  }

  onFormSubmit() {
    const fromBtn = this.submitBtnClicked;
    this.submitBtnClicked = false;
    const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    const activeName = active?.getAttribute('name') || '';
    if (
      !fromBtn &&
      (this.nonSubmitSearchFocused ||
        activeName === 'barcodeValue' ||
        activeName.startsWith('itemName-'))
    ) {
      return;
    }
    this.save();
  }

  save() {
    if (this.guard.isBusy('save')) return;

    if (!String(this.invoice.name || '').trim()) {
      alert('Customer Name is required.');
      return;
    }
    if (!String(this.invoice.email || '').trim()) {
      alert('Customer Email is required.');
      return;
    }

    const invoiceToSave = { ...this.invoice };
    invoiceToSave.products = invoiceToSave.products.map((p: any) => {
      const base = p.qty * p.rate;
      const gst = base * 0.18;
      return {
        productId: p.productId || null,
        itemName: p.itemName,
        hsn: p.hsn || '',
        qty: p.qty,
        rate: p.rate,
        gst,
        totalValue: base + gst
      };
    });

    this.guard.run('save', this.service.addInvoice(invoiceToSave)).subscribe({
      next: () => this.router.navigate(['/invoices']),
      error: (err) => {
        console.error('[AddInvoice] Save failed:', err);
        alert(err?.error?.error || err?.error?.message || 'Failed to save invoice.');
      }
    });
  }


  // Filter products for dropdown as user types
  onProductInput(p: any) {
    const term = p.itemName.toLowerCase().trim();
    if (term.length === 0) {
      p.filteredProducts = [];
      return;
    }
    p.filteredProducts = this.allProducts.filter(prod =>
      prod.itemName.toLowerCase().includes(term)
    );
  }

  // When user selects from dropdown
  // When user selects from dropdown
selectProduct(p: any, prod: any) {
  if (!prod || !prod._id || !prod.itemName) {
    console.warn("Invalid product selected");
    return;
  }

  p.itemName = prod.itemName;
  p.productId = prod._id;
  p.hsn=prod.hsn ?? 0;
  p.stockQty = prod.qty ?? 0;
  p.rate = prod.rate ?? 0;
  p.filteredProducts = [];
  p.place = prod.place || 'N/A';


  // qty vs stock validation
  if (p.qty && p.qty > p.stockQty) {
    alert("Selected quantity exceeds stock!");
    p.qty = p.stockQty; // reset to max available
  }
}

validateQty(p: any) {
  if (p.qty > p.stockQty) {
    alert("Selected quantity exceeds stock!");
    p.qty = '';
  } else if (p.qty < 1) {
    p.qty = 1; // minimum qty = 1
  }
}

}   
