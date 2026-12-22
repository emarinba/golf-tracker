import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Course, Hole, TEES, TEE_LABEL, TeeColor } from '../../core/models/course';
import { CoursesService } from '../../core/services/courses.service';

@Component({
  selector: 'app-courses',
  templateUrl: './courses.html',
  styleUrl: './courses.scss',
})
export class Courses implements OnInit {
  private readonly svc = inject(CoursesService);

  readonly tees = TEES;
  readonly teeLabel = TEE_LABEL;

  readonly courses = signal<Course[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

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

  async open(course: Course): Promise<void> {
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
