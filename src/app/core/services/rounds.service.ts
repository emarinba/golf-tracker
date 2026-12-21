import { Injectable, inject } from '@angular/core';
import { PostgrestError } from '@supabase/supabase-js';
import { NewRoundInput, Round, RoundDetail, RoundPlayer, Score, ScorePatch } from '../models/round';
import { SupabaseService } from './supabase.service';

function unwrap<T>(res: { data: T | null; error: PostgrestError | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

@Injectable({ providedIn: 'root' })
export class RoundsService {
  private readonly db = inject(SupabaseService).client;

  /** Partidas del usuario, las más recientes primero. */
  async listRecent(userId: string, limit = 20): Promise<Round[]> {
    return unwrap(
      await this.db
        .from('rounds')
        .select('*, courses(id, name), round_players(id, round_id, tee_color, exact_handicap, playing_handicap)')
        .eq('created_by', userId)
        .order('created_at', { ascending: false })
        .limit(limit),
    );
  }

  /** Crea ronda + jugador + una fila de score por hoyo jugado. */
  async createRound(input: NewRoundInput): Promise<RoundDetail> {
    const round: Round = unwrap(
      await this.db
        .from('rounds')
        .insert({
          created_by: input.userId,
          course_id: input.courseId,
          holes_played: input.holesPlayed,
          status: 'in_progress',
        })
        .select()
        .single(),
    );
    try {
      const player: RoundPlayer = unwrap(
        await this.db
          .from('round_players')
          .insert({
            round_id: round.id,
            tee_color: input.tee,
            exact_handicap: input.exactHandicap,
            playing_handicap: input.playingHandicap,
          })
          .select()
          .single(),
      );
      const rows = [...input.holes]
        .sort((a, b) => a.hole_number - b.hole_number)
        .map(({ id, hole_number, extra }) => ({
          round_player_id: player.id,
          hole_id: id,
          hole_number,
          strokes: null,
          putts: null,
          picked_up: false,
          extra_strokes: extra,
        }));
      const scores: Score[] = unwrap(await this.db.from('scores').insert(rows).select());
      scores.sort((a, b) => a.hole_number - b.hole_number);
      return { round, player, scores };
    } catch (e) {
      await this.deleteRound(round.id).catch(() => undefined); // no dejar rondas huérfanas
      throw e;
    }
  }

  async getRound(roundId: string): Promise<RoundDetail> {
    const round: Round = unwrap(await this.db.from('rounds').select('*, courses(*)').eq('id', roundId).single());
    const player: RoundPlayer = unwrap(
      await this.db.from('round_players').select('*').eq('round_id', roundId).limit(1).single(),
    );
    const scores: Score[] = unwrap(
      await this.db.from('scores').select('*').eq('round_player_id', player.id).order('hole_number'),
    );
    return { round, player, scores };
  }

  async updateScore(scoreId: string, patch: ScorePatch): Promise<void> {
    const { error } = await this.db.from('scores').update(patch).eq('id', scoreId);
    if (error) throw new Error(error.message);
  }

  async setStatus(roundId: string, status: Round['status']): Promise<void> {
    const { error } = await this.db.from('rounds').update({ status }).eq('id', roundId);
    if (error) throw new Error(error.message);
  }

  /** Borra scores, jugadores y ronda (no depende de ON DELETE CASCADE). */
  async deleteRound(roundId: string): Promise<void> {
    const players: { id: string }[] = unwrap(await this.db.from('round_players').select('id').eq('round_id', roundId));
    const ids = players.map((p) => p.id);
    if (ids.length) {
      const s = await this.db.from('scores').delete().in('round_player_id', ids);
      if (s.error) throw new Error(s.error.message);
      const p = await this.db.from('round_players').delete().eq('round_id', roundId);
      if (p.error) throw new Error(p.error.message);
    }
    const r = await this.db.from('rounds').delete().eq('id', roundId);
    if (r.error) throw new Error(r.error.message);
  }
}
