import { Directive, HostBinding, HostListener, Input, OnChanges, OnDestroy, SimpleChanges } from '@angular/core';

/**
 * Prevents a button's click handler from firing twice in a row —
 * whether from a fast double-click, a slow network + an impatient
 * second tap, or a user re-clicking before the previous request
 * finished.
 *
 * MODE 1 — self-managed cooldown (fine for anything without a
 * component-level "busy" flag: local array edits, opening menus,
 * client-side downloads, navigation, etc.):
 *
 *   <button appNoDoubleClick (click)="addProduct()">Add Product</button>
 *
 * MODE 2 — tied to a real in-flight flag, so the button re-enables
 * exactly when the request completes rather than after a guessed
 * delay. Use this for anything that hits the backend (save, delete,
 * create):
 *
 *   <button appNoDoubleClick [appNoDoubleClickBusy]="isSaving" (click)="save()">
 *     {{ isSaving ? 'Saving...' : 'Save' }}
 *   </button>
 */
@Directive({
  selector: '[appNoDoubleClick]',
  standalone: true
})
export class NoDoubleClickDirective implements OnChanges, OnDestroy {
  /** Cooldown (ms) used only when appNoDoubleClickBusy is not bound. */
  @Input() appNoDoubleClickCooldown = 600;

  /** Bind to a component flag reflecting a real async operation (optional). */
  @Input() appNoDoubleClickBusy: boolean | null = null;

  isDisabled = false;

  // Bind to the attribute, not the property — avoids NG8002 regardless of
  // how the compiler resolves the host element type.
  @HostBinding('attr.disabled')
  get disabledAttr(): string | null {
    return this.isDisabled ? '' : null;
  }

  private cooldownTimer: any = null;
  private usingBusyInput = false;

  ngOnChanges(changes: SimpleChanges) {
    if ('appNoDoubleClickBusy' in changes) {
      this.usingBusyInput = this.appNoDoubleClickBusy !== null && this.appNoDoubleClickBusy !== undefined;
      if (this.usingBusyInput) {
        this.isDisabled = !!this.appNoDoubleClickBusy;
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