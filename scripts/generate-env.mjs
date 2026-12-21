// Genera src/environments/environment.prod.ts desde variables de entorno (Vercel).
// Se ejecuta automáticamente antes de `npm run build` (script "prebuild").
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const required = ['SUPABASE_URL', 'SUPABASE_ANON_KEY'];
const missing = required.filter((name) => !process.env[name]?.trim());

if (missing.length > 0) {
  console.error(
    `\n[generate-env] ERROR: faltan variables de entorno: ${missing.join(', ')}.\n` +
      '  Defínelas en Vercel (Project Settings → Environment Variables) o expórtalas antes de compilar.\n',
  );
  process.exit(1);
}

const url = process.env.SUPABASE_URL.trim();
const anonKey = process.env.SUPABASE_ANON_KEY.trim();

const content = `// ARCHIVO GENERADO por scripts/generate-env.mjs. No editar a mano.
export const environment = {
  production: true,
  supabaseUrl: ${JSON.stringify(url)},
  supabaseAnonKey: ${JSON.stringify(anonKey)},
};
`;

const target = resolve(dirname(fileURLToPath(import.meta.url)), '../src/environments/environment.prod.ts');
writeFileSync(target, content);
console.log(`[generate-env] Escrito ${target}`);
