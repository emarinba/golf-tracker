import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

/** Rutas internas: exige sesión; si no, manda a /auth recordando el destino. */
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenSession();
  if (auth.user()) return true;
  return router.createUrlTree(['/auth'], { queryParams: { reason: 'login', redirect: state.url } });
};

/**
 * Landing (`/`): solo para invitados. Espera a que se restaure la sesión y, si hay
 * usuario, devuelve un UrlTree a /round, de modo que la landing nunca llega a pintarse.
 */
export const guestOnlyGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenSession();
  return auth.user() ? router.createUrlTree(['/round']) : true;
};
