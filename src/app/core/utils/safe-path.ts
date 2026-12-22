/**
 * Devuelve `path` solo si es una ruta interna segura (empieza por una sola `/`,
 * sin barras invertidas, espacios ni caracteres de control); si no, `fallback`.
 * Evita open redirects del tipo `//evil.com`, `/\evil.com` o `https://evil.com`.
 */
export function safeInternalPath(path: string | null | undefined, fallback = '/round'): string {
  if (!path) return fallback;
  return /^\/(?![/\\])[^\\\s\u0000-\u001f]*$/.test(path) ? path : fallback;
}
