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

  readonly session = this._session.asReadonly();
  readonly profile = this._profile.asReadonly();
  /** true cuando ya se conoce la sesión y (si la hay) el perfil. */
  readonly ready = this._ready.asReadonly();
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

  private async loadProfile(uid: string | null): Promise<void> {
    if (uid === this.profileUserId) return;
    this.profileUserId = uid;
    if (!uid) {
      this._profile.set(null);
      return;
    }
    const { data, error } = await this.supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
    if (this.profileUserId !== uid) return; // cambió el usuario mientras cargaba
    this._profile.set(error ? null : (data as Profile | null));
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
