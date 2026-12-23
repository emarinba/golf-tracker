import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { Avatar, GOLF_ICONS } from '../../shared/avatar';

const NICK_MAX = 30;
const HCP_MIN = -10;
const HCP_MAX = 54;

/** '' → null (limpiar); acepta coma o punto; 'invalid' si no es número o sale del rango. Redondea a 1 decimal. */
function parseHcp(raw: string): number | null | 'invalid' {
  const t = raw.trim().replace(',', '.');
  if (t === '') return null;
  if (!/^[+-]?\d+(\.\d+)?$/.test(t)) return 'invalid';
  const n = Math.round(Number(t) * 10) / 10;
  return Number.isFinite(n) && n >= HCP_MIN && n <= HCP_MAX ? n : 'invalid';
}

@Component({
  selector: 'app-profile',
  imports: [FormsModule, Avatar],
  templateUrl: './profile.html',
  styleUrl: './profile.scss',
})
export class Profile {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly icons = GOLF_ICONS;
  readonly nickMax = NICK_MAX;

  /** Valor del input (null = aún sin tocar: se muestra el guardado). */
  private readonly draft = signal<string | null>(null);
  readonly nick = computed(() => this.draft() ?? this.auth.nickname() ?? '');
  readonly dirty = computed(() => this.nick().trim() !== (this.auth.nickname() ?? ''));
  readonly canSave = computed(() => this.dirty() && this.nick().trim().length <= NICK_MAX && !this.saving());

  /** Hándicap de referencia: borrador (null = mostrar el guardado). */
  private readonly hcpDraft = signal<string | null>(null);
  readonly hcpText = computed(() => this.hcpDraft() ?? this.fmtHcp(this.auth.handicapIndex()));
  private readonly hcpParsed = computed(() => parseHcp(this.hcpText()));
  readonly hcpInvalid = computed(() => this.hcpParsed() === 'invalid');
  readonly hcpDirty = computed(() => {
    const p = this.hcpParsed();
    return p !== 'invalid' && p !== this.auth.handicapIndex();
  });
  readonly canSaveHcp = computed(() => this.hcpDirty() && !this.hcpInvalid() && !this.saving());
  readonly hcpMin = HCP_MIN;
  readonly hcpMax = HCP_MAX;

  readonly saving = signal(false);
  readonly status = signal<{ kind: 'ok' | 'err' | 'local'; text: string } | null>(null);
  /** Bloque donde se muestra `status`. */
  readonly statusScope = signal<'datos' | 'jugador'>('datos');
  readonly pickerOpen = signal(false);

  readonly memberSince = computed(() => {
    const iso = this.auth.user()?.created_at;
    if (!iso) return null;
    const txt = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' }).format(new Date(iso));
    return txt.charAt(0).toUpperCase() + txt.slice(1);
  });

  private fmtHcp(n: number | null): string {
    return n === null ? '' : String(n).replace('.', ',');
  }

  setHcp(v: string): void {
    this.hcpDraft.set(v);
    this.status.set(null);
  }

  async saveHcp(): Promise<void> {
    const v = this.hcpParsed();
    if (!this.canSaveHcp() || v === 'invalid') return;
    this.saving.set(true);
    this.status.set(null);
    const res = await this.auth.saveProfile({ handicap_index: v });
    this.saving.set(false);
    this.statusScope.set('jugador');
    this.report(res, v === null ? 'Hándicap de referencia eliminado.' : 'Hándicap de referencia guardado.');
    if (!res.error) this.hcpDraft.set(null);
  }

  setNick(v: string): void {
    this.draft.set(v);
    this.status.set(null);
  }

  async saveNick(): Promise<void> {
    if (!this.canSave()) return;
    this.saving.set(true);
    this.status.set(null);
    const value = this.nick().trim();
    this.statusScope.set('datos');
    const res = await this.auth.saveProfile({ nickname: value || null });
    this.saving.set(false);
    this.report(res, 'Nombre guardado.');
    if (!res.error) this.draft.set(null);
  }

  async pick(type: 'google' | 'initials' | 'icon', key: string | null = null): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.status.set(null);
    this.statusScope.set('datos');
    const res = await this.auth.saveProfile({ avatar_type: type, avatar_key: key });
    this.saving.set(false);
    this.report(res, 'Avatar actualizado.');
    if (!res.error) this.pickerOpen.set(false);
  }

  private report(res: { error: string | null; local: boolean }, okText: string): void {
    if (res.error) this.status.set({ kind: 'err', text: `No se pudo guardar: ${res.error}` });
    else if (res.local) this.status.set({ kind: 'local', text: `${okText} (guardado solo en este dispositivo).` });
    else this.toast.show(okText);
  }

  async signOut(): Promise<void> {
    const err = await this.auth.signOut();
    if (err) this.status.set({ kind: 'err', text: err });
    else await this.router.navigateByUrl('/');
  }
}
