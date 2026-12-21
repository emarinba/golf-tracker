import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { APP_NAME } from '../../app.config';

@Component({
  selector: 'app-landing',
  imports: [RouterLink],
  templateUrl: './landing.html',
  styleUrl: './landing.scss',
})
export class Landing {
  readonly appName = APP_NAME;
  // Contenido provisional: se sustituirá por el real más adelante.
  readonly features = [
    { title: 'Tarjeta en vivo', text: 'Anota golpes y putts hoyo a hoyo, con Stableford y Scratch al instante.' },
    { title: 'Hándicap de juego', text: 'Calculado según barras, CR, Slope y par del campo.' },
    { title: 'Tus campos', text: 'Consulta los campos disponibles con sus hoyos y distancias.' },
  ];
}
