import { ChangeDetectorRef } from '@angular/core';
import { EMPTY, Observable } from 'rxjs';
import { finalize } from 'rxjs/operators';

/**
 * Tracks in-flight async operations by action key (e.g. 'save', 'delete:123')
 * so duplicate submissions are blocked synchronously and loading state is
 * always cleared in finalize() on completion, error, or cancellation.
 */
export class RequestGuard {
  private activeKeys = new Set<string>();

  constructor(private cdr?: ChangeDetectorRef) {}

  isBusy(key = 'default'): boolean {
    return this.activeKeys.has(key);
  }

  hasAnyBusy(prefix?: string): boolean {
    if (!prefix) return this.activeKeys.size > 0;
    for (const k of this.activeKeys) {
      if (k.startsWith(prefix)) return true;
    }
    return false;
  }

  run<T>(key: string, source$: Observable<T>): Observable<T> {
    if (this.activeKeys.has(key)) {
      return EMPTY;
    }
    this.activeKeys.add(key);
    this.refreshView();
    return source$.pipe(
      finalize(() => {
        this.activeKeys.delete(key);
        this.refreshView();
      })
    );
  }

  private refreshView(): void {
    if (!this.cdr) return;
    this.cdr.markForCheck();
    try {
      this.cdr.detectChanges();
    } catch {
      // Ignore if component view was already destroyed
    }
  }
}
