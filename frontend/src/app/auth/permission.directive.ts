import { Directive, Input, TemplateRef, ViewContainerRef, inject, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { AuthService } from './auth';

@Directive({
  selector: '[appCan]',
  standalone: true
})
export class CanDirective implements OnInit, OnDestroy {
  private authService = inject(AuthService);
  private templateRef = inject(TemplateRef<any>);
  private viewContainer = inject(ViewContainerRef);

  private hasView = false;
  private permissionKey = '';
  private permsSub?: Subscription;

  @Input() set appCan(permissionKey: string) {
    this.permissionKey = permissionKey;
    this.evaluate();
  }

  ngOnInit() {
    // Re-evaluate every time the permissions set changes (e.g. after login,
    // after a permission refresh, or after switching users) — not just once.
    this.permsSub = this.authService.permissions$.subscribe(() => {
      this.evaluate();
    });
  }

  ngOnDestroy() {
    this.permsSub?.unsubscribe();
  }

  private evaluate() {
    if (!this.permissionKey) {
      this.showElement();
      return;
    }

    const isAllowed = this.authService.hasPermission(this.permissionKey);

    if (isAllowed && !this.hasView) {
      this.showElement();
    } else if (!isAllowed && this.hasView) {
      this.hideElement();
    }
  }

  private showElement() {
    if (this.hasView) return;
    this.viewContainer.createEmbeddedView(this.templateRef);
    this.hasView = true;
  }

  private hideElement() {
    this.viewContainer.clear();
    this.hasView = false;
  }
}