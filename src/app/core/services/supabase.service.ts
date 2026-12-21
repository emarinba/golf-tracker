import { Injectable } from '@angular/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class SupabaseService {
  readonly client: SupabaseClient = createClient(environment.supabaseUrl, environment.supabaseAnonKey, {
    auth: {
      persistSession: true, // la sesión sobrevive a cerrar el navegador / la PWA (localStorage)
      autoRefreshToken: true,
      detectSessionInUrl: true, // necesario al volver de Google (OAuth)
    },
  });
}
