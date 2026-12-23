import { Injectable, signal } from '@angular/core';

/** Estado de interfaz compartido: el modo «partida» oculta la cabecera global y deja la navegación en el flujo. */
@Injectable({ providedIn: 'root' })
export class UiService {
  readonly focus = signal(false);
  /** Vista pública (/s/:code): sin cabecera de perfil ni navegación inferior. */
  readonly publicView = signal(false);
  /** Id de la partida con el menú ⋮ abierto en un listado (solo uno a la vez). */
  readonly menuOpen = signal<string | null>(null);
}
