import { Injectable, inject } from '@angular/core';
import { PostgrestError } from '@supabase/supabase-js';
import { ImportedRoundInput, NewRoundInput, Round, RoundDetail, RoundPlayer, Score, ScorePatch, SharedRound, TransferPreview } from '../models/round';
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
    const res = await this.db
        .from('rounds')
        .insert({
          created_by: input.userId,
          course_id: input.courseId,
          holes_played: input.holesPlayed,
          status: 'in_progress',
          // Única columna de fecha conocida: created_at (por defecto now()); se fija solo si se eligió otro día.
          ...(input.playedAt ? { created_at: input.playedAt } : {}),
          // Solo se envía si hay nombre: las BD sin la columna `name` siguen creando partidas sin nombre.
          ...(input.name ? { name: input.name } : {}),
        })
        .select()
        .single();
    if (res.error && input.name && /name/i.test(res.error.message)) {
      console.error('[Golfty] createRound name', res.error);
      throw new Error('No se pudo guardar el nombre: falta la columna «name» en «rounds». Ejecuta supabase/migrations/rounds_name.sql en Supabase.');
    }
    const round: Round = unwrap(res);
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

  /** Crea una partida TERMINADA importada (con resumen y, si se da, scores). Nunca deja la ronda a medias. */
  async createImported(i: ImportedRoundInput): Promise<Round> {
    let round: Round | null = null;
    let last = 'No se pudo crear la partida.';
    for (const status of ['completed', 'finished']) {
      const res = await this.db
        .from('rounds')
        .insert({
          created_by: i.userId,
          course_id: i.courseId,
          holes_played: i.holesPlayed,
          status,
          created_at: i.playedAt,
          import_gross: i.gross,
          import_points: i.points,
          import_diff: i.diff,
          import_source: i.source,
          ...(i.name ? { name: i.name } : {}),
        })
        .select()
        .single();
      if (!res.error) {
        round = res.data as Round;
        break;
      }
      console.error('[Golfty] createImported', status, res.error);
      last = res.error.message;
      if (/import_|name/i.test(res.error.message) && /column|schema cache/i.test(res.error.message)) {
        throw new Error('Falta ejecutar la migración supabase/migrations/rounds_import_summary.sql (o rounds_name.sql).');
      }
      if (res.error.code !== '23514' && res.error.code !== '22P02') throw new Error(res.error.message);
    }
    if (!round) throw new Error(last);
    try {
      const player: RoundPlayer = unwrap(
        await this.db
          .from('round_players')
          .insert({ round_id: round.id, tee_color: i.tee, exact_handicap: i.exactHandicap, playing_handicap: i.playingHandicap })
          .select()
          .single(),
      );
      if (i.scores?.length) await this.addScores(player.id, i.scores);
      return round;
    } catch (e) {
      await this.deleteRound(round.id).catch(() => undefined);
      throw e;
    }
  }

  /** Inserta los scores de una partida (hoyo a hoyo) para un jugador y verifica que se guardaron. */
  async addScores(playerId: string, rows: { hole_id: string; hole_number: number; strokes: number; extra: number }[]): Promise<void> {
    const { data, error } = await this.db
      .from('scores')
      .insert(rows.map((r) => ({ round_player_id: playerId, hole_id: r.hole_id, hole_number: r.hole_number, strokes: r.strokes, putts: null, picked_up: false, extra_strokes: r.extra })))
      .select('id');
    if (error) throw new Error(error.message);
    if (!data || data.length !== rows.length) throw new Error('No se guardaron todos los hoyos (revisa las políticas RLS de «scores»).');
  }

  /**
   * Edita la cabecera (campo, fecha, nombre). Si cambia el campo, los scores se re-enlazan a los hoyos del campo nuevo
   * por número de hoyo (si falta alguno, se rechaza antes de tocar nada). Si falla el re-enlace, se revierte el campo.
   */
  async updateRound(roundId: string, current: Round, patch: { course_id?: string; created_at?: string; name?: string | null }): Promise<void> {
    let remap: { id: string; hole_id: string }[] = [];
    let oldRemap: { id: string; hole_id: string }[] = [];
    if (patch.course_id && patch.course_id !== current.course_id) {
      const holes: { id: string; hole_number: number }[] = unwrap(await this.db.from('holes').select('id, hole_number').eq('course_id', patch.course_id));
      const course: { holes_count: number } = unwrap(await this.db.from('courses').select('holes_count').eq('id', patch.course_id).single());
      if (course.holes_count === 9 && current.holes_played === 18) throw new Error('El campo elegido tiene 9 hoyos y la partida es de 18.');
      const players: { id: string }[] = unwrap(await this.db.from('round_players').select('id').eq('round_id', roundId));
      const scores: Pick<Score, 'id' | 'hole_id' | 'hole_number'>[] = players.length
        ? unwrap(await this.db.from('scores').select('id, hole_id, hole_number').in('round_player_id', players.map((p) => p.id)))
        : [];
      if (scores.length) {
        const byNum = new Map(holes.map((h) => [h.hole_number, h.id]));
        const lacking = scores.filter((s) => !byNum.has(s.hole_number)).map((s) => s.hole_number);
        if (lacking.length) throw new Error(`El campo elegido no tiene cargados los hoyos ${[...new Set(lacking)].sort((a, b) => a - b).join(', ')}.`);
        remap = scores.map((s) => ({ id: s.id, hole_id: byNum.get(s.hole_number) as string }));
        oldRemap = scores.map((s) => ({ id: s.id, hole_id: s.hole_id }));
      }
    }
    const { data, error } = await this.db.from('rounds').update(patch).eq('id', roundId).select('id');
    if (error) {
      console.error('[Golfty] updateRound', error);
      if (/name/i.test(error.message) && /column|schema cache/i.test(error.message)) throw new Error('Falta la columna «name»: ejecuta supabase/migrations/rounds_name.sql.');
      throw new Error(error.message);
    }
    if (!data?.length) throw new Error('La base de datos no permitió editar la partida (0 filas actualizadas; revisa la política de UPDATE en «rounds»).');
    try {
      for (const r of remap) {
        const u = await this.db.from('scores').update({ hole_id: r.hole_id }).eq('id', r.id).select('id');
        if (u.error || !u.data?.length) throw new Error(u.error?.message ?? 'No se pudieron re-enlazar los golpes al campo nuevo.');
      }
    } catch (e) {
      // Revierte para no dejar golpes enlazados a otro campo.
      for (const r of oldRemap) await this.db.from('scores').update({ hole_id: r.hole_id }).eq('id', r.id);
      await this.db.from('rounds').update({ course_id: current.course_id }).eq('id', roundId);
      throw e;
    }
  }

  /**
   * Sobrescribe los golpes hoyo a hoyo de un jugador. Si la inserción falla, restaura los scores anteriores
   * para no perder datos. `extraOf` da los golpes de ventaja de los hoyos que no tenían fila.
   */
  async replaceScores(playerId: string, rows: { hole_id: string; hole_number: number; strokes: number; extra: number }[]): Promise<void> {
    const old: Score[] = unwrap(await this.db.from('scores').select('*').eq('round_player_id', playerId));
    const keepExtra = new Map(old.map((s) => [s.hole_number, s.extra_strokes]));
    const merged = rows.map((r) => ({ ...r, extra: keepExtra.get(r.hole_number) ?? r.extra }));
    if (old.length) {
      const del = await this.db.from('scores').delete().eq('round_player_id', playerId).select('id');
      if (del.error) throw new Error(del.error.message);
      if ((del.data?.length ?? 0) !== old.length) throw new Error('No se pudieron sustituir los golpes anteriores (revisa las políticas RLS de «scores»).');
    }
    try {
      await this.addScores(playerId, merged);
    } catch (e) {
      if (old.length) {
        await this.db
          .from('scores')
          .insert(old.map((s) => ({ round_player_id: playerId, hole_id: s.hole_id, hole_number: s.hole_number, strokes: s.strokes, putts: s.putts, picked_up: s.picked_up, extra_strokes: s.extra_strokes })));
      }
      throw e;
    }
  }

  /** Scores de varios jugadores a la vez (para los resúmenes del listado). */
  async listScores(playerIds: string[]): Promise<Score[]> {
    if (!playerIds.length) return [];
    return unwrap(await this.db.from('scores').select('*').in('round_player_id', playerIds).order('hole_number'));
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

  /**
   * Actualiza un score. Con RLS, un UPDATE sin permiso NO da error: devuelve 0 filas.
   * Lo comprobamos para no tragar el fallo en silencio.
   */
  async updateScore(scoreId: string, patch: ScorePatch): Promise<void> {
    const { data, error } = await this.db.from('scores').update(patch).eq('id', scoreId).select('id');
    if (error) {
      console.error('[Golfty] updateScore', error);
      throw new Error(error.message);
    }
    if (!data?.length) {
      const msg = 'La base de datos no permitió guardar el golpe (0 filas actualizadas; revisa las políticas RLS de «scores»).';
      console.error('[Golfty] updateScore', msg, scoreId);
      throw new Error(msg);
    }
  }

  /** Activa/desactiva el enlace público de la partida (solo el propietario). Devuelve código y estado. */
  async setShare(roundId: string, enabled: boolean): Promise<{ share_code: string | null; share_enabled: boolean }> {
    const { data, error } = await this.db.rpc('set_round_share', { p_round_id: roundId, p_enabled: enabled });
    if (error) {
      console.error('[Golfty] setShare', error);
      const missing = /function|schema cache|PGRST202|42883|column/i.test(`${error.code ?? ''} ${error.message}`);
      throw new Error(missing ? 'Falta ejecutar la migración supabase/migrations/rounds_share_link.sql.' : error.message);
    }
    return data as { share_code: string | null; share_enabled: boolean };
  }

  private transferError(e: { code?: string; message: string }): Error {
    const missing = /function|schema cache|PGRST202|42883|relation|round_transfers/i.test(`${e.code ?? ''} ${e.message}`);
    return new Error(missing ? 'Falta ejecutar la migración supabase/migrations/round_transfers.sql.' : e.message);
  }

  /** Genera un código de transferencia de un solo uso (7 días) para una partida terminada propia. */
  async createTransfer(roundId: string): Promise<{ code: string; expires_at: string }> {
    const { data, error } = await this.db.rpc('create_round_transfer', { p_round_id: roundId });
    if (error) throw this.transferError(error);
    return data as { code: string; expires_at: string };
  }

  async previewTransfer(code: string): Promise<TransferPreview> {
    const { data, error } = await this.db.rpc('preview_round_transfer', { p_code: code });
    if (error) throw this.transferError(error);
    return data as TransferPreview;
  }

  /** Clona la partida en la cuenta actual. Devuelve el id de la copia. */
  async claimTransfer(code: string): Promise<{ round_id: string; already: boolean }> {
    const { data, error } = await this.db.rpc('claim_round_transfer', { p_code: code });
    if (error) throw this.transferError(error);
    return data as { round_id: string; already: boolean };
  }

  /** Resumen público por código (también para anónimos). null = no existe o está desactivado. */
  async getShared(code: string): Promise<SharedRound | null> {
    const { data, error } = await this.db.rpc('get_shared_round', { p_code: code });
    if (error) throw new Error(error.message);
    return (data as SharedRound | null) ?? null;
  }

  /** Cambia el estado de la partida y verifica que la fila realmente se actualizó. */
  async setStatus(roundId: string, status: Round['status']): Promise<void> {
    // Por si la columna tuviera un CHECK/enum con otro nombre para «terminada».
    const candidates: string[] = status === 'completed' ? ['completed', 'finished'] : [status];
    let last = 'No se pudo actualizar el estado de la partida.';
    for (const st of candidates) {
      const { data, error } = await this.db.from('rounds').update({ status: st }).eq('id', roundId).select('id, status');
      if (error) {
        console.error('[Golfty] setStatus', st, error);
        last = error.message;
        if (error.code === '23514' || error.code === '22P02') continue; // valor no admitido: probar el siguiente
        throw new Error(error.message);
      }
      if (!data?.length) {
        const msg = 'La base de datos no permitió cerrar la partida (0 filas actualizadas; falta una política RLS de UPDATE en «rounds»).';
        console.error('[Golfty] setStatus', msg, roundId);
        throw new Error(msg);
      }
      return;
    }
    throw new Error(last);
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
