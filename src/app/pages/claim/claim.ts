import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TransferPreview } from '../../core/models/round';
import { RoundsService } from '../../core/services/rounds.service';
import { ToastService } from '../../core/services/toast.service';
import { rowsFromShared, statsOf } from '../../core/utils/round-stats';

/** Receptor de una transferencia (/claim/:code): vista previa y «Añadir a mi histórico». */
@Component({
  selector: 'app-claim',
  imports: [RouterLink],
  templateUrl: './claim.html',
  styleUrl: './claim.scss',
})
export class Claim implements OnInit {
  private readonly roundsSvc = inject(RoundsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly code = this.route.snapshot.paramMap.get('code') ?? '';
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly preview = signal<TransferPreview | null>(null);
  readonly claiming = signal(false);
  readonly error = signal<string | null>(null);

  readonly data = computed(() => this.preview()?.round ?? null);
  readonly stats = computed(() => statsOf(rowsFromShared(this.data()?.holes ?? []), this.data()?.holes_played ?? 18, 'men'));
  readonly title = computed(() => {
    const d = this.data();
    if (!d) return '';
    return d.name?.trim() ? `${d.name.trim()} — ${d.course_name}` : d.course_name;
  });
  readonly date = computed(() => {
    const iso = this.data()?.played_at;
    return iso ? new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso)) : '';
  });

  async ngOnInit(): Promise<void> {
    try {
      this.preview.set(await this.roundsSvc.previewTransfer(this.code));
    } catch (e) {
      console.error('[Golfty] previewTransfer', e);
      this.error.set(e instanceof Error ? e.message : null);
      this.failed.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  async claim(): Promise<void> {
    if (this.claiming()) return; // evita duplicados por doble pulsación
    this.claiming.set(true);
    this.error.set(null);
    try {
      const res = await this.roundsSvc.claimTransfer(this.code);
      this.toast.show(res.already ? 'Esta partida ya estaba en tu histórico' : 'Partida añadida a tu histórico', res.already ? 'info' : 'ok');
      await this.router.navigateByUrl('/history');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No se pudo añadir la partida.');
      this.claiming.set(false);
    }
  }
}
