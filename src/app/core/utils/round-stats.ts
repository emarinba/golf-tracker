import { Hole } from '../models/course';
import { Score, SharedRound } from '../models/round';
import { Sex, holeIndexFor, stablefordPoints, totalsOf } from './golf';

export type Result = 'eagle' | 'birdie' | 'par' | 'bogey' | 'double' | 'none';

/** Celda de la tarjeta de golf: un hoyo, un subtotal (Ida/Vuelta) o el Total. */
export interface CardCol {
  kind: 'hole' | 'sub' | 'total';
  label: string;
  par: number;
  idx: string;
  stars: string;
  strokes: string;
  ptsH: number | null;
  ptsS: number | null;
  result: Result;
  current: boolean;
  index: number;
}

/** Resumen de una partida del listado. */
export interface RoundStats {
  done: number;
  total: number;
  gross: number;
  stableford: number;
  scratch: number;
  cols: CardCol[];
  /** Partida importada solo con resumen (sin scores): puntos y diferencial de referencia (pueden faltar). */
  imported?: { points: number | null; diff: number | null };
}

/** Título de una ficha: «Nombre — Campo» o solo el campo si la partida no tiene nombre. */
export function roundTitle(r: { name?: string | null; courses?: { name?: string } | null }): string {
  const course = r.courses?.name ?? 'Campo';
  const name = r.name?.trim();
  return name ? `${name} — ${course}` : course;
}

export type HoleRow = { hole: Hole; score: Score };

/** Hoyos de un resumen público/de transferencia (RPC) → filas para `statsOf`. */
export function rowsFromShared(holes: SharedRound['holes']): HoleRow[] {
  return holes.map((h) => ({
    hole: { hole_number: h.hole_number, par: h.par, handicap_index: h.handicap_index, handicap_index_men: h.handicap_index_men, handicap_index_women: h.handicap_index_women } as unknown as Hole,
    score: { strokes: h.strokes, extra_strokes: h.extra_strokes ?? 0, picked_up: !!h.picked_up } as unknown as Score,
  }));
}

export function resultOf(par: number, strokes: number | null, pickedUp: boolean): Result {
  if (pickedUp) return 'double';
  if (strokes == null) return 'none';
  const d = strokes - par;
  return strokes === 1 || d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : 'double';
}

/** Columnas de tarjeta (hoyos + Ida/Vuelta si son 18 + Total) para cualquier partida. */
export function buildCard(rows: HoleRow[], cur: number, sex: Sex): CardCol[] {
  const none = (r: HoleRow) => r.score.strokes == null && !r.score.picked_up;
  const holeCols: CardCol[] = rows.map((r, i) => ({
    kind: 'hole',
    label: String(r.hole.hole_number),
    par: r.hole.par,
    idx: String(holeIndexFor(r.hole, sex)),
    stars: r.score.extra_strokes > 0 ? '★'.repeat(r.score.extra_strokes) : r.score.extra_strokes < 0 ? `−${-r.score.extra_strokes}` : '',
    strokes: r.score.picked_up ? '✕' : r.score.strokes == null ? '' : String(r.score.strokes),
    ptsH: none(r) ? null : stablefordPoints(r.hole.par, r.score.strokes, r.score.extra_strokes, r.score.picked_up),
    ptsS: none(r) ? null : stablefordPoints(r.hole.par, r.score.strokes, 0, r.score.picked_up),
    result: resultOf(r.hole.par, r.score.strokes, r.score.picked_up),
    current: i === cur,
    index: i,
  }));
  const sum = (label: string, kind: 'sub' | 'total', from: number, to: number): CardCol => {
    const part = rows.slice(from, to);
    const t = totalsOf(part.map((r) => ({ par: r.hole.par, strokes: r.score.strokes, pickedUp: r.score.picked_up, extra: r.score.extra_strokes })));
    return {
      kind, label, current: false, index: -1, result: 'none',
      par: part.reduce((a, r) => a + r.hole.par, 0),
      idx: '', stars: '',
      strokes: t.done > 0 ? String(t.gross) : '',
      ptsH: t.done > 0 ? t.stableford : null,
      ptsS: t.done > 0 ? t.scratch : null,
    };
  };
  if (rows.length !== 18) return [...holeCols, sum('Total', 'total', 0, rows.length)];
  return [...holeCols.slice(0, 9), sum('Ida', 'sub', 0, 9), ...holeCols.slice(9), sum('Vuelta', 'sub', 9, 18), sum('Total', 'total', 0, 18)];
}

/** Par ajustado a mano por hoyo en /round (localStorage, por partida). */
export function loadPars(roundId: string): Record<number, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(`golfty.par.${roundId}`) ?? '{}') as Record<string, unknown>;
    const out: Record<number, number> = {};
    for (const [k, v] of Object.entries(raw)) if (typeof v === 'number' && v >= 3 && v <= 6) out[Number(k)] = v;
    return out;
  } catch {
    return {};
  }
}

/** Categoría (índices de hoyo) con la que se jugó la partida. */
export function loadSex(roundId: string): Sex {
  try {
    return localStorage.getItem(`golfty.sex.${roundId}`) === 'women' ? 'women' : 'men';
  } catch {
    return 'men';
  }
}

export function statsOf(rows: HoleRow[], fallbackTotal: number, sex: Sex): RoundStats {
  const t = totalsOf(rows.map((r) => ({ par: r.hole.par, strokes: r.score.strokes, pickedUp: r.score.picked_up, extra: r.score.extra_strokes })));
  return { done: t.done, total: rows.length || fallbackTotal, gross: t.gross, stableford: t.stableford, scratch: t.scratch, cols: buildCard(rows, -1, sex) };
}
