import { Component, HostListener, computed, effect, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { APP_NAME } from './app.config';
import { AuthService } from './core/services/auth.service';
import { UiService } from './core/services/ui.service';
import { Avatar } from './shared/avatar';
import { Toasts } from './shared/toasts';

interface NavItem {
  path: string;
  label: string;
  /** Trazado SVG (viewBox 24, trazo). */
  d: string;
}

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Avatar, Toasts],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  readonly auth = inject(AuthService);
  readonly ui = inject(UiService);
  private readonly router = inject(Router);

  readonly appName = APP_NAME;

  /** En partida, la navegación inferior solo aparece al hacer scroll hacia abajo o al llegar al final. */
  readonly navShown = signal(false);

  /** Menú de perfil de la cabecera. */
  readonly menuOpen = signal(false);

  toggleMenu(e: Event): void {
    e.stopPropagation();
    this.menuOpen.update((v) => !v);
  }

  @HostListener('document:click')
  onDocClick(): void {
    if (this.menuOpen()) this.menuOpen.set(false);
  }

  @HostListener('window:keydown.escape')
  onEsc(): void {
    this.menuOpen.set(false);
  }
  private lastY = 0;

  @HostListener('window:scroll')
  onScroll(): void {
    if (!this.ui.focus()) return;
    const doc = document.documentElement;
    const y = window.scrollY;
    const max = doc.scrollHeight - window.innerHeight;
    if (max <= 8) this.navShown.set(false); // todo cabe: la partida manda
    else if (y >= max - 8) this.navShown.set(true);
    else if (y > this.lastY + 4 && y > 24) this.navShown.set(true);
    else if (y < this.lastY - 4) this.navShown.set(false);
    this.lastY = y;
  }

  readonly links = computed<NavItem[]>(() => [
    { path: '/round', label: 'Partida', d: 'M8 21h8M12 21V3M12 3l7 3.5L12 10' },
    { path: '/history', label: 'Histórico', d: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z' },
    { path: '/evolution', label: 'Evolución', d: 'M3 20h18M6 16l4-5 4 3 5-8' },
    { path: '/courses', label: 'Campos', d: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2ZM9 4v14M15 6v14' },
    { path: '/profile', label: 'Perfil', d: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4 21c0-4 4-6 8-6s8 2 8 6' },
    ...(this.auth.isAdmin()
      ? [{ path: '/admin', label: 'Admin', d: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z' }]
      : []),
  ]);

  constructor() {
    effect(() => {
      this.ui.focus();
      this.navShown.set(false);
      this.lastY = window.scrollY;
    });
    // El router puede reescribir la URL inicial con el fragmento de OAuth: lo limpiamos al terminar cada navegación.
    this.router.events.subscribe((e) => {
      if (e instanceof NavigationEnd) this.auth.cleanOAuthUrl();
    });
    // Si la sesión se pierde (expiración, otra pestaña), fuera de las zonas internas.
    effect(() => {
      if (!this.auth.loading() && !this.auth.user()) {
        const url = this.router.url;
        if (url !== '/' && !url.startsWith('/auth')) void this.router.navigateByUrl('/');
      }
    });
  }

  async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigateByUrl('/');
  }
}
