import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { APP_NAME } from './app.config';
import { AuthService } from './core/services/auth.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly appName = APP_NAME;
  readonly links = computed(() => [
    { path: '/home', label: 'Inicio' },
    { path: '/courses', label: 'Campos' },
    { path: '/round', label: 'Ronda' },
    { path: '/auth', label: 'Cuenta' },
    ...(this.auth.isAdmin() ? [{ path: '/admin', label: 'Admin' }] : []),
  ]);

  async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigateByUrl('/home');
  }
}
