import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

export const adminGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenReady();

  if (!auth.user()) {
    return router.createUrlTree(['/auth'], { queryParams: { reason: 'login', redirect: state.url } });
  }
  if (!auth.isAdmin()) {
    return router.createUrlTree(['/home'], { queryParams: { reason: 'forbidden' } });
  }
  return true;
};
