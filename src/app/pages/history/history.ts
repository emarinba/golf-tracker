import { Component, ElementRef, HostListener, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Round } from '../../core/models/round';
import { AuthService } from '../../core/services/auth.service';
import { RoundStatsService } from '../../core/services/round-stats.service';
import { ToastService } from '../../core/services/toast.service';
import { RoundsService } from '../../core/services/rounds.service';
import { RoundStats } from '../../core/utils/round-stats';
import { RoundCard } from '../../shared/round-card';

type Sort = 'date-desc' | 'date-asc' | 'gross-asc' | 'gross-desc' | 'hcp-desc' | 'scr-desc';

const PAGE = 10;

/** Local yyyy-mm-dd de un instante ISO. */
function dayOf(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

type Filter = 'date' | 'gross' | 'hcp' | 'scr';

/** Rango común: solo inferior ⇒ ≥; solo superior ⇒ ≤; ambos ⇒ entre ambos (si están al revés, se intercambian). */
function range<T extends string | number>(lo: T | null, hi: T | null): [T | null, T | null] {
  return lo !== null && hi !== null && lo > hi ? [hi, lo] : [lo, hi];
}

/** Minúsculas y sin tildes, para comparar nombres. */
function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function inRange<T extends string | number>(v: T, [lo, hi]: [T | null, T | null]): boolean {
  return (lo === null || v >= lo) && (hi === null || v <= hi);
}

/** yyyy-mm-dd → dd/MM */
function shortDay(d: string): string {
  const [, m, day] = d.split('-');
  return `${day}/${m}`;
}

/** Vacío o no numérico = sin filtro. */
function num(v: unknown): number | null {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

@Component({
  selector: 'app-history',
  imports: [FormsModule, RoundCard],
  templateUrl: './history.html',
  styleUrl: './history.scss',
})
export class History implements OnInit {
  readonly auth = inject(AuthService);
  private readonly roundsSvc = inject(RoundsService);
  private readonly statsSvc = inject(RoundStatsService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  /** Falló el cálculo de resúmenes: se ofrece «Reintentar» manual (nunca en bucle). */
  readonly statsError = signal<string | null>(null);
  readonly statsLoading = signal(false);
  readonly rounds = signal<Round[]>([]);
  readonly stats = signal<Record<string, RoundStats>>({});
  readonly openCard = signal<string | null>(null);

  // ---- Filtros ----
  readonly course = signal('');
  readonly from = signal('');
  readonly to = signal('');
  readonly grossMin = signal<number | null>(null); // «más que»
  readonly grossMax = signal<number | null>(null); // «menos que»
  readonly hcpMin = signal<number | null>(null);
  readonly hcpMax = signal<number | null>(null);
  readonly scrMin = signal<number | null>(null);
  readonly scrMax = signal<number | null>(null);
  readonly sort = signal<Sort>('date-desc');
  /** Panel de rango abierto (uno a la vez). */
  readonly openFilter = signal<Filter | null>(null);
  readonly filterKeys: Filter[] = ['date', 'gross', 'hcp', 'scr'];
  /** Menú de orden abierto (exclusivo con los paneles de rango). */
  readonly sortOpen = signal(false);
  /** Filtro por nombre de partida (coincidencia parcial, sin mayúsculas ni tildes). */
  readonly nameQuery = signal('');
  readonly nameOpen = signal(false);
  readonly namePill = computed(() => {
    const q = this.nameQuery().trim();
    return q ? `Nombre: «${q.length > 14 ? q.slice(0, 13) + '…' : q}»` : 'Nombre';
  });
  readonly sortOptions: { v: Sort; label: string }[] = [
    { v: 'date-desc', label: 'Fecha: recientes primero' },
    { v: 'date-asc', label: 'Fecha: antiguas primero' },
    { v: 'gross-asc', label: 'Golpes: menos primero' },
    { v: 'gross-desc', label: 'Golpes: más primero' },
    { v: 'hcp-desc', label: 'Puntos Hcp' },
    { v: 'scr-desc', label: 'Puntos Scratch' },
  ];

  readonly dateR = computed(() => range<string>(this.from() || null, this.to() || null));
  readonly grossR = computed(() => range<number>(this.grossMin(), this.grossMax()));
  readonly hcpR = computed(() => range<number>(this.hcpMin(), this.hcpMax()));
  readonly scrR = computed(() => range<number>(this.scrMin(), this.scrMax()));

  /** Texto de la pastilla: resumen del rango activo o el nombre del filtro. */
  readonly pillText = computed<Record<Filter, string>>(() => {
    const fmt = (name: string, [lo, hi]: [number | null, number | null]) =>
      lo === null && hi === null ? name : `${name}: ${lo !== null && hi !== null ? (lo === hi ? lo : `${lo}–${hi}`) : lo !== null ? `≥ ${lo}` : `≤ ${hi}`}`;
    const [d0, d1] = this.dateR();
    const date = d0 === null && d1 === null ? 'Fecha' : `Fecha: ${d0 !== null && d1 !== null ? `${shortDay(d0)}–${shortDay(d1)}` : d0 !== null ? `desde ${shortDay(d0)}` : `hasta ${shortDay(d1!)}`}`;
    return { date, gross: fmt('Golpes', this.grossR()), hcp: fmt('Hcp', this.hcpR()), scr: fmt('Scratch', this.scrR()) };
  });
  readonly active = computed<Record<Filter, boolean>>(() => ({
    date: this.dateR().some((v) => v !== null),
    gross: this.grossR().some((v) => v !== null),
    hcp: this.hcpR().some((v) => v !== null),
    scr: this.scrR().some((v) => v !== null),
  }));

  readonly courses = computed(() => {
    const m = new Map<string, string>();
    for (const r of this.rounds()) m.set(r.course_id, r.courses?.name ?? 'Campo');
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  });

  readonly needsStats = computed(
    () => [this.grossMin(), this.grossMax(), this.hcpMin(), this.hcpMax(), this.scrMin(), this.scrMax()].some((v) => v !== null) || this.sort() !== 'date-desc' && this.sort() !== 'date-asc',
  );

  readonly filtersActive = computed(
    () => !!(this.course() || this.nameQuery().trim() || this.from() || this.to()) || [this.grossMin(), this.grossMax(), this.hcpMin(), this.hcpMax(), this.scrMin(), this.scrMax()].some((v) => v !== null) || this.sort() !== 'date-desc',
  );

  readonly filtered = computed(() => {
    const st = this.stats();
    const course = this.course();
    const nameQ = fold(this.nameQuery().trim());
    const dateR = this.dateR();
    const grossR = this.grossR();
    const hcpR = this.hcpR();
    const scrR = this.scrR();
    const list = this.rounds().filter((r) => {
      if (course && r.course_id !== course) return false;
      if (nameQ && !fold(r.name ?? '').includes(nameQ)) return false;
      if (!inRange(dayOf(r.created_at), dateR)) return false;
      if (this.needsStats()) {
        const s = st[r.id];
        if (!s) return false; // sin resumen aún: no se puede comparar
        if (!inRange(s.gross, grossR) || !inRange(s.stableford, hcpR) || !inRange(s.scratch, scrR)) return false;
      }
      return true;
    });
    const by = this.sort();
    const g = (r: Round) => st[r.id]?.gross ?? Number.MAX_SAFE_INTEGER;
    const p = (r: Round, k: 'stableford' | 'scratch') => st[r.id]?.[k] ?? -1;
    return [...list].sort((a, b) => {
      switch (by) {
        case 'date-asc': return a.created_at.localeCompare(b.created_at);
        case 'gross-asc': return g(a) - g(b);
        case 'gross-desc': return (st[b.id]?.gross ?? -1) - (st[a.id]?.gross ?? -1);
        case 'hcp-desc': return p(b, 'stableford') - p(a, 'stableford');
        case 'scr-desc': return p(b, 'scratch') - p(a, 'scratch');
        default: return b.created_at.localeCompare(a.created_at);
      }
    });
  });

  // ---- Paginación por scroll (cliente): se pintan de 10 en 10 ----
  readonly visible = signal(PAGE);
  readonly shown = computed(() => this.filtered().slice(0, this.visible()));
  readonly hasMore = computed(() => this.visible() < this.filtered().length);
  private readonly sentinel = viewChild<ElementRef<HTMLElement>>('sentinel');

  /** Clave de filtros/orden (sin los resúmenes, que llegan por tandas y no deben reiniciar el scroll). */
  private readonly filterKey = computed(() =>
    JSON.stringify([this.course(), this.nameQuery(), this.from(), this.to(), this.grossMin(), this.grossMax(), this.hcpMin(), this.hcpMax(), this.scrMin(), this.scrMax(), this.sort()]),
  );
  private readonly resetPaging = effect(() => {
    this.filterKey(); // al cambiar filtros/orden, vuelve a la primera página
    this.visible.set(PAGE);
  });

  private readonly observe = effect((onCleanup) => {
    const el = this.sentinel()?.nativeElement;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && this.more(), { rootMargin: '300px' });
    io.observe(el);
    onCleanup(() => io.disconnect());
  });

  /** Pinta otra página y, si el final sigue a la vista (pocas fichas), repite hasta llenar. */
  private more(): void {
    if (!this.hasMore()) return;
    this.visible.update((v) => v + PAGE);
    setTimeout(() => {
      const el = this.sentinel()?.nativeElement;
      if (el && this.hasMore() && el.getBoundingClientRect().top < window.innerHeight + 300) this.more();
    }, 50);
  }

  async ngOnInit(): Promise<void> {
    await this.auth.whenReady();
    await this.load();
  }

  async load(): Promise<void> {
    const uid = this.auth.user()?.id;
    this.loading.set(true);
    this.error.set(null);
    try {
      const all = uid ? await this.roundsSvc.listRecent(uid, 1000) : [];
      this.rounds.set(all.filter((r) => r.status !== 'in_progress'));
    } catch (e) {
      console.error('[Golfty] history', e);
      this.error.set(e instanceof Error ? e.message : 'Error inesperado');
    } finally {
      this.loading.set(false);
    }
    if (!this.error()) await this.loadStats();
  }

  /** Una sola pasada por tandas; si falla no se reintenta sola. */
  async loadStats(): Promise<void> {
    if (this.statsLoading()) return;
    this.statsLoading.set(true);
    this.statsError.set(null);
    try {
      const pending = this.rounds().filter((r) => !this.stats()[r.id]);
      await this.statsSvc.load(pending, (part) => this.stats.update((cur) => ({ ...cur, ...part })));
    } catch (e) {
      console.error('[Golfty] history stats', e);
      this.statsError.set(e instanceof Error ? e.message : 'No se pudieron calcular los resúmenes');
    } finally {
      this.statsLoading.set(false);
    }
  }

  toggleName(): void {
    this.openFilter.set(null);
    this.sortOpen.set(false);
    this.nameOpen.update((v) => !v);
  }

  toggleFilter(f: Filter): void {
    this.sortOpen.set(false);
    this.nameOpen.set(false);
    this.openFilter.update((cur) => (cur === f ? null : f));
  }

  toggleSort(): void {
    this.openFilter.set(null);
    this.nameOpen.set(false);
    this.sortOpen.update((v) => !v);
  }

  pickSort(v: Sort): void {
    this.sort.set(v);
    this.sortOpen.set(false);
  }

  /** Borra solo el rango de un filtro. */
  clearOne(f: Filter): void {
    if (f === 'date') { this.from.set(''); this.to.set(''); }
    else if (f === 'gross') { this.grossMin.set(null); this.grossMax.set(null); }
    else if (f === 'hcp') { this.hcpMin.set(null); this.hcpMax.set(null); }
    else { this.scrMin.set(null); this.scrMax.set(null); }
  }

  @HostListener('document:click', ['$event'])
  onDoc(e: Event): void {
    if ((this.openFilter() || this.sortOpen() || this.nameOpen()) && !(e.target as HTMLElement | null)?.closest('.fwrap')) this.closeAll();
  }

  @HostListener('window:keydown.escape')
  onEsc(): void {
    this.closeAll();
  }

  private closeAll(): void {
    this.openFilter.set(null);
    this.sortOpen.set(false);
    this.nameOpen.set(false);
  }

  clear(): void {
    this.closeAll();
    this.course.set('');
    this.nameQuery.set('');
    this.from.set('');
    this.to.set('');
    [this.grossMin, this.grossMax, this.hcpMin, this.hcpMax, this.scrMin, this.scrMax].forEach((s) => s.set(null));
    this.sort.set('date-desc');
  }

  setNum(s: { set(v: number | null): void }, v: unknown): void {
    s.set(num(v));
  }

  toggle(id: string): void {
    this.openCard.update((c) => (c === id ? null : id));
  }

  onEdited(r: Round): void {
    this.rounds.update((l) => l.map((x) => (x.id === r.id ? { ...x, ...r } : x)));
  }

  open(r: Round): void {
    // Importada solo con resumen (sin scores): no hay tarjeta que abrir, se ofrece importar los hoyos.
    if (this.stats()[r.id]?.imported) {
      void this.router.navigate(['/import'], { queryParams: { r: r.id } });
      return;
    }
    void this.router.navigate(['/round'], { queryParams: { r: r.id } });
  }

  async remove(r: Round): Promise<void> {
    if (!confirm('¿Borrar esta partida y todos sus golpes?')) return;
    try {
      await this.roundsSvc.deleteRound(r.id);
      this.rounds.update((l) => l.filter((x) => x.id !== r.id));
      this.toast.show('Partida eliminada');
    } catch (e) {
      console.error('[Golfty] remove', e);
      this.error.set(e instanceof Error ? e.message : 'Error inesperado');
    }
  }
}
