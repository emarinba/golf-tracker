import { Injectable, computed, inject, signal } from '@angular/core';
import { Session } from '@supabase/supabase-js';
import { safeInternalPath } from '../utils/safe-path';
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
  private readonly _sessionChecked = signal(false);
  private readonly _oauthError = signal<string | null>(null);
  private readonly _profileError = signal<string | null>(null);

  readonly session = this._session.asReadonly();
  readonly profile = this._profile.asReadonly();
  /** true cuando ya se conoce la sesión y (si la hay) el perfil. */
  readonly ready = this._ready.asReadonly();
  /** Error devuelto por Google/Supabase al volver del flujo OAuth (si lo hubo). */
  readonly oauthError = this._oauthError.asReadonly();
  /** true hasta que se sabe si hay sesión guardada (no espera al perfil). */
  readonly loading = computed(() => !this._sessionChecked());
  /** Motivo por el que no se pudo cargar el perfil (RLS, fila inexistente, red…). */
  readonly profileError = this._profileError.asReadonly();
  readonly user = computed(() => this._session()?.user ?? null);
  readonly email = computed(() => this.user()?.email ?? null);
  readonly isAdmin = computed(() => this._profile()?.is_admin === true);

  private profileUserId: string | null = null;
  private profileLoad: Promise<void> = Promise.resolve();
  private sessionLoad: Promise<void> = Promise.resolve();

  constructor() {
    // Restaurar sesión (también procesa el retorno de OAuth) y, después, el perfil.
    // Las rutas de acceso solo esperan a la sesión; el perfil sigue cargando en segundo plano.
    let resolveSession!: () => void;
    this.sessionLoad = new Promise<void>((r) => (resolveSession = r));
    this.profileLoad = this.supabase.auth
      .getSession()
      .then(async ({ data }) => {
        this._session.set(data.session);
        this.cleanOAuthUrl();
        this._sessionChecked.set(true);
        resolveSession();
        await this.loadProfile(data.session?.user.id ?? null);
      })
      .catch(() => undefined)
      .finally(() => {
        this._sessionChecked.set(true);
        resolveSession();
        this._ready.set(true);
      });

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

  /**
   * Tras volver de Google, supabase-js (detectSessionInUrl) consume `#access_token=…`
   * o `?code=…`. Si algo quedara en la barra de direcciones, lo quitamos con
   * replaceState (sin recargar ni añadir entrada al historial). También recoge el error
   * de OAuth, si lo hay, para mostrarlo en /auth. Es idempotente: se puede llamar siempre.
   */
  cleanOAuthUrl(): void {
    if (typeof window === 'undefined') return;
    const { hash, search, pathname } = window.location;
    const h = new URLSearchParams(hash.replace(/^#/, ''));
    const q = new URLSearchParams(search);
    const hashKeys = ['access_token', 'refresh_token', 'provider_token', 'provider_refresh_token', 'expires_in', 'expires_at', 'token_type', 'type', 'error', 'error_code', 'error_description'];
    const queryKeys = ['code', 'error', 'error_code', 'error_description'];
    const dirtyHash = hashKeys.some((k) => h.has(k));
    const dirtyQuery = queryKeys.some((k) => q.has(k));
    if (!dirtyHash && !dirtyQuery) return;

    const err = h.get('error_description') ?? q.get('error_description');
    if (err) this._oauthError.set(`No se pudo iniciar sesión con Google: ${err}`);

    queryKeys.forEach((k) => q.delete(k));
    const qs = q.toString();
    window.history.replaceState(window.history.state, '', pathname + (qs ? `?${qs}` : ''));
  }

  /** Espera solo a saber si hay sesión (guards de acceso y landing). */
  async whenSession(): Promise<void> {
    await this.sessionLoad;
  }

  /** Espera a conocer sesión y perfil (guard de admin). */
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
    this.localExtra.set(this.readLocal(uid));
    this._profileError.set(null);
    if (!uid) {
      this._profile.set(null);
      return;
    }
    try {
      // Un usuario recién creado (p. ej. con Google) puede tardar un instante en tener
      // su fila en profiles (trigger): reintentamos unas veces antes de dar error.
      const maxAttempts = 4;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const { data, error } = await this.supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
        if (this.profileUserId !== uid) return; // cambió el usuario mientras cargaba
        if (error) {
          this.fail(uid, `${error.code ? error.code + ': ' : ''}${error.message}`);
          return;
        }
        if (data) {
          this._profile.set(data as Profile);
          return;
        }
        if (attempt < maxAttempts) await new Promise((r) => setTimeout(r, 700));
      }
      if (this.profileUserId === uid) {
        this.fail(uid, `no hay ninguna fila en profiles con id = ${uid} (o RLS no permite leerla).`);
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

  /**
   * Inicia sesión con Google (redirige al navegador). Devuelve un mensaje si falla.
   * `redirectPath` es la ruta interna a la que volver (por defecto /round).
   * La URL resultante debe estar en Supabase → Authentication → URL Configuration → Redirect URLs.
   */
  async signInWithGoogle(redirectPath = '/round'): Promise<string | null> {
    const path = safeInternalPath(redirectPath, '/round');
    const { error } = await this.supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + path },
    });
    return error?.message ?? null;
  }

  // ---- Perfil visible: nombre y avatar ----

  /** Nombre visible: nickname guardado (BD o dispositivo) o la parte local del email. */
  readonly nickname = computed(() => {
    const n = this.profileValue('nickname');
    return typeof n === 'string' && n.trim() ? n.trim() : null;
  });
  readonly displayName = computed(() => this.nickname() ?? this.email()?.split('@')[0] ?? 'Jugador');
  readonly avatarType = computed<'google' | 'initials' | 'icon'>(() => {
    const t = this.profileValue('avatar_type');
    return t === 'google' || t === 'icon' ? t : 'initials';
  });
  readonly avatarKey = computed(() => {
    const k = this.profileValue('avatar_key');
    return typeof k === 'string' ? k : null;
  });
  /** Foto de la cuenta de Google, si existe. */
  readonly googleAvatar = computed<string | null>(() => {
    const m = this.user()?.user_metadata as Record<string, unknown> | undefined;
    const url = m?.['avatar_url'] ?? m?.['picture'];
    return typeof url === 'string' && url ? url : null;
  });

  /**
   * Hándicap de referencia del jugador (perfil, BD o dispositivo). null si no hay valor válido.
   * Precedencia en la app: hándicap propio de la partida > este valor > sin valor (nunca NaN).
   */
  readonly handicapIndex = computed<number | null>(() => {
    const raw = this.profileValue('handicap_index');
    if (raw === null || raw === undefined || raw === '') return null;
    const n = typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  });

  /** Ajustes locales (si la BD aún no tiene las columnas) por usuario. */
  private readonly localExtra = signal<Record<string, unknown>>({});

  private profileValue(key: string): unknown {
    const p = this._profile();
    const v = p?.[key];
    return v !== undefined && v !== null && v !== '' ? v : this.localExtra()[key];
  }

  private readLocal(uid: string | null): Record<string, unknown> {
    if (!uid) return {};
    try {
      return JSON.parse(localStorage.getItem(`golfty.profile.${uid}`) ?? '{}') as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  /**
   * Guarda nickname/avatar en `profiles`. Si faltan las columnas (migración sin ejecutar) o la BD no deja
   * actualizar, se guarda en este dispositivo y se avisa con `local: true` (nunca rompe el perfil).
   */
  async saveProfile(patch: { nickname?: string | null; avatar_type?: string; avatar_key?: string | null; handicap_index?: number | null }): Promise<{ error: string | null; local: boolean }> {
    const uid = this.user()?.id;
    if (!uid) return { error: 'No hay sesión activa.', local: false };
    const keepLocal = (reason: string) => {
      console.warn('[AuthService] perfil guardado solo en este dispositivo:', reason);
      const merged = { ...this.readLocal(uid), ...patch };
      try {
        localStorage.setItem(`golfty.profile.${uid}`, JSON.stringify(merged));
      } catch {
        /* almacenamiento no disponible */
      }
      this.localExtra.set(merged);
      return { error: null, local: true };
    };
    const { data, error } = await this.supabase.from('profiles').update(patch).eq('id', uid).select('id');
    if (error) {
      if (/column|schema cache|PGRST204|42703/i.test(`${error.code ?? ''} ${error.message}`)) return keepLocal(error.message);
      console.error('[AuthService] saveProfile', error);
      return { error: error.message, local: false };
    }
    if (!data?.length) return keepLocal('0 filas actualizadas (¿falta política RLS de UPDATE en profiles?)');
    this._profile.update((p) => (p ? { ...p, ...patch } : p));
    // Ya está en BD: se descartan copias locales antiguas de esos campos para que no resuciten valores viejos.
    const stale = this.readLocal(uid);
    const keys = Object.keys(patch);
    if (keys.some((k) => k in stale)) {
      for (const k of keys) delete stale[k];
      try {
        localStorage.setItem(`golfty.profile.${uid}`, JSON.stringify(stale));
      } catch {
        /* almacenamiento no disponible */
      }
      this.localExtra.set(stale);
    }
    return { error: null, local: false };
  }

  async signOut(): Promise<string | null> {
    const { error } = await this.supabase.auth.signOut();
    return error?.message ?? null;
  }
}
