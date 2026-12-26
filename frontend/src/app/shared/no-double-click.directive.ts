import { Directive, HostBinding, HostListener, Input, OnChanges, OnDestroy, SimpleChanges } from '@angular/core';

/**
 * Prevents duplicate action triggers from rapid clicks or while an async
 * request is in flight.
 *
 * MODE 1 — self-managed cooldown (for non-async UI actions only):
 *   <button appNoDoubleClick (click)="addProduct()">Add Product</button>
 *
 * MODE 2 — tied to an actual in-flight flag via RequestGuard or component state:
 *   <button type="submit" appNoDoubleClick [appNoDoubleClickBusy]="guard.isBusy('save')">
 *     <app-btn-spinner *ngIf="guard.isBusy('save')"></app-btn-spinner>
 *     {{ guard.isBusy('save') ? 'Saving...' : 'Save' }}
 *   </button>
 *
 * Combine with [appNoDoubleClickDisabled] when the button also has validation
 * disabling so busy-state transitions never override validation state.
 */
@Directive({
  selector: '[appNoDoubleClick]',
  standalone: true
})
export class NoDoubleClickDirective implements OnChanges, OnDestroy {
  /** Cooldown (ms) used only when appNoDoubleClickBusy is not bound. */
  @Input() appNoDoubleClickCooldown = 600;

  /** Bind to a real in-flight request boolean flag. */
  @Input() appNoDoubleClickBusy: boolean | null = null;

  /** Optional validation/permission disabled flag separate from busy state. */
  @Input() appNoDoubleClickDisabled = false;

  isDisabled = false;

  // Bind to the attribute, not the property — avoids NG8002 regardless of
  // how the compiler resolves the host element type.
  @HostBinding('attr.disabled')
  get disabledAttr(): string | null {
    return this.isDisabled ? '' : null;
  }

  @HostBinding('attr.aria-busy')
  get ariaBusyAttr(): string | null {
    return this.usingBusyInput && this.appNoDoubleClickBusy ? 'true' : null;
  }

  @HostBinding('class.app-btn-busy')
  get isBusyClass(): boolean {
    return !!(this.usingBusyInput && this.appNoDoubleClickBusy);
  }

  private cooldownTimer: any = null;
  private usingBusyInput = false;

  ngOnChanges(changes: SimpleChanges) {
    if ('appNoDoubleClickBusy' in changes || 'appNoDoubleClickDisabled' in changes) {
      if (this.appNoDoubleClickBusy !== null && this.appNoDoubleClickBusy !== undefined) {
        this.usingBusyInput = true;
      }
      if (this.usingBusyInput) {
        this.isDisabled = !!this.appNoDoubleClickBusy || !!this.appNoDoubleClickDisabled;
      } else if ('appNoDoubleClickDisabled' in changes) {
        this.isDisabled = !!this.appNoDoubleClickDisabled;
      }
    }
  }

  @HostListener('click', ['$event'])
  onClick(event: MouseEvent) {
    // Busy-mode: the component owns disabled state via the bound flag.
    // Just make sure a click that slips in during a pending change-detection
    // cycle doesn't get through.
    if (this.usingBusyInput) {
      if (this.isDisabled) {
        event.stopImmediatePropagation();
        event.preventDefault();
      }
      return;
    }

    // Cooldown-mode: fully self-managed, no component changes needed.
    if (this.isDisabled) {
      event.stopImmediatePropagation();
      event.preventDefault();
      return;
    }

    this.isDisabled = true;
    this.cooldownTimer = setTimeout(() => { this.isDisabled = false; }, this.appNoDoubleClickCooldown);
  }

  ngOnDestroy() {
    if (this.cooldownTimer) clearTimeout(this.cooldownTimer);
  }
}