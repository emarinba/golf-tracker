import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Course, Hole, TEES, TEE_LABEL, TeeColor } from '../../core/models/course';
import { Round, RoundPlayer } from '../../core/models/round';
import { AuthService } from '../../core/services/auth.service';
import { CoursesService } from '../../core/services/courses.service';
import { RoundsService } from '../../core/services/rounds.service';
import { ToastService } from '../../core/services/toast.service';
import { bestColumn, columnCount, modeOf, parseActivity, strokesAt, sumOf } from '../../core/utils/activity-import';
import { holeIndexFor, strokeAllocation } from '../../core/utils/golf';

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const dayOf = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
/** Mediodía local del día elegido (evita saltos de día por zona horaria). */
const isoOf = (day: string) => new Date(`${day}T12:00:00`).toISOString();
const validDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(new Date(`${d}T12:00:00`).getTime());

/**
 * Importación en dos pasos:
 *  · /import           → «Resumen general» (sin hoyos) o «Actividad deportiva» (con hoyos), con campo resuelto antes de guardar.
 *  · /import?r=<id>    → importar los hoyos dentro de una partida ya existente (p. ej. importada solo con resumen).
 */
@Component({
  selector: 'app-import',
  imports: [FormsModule, RouterLink],
  templateUrl: './import.html',
  styleUrl: './import.scss',
})
export class ImportPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly roundsSvc = inject(RoundsService);
  private readonly coursesSvc = inject(CoursesService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly targetId = inject(ActivatedRoute).snapshot.queryParamMap.get('r');
  readonly tees = TEES;
  readonly teeLabel = TEE_LABEL;

  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly tab = signal<'summary' | 'activity'>('summary');

  // Datos de apoyo
  readonly courses = signal<Course[]>([]);
  private readonly mine = signal<Round[]>([]);
  readonly courseHoles = signal<Hole[]>([]);
  readonly holesLoading = signal(false);

  // Formulario
  readonly text = signal('');
  readonly date = signal('');
  readonly courseId = signal('');
  readonly name = signal('');
  readonly tee = signal<TeeColor>('white');
  readonly playing = signal<number | null>(null);
  readonly holesMode = signal<9 | 18>(18);
  readonly gross = signal<number | null>(null);
  readonly points = signal<number | null>(null);
  readonly diff = signal<number | null>(null);
  readonly col = signal<number | null>(null);
  readonly force = signal(false);

  // Campo rápido
  readonly quickOpen = signal(false);
  readonly qName = signal('');
  readonly qHoles = signal<9 | 18>(18);
  readonly qBusy = signal(false);

  // Modo «hoyos de una partida existente»
  readonly target = signal<{ round: Round; player: RoundPlayer; hasScores: boolean } | null>(null);

  readonly parsed = computed(() => parseActivity(this.text()));
  readonly colIdx = computed(() => this.col() ?? bestColumn(this.parsed().rows, this.parsed().bruto ?? this.target()?.round.import_gross ?? null));
  readonly colCount = computed(() => columnCount(this.parsed().rows));
  readonly colOptions = computed(() => Array.from({ length: this.colCount() }, (_, i) => i));
  readonly strokes = computed(() => strokesAt(this.parsed().rows, this.colIdx()));
  readonly entries = computed(() => [...this.strokes()].map(([hole, s]) => ({ hole, s })));
  readonly sum = computed(() => sumOf(this.strokes()));
  readonly mode = computed(() => (this.targetId ? (this.target()?.round.holes_played ?? 18) : modeOf(this.strokes())));
  /** Resultado Bruto de referencia: el del texto o el guardado en la partida. */
  readonly bruto = computed(() => this.parsed().bruto ?? this.target()?.round.import_gross ?? null);
  readonly balanced = computed(() => this.bruto() !== null && this.sum() === this.bruto());

  readonly course = computed(() => this.courses().find((c) => c.id === this.courseId()) ?? null);
  readonly dup = computed(() => !this.targetId && !!this.courseId() && validDay(this.date()) && this.mine().some((r) => r.course_id === this.courseId() && dayOf(r.created_at) === this.date()));
  readonly missing = computed(() => {
    const have = new Set(this.courseHoles().map((h) => h.hole_number));
    return this.entries().filter((e) => !have.has(e.hole)).map((e) => e.hole);
  });

  /** Problemas que impiden guardar (vacío = se puede). */
  readonly problems = computed<string[]>(() => {
    const out: string[] = [];
    const holesTab = this.targetId !== null || this.tab() === 'activity';
    if (!this.targetId) {
      if (!validDay(this.date())) out.push('Indica la fecha.');
      if (!this.courseId()) out.push('Elige o crea el campo.');
    }
    if (!holesTab) {
      const g = this.gross();
      if (g === null || g < 18 || g > 200) out.push('Indica los golpes (Resultado Bruto).');
      const c = this.course();
      if (c && c.holes_count === 9 && this.holesMode() === 18) out.push('Ese campo tiene 9 hoyos: elige modalidad 9 hoyos.');
      return out;
    }
    if (this.entries().length === 0) out.push('Pega el texto de Actividad deportiva con los golpes por hoyo.');
    else {
      if (this.entries().length !== this.mode()) out.push(`Se leyeron ${this.entries().length} hoyos con golpes y la modalidad es de ${this.mode()}.`);
      if (this.courseId() && !this.holesLoading()) {
        if (this.courseHoles().length === 0) out.push('Ese campo no tiene hoyos cargados: no se pueden guardar golpes por hoyo (usa «Resumen general»).');
        else if (this.missing().length) out.push(`El campo no tiene los hoyos ${this.missing().join(', ')}.`);
      }
      if (this.bruto() !== null && !this.balanced() && !this.force()) out.push(`La suma (${this.sum()}) no cuadra con el Resultado Bruto (${this.bruto()}): cambia la columna o confirma abajo.`);
    }
    if (this.targetId && this.target()?.hasScores) out.push('Esta partida ya tiene golpes por hoyo.');
    return out;
  });

  async ngOnInit(): Promise<void> {
    this.date.set(dayOf(new Date().toISOString()));
    try {
      const uid = this.auth.user()?.id;
      const [courses, mine] = await Promise.all([this.coursesSvc.listPublished(), uid ? this.roundsSvc.listRecent(uid, 1000) : Promise.resolve([])]);
      this.courses.set(courses);
      this.mine.set(mine);
      if (this.targetId) {
        const d = await this.roundsSvc.getRound(this.targetId);
        this.target.set({ round: d.round, player: d.player, hasScores: d.scores.length > 0 });
        this.courseId.set(d.round.course_id);
        this.playing.set(d.player.playing_handicap);
        this.courseHoles.set(await this.coursesSvc.getHoles(d.round.course_id));
      }
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No se pudieron cargar los datos.');
    } finally {
      this.loading.set(false);
    }
  }

  setTab(t: 'summary' | 'activity'): void {
    this.tab.set(t);
    this.error.set(null);
  }

  /** Al pegar texto: rellena solo los campos que aún están vacíos. */
  onText(v: string): void {
    this.text.set(v);
    this.col.set(null);
    this.force.set(false);
    const p = parseActivity(v);
    if (!this.targetId) {
      if (p.date) this.date.set(p.date);
      if (p.course && !this.courseId()) {
        const f = fold(p.course);
        const hit = this.courses().find((c) => fold(c.name) === f) ?? this.courses().find((c) => fold(c.name).includes(f) || f.includes(fold(c.name)));
        if (hit) void this.onCourse(hit.id);
        else this.qName.set(p.course);
      }
    }
    if (p.bruto !== null && this.gross() === null) this.gross.set(p.bruto);
    if (p.diff !== null && this.diff() === null) this.diff.set(p.diff);
    if (p.points !== null && this.points() === null) this.points.set(p.points);
  }

  async onCourse(id: string): Promise<void> {
    this.courseId.set(id);
    this.courseHoles.set([]);
    if (!id) return;
    const c = this.courses().find((x) => x.id === id);
    if (c?.holes_count === 9) this.holesMode.set(9);
    this.holesLoading.set(true);
    try {
      this.courseHoles.set(await this.coursesSvc.getHoles(id));
    } catch {
      this.courseHoles.set([]);
    } finally {
      this.holesLoading.set(false);
    }
  }

  async createQuick(): Promise<void> {
    const n = this.qName().trim();
    if (n.length < 3 || this.qBusy()) return;
    this.qBusy.set(true);
    this.error.set(null);
    try {
      const c = await this.coursesSvc.createQuick(n, this.qHoles());
      this.courses.update((l) => [...l, c].sort((a, b) => a.name.localeCompare(b.name, 'es')));
      this.quickOpen.set(false);
      await this.onCourse(c.id);
      this.toast.show('Campo creado (sin publicar)');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No se pudo crear el campo.');
    } finally {
      this.qBusy.set(false);
    }
  }

  num(v: unknown): number | null {
    if (v === '' || v === null || v === undefined) return null;
    const n = Number(String(v).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }

  private scoreRows(played: Hole[], ph: number) {
    const extra = strokeAllocation(played.map((h) => ({ hole_number: h.hole_number, handicap_index: holeIndexFor(h, 'men') })), ph);
    const st = this.strokes();
    return played.map((h) => ({ hole_id: h.id, hole_number: h.hole_number, strokes: st.get(h.hole_number) as number, extra: extra.get(h.hole_number) ?? 0 }));
  }

  async save(): Promise<void> {
    if (this.saving() || this.problems().length) return;
    const uid = this.auth.user()?.id;
    if (!uid) return;
    this.saving.set(true);
    this.error.set(null);
    try {
      if (this.targetId) {
        const t = this.target();
        if (!t) return;
        const played = this.courseHoles().filter((h) => this.strokes().has(h.hole_number));
        await this.roundsSvc.addScores(t.player.id, this.scoreRows(played, t.player.playing_handicap ?? 0));
        this.toast.show('Hoyos importados');
        await this.router.navigate(['/round'], { queryParams: { r: t.round.id } });
        return;
      }
      const exact = this.auth.handicapIndex() ?? 0;
      const ph = this.playing() ?? 0;
      const base = { userId: uid, courseId: this.courseId(), playedAt: isoOf(this.date()), name: this.name().trim() || null, tee: this.tee(), exactHandicap: exact, playingHandicap: ph };
      if (this.tab() === 'activity') {
        const played = this.courseHoles().filter((h) => this.strokes().has(h.hole_number));
        await this.roundsSvc.createImported({ ...base, holesPlayed: this.mode(), gross: this.sum(), points: null, diff: this.parsed().diff ?? this.diff(), source: 'activity', scores: this.scoreRows(played, ph) });
      } else {
        await this.roundsSvc.createImported({ ...base, holesPlayed: this.holesMode(), gross: this.gross() as number, points: this.points(), diff: this.diff(), source: 'summary' });
      }
      this.toast.show('Partida importada');
      await this.router.navigateByUrl('/history');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No se pudo importar la partida.');
    } finally {
      this.saving.set(false);
    }
  }
}
