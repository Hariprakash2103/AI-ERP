import { Component } from '@angular/core';

@Component({
  selector: 'app-btn-spinner',
  standalone: true,
  template: `<span class="app-btn-spinner" aria-hidden="true"></span>`,
  styles: [`
    :host {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
  `]
})
export class BtnSpinnerComponent {}
