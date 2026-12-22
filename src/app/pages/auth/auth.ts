import { Component, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { safeInternalPath } from '../../core/utils/safe-path';

@Component({
  selector: 'app-auth',
  imports: [FormsModule, RouterLink],
  templateUrl: './auth.html',
  styleUrl: './auth.scss',
})
export class Auth {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly redirect = safeInternalPath(this.route.snapshot.queryParamMap.get('redirect'));

  readonly mode = signal<'login' | 'register'>(this.route.snapshot.queryParamMap.get('mode') === 'register' ? 'register' : 'login');
  readonly loading = signal(false);
  readonly googleLoading = signal(false);
  /** Arranca con el error de un retorno fallido de OAuth, si lo hubo. */
  readonly error = signal<string | null>(this.auth.oauthError());
  readonly info = signal<string | null>(
    this.route.snapshot.queryParamMap.get('reason') === 'login' ? 'Inicia sesión para acceder a esa sección.' : null,
  );

  /** Con sesión activa, el perfil vive en /profile. */
  private readonly toProfile = effect(() => {
    // Si venía de otra sección (?redirect=), vuelve allí; si no, al perfil.
    if (this.auth.ready() && this.auth.user()) void this.router.navigateByUrl(this.route.snapshot.queryParamMap.get('redirect') ? this.redirect : '/profile', { replaceUrl: true });
  });

  email = '';
  password = '';

  setMode(mode: 'login' | 'register'): void {
    this.mode.set(mode);
    this.error.set(null);
    this.info.set(null);
  }

  async submit(): Promise<void> {
    if (this.loading()) return;
    this.error.set(null);
    this.info.set(null);
    this.loading.set(true);
    try {
      const email = this.email.trim();
      if (this.mode() === 'login') {
        const err = await this.auth.signIn(email, this.password);
        if (err) this.error.set(err);
        else await this.router.navigateByUrl(this.redirect);
      } else {
        const res = await this.auth.signUp(email, this.password);
        if (res.error) this.error.set(res.error);
        else if (res.needsConfirmation) this.info.set('Cuenta creada. Revisa tu email para confirmarla y luego entra.');
        else await this.router.navigateByUrl(this.redirect);
      }
    } catch {
      this.error.set('No se pudo conectar con el servidor. Inténtalo de nuevo.');
    } finally {
      this.loading.set(false);
    }
  }

  async google(): Promise<void> {
    if (this.googleLoading() || this.loading()) return;
    this.error.set(null);
    this.info.set(null);
    this.googleLoading.set(true);
    try {
      const err = await this.auth.signInWithGoogle(this.redirect);
      if (err) {
        this.error.set(err);
        this.googleLoading.set(false);
      }
      // sin error: el navegador está redirigiendo a Google
    } catch {
      this.error.set('No se pudo iniciar sesión con Google. Inténtalo de nuevo.');
      this.googleLoading.set(false);
    }
  }
}
