import { Component, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Course, Hole, TEES, TEE_LABEL, TeeColor } from '../../core/models/course';
import { AuthService } from '../../core/services/auth.service';
import { CoursesService } from '../../core/services/courses.service';
import { MarqueeText } from '../../shared/marquee-text';

type Sort = 'name-asc' | 'name-desc' | 'city' | 'holes-desc' | 'holes-asc';
type Panel = 'city' | 'holes' | 'name';

/** Minúsculas y sin tildes, para comparar. */
function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

@Component({
  selector: 'app-courses',
  imports: [FormsModule, MarqueeText],
  templateUrl: './courses.html',
  styleUrl: './courses.scss',
})
export class Courses implements OnInit {
  private readonly svc = inject(CoursesService);
  private readonly router = inject(Router);
  readonly auth = inject(AuthService);

  readonly tees = TEES;
  readonly teeLabel = TEE_LABEL;

  readonly courses = signal<Course[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  // ---- Orden y filtros (mismo patrón que /history) ----
  readonly sort = signal<Sort>('name-asc');
  readonly city = signal('');
  readonly holesFilter = signal<number | null>(null);
  readonly nameQuery = signal('');
  readonly panel = signal<Panel | null>(null);
  readonly sortOpen = signal(false);
  readonly sortOptions: { v: Sort; label: string }[] = [
    { v: 'name-asc', label: 'Nombre A–Z' },
    { v: 'name-desc', label: 'Nombre Z–A' },
    { v: 'city', label: 'Localidad' },
    { v: 'holes-desc', label: 'Más hoyos primero' },
    { v: 'holes-asc', label: 'Menos hoyos primero' },
  ];

  /** Solo localidades con campos registrados, sin duplicados y ordenadas. */
  readonly cities = computed(() => {
    const m = new Map<string, string>();
    for (const c of this.courses()) {
      const city = c.city?.trim();
      if (city) m.set(fold(city), m.get(fold(city)) ?? city);
    }
    return [...m.values()].sort((a, b) => a.localeCompare(b, 'es'));
  });
  /** Opciones de hoyos según los datos reales. */
  readonly holeCounts = computed(() => [...new Set(this.courses().map((c) => c.holes_count))].sort((a, b) => a - b));

  readonly filtersActive = computed(() => !!(this.city() || this.holesFilter() || this.nameQuery().trim()) || this.sort() !== 'name-asc');

  readonly cityPill = computed(() => (this.city() ? `Localidad: ${this.city()}` : 'Localidad'));
  readonly holesPill = computed(() => (this.holesFilter() ? `Hoyos: ${this.holesFilter()}` : 'Hoyos'));
  readonly namePill = computed(() => {
    const q = this.nameQuery().trim();
    return q ? `Nombre: «${q.length > 14 ? q.slice(0, 13) + '…' : q}»` : 'Nombre';
  });

  readonly filtered = computed(() => {
    const city = fold(this.city());
    const holes = this.holesFilter();
    const q = fold(this.nameQuery().trim());
    const list = this.courses().filter(
      (c) => (!city || fold(c.city ?? '') === city) && (!holes || c.holes_count === holes) && (!q || fold(c.name).includes(q)),
    );
    const by = this.sort();
    const cmp = (a: string, b: string) => a.localeCompare(b, 'es');
    return [...list].sort((a, b) => {
      switch (by) {
        case 'name-desc': return cmp(b.name, a.name);
        case 'city': return cmp(a.city ?? '\uffff', b.city ?? '\uffff') || cmp(a.name, b.name);
        case 'holes-desc': return b.holes_count - a.holes_count || cmp(a.name, b.name);
        case 'holes-asc': return a.holes_count - b.holes_count || cmp(a.name, b.name);
        default: return cmp(a.name, b.name);
      }
    });
  });

  // ---- Detalle ----
  readonly selected = signal<Course | null>(null);
  readonly holes = signal<Hole[]>([]);
  readonly holesLoading = signal(false);
  readonly hasSex = computed(() => this.holes().some((h) => h.handicap_index_women != null));
  readonly holesError = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.courses.set(await this.svc.listPublished());
    } catch (e) {
      this.error.set(this.msg(e));
    } finally {
      this.loading.set(false);
    }
  }

  // ---- Popovers: uno a la vez ----
  togglePanel(p: Panel): void {
    this.sortOpen.set(false);
    this.panel.update((cur) => (cur === p ? null : p));
  }

  toggleSort(): void {
    this.panel.set(null);
    this.sortOpen.update((v) => !v);
  }

  pickSort(v: Sort): void {
    this.sort.set(v);
    this.sortOpen.set(false);
  }

  pickCity(c: string): void {
    this.city.set(c);
    this.panel.set(null);
  }

  pickHoles(n: number | null): void {
    this.holesFilter.set(n);
    this.panel.set(null);
  }

  clear(): void {
    this.closeAll();
    this.sort.set('name-asc');
    this.city.set('');
    this.holesFilter.set(null);
    this.nameQuery.set('');
  }

  private closeAll(): void {
    this.panel.set(null);
    this.sortOpen.set(false);
  }

  @HostListener('document:click', ['$event'])
  onDoc(e: Event): void {
    if ((this.panel() || this.sortOpen()) && !(e.target as HTMLElement | null)?.closest('.fwrap')) this.closeAll();
  }

  @HostListener('window:keydown.escape')
  onEsc(): void {
    this.closeAll();
  }

  async open(course: Course): Promise<void> {
    this.closeAll();
    this.selected.set(course);
    this.holes.set([]);
    this.holesError.set(null);
    this.holesLoading.set(true);
    try {
      const holes = await this.svc.getHoles(course.id);
      if (this.selected()?.id === course.id) this.holes.set(holes);
    } catch (e) {
      if (this.selected()?.id === course.id) this.holesError.set(this.msg(e));
    } finally {
      if (this.selected()?.id === course.id) this.holesLoading.set(false);
    }
  }

  close(): void {
    this.selected.set(null);
  }

  /** Edición: reutiliza el formulario de /admin, precargado con el campo (y el hoyo, si se indica). Solo admins. */
  editCourse(c: Course, hole?: number): void {
    void this.router.navigate(['/admin'], { queryParams: { edit: c.id, ...(hole ? { hole } : {}) } });
  }

  ratings(c: Course): { tee: TeeColor; cr: number; slope: number }[] {
    return TEES.flatMap((tee) => {
      const cr = c[`cr_${tee}` as const];
      const slope = c[`slope_${tee}` as const];
      return cr != null && slope != null ? [{ tee, cr, slope }] : [];
    });
  }

  place(c: Course): string {
    return [c.city, c.province].filter(Boolean).join(', ');
  }

  distance(h: Hole, tee: TeeColor): number | null {
    return h[`distance_${tee}` as const];
  }

  parSum(): number {
    return this.holes().reduce((a, h) => a + h.par, 0);
  }

  private msg(e: unknown): string {
    return e instanceof Error ? e.message : 'Error inesperado';
  }
}
