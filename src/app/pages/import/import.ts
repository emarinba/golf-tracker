import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Course, Hole } from '../../core/models/course';
import { Round, RoundPlayer } from '../../core/models/round';
import { AuthService } from '../../core/services/auth.service';
import { CoursesService } from '../../core/services/courses.service';
import { RoundsService } from '../../core/services/rounds.service';
import { ShareService } from '../../core/services/share.service';
import { ToastService } from '../../core/services/toast.service';
import { holeIndexFor, strokeAllocation } from '../../core/utils/golf';
import { AI_PROMPT, ImportRound, ImportScore, JSON_EXAMPLE, parseImportJson, parseScoresJson } from '../../core/utils/round-json';

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const dayOf = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
/** Mediodía local del día indicado (evita saltos de día por zona horaria). */
const isoOf = (day: string) => new Date(`${day}T12:00:00`).toISOString();

/**
 * Importación solo con JSON:
 *  · /import         → { "rounds": [ ... ] } (una o varias partidas).
 *  · /import?r=<id>  → cargar o sobrescribir los golpes hoyo a hoyo de una partida existente.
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
  private readonly shareSvc = inject(ShareService);

  readonly targetId = inject(ActivatedRoute).snapshot.queryParamMap.get('r');
  readonly example = JSON_EXAMPLE;

  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly text = signal('');
  readonly courses = signal<Course[]>([]);
  private readonly mine = signal<Round[]>([]);
  readonly target = signal<{ round: Round; player: RoundPlayer; hasScores: boolean; holes: Hole[] } | null>(null);
  /** Índices de partidas ya importadas en este lote (un reintento no las duplica). */
  readonly done = signal<ReadonlySet<number>>(new Set());
  readonly failures = signal<string[]>([]);

  readonly batch = computed(() => (this.targetId || !this.text().trim() ? null : parseImportJson(this.text())));
  readonly holesJson = computed(() => (!this.targetId || !this.text().trim() ? null : parseScoresJson(this.text())));
  readonly errors = computed(() => {
    const p = this.batch() ?? this.holesJson();
    return p && !p.ok ? p.errors : [];
  });

  /** Campo existente que coincide con el nombre (exacto; o parcial si no está marcado como pendiente). */
  private match(r: ImportRound): Course | null {
    const f = fold(r.course_name);
    const list = this.courses();
    const exact = list.find((c) => fold(c.name) === f);
    if (exact || r.pending_course || f.length < 4) return exact ?? null;
    return list.find((c) => fold(c.name).includes(f) || f.includes(fold(c.name))) ?? null;
  }

  readonly preview = computed(() => {
    const b = this.batch();
    if (!b || !b.ok) return [];
    return b.data.map((r, i) => {
      const c = this.match(r);
      const sum = r.scores.reduce((a, s) => a + s.strokes, 0);
      return {
        i,
        r,
        course: c ? c.name : `${r.course_name} (campo ficticio)`,
        isNew: !c,
        dup: !!c && this.mine().some((x) => x.course_id === c.id && dayOf(x.created_at) === r.date),
        mismatch: r.scores.length > 0 && sum !== r.gross_total ? sum : null,
        done: this.done().has(i),
      };
    });
  });

  // ---- Modo «hoyos de una partida existente» ----
  readonly holesView = computed(() => {
    const h = this.holesJson();
    const t = this.target();
    if (!h || !h.ok || !t) return null;
    const sum = h.data.reduce((a, s) => a + s.strokes, 0);
    const have = new Set(t.holes.map((x) => x.hole_number));
    return {
      scores: h.data,
      sum,
      missing: h.data.filter((s) => !have.has(s.hole)).map((s) => s.hole),
      countOff: h.data.length !== t.round.holes_played,
      grossOff: t.round.import_gross != null && t.round.import_gross !== sum ? t.round.import_gross : null,
    };
  });

  async ngOnInit(): Promise<void> {
    try {
      const uid = this.auth.user()?.id;
      // Se prefiere la lista completa (incluye campos no publicados creados antes); si no hay permiso, solo los publicados.
      const courses = await this.coursesSvc.listAll().catch(() => this.coursesSvc.listPublished());
      this.courses.set(courses);
      this.mine.set(uid ? await this.roundsSvc.listRecent(uid, 1000) : []);
      if (this.targetId) {
        const d = await this.roundsSvc.getRound(this.targetId);
        this.target.set({ round: d.round, player: d.player, hasScores: d.scores.length > 0, holes: await this.coursesSvc.getHoles(d.round.course_id) });
      }
    } catch (e) {
      this.loadError.set(e instanceof Error ? e.message : 'No se pudieron cargar los datos.');
    } finally {
      this.loading.set(false);
    }
  }

  setText(v: string): void {
    this.text.set(v);
    this.failures.set([]);
  }

  async copyPrompt(): Promise<void> {
    if (await this.shareSvc.copy(AI_PROMPT)) this.toast.show('Prompt para IA copiado');
    else this.toast.show('No se pudo copiar el prompt', 'error');
  }

  async copyTemplate(): Promise<void> {
    if (await this.shareSvc.copy(JSON_EXAMPLE)) this.toast.show('Plantilla JSON copiada');
    else this.toast.show('No se pudo copiar la plantilla', 'error');
  }

  private rowsFor(holes: Hole[], scores: ImportScore[], ph: number) {
    const played = holes.filter((h) => scores.some((s) => s.hole === h.hole_number));
    const extra = strokeAllocation(played.map((h) => ({ hole_number: h.hole_number, handicap_index: holeIndexFor(h, 'men') })), ph);
    return played.map((h) => ({ hole_id: h.id, hole_number: h.hole_number, strokes: scores.find((s) => s.hole === h.hole_number)!.strokes, extra: extra.get(h.hole_number) ?? 0 }));
  }

  async save(): Promise<void> {
    if (this.saving()) return;
    if (!this.text().trim()) return void this.toast.show('Pega un JSON para importar.', 'error');
    if (this.errors().length) return void this.toast.show(this.errors()[0], 'error');
    this.saving.set(true);
    try {
      if (this.targetId) await this.saveHoles();
      else await this.saveBatch();
    } finally {
      this.saving.set(false);
    }
  }

  private async saveHoles(): Promise<void> {
    const t = this.target();
    const v = this.holesView();
    if (!t || !v) return;
    if (v.missing.length) return void this.toast.show(`El campo no tiene los hoyos ${v.missing.join(', ')}.`, 'error');
    try {
      await this.roundsSvc.replaceScores(t.player.id, this.rowsFor(t.holes, v.scores, t.player.playing_handicap ?? 0));
      this.toast.show(t.hasScores ? 'Hoyos actualizados' : 'Hoyos importados');
      await this.router.navigate(['/round'], { queryParams: { r: t.round.id } });
    } catch (e) {
      this.toast.show(e instanceof Error ? e.message : 'No se pudieron guardar los hoyos.', 'error');
    }
  }

  private async saveBatch(): Promise<void> {
    const b = this.batch();
    const uid = this.auth.user()?.id;
    if (!b || !b.ok || !uid) return;
    const created = new Map<string, Course>();
    const holesCache = new Map<string, Hole[]>();
    const fails: string[] = [];
    let ok = 0;
    for (const [i, r] of b.data.entries()) {
      if (this.done().has(i)) continue;
      try {
        let c = this.match(r) ?? created.get(fold(r.course_name)) ?? null;
        if (!c) {
          // Campo ficticio no publicado: la partida nunca queda huérfana ni falla por falta de campo.
          // Par del campo ficticio: suma de pares si TODOS los hoyos jugados traen `par`; si no, 72/36 por defecto.
          const pars = r.scores.map((s) => s.par);
          const allPar = pars.length === r.holes_played && pars.every((p): p is number => typeof p === 'number');
          c = await this.coursesSvc.createQuick(r.course_name, r.holes_played, allPar ? (pars as number[]).reduce((a, p) => a + p, 0) : null);
          created.set(fold(r.course_name), c);
          this.courses.update((l) => [...l, c as Course]);
        }
        if (c.holes_count === 9 && r.holes_played === 18) throw new Error(`«${c.name}» tiene 9 hoyos y la partida es de 18.`);
        let holes = holesCache.get(c.id);
        if (!holes) {
          holes = await this.coursesSvc.getHoles(c.id);
          holesCache.set(c.id, holes);
        }
        const have = new Set(holes.map((h) => h.hole_number));
        const withDetail = r.scores.length > 0 && holes.length > 0 && r.scores.every((s) => have.has(s.hole));
        await this.roundsSvc.createImported({
          userId: uid,
          courseId: c.id,
          holesPlayed: r.holes_played,
          playedAt: isoOf(r.date),
          name: r.name,
          gross: r.gross_total,
          points: r.stableford_points,
          diff: r.differential,
          tee: r.tee ?? 'white',
          exactHandicap: r.exact_handicap ?? this.auth.handicapIndex() ?? 0,
          playingHandicap: r.playing_handicap ?? 0,
          source: withDetail ? 'activity' : 'summary',
          scores: withDetail ? this.rowsFor(holes, r.scores, r.playing_handicap ?? 0) : undefined,
        });
        this.done.update((s) => new Set(s).add(i));
        ok++;
      } catch (e) {
        console.error('[Golfty] import', i, e);
        fails.push(`Partida ${i + 1}: ${e instanceof Error ? e.message : 'error desconocido'}`);
      }
    }
    this.failures.set(fails);
    if (!fails.length) {
      this.toast.show(ok === 1 ? 'Partida importada' : `${ok} partidas importadas`);
      await this.router.navigateByUrl('/history');
    } else {
      this.toast.show(`${ok} importadas, ${fails.length} con error`, 'error');
    }
  }
}
