import { Injectable, signal } from '@angular/core';

/** Estado de interfaz compartido: el modo «partida» oculta la cabecera global y deja la navegación en el flujo. */
@Injectable({ providedIn: 'root' })
export class UiService {
  readonly focus = signal(false);
}
