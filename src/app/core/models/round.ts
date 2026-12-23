import { Course, TeeColor } from './course';

export type RoundStatus = 'in_progress' | 'completed';

export interface RoundPlayer {
  id: string;
  round_id: string;
  tee_color: TeeColor;
  exact_handicap: number | null;
  playing_handicap: number | null;
}

export interface Round {
  id: string;
  created_by: string;
  course_id: string;
  /** Hoyos jugados: 9 o 18. */
  holes_played: 9 | 18;
  status: RoundStatus;
  created_at: string;
  /** Nombre opcional de la partida (torneo, prácticas…). Columna `name` de `rounds`. */
  name?: string | null;
  /** Enlace público de solo lectura (columnas opcionales: migración rounds_share_link.sql). */
  /** Resumen importado (migración rounds_import_summary.sql): golpes/puntos/diferencial de referencia. */
  import_gross?: number | null;
  import_points?: number | null;
  import_diff?: number | null;
  import_source?: string | null;
  share_code?: string | null;
  share_enabled?: boolean;
  /** Relaciones embebidas (según el select). */
  courses?: Pick<Course, 'id' | 'name'> & Partial<Course> | null;
  round_players?: RoundPlayer[];
}

export interface Score {
  id: string;
  round_player_id: string;
  hole_id: string;
  hole_number: number;
  strokes: number | null;
  putts: number | null;
  picked_up: boolean;
  extra_strokes: number;
}

export type ScorePatch = Partial<Pick<Score, 'strokes' | 'putts' | 'picked_up' | 'extra_strokes'>>;

export interface NewRoundInput {
  userId: string;
  courseId: string;
  tee: TeeColor;
  holesPlayed: 9 | 18;
  exactHandicap: number;
  playingHandicap: number;
  /** Fecha de la partida (ISO) si no es hoy; si falta se usa la fecha del servidor (created_at). */
  playedAt?: string;
  /** Nombre opcional (ya recortado); null/ausente = sin nombre. */
  name?: string | null;
  /** Hoyos que se juegan, con los golpes de ventaja iniciales de cada uno. */
  holes: { id: string; hole_number: number; extra: number }[];
}

/** Resumen público devuelto por la RPC `get_shared_round` (sin emails ni ids). */
export interface SharedRound {
  name: string | null;
  course_name: string;
  city: string | null;
  province: string | null;
  played_at: string;
  holes_played: 9 | 18;
  status: string;
  tee_color: string | null;
  playing_handicap: number | null;
  holes: {
    hole_number: number;
    par: number;
    handicap_index: number;
    handicap_index_men: number | null;
    handicap_index_women: number | null;
    strokes: number | null;
    extra_strokes: number;
    picked_up: boolean;
  }[];
}

/** Partida terminada importada (resumen federativo y, opcionalmente, hoyo a hoyo). */
export interface ImportedRoundInput {
  userId: string;
  courseId: string;
  holesPlayed: 9 | 18;
  /** ISO de la fecha jugada. */
  playedAt: string;
  name: string | null;
  gross: number;
  points: number | null;
  diff: number | null;
  tee: TeeColor;
  exactHandicap: number;
  playingHandicap: number;
  source: 'summary' | 'activity';
  /** Detalle hoyo a hoyo, si existe. */
  scores?: { hole_id: string; hole_number: number; strokes: number; extra: number }[];
}

/** Vista previa de un código de transferencia (RPC `preview_round_transfer`). */
export interface TransferPreview {
  state: 'ok' | 'own' | 'used' | 'expired' | 'missing';
  round?: SharedRound;
}

export interface RoundDetail {
  round: Round;
  player: RoundPlayer;
  scores: Score[];
}
