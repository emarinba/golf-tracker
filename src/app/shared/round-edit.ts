import { Component, HostListener, OnInit, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Course } from '../core/models/course';
import { Round } from '../core/models/round';
import { CoursesService } from '../core/services/courses.service';
import { RoundsService } from '../core/services/rounds.service';
import { ToastService } from '../core/services/toast.service';

const dayOf = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** Diálogo ligero para editar la cabecera de una partida: campo, fecha y nombre. */
@Component({
  selector: 'app-round-edit',
  imports: [FormsModule],
  template: `
    <div class="ov" (click)="closed.emit()">
      <form class="dlg" role="dialog" aria-modal="true" aria-label="Editar partida" (click)="$event.stopPropagation()" (ngSubmit)="save()">
        <h2>Editar partida</h2>
        <label>
          Campo
          <select name="course" [ngModel]="courseId()" (ngModelChange)="courseId.set($event)" [disabled]="loading()">
            @for (c of courses(); track c.id) { <option [value]="c.id">{{ c.name }} ({{ c.holes_count }} hoyos)</option> }
          </select>
        </label>
        <label>Fecha<input type="date" name="date" [ngModel]="date()" (ngModelChange)="date.set($event)" /></label>
        <label>Nombre (opcional)<input type="text" name="name" maxlength="60" [ngModel]="name()" (ngModelChange)="name.set($event)" /></label>
        @if (error()) { <p class="err" role="alert">{{ error() }}</p> }
        <div class="act">
          <button type="button" class="btn ghost" (click)="closed.emit()">Cancelar</button>
          <button type="submit" class="btn" [disabled]="saving() || loading() || !courseId() || !date()">{{ saving() ? 'Guardando…' : 'Guardar' }}</button>
        </div>
      </form>
    </div>
  `,
  styles: `
    .ov { position: fixed; inset: 0; z-index: 80; display: grid; place-items: center; padding: 1rem; background: rgba(15, 31, 23, 0.45); }
    .dlg { display: flex; flex-direction: column; gap: 0.75rem; width: min(26rem, 100%); max-height: 90vh; overflow-y: auto; padding: 1.25rem; background: #fff; border-radius: 1.25rem; box-shadow: 0 20px 50px rgba(15, 31, 23, 0.35); }
    h2 { margin: 0; font-size: 1.125rem; }
    .err { margin: 0; font-size: 0.8125rem; font-weight: 600; color: var(--danger); }
    .act { display: flex; justify-content: flex-end; gap: 0.5rem; }
  `,
})
export class RoundEdit implements OnInit {
  private readonly coursesSvc = inject(CoursesService);
  private readonly roundsSvc = inject(RoundsService);
  private readonly toast = inject(ToastService);

  readonly round = input.required<Round>();
  readonly saved = output<Round>();
  readonly closed = output<void>();

  readonly courses = signal<Course[]>([]);
  readonly courseId = signal('');
  readonly date = signal('');
  readonly name = signal('');
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  @HostListener('window:keydown.escape')
  onEsc(): void {
    this.closed.emit();
  }

  async ngOnInit(): Promise<void> {
    const r = this.round();
    this.courseId.set(r.course_id);
    this.date.set(dayOf(r.created_at));
    this.name.set(r.name ?? '');
    try {
      let list = await this.coursesSvc.listAll().catch(() => this.coursesSvc.listPublished());
      // El campo actual siempre debe poder elegirse (aunque no esté publicado o no se haya podido listar).
      if (!list.some((c) => c.id === r.course_id) && r.courses) list = [...list, r.courses as unknown as Course];
      this.courses.set([...list].sort((a, b) => a.name.localeCompare(b.name, 'es')));
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No se pudieron cargar los campos.');
    } finally {
      this.loading.set(false);
    }
  }

  async save(): Promise<void> {
    if (this.saving()) return;
    const r = this.round();
    this.saving.set(true);
    this.error.set(null);
    try {
      const patch: { course_id?: string; created_at?: string; name?: string | null } = {};
      if (this.courseId() !== r.course_id) patch.course_id = this.courseId();
      if (this.date() !== dayOf(r.created_at)) {
        // Se conserva la hora original: solo cambia el día.
        const t = new Date(r.created_at);
        const p = (n: number) => String(n).padStart(2, '0');
        patch.created_at = new Date(`${this.date()}T${p(t.getHours())}:${p(t.getMinutes())}:${p(t.getSeconds())}`).toISOString();
      }
      const newName = this.name().trim() || null;
      if (newName !== (r.name?.trim() || null)) patch.name = newName;
      if (!Object.keys(patch).length) return void this.closed.emit();
      await this.roundsSvc.updateRound(r.id, r, patch);
      const course = this.courses().find((c) => c.id === this.courseId());
      this.toast.show('Partida actualizada');
      this.saved.emit({
        ...r,
        ...patch,
        ...('course_id' in patch && course ? { courses: { id: course.id, name: course.name } } : {}),
      } as Round);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No se pudo guardar.');
      this.toast.show(this.error() ?? 'No se pudo guardar.', 'error');
    } finally {
      this.saving.set(false);
    }
  }
}
