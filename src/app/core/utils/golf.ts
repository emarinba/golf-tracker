/**
 * Cálculos de golf puros (sin dependencias de Angular).
 *
 * Hándicap de juego (WHS):
 *   18 hoyos: round(Index × Slope/113 + (CR − Par))
 *    9 hoyos: round(Index/2 × Slope/113 + (CR9 − Par9))
 * Si el campo es de 18 y se juegan 9, CR9 = CR/2 y Par9 = suma de pares de esos 9 hoyos.
 * Si falta CR/Slope de la barra: Slope = 113 y CR = Par (hándicap de juego ≈ Index).
 */

export interface PlayingHcpInput {
  exactHandicap: number;
  cr: number | null;
  slope: number | null;
  /** Pares de los hoyos que se van a jugar (9 o 18 elementos). */
  pars: number[];
  /** Hoyos del campo (9 o 18). */
  courseHoles: 9 | 18;
}

export function playingHandicap(i: PlayingHcpInput): number {
  const played = i.pars.length;
  const parSum = i.pars.reduce((a, p) => a + p, 0);
  const index = played === 9 ? i.exactHandicap / 2 : i.exactHandicap;
  const slope = i.slope ?? 113;
  let cr = i.cr ?? parSum;
  if (i.cr != null && played === 9 && i.courseHoles === 18) cr = i.cr / 2;
  return Math.round(index * (slope / 113) + (cr - parSum));
}

/**
 * Golpes de ventaja por hoyo según el índice de hándicap del hoyo.
 * Devuelve hole_number → golpes extra. Con hándicap de juego negativo
 * (plus) se devuelven golpes (-1) en los hoyos más fáciles.
 */
export function strokeAllocation(holes: { hole_number: number; handicap_index: number }[], ph: number): Map<number, number> {
  const n = holes.length;
  const ranked = [...holes].sort((a, b) => a.handicap_index - b.handicap_index || a.hole_number - b.hole_number);
  const out = new Map<number, number>();
  ranked.forEach((h, i) => {
    const rank = i + 1;
    let extra: number;
    if (ph >= 0) extra = Math.floor(ph / n) + (rank <= ph % n ? 1 : 0);
    else {
      const back = -ph;
      extra = -(Math.floor(back / n) + (rank > n - (back % n) ? 1 : 0));
    }
    out.set(h.hole_number, extra);
  });
  return out;
}

/** Puntos Stableford de un hoyo. Recogida o sin golpes => 0. */
export function stablefordPoints(par: number, strokes: number | null, extra: number, pickedUp: boolean): number {
  if (pickedUp || strokes == null) return 0;
  return Math.max(0, 2 + par + extra - strokes);
}

export interface HoleResult {
  par: number;
  strokes: number | null;
  pickedUp: boolean;
  extra: number;
}

export interface Totals {
  /** Suma de golpes de los hoyos completados (sin recogidas). */
  gross: number;
  /** Stableford con golpes de ventaja. */
  stableford: number;
  /** Stableford scratch: sin golpes de ventaja. */
  scratch: number;
  /** Gross − par de los hoyos con golpes. */
  toPar: number;
  /** Hoyos con golpes o recogidos. */
  done: number;
  pickedUp: number;
  total: number;
}

export function totalsOf(rows: HoleResult[]): Totals {
  const t: Totals = { gross: 0, stableford: 0, scratch: 0, toPar: 0, done: 0, pickedUp: 0, total: rows.length };
  let parPlayed = 0;
  for (const r of rows) {
    if (r.pickedUp) {
      t.done++;
      t.pickedUp++;
    } else if (r.strokes != null) {
      t.done++;
      t.gross += r.strokes;
      parPlayed += r.par;
      t.stableford += stablefordPoints(r.par, r.strokes, r.extra, false);
      t.scratch += stablefordPoints(r.par, r.strokes, 0, false);
    }
  }
  t.toPar = t.gross - parPlayed;
  return t;
}

export type Sex = 'men' | 'women';

export interface HoleIndexes {
  handicap_index: number;
  handicap_index_men?: number | null;
  handicap_index_women?: number | null;
}

/** Índice de dificultad del hoyo para esa categoría; cae al índice único si no hay distinción. */
export function holeIndexFor(h: HoleIndexes, sex: Sex): number {
  return sex === 'women' ? (h.handicap_index_women ?? h.handicap_index) : (h.handicap_index_men ?? h.handicap_index);
}

/** ¿El campo tiene índices distintos para damas? */
export function hasSexIndexes(holes: HoleIndexes[]): boolean {
  return holes.some((h) => h.handicap_index_women != null);
}
