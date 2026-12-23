import { Injectable, inject } from '@angular/core';
import { Hole } from '../models/course';
import { Round } from '../models/round';
import { HoleRow, RoundStats, loadPars, loadSex, statsOf } from '../utils/round-stats';
import { CoursesService } from './courses.service';
import { RoundsService } from './rounds.service';

/** Calcula el resumen (progreso, totales y tarjeta) de varias partidas a partir de scores y hoyos. */
@Injectable({ providedIn: 'root' })
export class RoundStatsService {
  private readonly rounds = inject(RoundsService);
  private readonly courses = inject(CoursesService);
  private readonly holesCache = new Map<string, Hole[]>();

  /** Carga por tandas (evita el límite de filas de Supabase); `onChunk` recibe cada tanda según llega. */
  async load(list: Round[], onChunk: (part: Record<string, RoundStats>) => void, chunkSize = 25): Promise<void> {
    const players = list.flatMap((r) => (r.round_players?.[0] ? [{ round: r, player: r.round_players[0] }] : []));
    const missing = [...new Set(list.map((r) => r.course_id))].filter((id) => !this.holesCache.has(id));
    const fetched = await Promise.all(missing.map(async (id) => [id, await this.courses.getHoles(id)] as const));
    fetched.forEach(([id, holes]) => this.holesCache.set(id, holes));

    for (let i = 0; i < players.length; i += chunkSize) {
      const slice = players.slice(i, i + chunkSize);
      const scores = await this.rounds.listScores(slice.map((p) => p.player.id));
      const part: Record<string, RoundStats> = {};
      for (const { round, player } of slice) {
        const mine = scores.filter((x) => x.round_player_id === player.id);
        const pars = loadPars(round.id);
        const byHole = new Map(mine.map((x) => [x.hole_number, x]));
        const summaryOnly = round.import_gross != null;
        const rows: HoleRow[] = (this.holesCache.get(round.course_id) ?? []).flatMap((hole) => {
          const score = byHole.get(hole.hole_number);
          return score ? [{ hole: { ...hole, par: pars[hole.hole_number] ?? hole.par }, score }] : [];
        });
        part[round.id] =
          rows.length === 0 && summaryOnly
            ? {
                done: round.holes_played,
                total: round.holes_played,
                gross: round.import_gross as number,
                stableford: round.import_points ?? 0,
                scratch: 0,
                cols: [],
                imported: { points: round.import_points ?? null, diff: round.import_diff ?? null },
              }
            : statsOf(rows, round.holes_played, loadSex(round.id));
      }
      onChunk(part);
    }
  }
}
