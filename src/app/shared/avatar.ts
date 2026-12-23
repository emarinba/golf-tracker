import { Component, computed, input } from '@angular/core';

/** Iconos de golf minimalistas (viewBox 24, trazo). `d`: trazados del contorno; `dots`: puntos sueltos. */
export interface GolfIcon {
  key: string;
  label: string;
  d: string[];
  dots?: string[];
}

export const GOLF_ICONS: GolfIcon[] = [
  { key: 'flag', label: 'Bandera', d: ['M7 21V3', 'M7 4l11 3.5L7 11'] },
  { key: 'hole', label: 'Hoyo', d: ['M12 3v11', 'M12 3.5l6 2.5-6 2.5', 'M4 18c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Z'] },
  { key: 'ball', label: 'Bola', d: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z'], dots: ['M9 9.5h.01', 'M13.5 8.5h.01', 'M12 12.5h.01', 'M15.5 12.5h.01', 'M9 15h.01', 'M13 16h.01'] },
  { key: 'driver', label: 'Driver', d: ['M19 3 11 16', 'M11 16c-3-.5-6 .6-6.5 2.5-.3 1.2.8 2 2.5 2 2.7 0 5-1 6-3'] },
  { key: 'iron', label: 'Hierro', d: ['M19 3 10.5 17', 'M10.5 17 4 18.5l.8 2.7 7-1.2Z'] },
  { key: 'tee', label: 'Tee', d: ['M6.5 5c0 2.2 2.5 3.5 5.5 3.5s5.5-1.3 5.5-3.5', 'M12 8.5V20'] },
  { key: 'trophy', label: 'Trofeo', d: ['M8 4h8v5a4 4 0 0 1-8 0V4Z', 'M8 6H5v1a3 3 0 0 0 3 3', 'M16 6h3v1a3 3 0 0 1-3 3', 'M12 13v4', 'M9 20h6', 'M10 17h4'] },
  { key: 'cart', label: 'Carrito', d: ['M3 6h3l2 9h10l2-7H7', 'M4 15h4'], dots: ['M9.5 19h.01', 'M17 19h.01'] },
  { key: 'cap', label: 'Gorra', d: ['M5 15a7 7 0 0 1 14 0', 'M3 15h18', 'M3 15c0 2 3 3.5 8 3.5'] },
  { key: 'tree', label: 'Campo', d: ['M12 3c3 0 5 2.2 5 5 0 1.5-.7 2.7-1.7 3.5.9.5 1.7 1.5 1.7 3 0 2.2-2 3.5-5 3.5s-5-1.3-5-3.5c0-1.5.8-2.5 1.7-3C7.7 10.7 7 9.5 7 8c0-2.8 2-5 5-5Z', 'M12 17v4'] },
  { key: 'swing', label: 'Swing', d: ['M12 8l-1.500 6-3 6', 'M12 8l3.500 3.500 4-3.500', 'M10.500 14l3.500 6', 'M5 4l5 3'], dots: ['M12.500 4.800h.01'] },
  { key: 'compass', label: 'Distancia', d: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', 'M15.500 8.500l-2 5-5 2 2-5Z'] },
];

const PALETTE = ['#14532d', '#166534', '#1e40af', '#475569', '#7c2d12', '#6d28d9', '#0f766e'];

/** Iniciales de un nombre o email (máx. 2 letras). */
export function initialsOf(name: string): string {
  const base = name.includes('@') ? name.split('@')[0] : name;
  const parts = base.split(/[\s._-]+/).filter(Boolean);
  const out = parts.length >= 2 ? parts[0][0] + parts[1][0] : base.slice(0, 2);
  return out.toUpperCase() || '?';
}

/** Avatar redondo: foto de Google, iniciales o icono de golf. */
@Component({
  selector: 'app-avatar',
  template: `
    @switch (kind()) {
      @case ('google') { <img class="img" [src]="url()" alt="" referrerpolicy="no-referrer" /> }
      @case ('icon') {
        @if (icon(); as ic) {
          <svg viewBox="-3 -3 30 30" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            @for (p of ic.d; track $index) { <path [attr.d]="p" /> }
            @for (p of ic.dots ?? []; track $index) { <path [attr.d]="p" stroke-width="2.4" /> }
          </svg>
        }
      }
      @default { <span class="ini" [style.background]="bg()">{{ initials() }}</span> }
    }
  `,
  styles: `
    :host { display: inline-grid; place-items: center; width: var(--size, 2.5rem); height: var(--size, 2.5rem); border-radius: 50%; overflow: hidden; flex: 0 0 auto; background: var(--green-100); color: var(--green-900); }
    .img { width: 100%; height: 100%; object-fit: cover; display: block; }
    /* viewBox con margen propio + 62 %: el dibujo ocupa ~37 % del círculo, con aire alrededor */
    svg { width: 62%; height: 62%; }
    .ini { width: 100%; height: 100%; display: grid; place-items: center; color: #fff; font-weight: 700; font-size: calc(var(--size, 2.5rem) * 0.38); letter-spacing: 0.02em; }
  `,
})
export class Avatar {
  readonly type = input<'google' | 'initials' | 'icon'>('initials');
  readonly iconKey = input<string | null>(null);
  readonly url = input<string | null>(null);
  readonly name = input('');

  readonly icon = computed(() => GOLF_ICONS.find((i) => i.key === this.iconKey()) ?? null);
  /** Solo se usa la foto si existe; si no, cae a iniciales (y a iniciales si el icono no existe). */
  readonly kind = computed(() => (this.type() === 'google' && this.url() ? 'google' : this.type() === 'icon' && this.icon() ? 'icon' : 'initials'));
  readonly initials = computed(() => initialsOf(this.name()));
  readonly bg = computed(() => {
    let h = 0;
    for (const ch of this.name()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return PALETTE[h % PALETTE.length];
  });
}
