/**
 * Lectura tolerante del texto pegado de «Actividad deportiva» (federación).
 * No se conoce un formato fijo: se extraen cabecera (fecha, campo, Resultado Bruto, diferencial) y filas que
 * empiezan por un número de hoyo (1–18) seguido de números. La columna de golpes se detecta cuadrando con el
 * Resultado Bruto y, si no cuadra, se puede elegir a mano en la vista previa.
 */
export interface ActivityRow {
  hole: number;
  nums: number[];
}

export interface ParsedActivity {
  date: string | null; // yyyy-mm-dd
  course: string | null;
  bruto: number | null;
  diff: number | null;
  points: number | null;
  rows: ActivityRow[];
}

const num = (s: string): number => Number(s.replace(',', '.'));

export function parseActivity(text: string): ParsedActivity {
  const t = text ?? '';
  let date: string | null = null;
  const d = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(t);
  if (d) {
    const [dd, mm, yy] = [Number(d[1]), Number(d[2]), Number(d[3])];
    if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12) date = `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  }
  const courseM = /(?:^|\n)\s*(?:Campo|Club)\s*[:\-]?\s*([^\n\t]{3,80})/i.exec(t);
  const brutoM = /Resultado\s+Bruto\D{0,30}?(\d{2,3})\b/i.exec(t);
  const diffM = /Diferencial\D{0,30}?(-?\d+(?:[.,]\d+)?)/i.exec(t);
  const ptsM = /Stableford\D{0,30}?(\d{1,3})\b/i.exec(t);

  const rows: ActivityRow[] = [];
  const seen = new Set<number>();
  for (const line of t.split(/\r?\n/)) {
    const m = /^\s*(?:hoyo\s*)?(\d{1,2})(?=[\s|;:\t]|$)[\s|;:\t-]*(.*)$/i.exec(line);
    if (!m) continue;
    const hole = Number(m[1]);
    if (hole < 1 || hole > 18 || seen.has(hole)) continue;
    const nums: number[] = [];
    for (const tok of m[2].split(/[\s|;\t]+/)) {
      if (/^\d+$/.test(tok)) nums.push(Number(tok));
      else if (tok === '-' || tok === '–') nums.push(0);
    }
    if (!nums.length) continue;
    seen.add(hole);
    rows.push({ hole, nums });
  }
  rows.sort((a, b) => a.hole - b.hole);

  return {
    date,
    course: courseM ? courseM[1].trim() : null,
    bruto: brutoM ? Number(brutoM[1]) : null,
    diff: diffM ? num(diffM[1]) : null,
    points: ptsM ? Number(ptsM[1]) : null,
    rows,
  };
}

/** hoyo → golpes de esa columna, ignorando vacíos/ceros (hoyos 10-18 en 9 hoyos, `VUELTA` a 0…). */
export function strokesAt(rows: ActivityRow[], col: number): Map<number, number> {
  const m = new Map<number, number>();
  for (const r of rows) {
    const v = r.nums[col];
    if (v !== undefined && v > 0 && v <= 30) m.set(r.hole, v);
  }
  return m;
}

export function sumOf(m: Map<number, number>): number {
  let s = 0;
  m.forEach((v) => (s += v));
  return s;
}

/** Modalidad deducida: 18 si hay golpes en algún hoyo 10-18. */
export function modeOf(m: Map<number, number>): 9 | 18 {
  return [...m.keys()].some((h) => h > 9) ? 18 : 9;
}

/** Columna cuya suma cuadra con el Resultado Bruto; si no hay, la última columna «plausible» (1–15). */
export function bestColumn(rows: ActivityRow[], bruto: number | null): number {
  const width = Math.max(0, ...rows.map((r) => r.nums.length));
  if (bruto !== null) for (let k = 0; k < width; k++) if (sumOf(strokesAt(rows, k)) === bruto) return k;
  for (let k = width - 1; k >= 0; k--) {
    const vals = rows.map((r) => r.nums[k]).filter((v): v is number => v !== undefined && v > 0);
    if (vals.length && vals.every((v) => v <= 15)) return k;
  }
  return Math.max(0, width - 1);
}

export function columnCount(rows: ActivityRow[]): number {
  return Math.max(0, ...rows.map((r) => r.nums.length));
}
