import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Round } from '../../core/models/round';
import { AuthService } from '../../core/services/auth.service';
import { RoundStatsService } from '../../core/services/round-stats.service';
import { RoundsService } from '../../core/services/rounds.service';
import { RoundStats, roundTitle } from '../../core/utils/round-stats';
import { MarqueeText } from '../../shared/marquee-text';

type Kind = 'all' | 18 | 9;

interface Pt {
  id: string;
  at: number;
  date: string;
  course: string;
  title: string;
  holes: 9 | 18;
  pts: number;
  gross: number;
  x: number;
  y: number;
}

// Geometría del SVG (viewBox fijo, escala con el ancho).
const W = 320;
const H = 180;
const PAD = { l: 30, r: 14, t: 14, b: 26 };

const fmtDate = (iso: string) => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));

@Component({
  selector: 'app-evolution',
  imports: [RouterLink, MarqueeText],
  templateUrl: './evolution.html',
  styleUrl: './evolution.scss',
})
export class Evolution implements OnInit {
  readonly auth = inject(AuthService);
  private readonly roundsSvc = inject(RoundsService);
  private readonly statsSvc = inject(RoundStatsService);

  readonly loading = signal(true);
  readonly statsLoading = signal(false);
  readonly error = signal<string | null>(null);
  private readonly rounds = signal<Round[]>([]);
  private readonly stats = signal<Record<string, RoundStats>>({});

  readonly kind = signal<Kind>('all');
  readonly kinds: { v: Kind; label: string }[] = [
    { v: 'all', label: 'Todas' },
    { v: 18, label: '18 hoyos' },
    { v: 9, label: '9 hoyos' },
  ];
  readonly selectedId = signal<string | null>(null);
  readonly skeletonRows = [1, 2, 3];

  readonly busy = computed(() => this.loading() || this.statsLoading());

  /** Partidas terminadas con resumen calculado, en orden cronológico. */
  readonly all = computed<Pt[]>(() => {
    const st = this.stats();
    return this.rounds()
      .filter((r) => r.status === 'completed' && st[r.id] && st[r.id].done > 0 && (!st[r.id].imported || st[r.id].imported!.points !== null))
      .map((r) => ({
        id: r.id,
        at: new Date(r.created_at).getTime(),
        date: fmtDate(r.created_at),
        course: r.courses?.name ?? 'Campo',
        title: roundTitle(r),
        holes: r.holes_played,
        pts: st[r.id].stableford,
        gross: st[r.id].gross,
        x: 0,
        y: 0,
      }))
      .sort((a, b) => a.at - b.at);
  });

  readonly completedCount = computed(() => this.rounds().filter((r) => r.status === 'completed').length);
  readonly n18 = computed(() => this.all().filter((p) => p.holes === 18).length);
  readonly n9 = computed(() => this.all().filter((p) => p.holes === 9).length);

  private readonly filtered = computed(() => this.all().filter((p) => this.kind() === 'all' || p.holes === this.kind()));

  /** Mejor / media: por modalidad cuando se mira «Todas», para que 9 y 18 hoyos no se mezclen. */
  private perKind(fn: (l: Pt[]) => number): { label: string; value: number }[] {
    const f = this.filtered();
    if (this.kind() !== 'all') return f.length ? [{ label: '', value: fn(f) }] : [];
    return ([18, 9] as const).flatMap((h) => {
      const l = f.filter((p) => p.holes === h);
      return l.length ? [{ label: `${h} hoyos`, value: fn(l) }] : [];
    });
  }
  readonly best = computed(() => this.perKind((l) => Math.max(...l.map((p) => p.pts))));
  readonly avg = computed(() => this.perKind((l) => Math.round((l.reduce((a, p) => a + p.pts, 0) / l.length) * 10) / 10));

  /** Rango del eje Y (con margen); null si no hay gráfica. */
  private readonly range = computed<[number, number] | null>(() => {
    const f = this.filtered();
    if (f.length < 2) return null;
    const vals = f.map((p) => p.pts);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    if (hi - lo < 4) {
      const mid = (hi + lo) / 2;
      lo = mid - 2;
      hi = mid + 2;
    }
    return [Math.floor(lo - 1), Math.ceil(hi + 1)];
  });

  /** Puntos del gráfico ya posicionados. */
  readonly points = computed<Pt[]>(() => {
    const f = this.filtered();
    const rg = this.range();
    if (f.length < 2 || !rg) return [];
    const [lo, hi] = rg;
    return f.map((p, i) => ({
      ...p,
      x: PAD.l + (i / (f.length - 1)) * (W - PAD.l - PAD.r),
      y: PAD.t + (1 - (p.pts - lo) / (hi - lo)) * (H - PAD.t - PAD.b),
    }));
  });

  readonly ticks = computed(() => {
    const rg = this.range();
    if (!rg) return [];
    const [lo, hi] = rg;
    return [lo, Math.round((lo + hi) / 2), hi].map((v) => ({ v, y: PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b) }));
  });

  /** Línea suavizada (curvas cuadráticas por puntos medios). */
  readonly path = computed(() => {
    const p = this.points();
    if (p.length < 2) return '';
    let d = `M${p[0].x.toFixed(1)} ${p[0].y.toFixed(1)}`;
    for (let i = 1; i < p.length - 1; i++) {
      const mx = (p[i].x + p[i + 1].x) / 2;
      const my = (p[i].y + p[i + 1].y) / 2;
      d += ` Q${p[i].x.toFixed(1)} ${p[i].y.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
    }
    const l = p[p.length - 1];
    return `${d} L${l.x.toFixed(1)} ${l.y.toFixed(1)}`;
  });

  readonly selected = computed(() => {
    const p = this.points();
    return p.find((x) => x.id === this.selectedId()) ?? p[p.length - 1] ?? null;
  });

  /** Ranking de campos con partidas terminadas: nº de rondas desc, nombre asc. */
  readonly ranking = computed(() => {
    const m = new Map<string, { name: string; n: number; best: Pt }>();
    for (const r of this.rounds()) {
      if (r.status !== 'completed') continue;
      const p = this.all().find((x) => x.id === r.id);
      if (!p) continue;
      const cur = m.get(r.course_id);
      if (!cur) m.set(r.course_id, { name: p.course, n: 1, best: p });
      else {
        cur.n++;
        // Mejor resultado: se prefiere 18 hoyos; a igualdad de modalidad, más puntos.
        if (p.holes > cur.best.holes || (p.holes === cur.best.holes && p.pts > cur.best.pts)) cur.best = p;
      }
    }
    return [...m.entries()]
      .map(([id, v]) => ({ id, name: v.name, n: v.n, pts: v.best.pts, holes: v.best.holes }))
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'es'));
  });

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    this.error.set(null);
    this.loading.set(true);
    this.stats.set({});
    try {
      const uid = this.auth.user()?.id;
      const list = uid ? (await this.roundsSvc.listRecent(uid, 1000)).filter((r) => r.status === 'completed') : [];
      this.rounds.set(list);
      this.loading.set(false);
      this.statsLoading.set(true);
      await this.statsSvc.load(list, (part) => this.stats.update((s) => ({ ...s, ...part })));
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No se pudieron cargar las partidas.');
    } finally {
      this.loading.set(false);
      this.statsLoading.set(false);
    }
  }

  setKind(k: Kind): void {
    this.kind.set(k);
    this.selectedId.set(null);
  }
}
