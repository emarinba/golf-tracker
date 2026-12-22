import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Course, CourseInput, Hole, HoleInput, TEES, TEE_LABEL, TeeColor } from '../../core/models/course';
import { CoursesService } from '../../core/services/courses.service';
import { ImportedCourse, buildAiPrompt, exampleCourseJson, normalizeName, parseCourseJson } from '../../core/utils/course-import';

type TeeNumbers = Record<TeeColor, number | null>;

interface HoleDraft {
  id?: string;
  hole_number: number;
  par: number | null;
  /** Índice general, o de caballeros si `separateSex`. */
  handicap_index: number | null;
  handicap_women: number | null;
  distances: TeeNumbers;
  tee_lat: number | null;
  tee_lng: number | null;
  green_lat: number | null;
  green_lng: number | null;
  plan_image_url: string;
}

interface Draft {
  id: string | null;
  name: string;
  city: string;
  province: string;
  country: string;
  holes_count: 9 | 18;
  is_published: boolean;
  /** Índices de dificultad distintos para caballeros y damas. */
  separateSex: boolean;
  cr: TeeNumbers;
  slope: TeeNumbers;
  holes: HoleDraft[];
}

interface ImportPreview {
  data: ImportedCourse;
  /** Otros campos guardados con el mismo nombre. */
  duplicates: Course[];
  /** Resumen de datos del formulario que se van a sobrescribir. */
  changes: string[];
  /** true si el formulario es de un campo nuevo (sin guardar). */
  isNew: boolean;
  /** Campo existente (mismo nombre) que se sobrescribiría en vez de crear un duplicado. */
  target: { course: Course; draft: Draft } | null;
  /** Avisos importantes (p. ej. cambia el número de hoyos). */
  warnings: string[];
  /** Motivo por el que no se puede sobrescribir (botón desactivado). */
  blocked: string | null;
}

const fmtRating = (cr: number | null, slope: number | null): string => (cr == null ? '—' : `CR ${cr} / Slope ${slope ?? '—'}`);

const emptyTees = (): TeeNumbers => ({ white: null, yellow: null, blue: null, red: null });

@Component({
  selector: 'app-admin',
  imports: [FormsModule],
  templateUrl: './admin.html',
  styleUrl: './admin.scss',
})
export class Admin implements OnInit {
  private readonly svc = inject(CoursesService);
  private readonly route = inject(ActivatedRoute);
  /** Hoyo resaltado al llegar desde «Campos» con ?edit=<id>&hole=<n>. */
  readonly focusHole = signal<number | null>(null);

  readonly tees = TEES;
  readonly teeLabel = TEE_LABEL;

  readonly courses = signal<Course[]>([]);
  readonly loading = signal(true);
  readonly busyId = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);

  readonly draft = signal<Draft | null>(null);
  readonly saving = signal(false);
  readonly formError = signal<string | null>(null);

  // ---- Importador por JSON ----
  readonly importText = signal('');
  readonly importErrors = signal<string[]>([]);
  readonly importOk = signal<string | null>(null);
  readonly showExample = signal(false);
  readonly copied = signal(false);
  /** Si el portapapeles no está disponible, se muestra el prompt para copiarlo a mano. */
  readonly promptFallback = signal<string | null>(null);
  readonly exampleJson = exampleCourseJson();
  readonly importName = signal('');
  readonly importPlace = signal('');
  readonly promptWarn = signal<string | null>(null);
  /** Importación válida a la espera de que el usuario confirme (duplicado / sobrescritura). */
  readonly importPending = signal<ImportPreview | null>(null);

  readonly sexSupported = signal(false);

  ngOnInit(): void {
    void this.load().then(() => this.openFromQuery());
    void this.svc.supportsSexIndex().then((ok) => this.sexSupported.set(ok));
  }

  /** /admin?edit=<id>[&hole=<n>]: abre el formulario de ese campo ya precargado (y salta al hoyo). */
  private async openFromQuery(): Promise<void> {
    const q = this.route.snapshot.queryParamMap;
    const id = q.get('edit');
    const course = id ? this.courses().find((c) => c.id === id) : undefined;
    if (!course) return;
    await this.edit(course);
    const hole = Number(q.get('hole')) || null;
    if (!hole) return;
    this.focusHole.set(hole);
    setTimeout(() => document.getElementById(`hole-${hole}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 100);
  }

  onSexToggle(d: Draft, on: boolean): void {
    d.separateSex = on;
    if (on) d.holes.forEach((h) => (h.handicap_women ??= h.handicap_index)); // punto de partida editable
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      this.courses.set(await this.svc.listAll());
    } catch (e) {
      this.error.set(this.msg(e));
    } finally {
      this.loading.set(false);
    }
  }

  place(c: Course): string {
    return [c.city, c.province].filter(Boolean).join(', ');
  }

  // ---------- Lista ----------

  newCourse(): void {
    this.reset();
    this.resetImport();
    this.draft.set({
      id: null,
      name: '',
      city: '',
      province: '',
      country: 'España',
      holes_count: 18,
      is_published: false,
      separateSex: false,
      cr: emptyTees(),
      slope: emptyTees(),
      holes: this.generateHoles(18),
    });
  }

  async edit(c: Course): Promise<void> {
    this.reset();
    this.resetImport();
    this.busyId.set(c.id);
    try {
      const holes = await this.svc.getHoles(c.id);
      this.draft.set(this.buildDraft(c, holes));
      this.importName.set(c.name);
      this.importPlace.set(this.place(c));
    } catch (e) {
      this.error.set(this.msg(e));
    } finally {
      this.busyId.set(null);
    }
  }

  /** Borrador de edición de un campo guardado (con los id, GPS y plano de sus hoyos). */
  private buildDraft(c: Course, holes: Hole[]): Draft {
    const pick = (key: 'cr' | 'slope'): TeeNumbers => ({
      white: c[`${key}_white` as const],
      yellow: c[`${key}_yellow` as const],
      blue: c[`${key}_blue` as const],
      red: c[`${key}_red` as const],
    });
    return {
      id: c.id,
      name: c.name,
      city: c.city ?? '',
      province: c.province ?? '',
      country: c.country ?? '',
      holes_count: c.holes_count,
      is_published: c.is_published,
      separateSex: holes.some((h) => h.handicap_index_women != null),
      cr: pick('cr'),
      slope: pick('slope'),
      holes: holes.length
        ? holes.map((h) => ({
            id: h.id,
            hole_number: h.hole_number,
            par: h.par,
            handicap_index: h.handicap_index_men ?? h.handicap_index,
            handicap_women: h.handicap_index_women ?? null,
            distances: {
              white: h.distance_white,
              yellow: h.distance_yellow,
              blue: h.distance_blue,
              red: h.distance_red,
            },
            tee_lat: h.tee_lat,
            tee_lng: h.tee_lng,
            green_lat: h.green_lat,
            green_lng: h.green_lng,
            plan_image_url: h.plan_image_url ?? '',
          }))
        : this.generateHoles(c.holes_count),
    };
  }

  async togglePublish(c: Course): Promise<void> {
    this.reset();
    this.busyId.set(c.id);
    try {
      await this.svc.setPublished(c.id, !c.is_published);
      this.notice.set(c.is_published ? `«${c.name}» pasa a borrador.` : `«${c.name}» publicado.`);
      await this.load();
    } catch (e) {
      this.error.set(this.msg(e));
    } finally {
      this.busyId.set(null);
    }
  }

  async remove(c: Course): Promise<void> {
    if (!confirm(`¿Borrar «${c.name}» y todos sus hoyos? Esta acción no se puede deshacer.`)) return;
    this.reset();
    this.busyId.set(c.id);
    try {
      await this.svc.deleteCourse(c.id);
      this.notice.set(`«${c.name}» borrado.`);
      await this.load();
    } catch (e) {
      this.error.set(this.msg(e));
    } finally {
      this.busyId.set(null);
    }
  }

  // ---------- Editor ----------

  cancel(): void {
    this.draft.set(null);
    this.formError.set(null);
    this.resetImport();
  }

  // ---------- Importar por JSON ----------

  private resetImport(): void {
    this.importText.set('');
    this.importErrors.set([]);
    this.importOk.set(null);
    this.showExample.set(false);
    this.promptFallback.set(null);
    this.promptWarn.set(null);
    this.importPending.set(null);
    this.dupAccepted = false;
    this.importName.set('');
    this.importPlace.set('');
  }

  onImportText(v: string): void {
    this.importText.set(v);
    this.importPending.set(null); // el JSON cambió: la comparación pendiente ya no vale
  }

  async copyPrompt(): Promise<void> {
    this.promptFallback.set(null);
    const name = this.importName().trim();
    if (!name) {
      this.promptWarn.set('Escribe al menos el nombre del campo para generar el prompt.');
      return;
    }
    this.promptWarn.set(null);
    const prompt = buildAiPrompt(name, this.importPlace());
    try {
      await navigator.clipboard.writeText(prompt);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2500);
    } catch {
      this.promptFallback.set(prompt);
    }
  }

  readonly importBusy = signal(false);
  /** El usuario aceptó crear un campo con nombre repetido. */
  private dupAccepted = false;

  /** Valida el JSON y rellena el borrador en memoria. No guarda nada en Supabase. */
  async fillFromJson(d: Draft): Promise<void> {
    this.importOk.set(null);
    this.importPending.set(null);
    const res = parseCourseJson(this.importText());
    if (!res.ok) {
      this.importErrors.set(res.errors);
      return;
    }
    const data = res.data;
    const saved = d.holes.filter((h) => h.id).length;
    if (saved > data.holes_count) {
      this.importErrors.set([
        `Este campo tiene ${saved} hoyos guardados y el JSON solo trae ${data.holes_count}. No se pueden quitar hoyos (pueden estar en partidas ya jugadas): importa un JSON con ${saved} hoyos o crea un campo nuevo.`,
      ]);
      return;
    }
    this.importErrors.set([]);

    // ¿Hay otro campo guardado con el mismo nombre? ¿Se van a pisar datos del formulario?
    const key = normalizeName(data.name);
    const duplicates = this.courses().filter((c) => c.id !== d.id && normalizeName(c.name) === key);

    // Campo nuevo con nombre repetido: ofrecemos vincularlo al existente (modo edición).
    if (!d.id && duplicates.length > 0) {
      const course = duplicates[0];
      this.importBusy.set(true);
      try {
        const target = this.buildDraft(course, await this.svc.getHoles(course.id));
        const targetSaved = target.holes.filter((h) => h.id).length;
        const warnings = this.countWarnings(targetSaved, target.holes_count, data.holes_count);
        const blocked =
          targetSaved > data.holes_count
            ? `El campo guardado tiene ${targetSaved} hoyos y el JSON solo trae ${data.holes_count}: no se pueden quitar hoyos.`
            : null;
        this.importPending.set({
          data,
          duplicates,
          changes: this.diffImport(target, data),
          isNew: true,
          target: { course, draft: target },
          warnings,
          blocked,
        });
      } catch (e) {
        this.importErrors.set([`No se pudo comprobar el campo existente: ${this.msg(e)}`]);
      } finally {
        this.importBusy.set(false);
      }
      return;
    }

    const changes = d.id ? this.diffImport(d, data) : [];
    if (duplicates.length > 0 || changes.length > 0) {
      this.importPending.set({
        data,
        duplicates,
        changes,
        isNew: !d.id,
        target: null,
        warnings: d.id ? this.countWarnings(saved, d.holes_count, data.holes_count) : [],
        blocked: null,
      });
      return;
    }
    this.applyImport(d, data);
  }

  private countWarnings(saved: number, current: number, incoming: number): string[] {
    if (saved > 0 && incoming > saved) {
      return [`El número de hoyos cambia de ${current} a ${incoming}: se actualizarán los hoyos 1–${saved} y se añadirán los hoyos ${saved + 1}–${incoming}.`];
    }
    return [];
  }

  /**
   * Confirmado por el usuario.
   * - 'overwrite' (con target): pasa a modo edición del campo existente y aplica el JSON encima.
   * - 'new': aplica el JSON al borrador actual (si hay duplicado, acepta crearlo igualmente).
   */
  confirmImport(d: Draft, mode: 'overwrite' | 'new' = 'new'): void {
    const p = this.importPending();
    if (!p) return;
    this.importPending.set(null);
    if (mode === 'overwrite' && p.target) {
      if (p.blocked) return;
      const target = p.target.draft;
      this.draft.set(target); // el formulario queda vinculado al id del campo existente
      this.applyImport(target, p.data);
      this.importOk.set(
        `Vinculado al campo existente «${p.target.course.name}»: al guardar se actualizará ese campo y sus hoyos (no se creará un duplicado). Revisa los datos y pulsa «Guardar campo».`,
      );
      return;
    }
    if (p.isNew && p.duplicates.length > 0) this.dupAccepted = true;
    this.applyImport(d, p.data);
  }

  cancelImport(): void {
    this.importPending.set(null);
    this.importOk.set(null);
  }

  private diffImport(d: Draft, data: ImportedCourse): string[] {
    const out: string[] = [];
    const text = (label: string, before: string, after: string): void => {
      if (after && after.trim() !== before.trim()) out.push(`${label}: «${before.trim() || 'vacío'}» → «${after.trim()}»`);
    };
    text('Nombre', d.name, data.name);
    text('Ciudad', d.city, data.city);
    text('Provincia', d.province, data.province);
    text('País', d.country, data.country);
    if (d.separateSex !== data.separate_sex) {
      out.push(`Índices por sexo: ${d.separateSex ? 'distintos' : 'único'} → ${data.separate_sex ? 'distintos (caballeros/damas)' : 'único'}`);
    }
    if (d.holes_count !== data.holes_count) out.push(`Número de hoyos: ${d.holes_count} → ${data.holes_count}`);

    for (const t of TEES) {
      if (d.cr[t] !== data.cr[t] || d.slope[t] !== data.slope[t]) {
        out.push(`Barras ${TEE_LABEL[t].toLowerCase()}: ${fmtRating(d.cr[t], d.slope[t])} → ${fmtRating(data.cr[t], data.slope[t])}`);
      }
    }

    const old = new Map(d.holes.map((h) => [h.hole_number, h]));
    let changed = 0;
    let par = 0;
    let hcpH = 0;
    let hcpD = 0;
    let dist = 0;
    const sepEither = d.separateSex || data.separate_sex;
    for (const h of data.holes) {
      const prev = old.get(h.hole_number);
      if (!prev) {
        changed++;
        continue;
      }
      const dPar = prev.par !== h.par;
      const dHcpH = prev.handicap_index !== h.handicap_index;
      // Índice de damas efectivo antes/después (sin distinción = el general).
      const prevD = d.separateSex ? (prev.handicap_women ?? prev.handicap_index) : prev.handicap_index;
      const newD = data.separate_sex ? (h.handicap_index_women ?? h.handicap_index) : h.handicap_index;
      const dHcpD = prevD !== newD;
      const dDist = TEES.some((t) => prev.distances[t] !== h.distances[t]);
      if (dPar) par++;
      if (dHcpH) hcpH++;
      if (sepEither && dHcpD) hcpD++;
      if (dDist) dist++;
      if (dPar || dHcpH || (sepEither && dHcpD) || dDist) changed++;
    }
    if (changed > 0) {
      out.push(`Hoyos con cambios: ${changed} de ${data.holes.length} (par: ${par}, ${sepEither ? `Hcp H: ${hcpH}, Hcp D: ${hcpD}` : `hándicap: ${hcpH}`}, distancias: ${dist})`);
    }
    return out;
  }

  private applyImport(d: Draft, data: ImportedCourse): void {
    const old = new Map(d.holes.map((h) => [h.hole_number, h]));
    d.name = data.name;
    if (data.city) d.city = data.city;
    if (data.province) d.province = data.province;
    if (data.country) d.country = data.country;
    d.holes_count = data.holes_count;
    d.separateSex = data.separate_sex;
    d.cr = { ...data.cr };
    d.slope = { ...data.slope };
    // Conserva id, GPS y plano de los hoyos ya guardados (se actualizan al guardar).
    d.holes = data.holes.map((h) => {
      const prev = old.get(h.hole_number);
      return {
        id: prev?.id,
        hole_number: h.hole_number,
        par: h.par,
        handicap_index: h.handicap_index,
        handicap_women: data.separate_sex ? (h.handicap_index_women ?? h.handicap_index) : null,
        distances: { ...h.distances },
        tee_lat: prev?.tee_lat ?? null,
        tee_lng: prev?.tee_lng ?? null,
        green_lat: prev?.green_lat ?? null,
        green_lng: prev?.green_lng ?? null,
        plan_image_url: prev?.plan_image_url ?? '',
      };
    });
    this.importOk.set(`Formulario rellenado con ${data.holes_count} hoyos (par ${this.parTotal(d)}). Revisa los datos y pulsa «Guardar campo»: todavía no se ha guardado nada.`);
  }

  /** Solo se puede cambiar 9/18 mientras ningún hoyo esté ya guardado. */
  canChangeCount(d: Draft): boolean {
    return d.holes.every((h) => !h.id);
  }

  setCount(d: Draft, count: 9 | 18): void {
    d.holes_count = count;
    if (d.holes.length > count) d.holes = d.holes.slice(0, count);
    else if (d.holes.length < count) d.holes = [...d.holes, ...this.generateHoles(count).slice(d.holes.length)];
  }

  regenerate(d: Draft): void {
    if (!this.canChangeCount(d)) return;
    if (!confirm('Se descartarán los valores de los hoyos y se generarán de nuevo. ¿Continuar?')) return;
    d.holes = this.generateHoles(d.holes_count);
  }

  parTotal(d: Draft): number {
    return d.holes.reduce((a, h) => a + (h.par ?? 0), 0);
  }

  private generateHoles(count: 9 | 18): HoleDraft[] {
    return Array.from({ length: count }, (_, i) => ({
      hole_number: i + 1,
      par: 4,
      handicap_index: count === 9 ? 2 * i + 1 : i + 1,
      handicap_women: null,
      distances: emptyTees(),
      tee_lat: null,
      tee_lng: null,
      green_lat: null,
      green_lng: null,
      plan_image_url: '',
    }));
  }

  private validate(d: Draft): string | null {
    if (!d.name.trim()) return 'El nombre del campo es obligatorio.';
    if (d.separateSex && !this.sexSupported()) {
      return 'La base de datos aún no tiene las columnas handicap_index_men / handicap_index_women. Ejecuta la migración SQL o desactiva «índices distintos por sexo».';
    }
    const seen = new Set<number>();
    const seenW = new Set<number>();
    for (const h of d.holes) {
      const n = h.hole_number;
      if (h.par == null || !Number.isInteger(h.par) || h.par < 3 || h.par > 6) return `Hoyo ${n}: el par debe estar entre 3 y 6.`;
      const hcp = h.handicap_index;
      if (hcp == null || !Number.isInteger(hcp) || hcp < 1 || hcp > 18) return `Hoyo ${n}: el hándicap debe estar entre 1 y 18.`;
      if (seen.has(hcp)) return `Hoyo ${n}: el hándicap ${hcp} está repetido.`;
      seen.add(hcp);
      if (d.separateSex) {
        const w = h.handicap_women;
        if (w == null || !Number.isInteger(w) || w < 1 || w > 18) return `Hoyo ${n}: el hándicap de damas debe estar entre 1 y 18.`;
        if (seenW.has(w)) return `Hoyo ${n}: el hándicap de damas ${w} está repetido.`;
        seenW.add(w);
      }
      for (const t of TEES) {
        const v = h.distances[t];
        if (v != null && v < 0) return `Hoyo ${n}: la distancia (${TEE_LABEL[t]}) no puede ser negativa.`;
      }
      for (const [label, v, max] of [
        ['lat. salida', h.tee_lat, 90],
        ['lat. green', h.green_lat, 90],
        ['long. salida', h.tee_lng, 180],
        ['long. green', h.green_lng, 180],
      ] as const) {
        if (v != null && Math.abs(v) > max) return `Hoyo ${n}: ${label} fuera de rango.`;
      }
    }
    for (const t of TEES) {
      const { cr, slope } = { cr: d.cr[t], slope: d.slope[t] };
      if (slope != null && (slope < 55 || slope > 155)) return `Slope ${TEE_LABEL[t]} debe estar entre 55 y 155.`;
      if ((cr == null) !== (slope == null)) return `${TEE_LABEL[t]}: rellena CR y Slope juntos, o déjalos vacíos.`;
    }
    return null;
  }

  async save(): Promise<void> {
    const d = this.draft();
    if (!d || this.saving()) return;
    const problem = this.validate(d);
    if (problem) {
      this.formError.set(problem);
      return;
    }
    if (!d.id && !this.dupAccepted) {
      const key = normalizeName(d.name);
      const dup = this.courses().find((c) => normalizeName(c.name) === key);
      if (dup && !confirm(`Ya existe un campo llamado «${dup.name}»${this.place(dup) ? ` (${this.place(dup)})` : ''}. ¿Crear otro igualmente?`)) return;
    }
    this.formError.set(null);
    this.saving.set(true);
    try {
      const payload: CourseInput = {
        name: d.name.trim(),
        city: d.city.trim() || null,
        province: d.province.trim() || null,
        country: d.country.trim() || null,
        holes_count: d.holes_count,
        par_total: this.parTotal(d),
        is_published: d.is_published,
        cr_white: d.cr.white,
        cr_yellow: d.cr.yellow,
        cr_blue: d.cr.blue,
        cr_red: d.cr.red,
        slope_white: d.slope.white,
        slope_yellow: d.slope.yellow,
        slope_blue: d.slope.blue,
        slope_red: d.slope.red,
      };
      let courseId = d.id;
      if (courseId) {
        await this.svc.updateCourse(courseId, payload);
      } else {
        courseId = (await this.svc.createCourse(payload)).id;
        d.id = courseId; // si fallan los hoyos, un reintento no duplica el campo
      }
      const holes: HoleInput[] = d.holes.map((h) => ({
        ...(h.id ? { id: h.id } : {}),
        hole_number: h.hole_number,
        par: h.par as number,
        handicap_index: h.handicap_index as number,
        // Solo se envían si las columnas existen: así no se rompe el INSERT/UPDATE actual.
        ...(this.sexSupported()
          ? {
              handicap_index_men: d.separateSex ? h.handicap_index : null,
              handicap_index_women: d.separateSex ? h.handicap_women : null,
            }
          : {}),
        distance_white: h.distances.white,
        distance_yellow: h.distances.yellow,
        distance_blue: h.distances.blue,
        distance_red: h.distances.red,
        tee_lat: h.tee_lat,
        tee_lng: h.tee_lng,
        green_lat: h.green_lat,
        green_lng: h.green_lng,
        plan_image_url: h.plan_image_url.trim() || null,
      }));
      await this.svc.saveHoles(courseId, holes);
      this.draft.set(null);
      this.resetImport();
      this.notice.set(`«${payload.name}» guardado (par ${payload.par_total}).`);
      await this.load();
    } catch (e) {
      this.formError.set(this.msg(e));
    } finally {
      this.saving.set(false);
    }
  }

  private reset(): void {
    this.error.set(null);
    this.notice.set(null);
  }

  private msg(e: unknown): string {
    return e instanceof Error ? e.message : 'Error inesperado';
  }
}
