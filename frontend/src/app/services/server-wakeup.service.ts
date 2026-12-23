import { Injectable, computed, inject, signal } from '@angular/core';
import { environment } from '../../environments/environment';
import { BusinessSettingsService, PublicBranding } from './business-settings.service';
import { AuthService } from '../auth/auth';

export type ServerBootState = 'checking' | 'waking' | 'slow' | 'ready';

@Injectable({
  providedIn: 'root',
})
export class ServerWakeupService {
  private businessSettings = inject(BusinessSettingsService);
  private auth = inject(AuthService);

  private readonly healthUrl = `${environment.apiUrl}/settings/public`;
  private readonly showDelayMs = 350;
  private readonly attemptTimeoutMs = 10000;
  private readonly retryIntervalMs = 2000;

  readonly state = signal<ServerBootState>('checking');
  readonly visible = signal<boolean>(false);
  readonly fadingOut = signal<boolean>(false);
  readonly elapsedSeconds = signal<number>(0);
  readonly attempt = signal<number>(0);
  readonly statusMessage = signal<string>('Connecting to Inventra Cloud...');

  readonly formattedElapsed = computed(() => {
    const total = this.elapsedSeconds();
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  });

  readonly progressPercent = computed(() => {
    if (this.state() === 'ready') return 100;
    // Smooth asymptotic progression toward 92% over ~45s cold start
    const t = this.elapsedSeconds();
    return Math.min(92, Math.round(14 + 78 * (1 - Math.exp(-t / 18))));
  });

  private started = false;
  private dismissed = false;
  private startedAt = 0;
  private inFlightController: AbortController | null = null;
  private showTimer: ReturnType<typeof setTimeout> | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  startMonitoring(): void {
    if (this.started) return;
    this.started = true;
    this.startedAt = Date.now();
    this.state.set('checking');

    this.showTimer = setTimeout(() => {
      if (this.state() !== 'ready' && !this.dismissed) {
        this.visible.set(true);
      }
    }, this.showDelayMs);

    this.tickTimer = setInterval(() => {
      if (this.state() === 'ready') return;
      const secs = Math.floor((Date.now() - this.startedAt) / 1000);
      this.elapsedSeconds.set(secs);

      if (secs >= 65) {
        this.state.set('slow');
        this.statusMessage.set('Render container is still starting up — retrying automatically...');
      } else if (secs >= 18) {
        this.state.set('waking');
        this.statusMessage.set('Initializing Express API & MongoDB Atlas connection...');
      } else if (secs >= 3) {
        this.state.set('waking');
        this.statusMessage.set('Waking up Render server from idle sleep...');
      }
    }, 1000);

    void this.pingOnce();
  }

  retryNow(): void {
    if (this.state() === 'ready') return;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.inFlightController?.abort();
    this.statusMessage.set('Sending fresh wake-up ping...');
    void this.pingOnce();
  }

  dismiss(): void {
    this.dismissed = true;
    this.fadingOut.set(true);
    setTimeout(() => this.visible.set(false), 280);
  }

  private async pingOnce(): Promise<void> {
    if (this.state() === 'ready') return;

    this.attempt.update((n) => n + 1);
    const controller = new AbortController();
    this.inFlightController = controller;
    const timeout = setTimeout(() => controller.abort(), this.attemptTimeoutMs);

    try {
      const res = await fetch(this.healthUrl, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (res.ok) {
        const data = (await res.json().catch(() => null)) as PublicBranding | null;
        this.handleReady(data);
        return;
      }
    } catch {
      clearTimeout(timeout);
    } finally {
      if (this.inFlightController === controller) {
        this.inFlightController = null;
      }
    }

    if (this.state() !== 'ready') {
      this.retryTimer = setTimeout(() => void this.pingOnce(), this.retryIntervalMs);
    }
  }

  private handleReady(branding: PublicBranding | null): void {
    const wasVisible = this.visible();
    const tookColdStart = this.attempt() > 1 || this.elapsedSeconds() >= 2;
    this.clearTimers();
    this.state.set('ready');
    this.statusMessage.set('Server connected — launching workspace');

    if (branding) {
      this.businessSettings.hydratePublicBranding(branding);
    }

    // If the user already has a token and initial boot calls raced the cold start, hydrate now
    if (tookColdStart && localStorage.getItem('inv_token')) {
      this.auth.loadCurrentUser().subscribe();
      this.auth.loadPermissions().subscribe();
      this.businessSettings.loadSettings().subscribe();
    }

    if (!wasVisible) {
      this.visible.set(false);
      return;
    }

    setTimeout(() => {
      this.fadingOut.set(true);
      setTimeout(() => this.visible.set(false), 320);
    }, 450);
  }

  private clearTimers(): void {
    if (this.showTimer) {
      clearTimeout(this.showTimer);
      this.showTimer = null;
    }
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }
}
