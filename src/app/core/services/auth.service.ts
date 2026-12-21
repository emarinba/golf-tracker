import { Injectable, computed, inject, signal } from '@angular/core';
import { Session } from '@supabase/supabase-js';
import { SupabaseService } from './supabase.service';

export interface Profile {
  id: string;
  is_admin: boolean;
  [key: string]: unknown;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly supabase = inject(SupabaseService).client;

  private readonly _session = signal<Session | null>(null);
  private readonly _profile = signal<Profile | null>(null);
  private readonly _ready = signal(false);
  private readonly _profileError = signal<string | null>(null);

  readonly session = this._session.asReadonly();
  readonly profile = this._profile.asReadonly();
  /** true cuando ya se conoce la sesión y (si la hay) el perfil. */
  readonly ready = this._ready.asReadonly();
  /** Motivo por el que no se pudo cargar el perfil (RLS, fila inexistente, red…). */
  readonly profileError = this._profileError.asReadonly();
  readonly user = computed(() => this._session()?.user ?? null);
  readonly email = computed(() => this.user()?.email ?? null);
  readonly isAdmin = computed(() => this._profile()?.is_admin === true);

  private profileUserId: string | null = null;
  private profileLoad: Promise<void> = Promise.resolve();

  constructor() {
    this.profileLoad = this.supabase.auth
      .getSession()
      .then(async ({ data }) => {
        this._session.set(data.session);
        await this.loadProfile(data.session?.user.id ?? null);
      })
      .catch(() => undefined)
      .finally(() => this._ready.set(true));

    // Sin await en el callback (recomendado por supabase-js); la carga va diferida.
    this.supabase.auth.onAuthStateChange((event, session) => {
      this._session.set(session);
      if (event === 'INITIAL_SESSION') return; // ya gestionado arriba
      const uid = session?.user.id ?? null;
      setTimeout(() => {
        this.profileLoad = this.loadProfile(uid);
      }, 0);
    });
  }

  /** Espera a conocer sesión y perfil (para guards). */
  async whenReady(): Promise<void> {
    await this.profileLoad;
  }

  /** Fuerza una nueva consulta del perfil (p. ej. botón «Reintentar»). */
  reloadProfile(): Promise<void> {
    this.profileUserId = null;
    this.profileLoad = this.loadProfile(this._session()?.user.id ?? null);
    return this.profileLoad;
  }

  private async loadProfile(uid: string | null): Promise<void> {
    if (uid === this.profileUserId) return;
    this.profileUserId = uid;
    this._profileError.set(null);
    if (!uid) {
      this._profile.set(null);
      return;
    }
    try {
      const { data, error } = await this.supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
      if (this.profileUserId !== uid) return; // cambió el usuario mientras cargaba
      if (error) {
        this.fail(uid, `${error.code ? error.code + ': ' : ''}${error.message}`);
      } else if (!data) {
        this.fail(uid, `no hay ninguna fila en profiles con id = ${uid} (o RLS no permite leerla).`);
      } else {
        this._profile.set(data as Profile);
      }
    } catch (e) {
      if (this.profileUserId === uid) this.fail(uid, e instanceof Error ? e.message : 'error de red');
    }
  }

  private fail(uid: string, reason: string): void {
    console.error('[AuthService] No se pudo cargar el perfil:', reason);
    this._profile.set(null);
    this._profileError.set(`No se pudo cargar tu perfil: ${reason}`);
    this.profileUserId = null; // permite reintentar en el siguiente evento
  }

  async signIn(email: string, password: string): Promise<string | null> {
    const { error } = await this.supabase.auth.signInWithPassword({ email, password });
    return error?.message ?? null;
  }

  /** Devuelve error, y si hace falta confirmar el email (no se crea sesión). */
  async signUp(email: string, password: string): Promise<{ error: string | null; needsConfirmation: boolean }> {
    const { data, error } = await this.supabase.auth.signUp({ email, password });
    return { error: error?.message ?? null, needsConfirmation: !error && !data.session };
  }

  async signOut(): Promise<string | null> {
    const { error } = await this.supabase.auth.signOut();
    return error?.message ?? null;
  }
}
