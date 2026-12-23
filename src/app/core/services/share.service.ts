import { Injectable, inject } from '@angular/core';
import { Round } from '../models/round';
import { RoundsService } from './rounds.service';
import { ToastService } from './toast.service';

/** Lógica única del enlace público /s/:code (la usan el resumen de partida y las fichas del listado). */
@Injectable({ providedIn: 'root' })
export class ShareService {
  private readonly rounds = inject(RoundsService);
  private readonly toast = inject(ToastService);

  /** URL pública si el enlace está activo; null si no. */
  urlOf(r: Pick<Round, 'share_code' | 'share_enabled'> | null | undefined): string | null {
    return r?.share_enabled && r.share_code ? `${window.location.origin}/s/${r.share_code}` : null;
  }

  /** Copia al portapapeles; si el navegador no deja, prueba el método clásico. Devuelve si se logró. */
  async copy(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch {
        return false;
      }
    }
  }

  /**
   * Activa (genera si hace falta y copia) o desactiva el enlace. Muestra el toast correspondiente.
   * Devuelve el nuevo estado, o null si falló (ya avisado con un toast de error).
   */
  async setShare(roundId: string, enabled: boolean): Promise<{ share_code: string | null; share_enabled: boolean } | null> {
    try {
      const res = await this.rounds.setShare(roundId, enabled);
      if (!enabled) this.toast.show('Enlace desactivado', 'info');
      else if (await this.copy(this.urlOf(res) ?? '')) this.toast.show('Enlace copiado');
      else this.toast.show('Enlace creado, pero no se pudo copiar', 'info');
      return res;
    } catch (e) {
      this.toast.show(e instanceof Error ? e.message : 'No se pudo compartir.', 'error');
      return null;
    }
  }

  /** Genera un código de transferencia (un solo uso, 7 días) y copia su enlace /claim/:code. */
  async transfer(roundId: string): Promise<void> {
    try {
      const { code } = await this.rounds.createTransfer(roundId);
      const url = `${window.location.origin}/claim/${code}`;
      if (await this.copy(url)) this.toast.show('Enlace de transferencia copiado (un solo uso, caduca en 7 días)');
      else this.toast.show('Enlace creado, pero no se pudo copiar', 'info');
    } catch (e) {
      this.toast.show(e instanceof Error ? e.message : 'No se pudo generar la transferencia.', 'error');
    }
  }

  async copyLink(url: string): Promise<void> {
    if (await this.copy(url)) this.toast.show('Enlace copiado');
    else this.toast.show('No se pudo copiar: selecciónalo y cópialo', 'error');
  }
}
