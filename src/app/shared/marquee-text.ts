import { Component, ElementRef, effect, input, signal, viewChild } from '@angular/core';

/** Velocidad del desplazamiento (px/s) y hueco entre la cola y la cabeza del texto. */
const SPEED = 45;
const MIN_SECONDS = 6;

/**
 * Título de una sola línea. Si cabe, se ve quieto. Si no cabe, se desplaza a la izquierda en bucle
 * continuo («tren»): dos copias separadas por un hueco fijo y translateX(0 → -50%).
 * Con `prefers-reduced-motion: reduce` no se anima: se corta con puntos suspensivos.
 */
@Component({
  selector: 'app-marquee',
  template: `
    <span class="win" #win [attr.aria-label]="text()">
      <span class="track" [class.run]="run()" [style.--dur]="dur() + 's'">
        <span class="seg" #seg>{{ text() }}</span>
        @if (run()) { <span class="seg" aria-hidden="true">{{ text() }}</span> }
      </span>
    </span>
  `,
  styles: `
    :host { display: block; min-width: 0; max-width: 100%; overflow: hidden; white-space: nowrap; }
    .win { display: block; min-width: 0; max-width: 100%; overflow: hidden; white-space: nowrap; }
    .track { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .seg { display: inline-block; flex: 0 0 auto; }
    .track.run { display: inline-flex; width: max-content; overflow: visible; animation: marquee var(--dur, 10s) linear infinite; will-change: transform; }
    .track.run .seg { padding-right: 2.5rem; }
    @keyframes marquee { from { transform: translateX(0); } to { transform: translateX(-50%); } }
    @media (prefers-reduced-motion: reduce) { .track.run { animation: none; } }
  `,
})
export class MarqueeText {
  readonly text = input.required<string>();
  readonly run = signal(false);
  readonly dur = signal(10);

  private readonly win = viewChild<ElementRef<HTMLElement>>('win');
  private readonly seg = viewChild<ElementRef<HTMLElement>>('seg');

  constructor() {
    effect((onCleanup) => {
      const w = this.win()?.nativeElement;
      this.text(); // recalcular al cambiar el texto
      if (!w || typeof ResizeObserver === 'undefined') return;
      const measure = () => this.measure();
      const ro = new ResizeObserver(measure);
      ro.observe(w);
      const t = setTimeout(measure); // tras pintar el nuevo texto
      onCleanup(() => {
        ro.disconnect();
        clearTimeout(t);
      });
    });
  }

  private measure(): void {
    const w = this.win()?.nativeElement;
    const s = this.seg()?.nativeElement;
    if (!w || !s) return;
    const gap = parseFloat(getComputedStyle(s).paddingRight) || 0;
    const textW = s.offsetWidth - gap;
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const overflow = textW > w.clientWidth + 1;
    this.dur.set(Math.max(MIN_SECONDS, (textW + 40) / SPEED)); // 40 px ≈ 2,5 rem de hueco
    this.run.set(overflow && !reduce);
  }
}
