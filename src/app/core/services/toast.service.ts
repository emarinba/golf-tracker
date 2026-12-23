import { Injectable, signal } from '@angular/core';

export interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'error' | 'info';
}

/** Avisos breves y reutilizables. Solo para acciones clave (no para la anotación de cada hoyo). */
@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly toasts = signal<Toast[]>([]);
  private next = 1;

  show(text: string, kind: Toast['kind'] = 'ok', ms = kind === 'error' ? 5500 : 3200): void {
    const id = this.next++;
    this.toasts.update((l) => [...l.slice(-2), { id, text, kind }]); // como mucho 3 a la vez
    setTimeout(() => this.dismiss(id), ms);
  }

  dismiss(id: number): void {
    this.toasts.update((l) => l.filter((t) => t.id !== id));
  }
}
