import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { APP_NAME } from './app.config';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  readonly appName = APP_NAME;
  readonly links = [
    { path: '/home', label: 'Inicio' },
    { path: '/courses', label: 'Campos' },
    { path: '/round', label: 'Ronda' },
    { path: '/auth', label: 'Cuenta' },
    { path: '/admin', label: 'Admin' },
  ];
}
