import { Routes } from '@angular/router';
import { adminGuard } from './core/guards/admin.guard';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'home' },
  { path: 'home', loadComponent: () => import('./pages/home/home').then((m) => m.Home) },
  { path: 'auth', loadComponent: () => import('./pages/auth/auth').then((m) => m.Auth) },
  { path: 'courses', loadComponent: () => import('./pages/courses/courses').then((m) => m.Courses) },
  { path: 'round', loadComponent: () => import('./pages/round/round').then((m) => m.Round) },
  { path: 'admin', canActivate: [adminGuard], loadComponent: () => import('./pages/admin/admin').then((m) => m.Admin) },
  { path: '**', redirectTo: 'home' },
];
