import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Hole } from '../../core/models/course';
import { Score, SharedRound } from '../../core/models/round';
import { AuthService } from '../../core/services/auth.service';
import { RoundsService } from '../../core/services/rounds.service';
import { UiService } from '../../core/services/ui.service';
import { HoleRow, statsOf } from '../../core/utils/round-stats';
import { CardTable } from '../../shared/card-table';

const TEE: Record<string, string> = { white: 'Blancas', yellow: 'Amarillas', blue: 'Azules', red: 'Rojas' };

/** Vista pública de solo lectura de una tarjeta compartida (/s/:code). Sin navegación ni datos privados. */
@Component({
  selector: 'app-shared',
  imports: [RouterLink, CardTable],
  templateUrl: './shared.html',
  styleUrl: './shared.scss',
})
export class Shared implements OnInit {
  readonly auth = inject(AuthService);
  private readonly roundsSvc = inject(RoundsService);
  private readonly route = inject(ActivatedRoute);
  private readonly ui = inject(UiService);

  readonly code = this.route.snapshot.paramMap.get('code') ?? '';
  readonly redirect = `/s/${this.code}`;
  readonly state = signal<'loading' | 'ok' | 'missing' | 'error'>('loading');
  readonly data = signal<SharedRound | null>(null);

  constructor() {
    this.ui.publicView.set(true);
    inject(DestroyRef).onDestroy(() => this.ui.publicView.set(false));
  }

  /** Mismas cuentas que el resumen de partida: hoyo a hoyo con el par e índices del campo. */
  private readonly rows = computed<HoleRow[]>(() =>
    (this.data()?.holes ?? []).map((h) => ({
      hole: { hole_number: h.hole_number, par: h.par, handicap_index: h.handicap_index, handicap_index_men: h.handicap_index_men, handicap_index_women: h.handicap_index_women } as unknown as Hole,
      score: { strokes: h.strokes, extra_strokes: h.extra_strokes ?? 0, picked_up: !!h.picked_up } as unknown as Score,
    })),
  );
  readonly stats = computed(() => statsOf(this.rows(), this.data()?.holes_played ?? 18, 'men'));
  readonly toPar = computed(() => {
    const r = this.rows().filter((x) => x.score.strokes != null && !x.score.picked_up);
    return r.reduce((a, x) => a + (x.score.strokes as number) - x.hole.par, 0);
  });
  readonly title = computed(() => {
    const d = this.data();
    if (!d) return '';
    return d.name?.trim() ? `${d.name.trim()} — ${d.course_name}` : d.course_name;
  });
  readonly place = computed(() => [this.data()?.city, this.data()?.province].filter(Boolean).join(', '));
  readonly date = computed(() => {
    const iso = this.data()?.played_at;
    return iso ? new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso)) : '';
  });
  readonly tee = computed(() => TEE[this.data()?.tee_color ?? ''] ?? null);

  async ngOnInit(): Promise<void> {
    try {
      const d = await this.roundsSvc.getShared(this.code);
      this.data.set(d);
      this.state.set(d ? 'ok' : 'missing');
    } catch (e) {
      console.error('[Golfty] getShared', e);
      this.state.set('error');
    }
  }
}
