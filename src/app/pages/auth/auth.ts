import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-auth',
  imports: [FormsModule],
  templateUrl: './auth.html',
  styleUrl: './auth.scss',
})
export class Auth {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly mode = signal<'login' | 'register'>('login');
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly info = signal<string | null>(null);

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
        else await this.router.navigateByUrl('/home');
      } else {
        const res = await this.auth.signUp(email, this.password);
        if (res.error) this.error.set(res.error);
        else if (res.needsConfirmation) this.info.set('Cuenta creada. Revisa tu email para confirmarla y luego entra.');
        else await this.router.navigateByUrl('/home');
      }
    } catch {
      this.error.set('No se pudo conectar con el servidor. Inténtalo de nuevo.');
    } finally {
      this.loading.set(false);
    }
  }

  async signOut(): Promise<void> {
    const err = await this.auth.signOut();
    if (err) this.error.set(err);
  }
}
