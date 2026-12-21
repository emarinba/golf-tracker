// Producción (build de Vercel). Sustituye los placeholders antes de desplegar.
// La anon key es pública por diseño; protege los datos con RLS en Supabase.
export const environment = {
  production: true,
  supabaseUrl: 'https://YOUR-PROJECT-REF.supabase.co',
  supabaseAnonKey: 'YOUR-SUPABASE-ANON-KEY',
};
