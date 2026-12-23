import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { Avatar, GOLF_ICONS } from '../../shared/avatar';

const NICK_MAX = 30;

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

  readonly saving = signal(false);
  readonly status = signal<{ kind: 'ok' | 'err' | 'local'; text: string } | null>(null);
  readonly pickerOpen = signal(false);

  readonly memberSince = computed(() => {
    const iso = this.auth.user()?.created_at;
    if (!iso) return null;
    const txt = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' }).format(new Date(iso));
    return txt.charAt(0).toUpperCase() + txt.slice(1);
  });

  setNick(v: string): void {
    this.draft.set(v);
    this.status.set(null);
  }

  async saveNick(): Promise<void> {
    if (!this.canSave()) return;
    this.saving.set(true);
    this.status.set(null);
    const value = this.nick().trim();
    const res = await this.auth.saveProfile({ nickname: value || null });
    this.saving.set(false);
    this.report(res, 'Nombre guardado.');
    if (!res.error) this.draft.set(null);
  }

  async pick(type: 'google' | 'initials' | 'icon', key: string | null = null): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.status.set(null);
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
