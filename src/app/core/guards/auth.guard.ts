import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

/** Rutas internas: exige sesión; si no, manda a /auth recordando el destino. */
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenReady();
  if (auth.user()) return true;
  return router.createUrlTree(['/auth'], { queryParams: { reason: 'login', redirect: state.url } });
};

/** Landing: solo para invitados; con sesión, directo a la partida. */
export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenReady();
  return auth.user() ? router.createUrlTree(['/round']) : true;
};
