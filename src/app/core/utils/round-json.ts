import { TEES, TeeColor } from '../models/course';

/** Única vía de importación de Golfty: JSON estructurado. */
export interface ImportScore {
  hole: number;
  strokes: number;
  /** Par del hoyo (opcional): permite calcular el par del campo ficticio. */
  par?: number;
}

export interface ImportRound {
  date: string; // yyyy-mm-dd
  course_name: string;
  pending_course: boolean;
  holes_played: 9 | 18;
  gross_total: number;
  stableford_points: number | null;
  differential: number | null;
  name: string | null;
  tee: TeeColor | null;
  playing_handicap: number | null;
  exact_handicap: number | null;
  scores: ImportScore[];
}

export type Parsed<T> = { ok: true; data: T } | { ok: false; errors: string[] };

export const JSON_EXAMPLE = `{
  "rounds": [
    {
      "date": "2025-03-12",
      "course_name": "Nombre del campo",
      "pending_course": false,
      "holes_played": 18,
      "gross_total": 88,
      "stableford_points": 34,
      "differential": 14.2,
      "name": "Torneo de primavera",
      "tee": "yellow",
      "playing_handicap": 20,
      "exact_handicap": 18.4,
      "scores": [
        { "hole": 1, "strokes": 5, "par": 4 },
        { "hole": 2, "strokes": 4, "par": 3 }
      ]
    }
  ]
}`;

export const AI_PROMPT = `Eres un asistente que convierte resultados de golf (PDF, capturas o texto de la federación) al formato de importación de la app Golfty.

Devuelve SOLO un JSON válido, sin texto antes ni después y sin bloques de código markdown, con esta estructura EXACTA:

${JSON_EXAMPLE}

Reglas:
- "rounds" es una lista con una o varias partidas TERMINADAS.
- "date": formato AAAA-MM-DD. "holes_played": 9 o 18.
- "gross_total": Resultado Bruto (golpes totales). "stableford_points" y "differential": solo si aparecen; si no, null.
- "scores": opcional. Un elemento por hoyo realmente jugado ({ "hole": nº de hoyo 1-18, "strokes": golpes, "par": par del hoyo si consta }). No incluyas hoyos vacíos, a 0 ni la fila "VUELTA"/totales. Si no tienes el detalle por hoyo, usa [] u omite "scores".
- "tee": white, yellow, blue o red (o null). "playing_handicap", "exact_handicap" y "name": null si no constan.
- Si no estás seguro del campo, pon el nombre tal cual aparece y "pending_course": true.
- No inventes datos: usa null cuando falte algo.`;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function numOf(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function validDate(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(`${s}T12:00:00`).getTime());
}

function readJson(text: string): { ok: true; v: unknown } | { ok: false; error: string } {
  const t = text.trim();
  if (!t) return { ok: false, error: 'Pega un JSON.' };
  try {
    return { ok: true, v: JSON.parse(t) };
  } catch (e) {
    return { ok: false, error: `JSON no válido: ${e instanceof Error ? e.message : 'error de sintaxis'}` };
  }
}

/** Lee `scores`: [{hole|hole_number, strokes}], ignorando strokes vacíos/0. */
function readScores(v: unknown, at: string, errors: string[]): ImportScore[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) {
    errors.push(`${at}: «scores» debe ser una lista.`);
    return [];
  }
  const out: ImportScore[] = [];
  const seen = new Set<number>();
  v.forEach((it, i) => {
    if (!isObj(it)) return void errors.push(`${at}: scores[${i}] debe ser un objeto { hole, strokes }.`);
    const hole = numOf(it['hole'] ?? it['hole_number']);
    const strokes = numOf(it['strokes']);
    if (hole === null || !Number.isInteger(hole) || hole < 1 || hole > 18) return void errors.push(`${at}: scores[${i}] tiene un «hole» no válido (1-18).`);
    if (strokes === null || strokes === 0) return; // hoyo vacío: se ignora
    if (!Number.isInteger(strokes) || strokes < 1 || strokes > 30) return void errors.push(`${at}: hoyo ${hole} con «strokes» no válido (1-30).`);
    if (seen.has(hole)) return void errors.push(`${at}: el hoyo ${hole} está repetido.`);
    seen.add(hole);
    const par = numOf(it['par']);
    out.push(par !== null && Number.isInteger(par) && par >= 3 && par <= 6 ? { hole, strokes, par } : { hole, strokes });
  });
  return out.sort((a, b) => a.hole - b.hole);
}

/** `{ "rounds": [ ... ] }` → partidas normalizadas, con todos los errores a la vez. */
export function parseImportJson(text: string): Parsed<ImportRound[]> {
  const j = readJson(text);
  if (!j.ok) return { ok: false, errors: [j.error] };
  if (!isObj(j.v) || !Array.isArray(j.v['rounds'])) return { ok: false, errors: ['El JSON debe ser un objeto { "rounds": [ ... ] }.'] };
  const list = j.v['rounds'] as unknown[];
  if (!list.length) return { ok: false, errors: ['«rounds» está vacío.'] };
  if (list.length > 100) return { ok: false, errors: ['Máximo 100 partidas por importación.'] };
  const errors: string[] = [];
  const rounds: ImportRound[] = [];
  list.forEach((raw, i) => {
    const at = `Partida ${i + 1}`;
    if (!isObj(raw)) return void errors.push(`${at}: debe ser un objeto.`);
    const before = errors.length;
    const date = raw['date'];
    if (!validDate(date)) errors.push(`${at}: «date» debe ser AAAA-MM-DD.`);
    const pending = raw['pending_course'] === true;
    const cn = typeof raw['course_name'] === 'string' ? raw['course_name'].trim() : '';
    if (!cn && !pending) errors.push(`${at}: falta «course_name».`);
    const scores = readScores(raw['scores'], at, errors);
    let hp = numOf(raw['holes_played']);
    if (hp === null && scores.length) hp = scores.some((s) => s.hole > 9) ? 18 : 9;
    if (hp !== 9 && hp !== 18) errors.push(`${at}: «holes_played» debe ser 9 o 18.`);
    const sum = scores.reduce((a, s) => a + s.strokes, 0);
    const gross = numOf(raw['gross_total']) ?? (scores.length ? sum : null);
    if (gross === null || gross < 9 || gross > 300) errors.push(`${at}: falta «gross_total» (o scores) con un valor razonable.`);
    const pts = numOf(raw['stableford_points']);
    const diff = numOf(raw['differential']);
    const tee = typeof raw['tee'] === 'string' && (TEES as readonly string[]).includes(raw['tee']) ? (raw['tee'] as TeeColor) : null;
    if (raw['tee'] != null && tee === null) errors.push(`${at}: «tee» debe ser white, yellow, blue o red.`);
    if (errors.length > before) return;
    rounds.push({
      date: date as string,
      course_name: cn || 'Campo pendiente',
      pending_course: pending,
      holes_played: hp as 9 | 18,
      gross_total: gross as number,
      stableford_points: pts,
      differential: diff,
      name: typeof raw['name'] === 'string' && raw['name'].trim() ? raw['name'].trim().slice(0, 60) : null,
      tee,
      playing_handicap: numOf(raw['playing_handicap']),
      exact_handicap: numOf(raw['exact_handicap']),
      scores,
    });
  });
  return errors.length ? { ok: false, errors } : { ok: true, data: rounds };
}

/** Para una partida existente: un array `scores`, `{ scores }`, o `{ rounds: [ { scores } ] }` (una sola partida). */
export function parseScoresJson(text: string): Parsed<ImportScore[]> {
  const j = readJson(text);
  if (!j.ok) return { ok: false, errors: [j.error] };
  let src: unknown = j.v;
  if (isObj(src) && Array.isArray(src['rounds'])) {
    if ((src['rounds'] as unknown[]).length !== 1) return { ok: false, errors: ['Pega una sola partida (o solo el array «scores»).'] };
    src = (src['rounds'] as unknown[])[0];
  }
  if (isObj(src)) src = src['scores'];
  if (!Array.isArray(src)) return { ok: false, errors: ['Pega un array «scores» o una partida con «scores».'] };
  const errors: string[] = [];
  const scores = readScores(src, 'JSON', errors);
  if (!errors.length && !scores.length) errors.push('No hay golpes por hoyo en el JSON.');
  return errors.length ? { ok: false, errors } : { ok: true, data: scores };
}
