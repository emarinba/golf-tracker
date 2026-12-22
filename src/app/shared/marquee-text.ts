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
      <span class="measure" #measure aria-hidden="true">{{ text() }}</span>
      <span class="track" [class.run]="run()" [style.--dur]="dur() + 's'">
        <span class="seg">{{ text() }}</span>
        @if (run()) { <span class="seg" aria-hidden="true">{{ text() }}</span> }
      </span>
    </span>
  `,
  styles: `
    :host { display: block; width: 100%; min-width: 0; max-width: 100%; overflow: hidden; white-space: nowrap; }
    .win { position: relative; display: block; width: 100%; min-width: 0; max-width: 100%; overflow: hidden; white-space: nowrap; }
    .measure { position: absolute; left: 0; top: 0; width: max-content; visibility: hidden; pointer-events: none; white-space: nowrap; }
    .track { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .seg { display: inline-block; flex: 0 0 auto; white-space: nowrap; }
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

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly measurer = viewChild<ElementRef<HTMLElement>>('measure');

  constructor() {
    // Tras el primer pintado y cada vez que cambia el texto o aparece el medidor.
    afterNextRender(() => {
      this.schedule();
      void document.fonts?.ready.then(() => this.update());
    });
    effect((onCleanup) => {
      const m = this.measurer()?.nativeElement;
      this.text();
      if (!m) return;
      this.schedule();
      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(() => this.update());
      ro.observe(this.host);
      ro.observe(m); // si cambia la fuente o el texto, cambia el medidor
      onCleanup(() => ro.disconnect());
    });
  }

  private schedule(): void {
    setTimeout(() => this.update(), 0);
    requestAnimationFrame(() => this.update());
  }

  private update(): void {
    const m = this.measurer()?.nativeElement;
    if (!m) return;
    const textW = m.getBoundingClientRect().width;
    const boxW = this.host.getBoundingClientRect().width;
    if (!boxW || !textW) return; // aún sin layout
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.dur.set(Math.max(MIN_SECONDS, (textW + 40) / SPEED)); // 40 px ≈ 2,5 rem de hueco
    this.run.set(textW > boxW + 0.5 && !reduce);
  }
}
