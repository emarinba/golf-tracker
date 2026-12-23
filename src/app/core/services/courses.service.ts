import { Injectable, inject } from '@angular/core';
import { PostgrestError } from '@supabase/supabase-js';
import { Course, CourseInput, Hole, HoleInput } from '../models/course';
import { SupabaseService } from './supabase.service';

function unwrap<T>(res: { data: T | null; error: PostgrestError | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

/** `par_total` es integer NOT NULL: si no es un entero positivo válido, 36 (9 hoyos) o 72 (18). Nunca null/NaN. */
export function safePar(par: unknown, holes: number | null | undefined): number {
  const n = typeof par === 'number' ? par : Number(par);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : holes === 9 ? 36 : 72;
}

@Injectable({ providedIn: 'root' })
export class CoursesService {
  private readonly db = inject(SupabaseService).client;

  /** Campos publicados (público, /courses). */
  async listPublished(): Promise<Course[]> {
    return unwrap(await this.db.from('courses').select('*').eq('is_published', true).order('name'));
  }

  /** «Campo rápido»: solo nombre y 9/18 hoyos, sin publicar. Puede fallar si el usuario no tiene permiso de INSERT. */
  async createQuick(name: string, holes: 9 | 18, parTotal?: number | null): Promise<Course> {
    // `par_total` es NOT NULL en BD: nunca se envía vacío (suma de pares conocida o 72/36 por defecto).
    const par = safePar(parTotal, holes);
    const input = {
      name, city: null, province: null, country: null, holes_count: holes, par_total: par, is_published: false,
      cr_white: null, cr_yellow: null, cr_blue: null, cr_red: null, slope_white: null, slope_yellow: null, slope_blue: null, slope_red: null,
    } as CourseInput;
    const { data, error } = await this.db.from('courses').insert(input).select().single();
    if (error) {
      console.error('[Golfty] createQuick', error);
      throw new Error(/row-level|policy|permission/i.test(error.message) ? 'Tu cuenta no puede crear campos. Elige uno existente o pide al administrador que lo cree.' : error.message);
    }
    return data as Course;
  }

  /** Todos los campos, incluidos borradores (admin). */
  async listAll(): Promise<Course[]> {
    return unwrap(await this.db.from('courses').select('*').order('name'));
  }

  async getCourse(id: string): Promise<Course> {
    return unwrap(await this.db.from('courses').select('*').eq('id', id).single());
  }

  async createCourse(input: CourseInput): Promise<Course> {
    return unwrap(await this.db.from('courses').insert({ ...input, par_total: safePar(input.par_total, input.holes_count) }).select().single());
  }

  async updateCourse(id: string, patch: Partial<CourseInput>): Promise<Course> {
    // Si el parche toca `par_total`, se normaliza; si no lo trae, no se envía (no se pisa con null).
    const body = 'par_total' in patch ? { ...patch, par_total: safePar(patch.par_total, patch.holes_count) } : patch;
    return unwrap(await this.db.from('courses').update(body).eq('id', id).select().single());
  }

  async setPublished(id: string, isPublished: boolean): Promise<void> {
    unwrap(await this.db.from('courses').update({ is_published: isPublished }).eq('id', id).select('id').single());
  }

  /** Borra los hoyos y después el campo (no depende de ON DELETE CASCADE). */
  async deleteCourse(id: string): Promise<void> {
    const h = await this.db.from('holes').delete().eq('course_id', id);
    if (h.error) throw new Error(h.error.message);
    const c = await this.db.from('courses').delete().eq('id', id);
    if (c.error) throw new Error(c.error.message);
  }

  private sexColumns?: Promise<boolean>;

  /** ¿Existen en BD handicap_index_men / handicap_index_women? (migración opcional). */
  supportsSexIndex(): Promise<boolean> {
    this.sexColumns ??= Promise.resolve(
      this.db.from('holes').select('handicap_index_men, handicap_index_women').limit(1),
    ).then((r) => !r.error);
    return this.sexColumns;
  }

  async getHoles(courseId: string): Promise<Hole[]> {
    return unwrap(await this.db.from('holes').select('*').eq('course_id', courseId).order('hole_number'));
  }

  /** Crea hoyos en lote. */
  async createHoles(courseId: string, holes: HoleInput[]): Promise<Hole[]> {
    if (holes.length === 0) return [];
    const rows = holes.map(({ id: _id, ...h }) => ({ ...h, course_id: courseId }));
    return unwrap(await this.db.from('holes').insert(rows).select());
  }

  /** Actualiza en lote los hoyos con `id` (upsert por clave primaria). */
  async updateHoles(courseId: string, holes: (HoleInput & { id: string })[]): Promise<Hole[]> {
    if (holes.length === 0) return [];
    const rows = holes.map((h) => ({ ...h, course_id: courseId }));
    return unwrap(await this.db.from('holes').upsert(rows, { onConflict: 'id' }).select());
  }

  /** Guarda un conjunto mixto: actualiza los existentes e inserta los nuevos. */
  async saveHoles(courseId: string, holes: HoleInput[]): Promise<void> {
    const existing = holes.filter((h): h is HoleInput & { id: string } => !!h.id);
    const fresh = holes.filter((h) => !h.id);
    await this.updateHoles(courseId, existing);
    await this.createHoles(courseId, fresh);
  }
}
