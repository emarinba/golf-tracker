import { Injectable, inject } from '@angular/core';
import { Round } from '../models/round';
import { RoundsService } from './rounds.service';
import { ToastService } from './toast.service';

/** Datos básicos de una partida para redactar el mensaje de compartir. */
export interface ShareInfo {
  course: string;
  date: string;
  gross?: number | null;
  pts?: number | null;
}

/** Lógica única del enlace público /s/:code (la usan el resumen de partida y las fichas del listado). */
@Injectable({ providedIn: 'root' })
export class ShareService {
  private readonly rounds = inject(RoundsService);
  private readonly toast = inject(ToastService);

  /** URL pública si el enlace está activo; null si no. */
  urlOf(r: Pick<Round, 'share_code' | 'share_enabled'> | null | undefined): string | null {
    return r?.share_enabled && r.share_code ? `${window.location.origin}/s/${r.share_code}` : null;
  }

  /** Datos básicos para el mensaje (campo, fecha y, si hay golpes anotados, golpes y puntos). */
  infoOf(r: Pick<Round, 'created_at' | 'courses' | 'name'>, st?: { gross: number; stableford: number; done: number } | null): ShareInfo {
    const date = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(r.created_at));
    const has = !!st && st.done > 0;
    return { course: r.courses?.name ?? 'golf', date, gross: has ? st!.gross : null, pts: has ? st!.stableford : null };
  }

  get canNativeShare(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  }

  private detail(i: ShareInfo): string {
    const res = i.gross != null ? ` · ${i.gross} golpes${i.pts != null ? ` · ${i.pts} pts Hcp` : ''}` : '';
    return `${[i.course, i.date].filter(Boolean).join(' · ')}${res}`;
  }

  /** Mensaje del enlace público de solo lectura. */
  shareMessage(i: ShareInfo): { title: string; text: string } {
    return { title: 'Partida en Golfty', text: `Alguien quiere compartir esta partida contigo en Golfty.\n${this.detail(i)}` };
  }

  /** Mensaje de la transferencia: copia de un solo uso. */
  transferMessage(i: ShareInfo): { title: string; text: string } {
    return { title: 'Añade esta partida a tu histórico en Golfty', text: `Te copio esta partida de Golfty para que la añadas a tu histórico (enlace de un solo uso, caduca en 7 días).\n${this.detail(i)}` };
  }

  /**
   * Menú nativo de compartir si existe; si el usuario cancela, no hace nada (sin error falso); si no hay soporte
   * o falla, copia «texto + URL» al portapapeles. Devuelve qué pasó.
   */
  async deliver(msg: { title: string; text: string }, url: string): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
    if (this.canNativeShare) {
      try {
        await navigator.share({ title: msg.title, text: msg.text, url });
        return 'shared';
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
        console.warn('[Golfty] navigator.share falló; se copia al portapapeles', e);
      }
    }
    return (await this.copy(`${msg.text}\n${url}`)) ? 'copied' : 'failed';
  }

  private notify(res: 'shared' | 'copied' | 'cancelled' | 'failed', okText: string): void {
    if (res === 'shared') this.toast.show('Enlace compartido');
    else if (res === 'copied') this.toast.show(okText);
    else if (res === 'failed') this.toast.show('No se pudo compartir ni copiar: usa «Copiar enlace»', 'error');
  }

  /** «Compartir…» explícito con un enlace público ya activo. */
  async sendLink(url: string, info: ShareInfo): Promise<void> {
    this.notify(await this.deliver(this.shareMessage(info), url), 'Mensaje y enlace copiados');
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
  async setShare(roundId: string, enabled: boolean, info?: ShareInfo): Promise<{ share_code: string | null; share_enabled: boolean } | null> {
    try {
      const res = await this.rounds.setShare(roundId, enabled);
      if (!enabled) this.toast.show('Enlace desactivado', 'info');
      else {
        const url = this.urlOf(res) ?? '';
        const out = await this.deliver(this.shareMessage(info ?? { course: 'golf', date: '' }), url);
        if (out === 'cancelled') this.toast.show('Enlace activado (no se envió)', 'info');
        else this.notify(out, 'Enlace copiado');
      }
      return res;
    } catch (e) {
      this.toast.show(e instanceof Error ? e.message : 'No se pudo compartir.', 'error');
      return null;
    }
  }

  /** Genera un código de transferencia (un solo uso, 7 días) y copia su enlace /claim/:code. */
  async transfer(roundId: string, info?: ShareInfo): Promise<void> {
    try {
      const { code } = await this.rounds.createTransfer(roundId);
      const url = `${window.location.origin}/claim/${code}`;
      const out = await this.deliver(this.transferMessage(info ?? { course: 'golf', date: '' }), url);
      if (out === 'cancelled') this.toast.show('Enlace de transferencia creado (no se envió)', 'info');
      else this.notify(out, 'Enlace de transferencia copiado (un solo uso, caduca en 7 días)');
    } catch (e) {
      this.toast.show(e instanceof Error ? e.message : 'No se pudo generar la transferencia.', 'error');
    }
  }

  async copyLink(url: string): Promise<void> {
    if (await this.copy(url)) this.toast.show('Enlace copiado');
    else this.toast.show('No se pudo copiar: selecciónalo y cópialo', 'error');
  }
}
