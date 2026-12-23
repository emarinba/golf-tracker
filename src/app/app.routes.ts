import { Routes } from '@angular/router';
import { adminGuard } from './core/guards/admin.guard';
import { authGuard, guestOnlyGuard } from './core/guards/auth.guard';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    canActivate: [guestOnlyGuard],
    loadComponent: () => import('./pages/landing/landing').then((m) => m.Landing),
  },
  { path: 'auth', loadComponent: () => import('./pages/auth/auth').then((m) => m.Auth) },
  { path: 'home', canActivate: [authGuard], loadComponent: () => import('./pages/home/home').then((m) => m.Home) },
  { path: 'courses', canActivate: [authGuard], loadComponent: () => import('./pages/courses/courses').then((m) => m.Courses) },
  { path: 'round', canActivate: [authGuard], loadComponent: () => import('./pages/round/round').then((m) => m.Round) },
  { path: 'history', canActivate: [authGuard], loadComponent: () => import('./pages/history/history').then((m) => m.History) },
  { path: 'evolution', canActivate: [authGuard], loadComponent: () => import('./pages/evolution/evolution').then((m) => m.Evolution) },
  { path: 's/:code', loadComponent: () => import('./pages/shared/shared').then((m) => m.Shared) },
  { path: 'claim/:code', canActivate: [authGuard], loadComponent: () => import('./pages/claim/claim').then((m) => m.Claim) },
  { path: 'import', canActivate: [authGuard], loadComponent: () => import('./pages/import/import').then((m) => m.ImportPage) },
  { path: 'profile', canActivate: [authGuard], loadComponent: () => import('./pages/profile/profile').then((m) => m.Profile) },
  { path: 'admin', canActivate: [authGuard, adminGuard], loadComponent: () => import('./pages/admin/admin').then((m) => m.Admin) },
  { path: '**', redirectTo: '' },
];
