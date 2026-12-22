import { Component, ElementRef, OnInit, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Round } from '../../core/models/round';
import { AuthService } from '../../core/services/auth.service';
import { RoundStatsService } from '../../core/services/round-stats.service';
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

/** Vacío o no numérico = sin filtro. */
function num(v: unknown): number | null {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

@Component({
  selector: 'app-history',
  imports: [FormsModule, RouterLink, RoundCard],
  templateUrl: './history.html',
  styleUrl: './history.scss',
})
export class History implements OnInit {
  readonly auth = inject(AuthService);
  private readonly roundsSvc = inject(RoundsService);
  private readonly statsSvc = inject(RoundStatsService);
  private readonly router = inject(Router);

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

  readonly courses = computed(() => {
    const m = new Map<string, string>();
    for (const r of this.rounds()) m.set(r.course_id, r.courses?.name ?? 'Campo');
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  });

  readonly needsStats = computed(
    () => [this.grossMin(), this.grossMax(), this.hcpMin(), this.hcpMax(), this.scrMin(), this.scrMax()].some((v) => v !== null) || this.sort() !== 'date-desc' && this.sort() !== 'date-asc',
  );

  readonly filtersActive = computed(
    () => !!(this.course() || this.from() || this.to()) || [this.grossMin(), this.grossMax(), this.hcpMin(), this.hcpMax(), this.scrMin(), this.scrMax()].some((v) => v !== null) || this.sort() !== 'date-desc',
  );

  readonly filtered = computed(() => {
    const st = this.stats();
    const course = this.course();
    const from = this.from();
    const to = this.to();
    const within = (v: number, min: number | null, max: number | null) => (min === null || v >= min) && (max === null || v <= max);
    const list = this.rounds().filter((r) => {
      if (course && r.course_id !== course) return false;
      const day = dayOf(r.created_at);
      if (from && day < from) return false;
      if (to && day > to) return false;
      if (this.needsStats()) {
        const s = st[r.id];
        if (!s) return false; // sin resumen aún: no se puede comparar
        if (!within(s.gross, this.grossMin() === null ? null : this.grossMin()! + 1, this.grossMax() === null ? null : this.grossMax()! - 1)) return false;
        if (!within(s.stableford, this.hcpMin(), this.hcpMax())) return false;
        if (!within(s.scratch, this.scrMin(), this.scrMax())) return false;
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
    JSON.stringify([this.course(), this.from(), this.to(), this.grossMin(), this.grossMax(), this.hcpMin(), this.hcpMax(), this.scrMin(), this.scrMax(), this.sort()]),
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

  clear(): void {
    this.course.set('');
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

  open(r: Round): void {
    void this.router.navigate(['/round'], { queryParams: { r: r.id } });
  }

  async remove(r: Round): Promise<void> {
    if (!confirm('¿Borrar esta partida y todos sus golpes?')) return;
    try {
      await this.roundsSvc.deleteRound(r.id);
      this.rounds.update((l) => l.filter((x) => x.id !== r.id));
    } catch (e) {
      console.error('[Golfty] remove', e);
      this.error.set(e instanceof Error ? e.message : 'Error inesperado');
    }
  }
}
