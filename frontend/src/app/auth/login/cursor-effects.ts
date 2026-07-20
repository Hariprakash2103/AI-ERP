// cursor-effects.ts
// Advanced cursor/touch interaction engine.
// - Desktop: dual-ring cursor (lagging ring + snappy core dot), a glowing
//   canvas particle trail that follows the pointer, magnetic pull on
//   interactive elements, and a radial spark burst on click.
// - Mobile/touch: a comet-style particle trail follows the finger while
//   swiping, and tapping fires the same spark burst.
// Framework-agnostic plain TS/JS class — instantiate it, call destroy()
// when the view goes away. See the Angular hookup at the bottom.

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

export class CursorEffects {
  
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private ring!: HTMLDivElement;
  private core!: HTMLDivElement;

  private particles: Particle[] = [];
  private palette = ['#10b981', '#fbbf24', '#38bdf8', '#0f766e'];

  private mouse = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  private ringPos = { x: this.mouse.x, y: this.mouse.y };
  private corePos = { x: this.mouse.x, y: this.mouse.y };

  private magneticEl: HTMLElement | null = null;
  private magneticTargets: HTMLElement[] = [];
  private isFinePointer = window.matchMedia('(pointer: fine)').matches;
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  private rafId = 0;
  private lastTrailSpawn = 0;

  private boundMouseMove = this.onMouseMove.bind(this);
  private boundMouseDown = this.onMouseDown.bind(this);
  private boundTouchMove = this.onTouchMove.bind(this);
  private boundTouchStart = this.onTouchStart.bind(this);
  private boundResize = this.onResize.bind(this);

  constructor(magneticSelector = '.btn, .side-img, .extra-links a, .input-group input') {
    if (this.reducedMotion) return; // respect the setting; do nothing

    this.buildCanvas();
    if (this.isFinePointer) {
      this.buildCursor();
      document.body.classList.add('has-custom-cursor');
    }
    this.refreshMagneticTargets(magneticSelector);

    window.addEventListener('mousemove', this.boundMouseMove, { passive: true });
    window.addEventListener('mousedown', this.boundMouseDown, { passive: true });
    window.addEventListener('touchmove', this.boundTouchMove, { passive: true });
    window.addEventListener('touchstart', this.boundTouchStart, { passive: true });
    window.addEventListener('resize', this.boundResize);

    this.loop();
  }

  /** Call again if new interactive elements are added to the DOM after init. */
  refreshMagneticTargets(selector: string): void {
    this.magneticTargets = Array.from(document.querySelectorAll<HTMLElement>(selector));
    this.magneticTargets.forEach((el) => {
      el.style.transition = el.style.transition || 'transform .25s cubic-bezier(.2,.8,.2,1)';
    });
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('mousemove', this.boundMouseMove);
    window.removeEventListener('mousedown', this.boundMouseDown);
    window.removeEventListener('touchmove', this.boundTouchMove);
    window.removeEventListener('touchstart', this.boundTouchStart);
    window.removeEventListener('resize', this.boundResize);
    this.canvas?.remove();
    this.ring?.remove();
    this.core?.remove();
    this.magneticTargets.forEach((el) => (el.style.transform = ''));
    document.body.classList.remove('has-custom-cursor');
  }

  // ---------- DOM setup ----------

  private buildCanvas(): void {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'cursor-trail-canvas';
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
    document.body.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
  }

  private buildCursor(): void {
    this.ring = document.createElement('div');
    this.ring.className = 'cursor-ring';
    this.core = document.createElement('div');
    this.core.className = 'cursor-core';
    document.body.appendChild(this.ring);
    document.body.appendChild(this.core);
  }

  // ---------- Input handlers ----------

  private onMouseMove(e: MouseEvent): void {
    this.mouse.x = e.clientX;
    this.mouse.y = e.clientY;

    document.documentElement.style.setProperty('--mx', (e.clientX / window.innerWidth) * 100 + '%');
    document.documentElement.style.setProperty('--my', (e.clientY / window.innerHeight) * 100 + '%');

    // throttle trail spawn so it reads as a smooth stream, not a wall of particles
    const now = performance.now();
    if (now - this.lastTrailSpawn > 24) {
      this.spawnTrail(e.clientX, e.clientY);
      this.lastTrailSpawn = now;
    }

    // magnetic pull: find nearest target within range and nudge it toward the cursor
    this.magneticEl = null;
    let closestDist = 90; // px activation radius
    for (const el of this.magneticTargets) {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const d = Math.hypot(e.clientX - cx, e.clientY - cy);
      if (d < closestDist) {
        closestDist = d;
        this.magneticEl = el;
      }
    }
    this.magneticTargets.forEach((el) => {
      if (el === this.magneticEl) {
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const dx = (e.clientX - cx) * 0.25;
        const dy = (e.clientY - cy) * 0.25;
        el.style.transform = `translate(${dx}px, ${dy}px)`;
      } else if (el.style.transform) {
        el.style.transform = '';
      }
    });
  }

  private onMouseDown(e: MouseEvent): void {
    this.spawnBurst(e.clientX, e.clientY);
    if (this.ring) {
      this.ring.classList.add('is-clicking');
      setTimeout(() => this.ring.classList.remove('is-clicking'), 220);
    }
  }

  private onTouchMove(e: TouchEvent): void {
    const t = e.touches[0];
    if (!t) return;
    const now = performance.now();
    if (now - this.lastTrailSpawn > 30) {
      this.spawnTrail(t.clientX, t.clientY);
      this.lastTrailSpawn = now;
    }
  }

  private onTouchStart(e: TouchEvent): void {
    const t = e.touches[0];
    if (!t) return;
    this.spawnBurst(t.clientX, t.clientY);
  }

  private onResize(): void {
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
  }

  // ---------- Particles ----------

  private spawnTrail(x: number, y: number): void {
    this.particles.push({
      x, y,
      vx: (Math.random() - 0.5) * 0.6,
      vy: (Math.random() - 0.5) * 0.6 - 0.2,
      life: 0,
      maxLife: 46 + Math.random() * 20,
      size: 2 + Math.random() * 2.5,
      color: this.palette[Math.floor(Math.random() * this.palette.length)],
    });
  }

  private spawnBurst(x: number, y: number): void {
    const count = 18;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.3;
      const speed = 2 + Math.random() * 3.5;
      this.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 0,
        maxLife: 34 + Math.random() * 16,
        size: 2.5 + Math.random() * 2.5,
        color: this.palette[Math.floor(Math.random() * this.palette.length)],
      });
    }
  }

  // ---------- Main loop ----------

  private loop = (): void => {
    // smooth-follow cursor: ring lags, core snaps quickly
    this.ringPos.x += (this.mouse.x - this.ringPos.x) * 0.16;
    this.ringPos.y += (this.mouse.y - this.ringPos.y) * 0.16;
    this.corePos.x += (this.mouse.x - this.corePos.x) * 0.45;
    this.corePos.y += (this.mouse.y - this.corePos.y) * 0.45;

    if (this.ring) {
      this.ring.style.transform = `translate(${this.ringPos.x}px, ${this.ringPos.y}px) translate(-50%,-50%) scale(${this.magneticEl ? 1.8 : 1})`;
    }
    if (this.core) {
      this.core.style.transform = `translate(${this.corePos.x}px, ${this.corePos.y}px) translate(-50%,-50%)`;
    }

    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.globalCompositeOperation = 'lighter'; // additive glow where particles overlap

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life++;
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.96;
      p.vy *= 0.96;

      const t = p.life / p.maxLife;
      if (t >= 1) {
        this.particles.splice(i, 1);
        continue;
      }

      const alpha = 1 - t;
      const size = p.size * (1 - t * 0.5);

      this.ctx.beginPath();
      this.ctx.fillStyle = p.color;
      this.ctx.globalAlpha = alpha * 0.85;
      this.ctx.arc(p.x, p.y, size, 0, Math.PI * 2);
      this.ctx.fill();
    }

    this.ctx.globalAlpha = 1;
    this.ctx.globalCompositeOperation = 'source-over';

    this.rafId = requestAnimationFrame(this.loop);
  };
}