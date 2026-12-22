import { Component, ElementRef, afterNextRender, effect, inject, input, signal, viewChild } from '@angular/core';

/** Velocidad del desplazamiento (px/s) y duración mínima de una vuelta (s). */
const SPEED = 45;
const MIN_SECONDS = 6;

/**
 * Título de una sola línea que se desplaza en bucle («tren») solo si no cabe.
 *
 * USO: `<app-marquee [text]="titulo" />` dentro de cualquier contenedor (p. ej. `<strong>`).
 * Contrato: el texto llega SIEMPRE por el input `text` (no hay proyección con ng-content).
 * El host ocupa el ancho disponible (`width: 100%`) y recorta lo que sobra. Requisito: la cadena de
 * padres flex/grid debe tener `min-width: 0` (y `minmax(0, 1fr)` en grid) y un ancho definido por su
 * layout. NO usar `contain: inline-size`: si algún padre dimensiona «según contenido», el host
 * colapsa a 0 de ancho y el título desaparece.
 *
 * Medición: un span oculto (`.measure`) mide el texto real; se recalcula tras pintar, al cargar las
 * fuentes, al cambiar el texto y con ResizeObserver (host y medidor). Con `prefers-reduced-motion`
 * no se anima: se corta con «…».
 */
@Component({
  selector: 'app-marquee',
  template: `
    <span class="win" [attr.aria-label]="text()">
      <span class="base" #base [class.hide]="run()">{{ text() }}</span>
      @if (run()) {
        <span class="track" aria-hidden="true" [style.--dur]="dur() + 's'">
          <span class="seg">{{ text() }}</span>
          <span class="seg">{{ text() }}</span>
        </span>
      }
    </span>
  `,
  styles: `
    :host { display: block; width: 100%; min-width: 0; max-width: 100%; overflow: hidden; white-space: nowrap; }
    /* Misma caja y mismo line-height en estático y en bucle: sin saltos ni recortes verticales */
    .win { position: relative; display: flex; align-items: center; width: 100%; min-width: 0; max-width: 100%; min-height: 1.25em; overflow: hidden; white-space: nowrap; line-height: inherit; }
    .base { display: block; flex: 1 1 auto; width: 100%; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: inherit; }
    .base.hide { visibility: hidden; }
    .track { position: absolute; left: 0; top: 0; bottom: 0; height: 100%; display: inline-flex; align-items: center; width: max-content; line-height: inherit; animation: marquee var(--dur, 10s) linear infinite; will-change: transform; }
    .seg { display: block; flex: 0 0 auto; white-space: nowrap; line-height: inherit; padding: 0 2.5rem 0 0; }
    @keyframes marquee { from { transform: translateX(0); } to { transform: translateX(-50%); } }
    @media (prefers-reduced-motion: reduce) { .track { animation: none; } }
  `,
})
export class MarqueeText {
  readonly text = input.required<string>();
  readonly run = signal(false);
  readonly dur = signal(10);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly base = viewChild<ElementRef<HTMLElement>>('base');

  constructor() {
    afterNextRender(() => {
      this.schedule();
      void document.fonts?.ready.then(() => this.update());
    });
    effect((onCleanup) => {
      const b = this.base()?.nativeElement;
      this.text();
      if (!b) return;
      this.schedule();
      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(() => this.update());
      ro.observe(this.host);
      onCleanup(() => ro.disconnect());
    });
  }

  private schedule(): void {
    setTimeout(() => this.update(), 0);
    requestAnimationFrame(() => this.update());
  }

  private update(): void {
    const b = this.base()?.nativeElement;
    if (!b) return;
    const textW = b.scrollWidth; // ancho real del texto aunque esté recortado
    const boxW = b.clientWidth;
    if (!textW || !boxW) {
      this.run.set(false); // sin medida fiable: texto normal visible
      return;
    }
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.dur.set(Math.max(MIN_SECONDS, (textW + 40) / SPEED)); // 40 px ≈ 2,5 rem de hueco
    this.run.set(textW > boxW + 1 && !reduce);
  }
}
