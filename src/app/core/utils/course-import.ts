import { TEES, TeeColor } from '../models/course';

type TeeNumbers = Record<TeeColor, number | null>;

export interface ImportedHole {
  hole_number: number;
  par: number;
  /** Índice general (o de caballeros si hay distinción). */
  handicap_index: number;
  /** Índice de damas; null si el campo no distingue por sexo. */
  handicap_index_women: number | null;
  distances: TeeNumbers;
}

export interface ImportedCourse {
  name: string;
  city: string;
  province: string;
  country: string;
  holes_count: 9 | 18;
  /** true si algún hoyo tiene un índice de damas distinto al de caballeros. */
  separate_sex: boolean;
  cr: TeeNumbers;
  slope: TeeNumbers;
  holes: ImportedHole[];
}

export type ImportResult = { ok: true; data: ImportedCourse } | { ok: false; errors: string[] };

const TEE_NAME: Record<TeeColor, string> = { white: 'blancas', yellow: 'amarillas', blue: 'azules', red: 'rojas' };

/** Prompt para pegar en Gemini / ChatGPT / Claude junto con el nombre del campo, un PDF o la tarjeta oficial. */
const AI_PROMPT_TEMPLATE = `Eres un asistente que extrae datos de campos de golf para la app Golfty.

Te voy a dar el nombre de un campo, un PDF o los datos de su tarjeta oficial. Quiero que extraigas la información y devuelvas SOLO un JSON válido, sin texto antes ni después, sin explicaciones y sin bloques de código markdown.

Estructura EXACTA (usa exactamente estos nombres de campo):

{
  "name": "Nombre del campo",
  "city": "Ciudad",
  "province": "Provincia (opcional, puede ser null)",
  "country": "País",
  "tees": {
    "white":  { "cr": 71.2, "slope": 128 },
    "yellow": { "cr": 69.8, "slope": 124 },
    "blue":   { "cr": 68.1, "slope": 120 },
    "red":    { "cr": 70.4, "slope": 122 }
  },
  "holes": [
    {
      "hole_number": 1,
      "par": 4,
      "handicap_index": 7,
      "handicap_index_men": 7,
      "handicap_index_women": 11,
      "distance_white": 385,
      "distance_yellow": 370,
      "distance_blue": 350,
      "distance_red": 315
    }
  ]
}

Reglas:
- "holes" debe tener exactamente 9 o 18 objetos, con hole_number consecutivo desde 1 (1..9 o 1..18), sin repetir ni saltarte ninguno.
- "par": número entero entre 3 y 6.
- "handicap_index": número entero entre 1 y 18 (el índice de hándicap / "stroke index" de la tarjeta), sin repetir entre hoyos.
- En CADA hoyo incluye los tres campos: "handicap_index", "handicap_index_men" (índice de hándicap de caballeros, entero 1–18) y "handicap_index_women" (índice de hándicap de damas, entero 1–18). Ninguno puede repetirse entre hoyos dentro de su categoría.
- Si la tarjeta tiene índices DISTINTOS para caballeros y damas: "handicap_index_men" y "handicap_index_women" llevan cada uno el suyo, y "handicap_index" repite el de caballeros.
- Si la tarjeta NO distingue por sexo (un solo índice por hoyo): repite ese único valor en "handicap_index", "handicap_index_men" y "handicap_index_women".
- Distancias en METROS. Si la tarjeta está en yardas, conviértelas (1 yarda = 0,9144 m) y redondea al entero.
- "cr" (Course Rating) y "slope" (Slope Rating) por barras: white = blancas, yellow = amarillas, blue = azules, red = rojas. Si una barra no existe o no tienes sus datos, pon "cr": null y "slope": null (ambos a la vez). El slope va de 55 a 155.
- Si no hay distancia de una barra en algún hoyo, pon null en ese campo.
- Todos los números deben ser números JSON (no texto) y usar punto decimal.
- NO inventes datos. Si no puedes encontrar de forma fiable el par o el índice de hándicap de los hoyos, devuelve únicamente: {"error": "motivo breve"}.

Devuelve únicamente el JSON.

Datos del campo:
__CAMPO__

Si te adjunto un PDF o pego los datos de la tarjeta oficial, úsalos como fuente principal; si no, busca los datos oficiales de ese campo. Recuerda: responde únicamente con el JSON.`;

/** Prompt listo para pegar: ya incluye el nombre del campo y la localidad. */
export function buildAiPrompt(name: string, place: string): string {
  const lines = [`Nombre del campo: ${name.trim()}`];
  if (place.trim()) lines.push(`Localidad / Provincia: ${place.trim()}`);
  return AI_PROMPT_TEMPLATE.replace('__CAMPO__', () => lines.join('\n'));
}

/** Normaliza un nombre para compararlo: sin tildes, mayúsculas ni espacios extra. */
export function normalizeName(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Ejemplo ficticio (18 hoyos) para ver el formato. */
export function exampleCourseJson(): string {
  const pars = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 4, 5, 4];
  const hcp = [7, 1, 15, 9, 3, 17, 5, 11, 13, 8, 16, 2, 12, 4, 18, 14, 6, 10];
  const holes = pars.map((par, i) => {
    const white = par === 3 ? 165 : par === 4 ? 385 : 515;
    return {
      hole_number: i + 1,
      par,
      handicap_index: hcp[i],
      handicap_index_men: hcp[i],
      handicap_index_women: ((hcp[i] + 3) % 18) + 1,
      distance_white: white,
      distance_yellow: white - 15,
      distance_blue: white - 35,
      distance_red: white - 70,
    };
  });
  return JSON.stringify(
    {
      name: 'Club de Golf Ejemplo',
      city: 'Madrid',
      province: 'Madrid',
      country: 'España',
      tees: {
        white: { cr: 71.2, slope: 128 },
        yellow: { cr: 69.8, slope: 124 },
        blue: { cr: 68.1, slope: 120 },
        red: { cr: 70.4, slope: 122 },
      },
      holes,
    },
    null,
    2,
  );
}

/** number | null si es válido; `undefined` si no es un número. Acepta "12", "12,5" y null/"". */
function toNum(v: unknown): number | null | undefined {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string') {
    const n = Number(v.trim().replace(',', '.'));
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function extractJson(raw: string): string {
  let t = raw.trim();
  const fence = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) t = fence[1].trim();
  if (!t.startsWith('{')) {
    const a = t.indexOf('{');
    const b = t.lastIndexOf('}');
    if (a !== -1 && b > a) t = t.slice(a, b + 1); // la IA añadió texto alrededor
  }
  return t;
}

/** Parsea y valida el JSON generado por la IA. No toca Supabase. */
export function parseCourseJson(raw: string): ImportResult {
  if (!raw.trim()) return { ok: false, errors: ['Pega primero el JSON generado por la IA.'] };

  let obj: unknown;
  try {
    obj = JSON.parse(extractJson(raw));
  } catch (e) {
    return { ok: false, errors: [`El texto no es un JSON válido (${e instanceof Error ? e.message : 'error de sintaxis'}).`] };
  }
  if (!isObj(obj)) return { ok: false, errors: ['El JSON debe ser un objeto con name, tees y holes.'] };
  if (typeof obj['error'] === 'string') return { ok: false, errors: [`La IA no pudo obtener los datos: ${obj['error']}`] };

  const errors: string[] = [];

  const name = str(obj['name']);
  if (!name) errors.push('Falta "name" (nombre del campo).');

  // ---- Barras ----
  const cr: TeeNumbers = { white: null, yellow: null, blue: null, red: null };
  const slope: TeeNumbers = { white: null, yellow: null, blue: null, red: null };
  const tees = obj['tees'];
  if (tees !== undefined && tees !== null && !isObj(tees)) {
    errors.push('"tees" debe ser un objeto con white, yellow, blue y red.');
  } else if (isObj(tees)) {
    for (const t of TEES) {
      const e = tees[t];
      if (e === undefined || e === null) continue;
      if (!isObj(e)) {
        errors.push(`tees.${t} debe ser un objeto { "cr": …, "slope": … }.`);
        continue;
      }
      const c = toNum(e['cr']);
      const s = toNum(e['slope']);
      if (c === undefined) errors.push(`tees.${t}.cr no es un número.`);
      else if (s === undefined) errors.push(`tees.${t}.slope no es un número.`);
      else if ((c === null) !== (s === null)) errors.push(`Barras ${TEE_NAME[t]}: CR y Slope deben venir los dos o ninguno.`);
      else if (c !== null && s !== null) {
        if (c < 20 || c > 90) errors.push(`Barras ${TEE_NAME[t]}: CR ${c} fuera de rango (20–90).`);
        else if (s < 55 || s > 155) errors.push(`Barras ${TEE_NAME[t]}: Slope ${s} fuera de rango (55–155).`);
        else {
          cr[t] = c;
          slope[t] = s;
        }
      }
    }
  }

  // ---- Hoyos ----
  const rawHoles = obj['holes'];
  const holes: ImportedHole[] = [];
  let count: 9 | 18 | null = null;
  if (!Array.isArray(rawHoles)) {
    errors.push('Falta "holes" (lista de 9 o 18 hoyos).');
  } else {
    if (rawHoles.length === 9 || rawHoles.length === 18) count = rawHoles.length;
    else errors.push(`"holes" debe tener 9 o 18 hoyos y tiene ${rawHoles.length}.`);

    const seenNum = new Set<number>();
    const seenHcp = new Map<number, number>();
    const seenWomen = new Map<number, number>();
    let womenCount = 0;
    rawHoles.forEach((rh, i) => {
      const label = `Hoyo #${i + 1} de la lista`;
      if (!isObj(rh)) {
        errors.push(`${label}: no es un objeto.`);
        return;
      }
      const n = toNum(rh['hole_number']);
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 18) {
        errors.push(`${label}: "hole_number" inválido.`);
        return;
      }
      if (count && n > count) errors.push(`Hoyo ${n}: el número supera los ${count} hoyos del campo.`);
      if (seenNum.has(n)) errors.push(`Hoyo ${n}: aparece repetido.`);
      seenNum.add(n);

      const par = toNum(rh['par']);
      if (typeof par !== 'number' || !Number.isInteger(par) || par < 3 || par > 6) errors.push(`Hoyo ${n}: "par" debe ser un entero entre 3 y 6.`);
      // Caballeros: handicap_index_men si viene; si no, handicap_index (índice único).
      const hMen = toNum(rh['handicap_index_men']);
      const hGen = toNum(rh['handicap_index']);
      if (hMen === undefined) errors.push(`Hoyo ${n}: "handicap_index_men" no es un número.`);
      const hcp = typeof hMen === 'number' ? hMen : hGen;
      const hW = toNum(rh['handicap_index_women']);
      if (hW === undefined) errors.push(`Hoyo ${n}: "handicap_index_women" no es un número.`);
      else if (hW !== null) {
        if (!Number.isInteger(hW) || hW < 1 || hW > 18) errors.push(`Hoyo ${n}: "handicap_index_women" debe ser un entero entre 1 y 18.`);
        else if (seenWomen.has(hW)) errors.push(`Hoyo ${n}: el hándicap de damas ${hW} ya lo tiene el hoyo ${seenWomen.get(hW)}.`);
        else seenWomen.set(hW, n);
        womenCount++;
      }
      if (typeof hcp !== 'number' || !Number.isInteger(hcp) || hcp < 1 || hcp > 18) {
        errors.push(`Hoyo ${n}: "handicap_index" debe ser un entero entre 1 y 18.`);
      } else if (seenHcp.has(hcp)) {
        errors.push(`Hoyo ${n}: el hándicap ${hcp} ya lo tiene el hoyo ${seenHcp.get(hcp)}.`);
      } else seenHcp.set(hcp, n);

      const distances: TeeNumbers = { white: null, yellow: null, blue: null, red: null };
      for (const t of TEES) {
        const d = toNum(rh[`distance_${t}`]);
        if (d === undefined || (d !== null && d < 0)) errors.push(`Hoyo ${n}: "distance_${t}" debe ser un número ≥ 0 o null.`);
        else distances[t] = d === null ? null : Math.round(d);
      }
      if (typeof par === 'number' && typeof hcp === 'number') {
        holes.push({ hole_number: n, par, handicap_index: hcp, handicap_index_women: typeof hW === 'number' ? hW : null, distances });
      }
    });

    if (womenCount > 0 && womenCount < rawHoles.length) {
      errors.push('"handicap_index_women" debe venir en todos los hoyos o en ninguno.');
    }

    if (count) {
      for (let k = 1; k <= count; k++) if (!seenNum.has(k)) errors.push(`Falta el hoyo ${k}.`);
    }
  }

  if (errors.length || !count) return { ok: false, errors: errors.length ? errors : ['Datos incompletos.'] };

  holes.sort((a, b) => a.hole_number - b.hole_number);
  return {
    ok: true,
    data: {
      name,
      city: str(obj['city']),
      province: str(obj['province']),
      country: str(obj['country']),
      holes_count: count,
      // Solo hay distinción real si algún hoyo tiene un índice de damas distinto al general.
      separate_sex: holes.some((h) => h.handicap_index_women !== null && h.handicap_index_women !== h.handicap_index),
      cr,
      slope,
      holes,
    },
  };
}
