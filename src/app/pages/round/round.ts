import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, effect, HostListener, OnDestroy, OnInit, computed, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Course, Hole, TEES, TEE_LABEL, TeeColor } from '../../core/models/course';
import { Round as RoundModel, RoundPlayer, Score } from '../../core/models/round';
import { Sex, hasSexIndexes, holeIndexFor, playingHandicap, stablefordPoints, strokeAllocation, totalsOf } from '../../core/utils/golf';
import { AuthService } from '../../core/services/auth.service';
import { UiService } from '../../core/services/ui.service';
import { CoursesService } from '../../core/services/courses.service';
import { RoundsService } from '../../core/services/rounds.service';

type View = 'list' | 'setup' | 'play';

/** Hoyos que se juegan: todos, o ida/vuelta si se juegan 9 en un campo de 18. */
function pickHoles(all: Hole[], course: Course | null, mode: 9 | 18, nine: 'front' | 'back'): Hole[] {
  const sorted = [...all].sort((a, b) => a.hole_number - b.hole_number);
  if (!course || mode === 18 || course.holes_count === 9) return sorted.slice(0, mode);
  return nine === 'front' ? sorted.slice(0, 9) : sorted.slice(9, 18);
}

const HP_MIN = -10;
const HP_MAX = 54;
const MIN_EXTRA = -1;
const MAX_EXTRA = 5;
const PAR_MIN = 3;
const PAR_MAX = 6;
/** Autoguardado casi inmediato: solo agrupa toques muy seguidos de un mismo hoyo. */
const SAVE_DELAY_MS = 250;
/** Swipe: desplazamiento horizontal mínimo (px) y dominio sobre el vertical. */
const SWIPE_MIN = 60;
const SWIPE_RATIO = 1.5;

type Result = 'eagle' | 'birdie' | 'par' | 'bogey' | 'double' | 'none';

/** Celda de la tarjeta de golf: un hoyo, un subtotal (Ida/Vuelta) o el Total. */
/** Resumen de una partida del listado. */
export interface RoundStats {
  done: number;
  total: number;
  gross: number;
  stableford: number;
  scratch: number;
  cols: CardCol[];
}

export interface CardCol {
  kind: 'hole' | 'sub' | 'total';
  label: string;
  par: number;
  idx: string;
  stars: string;
  strokes: string;
  ptsH: number | null;
  ptsS: number | null;
  result: Result;
  current: boolean;
  index: number;
}

function resultOf(par: number, strokes: number | null, pickedUp: boolean): Result {
  if (pickedUp) return 'double';
  if (strokes == null) return 'none';
  const d = strokes - par;
  return strokes === 1 || d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : 'double';
}

@Component({
  selector: 'app-round',
  imports: [FormsModule, RouterLink, DatePipe, NgTemplateOutlet],
  templateUrl: './round.html',
  styleUrl: './round.scss',
})
export class Round implements OnInit, OnDestroy {
  readonly auth = inject(AuthService);
  private readonly ui = inject(UiService);
  private readonly route = inject(ActivatedRoute);
  /** Partida y hoyo de la URL (?r=<id>&h=<n>) leídos al entrar, para reabrirla tras recargar. */
  private readonly urlRound = this.route.snapshot.queryParamMap.get('r');
  private readonly urlHole = Number(this.route.snapshot.queryParamMap.get('h')) || null;
  private wasPlaying = false;
  private readonly coursesSvc = inject(CoursesService);
  private readonly roundsSvc = inject(RoundsService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly tees = TEES;
  readonly teeLabel = TEE_LABEL;

  readonly view = signal<View>('list');
  readonly error = signal<string | null>(null);
  readonly loading = signal(true);

  // ---- Lista ----
  readonly recent = signal<RoundModel[]>([]);
  readonly inProgress = computed(() => this.recent().filter((r) => r.status === 'in_progress'));
  readonly finished = computed(() => this.recent().filter((r) => r.status !== 'in_progress'));

  // ---- Nueva partida ----
  readonly courses = signal<Course[]>([]);
  readonly courseId = signal('');
  readonly tee = signal<TeeColor>('yellow');
  readonly mode = signal<9 | 18>(18);
  readonly nine = signal<'front' | 'back'>('front');
  readonly hcp = signal<number | null>(null);
  /** Categoría para el índice de dificultad de los hoyos (solo si el campo distingue). */
  readonly sex = signal<Sex>('men');
  readonly setupHoles = signal<Hole[]>([]);
  readonly setupLoading = signal(false);
  /** Ajustes manuales de golpes extra antes de empezar (hole_number → estrellas). */
  readonly setupOverrides = signal<Record<number, number>>({});
  readonly starting = signal(false);
  /** Fecha de la partida (yyyy-mm-dd, hora local); por defecto hoy. */
  readonly playDate = signal(Round.today());
  readonly today = Round.today();

  private static today(): string {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  /** ISO para guardar la fecha elegida (con la hora actual); undefined si es hoy o no es válida. */
  private playedAtIso(): string | undefined {
    const d = this.playDate();
    if (!d || d === Round.today() || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return undefined;
    const now = new Date();
    const when = new Date(`${d}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:00`);
    return Number.isNaN(when.getTime()) ? undefined : when.toISOString();
  }

  // ---- Menú ⋮ del listado ----
  readonly menuOpen = signal<string | null>(null);

  toggleMenu(id: string): void {
    this.menuOpen.update((cur) => (cur === id ? null : id));
  }

  menuOpenRound(r: RoundModel): void {
    this.menuOpen.set(null);
    void this.resume(r);
  }

  menuRemove(r: RoundModel): void {
    this.menuOpen.set(null);
    void this.remove(r);
  }

  readonly selectedCourse = computed(() => this.courses().find((c) => c.id === this.courseId()) ?? null);
  readonly setupPlayed = computed(() => pickHoles(this.setupHoles(), this.selectedCourse(), this.mode(), this.nine()));
  readonly setupRating = computed(() => {
    const c = this.selectedCourse();
    if (!c) return null;
    const t = this.tee();
    return { cr: c[`cr_${t}` as const], slope: c[`slope_${t}` as const] };
  });
  /** Hándicap de juego calculado con la fórmula (WHS). */
  readonly autoPH = computed<number | null>(() => {
    const c = this.selectedCourse();
    const h = this.hcp();
    const played = this.setupPlayed();
    if (!c || h == null || played.length !== this.mode()) return null;
    const r = this.setupRating();
    return playingHandicap({
      exactHandicap: h,
      cr: r?.cr ?? null,
      slope: r?.slope ?? null,
      pars: played.map((x) => x.par),
      courseHoles: c.holes_count,
    });
  });

  /** Reparto automático según el hándicap de juego. */
  /** HP escrito a mano (p. ej. el asignado en la tarjeta del torneo); null = automático. */
  readonly hpOverride = signal<number | null>(null);
  /** HP efectivo: el manual si existe, si no el calculado. Es el que se usa para repartir y guardar. */
  readonly previewPH = computed<number | null>(() => {
    const auto = this.autoPH();
    return auto === null ? null : (this.hpOverride() ?? auto);
  });

  readonly setupOverrideCount = computed(() => Object.keys(this.setupOverrides()).length);

  readonly setupAuto = computed(() => {
    const ph = this.previewPH();
    return ph == null
      ? new Map<number, number>()
      : strokeAllocation(
          this.setupPlayed().map((h) => ({ hole_number: h.hole_number, handicap_index: this.setupIdx(h) })),
          ph,
        );
  });
  readonly setupHasSex = computed(() => hasSexIndexes(this.setupHoles()));

  // ---- Partida ----
  readonly round = signal<RoundModel | null>(null);
  readonly player = signal<RoundPlayer | null>(null);
  readonly holes = signal<Hole[]>([]);
  readonly scores = signal<Score[]>([]);
  readonly idx = signal(0);
  /** Categoría usada en esta partida (se recuerda en el navegador; no hay columna en BD). */
  readonly playSex = signal<Sex>('men');
  readonly saveState = signal<'idle' | 'saving' | 'error'>('idle');

  /** Par ajustado a mano por hoyo (hole_number → par); se guarda en el navegador por partida. */
  readonly parOverrides = signal<Record<number, number>>({});
  readonly parOpen = signal(false);

  readonly rows = computed(() => {
    const byHole = new Map(this.scores().map((s) => [s.hole_number, s]));
    return this.holes().flatMap((hole) => {
      const score = byHole.get(hole.hole_number);
      return score ? [{ hole: { ...hole, par: this.parOverrides()[hole.hole_number] ?? hole.par }, score }] : [];
    });
  });
  readonly current = computed(() => this.rows()[this.idx()] ?? null);
  readonly totals = computed(() =>
    totalsOf(
      this.rows().map((r) => ({
        par: r.hole.par,
        strokes: r.score.strokes,
        pickedUp: r.score.picked_up,
        extra: r.score.extra_strokes,
      })),
    ),
  );
  /** Resumen inferior plegado (por defecto) o desplegado en modo tarjeta. */
  readonly summaryOpen = signal(false);
  readonly allDone = computed(() => this.totals().total > 0 && this.totals().done === this.totals().total);

  /** Columnas de la tarjeta: hoyos + subtotales Ida/Vuelta (solo con 18) + Total. */
  readonly card = computed<CardCol[]>(() => this.buildCard(this.rows(), this.idx(), this.playSex()));

  /** Columnas de tarjeta para cualquier partida (la actual o las del listado). */
  buildCard(rows: { hole: Hole; score: Score }[], cur: number, sex: Sex): CardCol[] {
    const holeCols: CardCol[] = rows.map((r, i) => ({
      kind: 'hole',
      label: String(r.hole.hole_number),
      par: r.hole.par,
      idx: String(holeIndexFor(r.hole, sex)),
      stars: this.starText(r.score.extra_strokes) || (r.score.extra_strokes < 0 ? `−${-r.score.extra_strokes}` : ''),
      strokes: r.score.picked_up ? '✕' : r.score.strokes == null ? '' : String(r.score.strokes),
      ptsH: r.score.strokes == null && !r.score.picked_up ? null : this.points(r.hole.par, r.score),
      ptsS: r.score.strokes == null && !r.score.picked_up ? null : this.pointsScratch(r.hole.par, r.score),
      result: resultOf(r.hole.par, r.score.strokes, r.score.picked_up),
      current: i === cur,
      index: i,
    }));
    const sum = (label: string, kind: 'sub' | 'total', from: number, to: number): CardCol => {
      const t = totalsOf(
        rows.slice(from, to).map((r) => ({ par: r.hole.par, strokes: r.score.strokes, pickedUp: r.score.picked_up, extra: r.score.extra_strokes })),
      );
      return {
        kind, label, current: false, index: -1, result: 'none',
        par: rows.slice(from, to).reduce((a, r) => a + r.hole.par, 0),
        idx: '', stars: '',
        strokes: t.done > 0 ? String(t.gross) : '',
        ptsH: t.done > 0 ? t.stableford : null,
        ptsS: t.done > 0 ? t.scratch : null,
      };
    };
    if (rows.length !== 18) return [...holeCols, sum('Total', 'total', 0, rows.length)];
    return [...holeCols.slice(0, 9), sum('Ida', 'sub', 0, 9), ...holeCols.slice(9), sum('Vuelta', 'sub', 9, 18), sum('Total', 'total', 0, 18)];
  }
  readonly parTotal = computed(() => this.rows().reduce((a, r) => a + r.hole.par, 0));

  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  async ngOnInit(): Promise<void> {
    await this.auth.whenReady();
    await this.refreshList();
    // Recarga en /round?r=<id>&h=<hoyo>: reabre esa partida en ese hoyo (la sesión ya está lista).
    if (this.urlRound) {
      await this.resume({ id: this.urlRound } as RoundModel, this.urlHole ?? this.loadHole(this.urlRound));
      if (this.view() !== 'play') this.setUrl(null); // la partida de la URL no se pudo abrir: limpiar
    }
  }

  /** Mantiene la URL (?r, ?h) al día con la partida y el hoyo actuales (el efecto cubre cualquier cambio de estado). */
  private readonly urlSync = effect(() => {
    const playing = this.view() === 'play';
    const r = this.round();
    const hole = this.rows()[this.idx()]?.hole.hole_number;
    untracked(() => {
      if (playing && r) {
        this.wasPlaying = true;
        this.storeHole(r.id, hole);
        this.setUrl(r.id, hole);
      } else if (this.wasPlaying) {
        this.wasPlaying = false;
        this.setUrl(null);
      }
    });
  });

  /** Sincronización inmediata (sin esperar al efecto) con la partida y hoyo actuales. */
  private syncNow(): void {
    const r = this.round();
    if (this.view() !== 'play' || !r) return;
    const hole = this.rows()[this.idx()]?.hole.hole_number;
    this.wasPlaying = true;
    this.storeHole(r.id, hole);
    this.setUrl(r.id, hole);
  }

  /**
   * Escribe ?r y ?h en la barra de direcciones con history.replaceState (sin navegación del router,
   * así no pasa por guards ni recrea el componente) conservando el resto de parámetros.
   */
  private setUrl(roundId: string | null, hole?: number): void {
    if (typeof window === 'undefined') return;
    const q = new URLSearchParams(window.location.search);
    if (roundId) {
      q.set('r', roundId);
      if (hole) q.set('h', String(hole));
      else q.delete('h');
    } else {
      q.delete('r');
      q.delete('h');
    }
    const qs = q.toString();
    const url = window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash;
    const cur = window.location.pathname + window.location.search + window.location.hash;
    if (url !== cur) window.history.replaceState(window.history.state, '', url);
  }

  private storeHole(roundId: string, hole: number | undefined): void {
    try {
      if (hole) localStorage.setItem(`golfty.hole.${roundId}`, String(hole));
    } catch {
      /* almacenamiento no disponible */
    }
  }

  private loadHole(roundId: string): number | undefined {
    try {
      return Number(localStorage.getItem(`golfty.hole.${roundId}`)) || undefined;
    } catch {
      return undefined;
    }
  }

  /** En partida: cabecera global oculta y navegación integrada al final del flujo. */
  private readonly focusSync = effect(() => this.ui.focus.set(this.view() === 'play'));

  ngOnDestroy(): void {
    this.ui.focus.set(false);
    void this.flush();
  }

  // ================= Lista =================

  /** Resumen (progreso, totales y tarjeta) por partida, calculado a partir de scores y hoyos. */
  readonly stats = signal<Record<string, RoundStats>>({});
  /** Partida reciente con la tarjeta desplegada. */
  readonly openCard = signal<string | null>(null);

  toggleCard(id: string): void {
    this.openCard.update((cur) => (cur === id ? null : id));
  }

  private async loadStats(list: RoundModel[]): Promise<void> {
    try {
      const players = list.flatMap((r) => (r.round_players?.[0] ? [{ round: r, player: r.round_players[0] }] : []));
      const [scores, courseHoles] = await Promise.all([
        this.roundsSvc.listScores(players.map((p) => p.player.id)),
        Promise.all([...new Set(list.map((r) => r.course_id))].map(async (id) => [id, await this.coursesSvc.getHoles(id)] as const)),
      ]);
      const holesBy = new Map(courseHoles);
      const out: Record<string, RoundStats> = {};
      for (const { round, player } of players) {
        const mine = scores.filter((x) => x.round_player_id === player.id);
        const pars = this.loadPars(round.id);
        const byHole = new Map(mine.map((x) => [x.hole_number, x]));
        const rows = (holesBy.get(round.course_id) ?? []).flatMap((hole) => {
          const score = byHole.get(hole.hole_number);
          return score ? [{ hole: { ...hole, par: pars[hole.hole_number] ?? hole.par }, score }] : [];
        });
        const t = totalsOf(rows.map((r) => ({ par: r.hole.par, strokes: r.score.strokes, pickedUp: r.score.picked_up, extra: r.score.extra_strokes })));
        out[round.id] = {
          done: t.done,
          total: mine.length || round.holes_played,
          gross: t.gross,
          stableford: t.stableford,
          scratch: t.scratch,
          cols: this.buildCard(rows, -1, this.loadSex(round.id)),
        };
      }
      this.stats.set(out);
    } catch (e) {
      console.error('[Golfty] loadStats', e); // el listado funciona igual, sin resúmenes
    }
  }

  async refreshList(): Promise<void> {
    const uid = this.auth.user()?.id;
    this.loading.set(true);
    try {
      const list = uid ? await this.roundsSvc.listRecent(uid) : [];
      this.recent.set(list);
      void this.loadStats(list);
    } catch (e) {
      this.error.set(this.msg(e));
    } finally {
      this.loading.set(false);
    }
  }

  async openSetup(): Promise<void> {
    this.error.set(null);
    const raw = this.auth.profile()?.['exact_handicap'];
    const n = raw === null || raw === undefined || raw === '' ? NaN : Number(raw);
    this.hcp.set(Number.isFinite(n) ? n : null);
    this.setupOverrides.set({});
    this.hpOverride.set(null);
    this.playDate.set(Round.today());
    const g = String(this.auth.profile()?.['sex'] ?? this.auth.profile()?.['gender'] ?? '').toLowerCase();
    this.sex.set(/^(f|w|mujer|dama|woman|female|women)/.test(g) ? 'women' : 'men');
    this.view.set('setup');
    if (this.courses().length === 0) {
      try {
        this.courses.set(await this.coursesSvc.listPublished());
      } catch (e) {
        this.error.set(this.msg(e));
      }
    }
  }

  async onCourse(id: string): Promise<void> {
    this.courseId.set(id);
    this.clearManual();
    this.setupHoles.set([]);
    const c = this.selectedCourse();
    if (!c) return;
    this.mode.set(c.holes_count === 9 ? 9 : this.mode());
    this.setupLoading.set(true);
    try {
      const holes = await this.coursesSvc.getHoles(id);
      if (this.courseId() === id) this.setupHoles.set(holes);
    } catch (e) {
      this.error.set(this.msg(e));
    } finally {
      this.setupLoading.set(false);
    }
  }

  /** Cambió el recorrido o la categoría: descarta HP y estrellas manuales (no se arrastran). */
  private clearManual(): void {
    this.setupOverrides.set({});
    this.hpOverride.set(null);
  }

  setMode(m: 9 | 18): void {
    this.mode.set(m);
    this.clearManual();
  }

  setNine(v: 'front' | 'back'): void {
    this.nine.set(v);
    this.clearManual();
  }

  setTee(t: TeeColor): void {
    this.tee.set(t);
    this.clearManual();
  }

  setSex(s: Sex): void {
    this.sex.set(s);
    this.clearManual();
  }

  /** Fija el HP a mano (entero, -10..54). Si coincide con el automático vuelve a «Automático». */
  setHp(v: number | null): void {
    if (v === null || !Number.isFinite(Number(v))) return;
    const hp = Math.max(HP_MIN, Math.min(HP_MAX, Math.round(Number(v))));
    this.hpOverride.set(hp === this.autoPH() ? null : hp);
    this.setupOverrides.set({}); // el reparto cambia: las estrellas manuales ya no valen
  }

  adjustHp(delta: number): void {
    const cur = this.previewPH();
    if (cur !== null) this.setHp(cur + delta);
  }

  resetHp(): void {
    this.hpOverride.set(null);
    this.setupOverrides.set({});
  }

  /** Índice de dificultad del hoyo según la categoría elegida (con fallback al índice único). */
  setupIdx(h: Hole): number {
    return holeIndexFor(h, this.sex());
  }

  setHcp(v: number | null): void {
    this.hcp.set(v);
    this.clearManual();
  }

  /** Estrellas de un hoyo en la vista previa: ajuste manual o cálculo automático. */
  setupExtra(holeNumber: number): number {
    return this.setupOverrides()[holeNumber] ?? this.setupAuto().get(holeNumber) ?? 0;
  }

  adjustSetup(holeNumber: number, delta: number): void {
    const auto = this.setupAuto().get(holeNumber) ?? 0;
    const next = Math.max(MIN_EXTRA, Math.min(MAX_EXTRA, this.setupExtra(holeNumber) + delta));
    this.setupOverrides.update((o) => {
      const { [holeNumber]: _old, ...rest } = o;
      return next === auto ? rest : { ...rest, [holeNumber]: next };
    });
  }

  resetSetup(): void {
    this.setupOverrides.set({});
  }

  async start(): Promise<void> {
    const c = this.selectedCourse();
    const uid = this.auth.user()?.id;
    const ph = this.previewPH();
    const hcp = this.hcp();
    const played = this.setupPlayed();
    if (!c || !uid || ph == null || hcp == null) return;
    if (played.length !== this.mode()) {
      this.error.set('Este campo no tiene todos los hoyos cargados para esa modalidad.');
      return;
    }
    this.error.set(null);
    this.starting.set(true);
    try {
      const sex = this.setupHasSex() ? this.sex() : 'men';
      const extra = strokeAllocation(
        played.map((h) => ({ hole_number: h.hole_number, handicap_index: holeIndexFor(h, sex) })),
        ph,
      );
      const detail = await this.roundsSvc.createRound({
        userId: uid,
        courseId: c.id,
        tee: this.tee(),
        holesPlayed: this.mode(),
        exactHandicap: hcp,
        playingHandicap: ph,
        playedAt: this.playedAtIso(),
        holes: played.map((h) => ({ id: h.id, hole_number: h.hole_number, extra: this.setupOverrides()[h.hole_number] ?? extra.get(h.hole_number) ?? 0 })),
      });
      this.storeSex(detail.round.id, sex);
      this.playSex.set(sex);
      this.enterPlay({ ...detail.round, courses: c }, detail.player, played, detail.scores);
    } catch (e) {
      this.error.set(this.msg(e));
    } finally {
      this.starting.set(false);
    }
  }

  async resume(r: RoundModel, hole?: number): Promise<void> {
    this.error.set(null);
    this.loading.set(true);
    try {
      const detail = await this.roundsSvc.getRound(r.id);
      const all = await this.coursesSvc.getHoles(detail.round.course_id);
      const nums = new Set(detail.scores.map((s) => s.hole_number));
      const played = all.filter((h) => nums.has(h.hole_number)).sort((a, b) => a.hole_number - b.hole_number);
      this.playSex.set(this.loadSex(detail.round.id));
      this.enterPlay(detail.round, detail.player, played, detail.scores);
      // primer hoyo sin completar
      const rows = this.rows();
      const first = rows.findIndex((x) => x.score.strokes == null && !x.score.picked_up);
      const wanted = hole ? rows.findIndex((x) => x.hole.hole_number === hole) : -1;
      this.idx.set(wanted >= 0 ? wanted : first === -1 ? 0 : first);
      this.syncNow();
    } catch (e) {
      this.error.set(this.msg(e));
    } finally {
      this.loading.set(false);
    }
  }

  async remove(r: RoundModel): Promise<void> {
    if (!confirm('¿Borrar esta partida y todos sus golpes?')) return;
    try {
      await this.roundsSvc.deleteRound(r.id);
      await this.refreshList();
    } catch (e) {
      this.error.set(this.msg(e));
    }
  }

  private enterPlay(round: RoundModel, player: RoundPlayer, holes: Hole[], scores: Score[]): void {
    this.parOverrides.set(this.loadPars(round.id));
    this.closePops();
    this.round.set(round);
    this.player.set(player);
    this.holes.set(holes);
    this.scores.set(scores);
    this.idx.set(0);
    this.saveState.set('idle');
    this.view.set('play');
    this.syncNow();
  }

  // ================= Partida =================

  distance(h: Hole): number | null {
    const t = this.player()?.tee_color;
    return t ? h[`distance_${t}` as const] : null;
  }

  // ---- Carrusel: la tarjeta actual y la vecina se mueven a la vez ----
  /** Desplazamiento horizontal (px) del par de tarjetas; sin transición mientras `dragging`. */
  readonly dragX = signal(0);
  readonly dragging = signal(false);
  /** Hoyo que asoma en la tarjeta «fantasma» (null = ninguno) y de qué lado (+1 derecha, −1 izquierda). */
  readonly peek = signal<number | null>(null);
  readonly peekDir = signal<1 | -1>(1);
  /** Paso final tras el último hoyo (no está en la tira): resumen + Finalizar. Solo se llega deslizando. */
  readonly isFinish = computed(() => this.rows().length > 0 && this.idx() === this.rows().length);
  readonly peekIsFinish = computed(() => this.peek() !== null && this.peek() === this.rows().length);
  /** Alto medido de una tarjeta de hoyo, para que el paso final no cambie la altura de la pantalla. */
  readonly holeH = signal(0);
  readonly peekRow = computed(() => {
    const p = this.peek();
    return p === null ? null : (this.rows()[p] ?? null);
  });
  private sliding = false;
  private queued: number | null = null;
  /** Ancho de una «página» del carrusel: tarjeta + hueco que la deja fuera de la vista. */
  readonly pageW = signal(336);

  private measure(): number {
    const el = this.host.nativeElement.querySelector<HTMLElement>('.hole');
    const w = el?.offsetWidth || 320;
    if (el && !this.isFinish()) this.holeH.set(el.offsetHeight);
    this.pageW.set(w + 16);
    return w + 16;
  }

  private wait(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }

  /** Cambia de hoyo (botones, tira, tarjeta): la saliente y la entrante se deslizan en paralelo. */
  goto(i: number): void {
    const target = Math.max(0, Math.min(this.rows().length, i));
    this.closePops();
    if (this.sliding) {
      this.queued = target;
      return;
    }
    const from = this.idx();
    if (target === from) return;
    this.sliding = true;
    void this.run(target, target > from ? 1 : -1, false);
  }

  /** Anima hasta `target`. Si venía de un arrastre, la vecina ya está colocada. */
  private async run(target: number, dir: 1 | -1, fromDrag: boolean): Promise<void> {
    const W = this.measure();
    if (!fromDrag) {
      this.dragging.set(true);
      this.dragX.set(0);
      this.peek.set(target);
      this.peekDir.set(dir);
      await this.wait(40); // deja pintar la vecina fuera de la vista antes de animar
    }
    this.dragging.set(false);
    this.dragX.set(-dir * W);
    await this.wait(260);
    // Sin transición: la vecina pasa a ser la tarjeta principal exactamente en el mismo sitio
    this.dragging.set(true);
    this.idx.set(target);
    this.syncNow();
    this.peek.set(null);
    this.dragX.set(0);
    this.scrollStrip();
    await this.wait(40);
    this.dragging.set(false);
    this.sliding = false;
    const q = this.queued;
    this.queued = null;
    if (q !== null && q !== this.idx()) this.goto(q);
  }

  /** Centra el hoyo actual en la tira sin mover la página (no usa scrollIntoView). */
  private scrollStrip(): void {
    setTimeout(() => {
      const strip = this.host.nativeElement.querySelector<HTMLElement>('.strip');
      const on = strip?.querySelector<HTMLElement>('button.on');
      if (strip && on) strip.scrollTo({ left: on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' });
    });
  }

  // ---- Arrastre con el dedo (solo sobre el carrusel del hoyo) ----
  private touch: { x: number; y: number; axis: 'x' | 'y' | null } | null = null;

  swipeStart(e: TouchEvent): void {
    const t = e.touches.length === 1 && !this.sliding ? e.touches[0] : null;
    this.touch = t ? { x: t.clientX, y: t.clientY, axis: null } : null;
  }

  swipeMove(e: TouchEvent): void {
    const st = this.touch;
    const t = e.touches[0];
    if (!st || !t) return;
    const dx = t.clientX - st.x;
    const dy = t.clientY - st.y;
    if (st.axis === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      st.axis = Math.abs(dx) > Math.abs(dy) * SWIPE_RATIO ? 'x' : 'y';
      if (st.axis === 'x') {
        this.measure();
        this.closePops();
        this.dragging.set(true);
      }
    }
    if (st.axis !== 'x') return;
    const dir: 1 | -1 = dx < 0 ? 1 : -1;
    const next = this.idx() + dir;
    if (next < 0 || next > this.rows().length) {
      this.peek.set(null);
      this.dragX.set(dx * 0.25); // resistencia en los extremos
      return;
    }
    this.peekDir.set(dir);
    this.peek.set(next);
    this.dragX.set(dx);
  }

  swipeEnd(e: TouchEvent): void {
    const st = this.touch;
    this.touch = null;
    if (!st || st.axis !== 'x') return;
    const dx = (e.changedTouches[0]?.clientX ?? st.x) - st.x;
    const target = this.peek();
    if (Math.abs(dx) >= SWIPE_MIN && target !== null) {
      this.sliding = true;
      void this.run(target, this.peekDir(), true);
    } else void this.snapBack();
  }

  swipeCancel(): void {
    const was = this.touch?.axis === 'x';
    this.touch = null;
    if (was) void this.snapBack();
  }

  private async snapBack(): Promise<void> {
    this.sliding = true;
    this.dragging.set(false);
    this.dragX.set(0);
    await this.wait(260);
    this.peek.set(null);
    this.sliding = false;
  }

  // ---- Golpes extra: popover de edición explícito ----
  readonly starsOpen = signal(false);

  toggleStars(e: Event): void {
    e.stopPropagation();
    this.parOpen.set(false);
    this.starsOpen.update((v) => !v);
  }

  togglePar(e: Event): void {
    e.stopPropagation();
    this.starsOpen.set(false);
    this.parOpen.update((v) => !v);
  }

  closePops(): void {
    this.starsOpen.set(false);
    this.parOpen.set(false);
  }

  originalPar(holeNumber: number): number {
    return this.holes().find((h) => h.hole_number === holeNumber)?.par ?? 4;
  }

  /** Ajusta el par del hoyo (3–6); si coincide con el original se quita el ajuste. */
  adjustPar(h: Hole, delta: number): void {
    const next = Math.max(PAR_MIN, Math.min(PAR_MAX, h.par + delta));
    this.setPar(h.hole_number, next);
  }

  resetPar(h: Hole): void {
    this.setPar(h.hole_number, this.originalPar(h.hole_number));
  }

  private setPar(holeNumber: number, par: number): void {
    this.parOverrides.update((o) => {
      const { [holeNumber]: _old, ...rest } = o;
      return par === this.originalPar(holeNumber) ? rest : { ...rest, [holeNumber]: par };
    });
    const id = this.round()?.id;
    if (!id) return;
    try {
      localStorage.setItem(`golfty.par.${id}`, JSON.stringify(this.parOverrides()));
    } catch {
      /* almacenamiento no disponible */
    }
  }

  private loadPars(roundId: string): Record<number, number> {
    try {
      const raw = JSON.parse(localStorage.getItem(`golfty.par.${roundId}`) ?? '{}') as Record<string, unknown>;
      const out: Record<number, number> = {};
      for (const [k, v] of Object.entries(raw)) if (typeof v === 'number' && v >= PAR_MIN && v <= PAR_MAX) out[Number(k)] = v;
      return out;
    } catch {
      return {};
    }
  }

  @HostListener('window:keydown', ['$event'])
  onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      this.menuOpen.set(null);
      this.closePops();
      return;
    }
    if (this.view() !== 'play' || (e.target as HTMLElement | null)?.closest('input, select, textarea')) return;
    if (e.key === 'ArrowLeft') this.goto(this.idx() - 1);
    else if (e.key === 'ArrowRight') this.goto(this.idx() + 1);
  }

  @HostListener('document:click', ['$event'])
  onDocClick(e: Event): void {
    const t = e.target as HTMLElement | null;
    if ((this.starsOpen() || this.parOpen()) && !t?.closest('.starbox, .parbox')) this.closePops();
    if (this.menuOpen() !== null && !t?.closest('.kebab')) this.menuOpen.set(null);
  }

  /** Nombre del resultado del hoyo («Par», «Bogey»…), o la ayuda si aún no hay golpes. */
  resultLabel(par: number, s: Score): string {
    if (s.picked_up) return 'Recogida';
    if (s.strokes == null) return `Toca + para poner el Par (${par})`;
    const d = s.strokes - par;
    if (s.strokes === 1) return 'Hoyo en uno';
    if (d <= -3) return 'Albatros';
    return d === -2 ? 'Eagle' : d === -1 ? 'Birdie' : d === 0 ? 'Par' : d === 1 ? 'Bogey' : d === 2 ? 'Doble bogey' : d === 3 ? 'Triple bogey' : `+${d}`;
  }

  /** Los toques dentro de la tarjeta-resumen nunca llegan al swipe del hoyo. */
  isolate(e: Event): void {
    e.stopPropagation();
  }

  incStrokes(s: Score, par: number): void {
    this.patch(s, { strokes: (s.strokes ?? par - 1) + 1, picked_up: false });
  }

  decStrokes(s: Score): void {
    if (s.strokes == null) return;
    this.patch(s, { strokes: Math.max(1, s.strokes - 1) });
  }

  clearStrokes(s: Score): void {
    this.patch(s, { strokes: null, picked_up: false });
  }

  togglePickedUp(s: Score): void {
    this.patch(s, s.picked_up ? { picked_up: false } : { picked_up: true, strokes: null });
  }

  /** Ajusta los golpes de ventaja del hoyo (−/+); los puntos Stableford se recalculan al instante. */
  adjustStars(s: Score, delta: number): void {
    const next = Math.max(MIN_EXTRA, Math.min(MAX_EXTRA, s.extra_strokes + delta));
    if (next !== s.extra_strokes) this.patch(s, { extra_strokes: next });
  }

  /** Texto compacto: «—» sin golpes, «★★» con 2, «−1» si se devuelve un golpe (plus). */
  starLabel(n: number): string {
    return n === 0 ? '—' : n > 0 ? '★'.repeat(n) : `−${-n}`;
  }

  resetStars(s: Score): void {
    const ph = this.player()?.playing_handicap;
    if (ph == null) return;
    const auto = this.autoAllocation(ph).get(s.hole_number) ?? 0;
    this.patch(s, { extra_strokes: auto });
  }

  autoStars(s: Score): number {
    const ph = this.player()?.playing_handicap;
    return ph == null ? 0 : (this.autoAllocation(ph).get(s.hole_number) ?? 0);
  }

  points(par: number, s: Score): number {
    return stablefordPoints(par, s.strokes, s.extra_strokes, s.picked_up);
  }

  /** Puntos scratch: Stableford sin golpes de ventaja. */
  pointsScratch(par: number, s: Score): number {
    return stablefordPoints(par, s.strokes, 0, s.picked_up);
  }

  idxOf(h: Hole): number {
    return holeIndexFor(h, this.playSex());
  }

  private autoAllocation(ph: number): Map<number, number> {
    return strokeAllocation(
      this.holes().map((h) => ({ hole_number: h.hole_number, handicap_index: this.idxOf(h) })),
      ph,
    );
  }

  private storeSex(roundId: string, sex: Sex): void {
    try {
      localStorage.setItem(`golfty.sex.${roundId}`, sex);
    } catch {
      /* almacenamiento no disponible */
    }
  }

  private loadSex(roundId: string): Sex {
    try {
      return localStorage.getItem(`golfty.sex.${roundId}`) === 'women' ? 'women' : 'men';
    } catch {
      return 'men';
    }
  }

  starText(n: number): string {
    return n > 0 ? '★'.repeat(n) : '';
  }

  /** Aplica el cambio en memoria y programa el guardado (debounce corto por hoyo). */
  private patch(s: Score, change: Partial<Score>): void {
    this.scores.update((all) => all.map((x) => (x.id === s.id ? { ...x, ...change } : x)));
    const prev = this.timers.get(s.id);
    if (prev) clearTimeout(prev);
    this.saveState.set('saving');
    this.timers.set(
      s.id,
      setTimeout(() => void this.saveOne(s.id), SAVE_DELAY_MS),
    );
  }

  private async saveOne(id: string): Promise<boolean> {
    this.timers.delete(id);
    const s = this.scores().find((x) => x.id === id);
    if (!s) return true;
    try {
      await this.roundsSvc.updateScore(id, {
        strokes: s.strokes,
        putts: s.putts,
        picked_up: s.picked_up,
        extra_strokes: s.extra_strokes,
      });
      this.failed.delete(id);
      if (this.timers.size === 0 && this.failed.size === 0) this.saveState.set('idle');
      return true;
    } catch (e) {
      console.error('[Golfty] saveOne', e);
      this.failed.add(id);
      this.saveState.set('error');
      this.error.set(`No se pudo guardar: ${this.msg(e)}`);
      return false;
    }
  }

  /** Golpes que fallaron al guardar: se reintentan en el siguiente flush. */
  private readonly failed = new Set<string>();

  /** Guarda lo pendiente (y reintenta lo fallido). Devuelve false si algo no se pudo guardar. */
  private async flush(): Promise<boolean> {
    const ids = [...new Set([...this.timers.keys(), ...this.failed])];
    ids.forEach((id) => clearTimeout(this.timers.get(id)));
    const res = await Promise.all(ids.map((id) => this.saveOne(id)));
    return res.every(Boolean);
  }

  async backToList(): Promise<void> {
    await this.flush();
    this.view.set('list');
    this.round.set(null);
    this.wasPlaying = false;
    this.setUrl(null);
    await this.refreshList();
  }

  readonly finishing = signal(false);

  async finish(): Promise<void> {
    const r = this.round();
    if (!r || this.finishing()) return;
    const t = this.totals();
    if (t.done < t.total && !confirm(`Faltan ${t.total - t.done} hoyos por completar. ¿Terminar igualmente?`)) return;
    this.finishing.set(true);
    this.error.set(null);
    try {
      if (!(await this.flush())) throw new Error(this.error() ?? 'No se pudieron guardar todos los golpes; la partida sigue abierta.');
      await this.roundsSvc.setStatus(r.id, 'completed');
      await this.backToList();
    } catch (e) {
      console.error('[Golfty] finish', e);
      this.error.set(`No se pudo finalizar la partida: ${this.msg(e)}`);
    } finally {
      this.finishing.set(false);
    }
  }

  teeOf(r: RoundModel): string {
    const t = r.round_players?.[0]?.tee_color;
    return t ? TEE_LABEL[t] : '';
  }

  courseName(r: RoundModel): string {
    return r.courses?.name ?? 'Campo';
  }

  private msg(e: unknown): string {
    return e instanceof Error ? e.message : 'Error inesperado';
  }
}
