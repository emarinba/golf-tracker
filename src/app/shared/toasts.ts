import { Component, inject } from '@angular/core';
import { ToastService } from '../core/services/toast.service';

/** Contenedor global de toasts: bajo la cabecera, centrado, sin tapar la píldora inferior. */
@Component({
  selector: 'app-toasts',
  template: `
    <div class="toasts" aria-live="polite" aria-atomic="false">
      @for (t of svc.toasts(); track t.id) {
        <div class="toast" [class.error]="t.kind === 'error'" [class.info]="t.kind === 'info'" [attr.role]="t.kind === 'error' ? 'alert' : 'status'">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            @if (t.kind === 'error') { <circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16h.01" /> } @else if (t.kind === 'info') { <circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /> } @else { <path d="m5 12 5 5 9-10" /> }
          </svg>
          <span class="txt">{{ t.text }}</span>
          <button type="button" class="x" (click)="svc.dismiss(t.id)" aria-label="Cerrar aviso">×</button>
        </div>
      }
    </div>
  `,
  styles: `
    .toasts { position: fixed; z-index: 60; left: 0; right: 0; top: calc(4.25rem + env(safe-area-inset-top)); display: flex; flex-direction: column; align-items: center; gap: 0.5rem; padding: 0 0.75rem; pointer-events: none; }
    .toast { pointer-events: auto; display: flex; align-items: center; gap: 0.5rem; max-width: min(26rem, 100%); padding: 0.55rem 0.5rem 0.55rem 0.875rem; font-size: 0.875rem; font-weight: 600; color: #fff;
      background: #14532d; border-radius: 9999px; box-shadow: 0 10px 28px rgba(15, 31, 23, 0.3); animation: in 0.22s ease-out; }
    .toast.error { background: #9f1239; }
    .toast.info { background: #334155; }
    .txt { min-width: 0; overflow-wrap: anywhere; }
    .x { flex: 0 0 auto; width: 1.5rem; height: 1.5rem; padding: 0; font: inherit; font-size: 1.125rem; line-height: 1; color: inherit; opacity: 0.8; background: none; border: 0; border-radius: 50%; cursor: pointer; &:hover { opacity: 1; background: rgba(255, 255, 255, 0.15); } }
    @keyframes in { from { opacity: 0; transform: translateY(-8px); } to { opacity: 1; transform: none; } }
    @media (prefers-reduced-motion: reduce) { .toast { animation: none; } }
  `,
})
export class Toasts {
  readonly svc = inject(ToastService);
}
