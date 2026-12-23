-- Hándicap exacto de referencia del jugador (se precarga al crear partidas). Idempotente.
-- Sin esta migración la app sigue funcionando: guarda el valor solo en el dispositivo (localStorage).
alter table public.profiles
  add column if not exists handicap_index numeric(4,1);  -- -10.0 a 54.0, null = sin definir

alter table public.profiles
  drop constraint if exists profiles_handicap_index_range;
alter table public.profiles
  add constraint profiles_handicap_index_range check (handicap_index is null or handicap_index between -10 and 54);

-- PERMISOS (ejecutar a mano, revisar antes; NO se aplica automáticamente):
-- Para que cada usuario pueda guardar su perfil en BD, solo sobre las columnas permitidas y nunca `is_admin`:
--
--   revoke update on public.profiles from authenticated;
--   grant  update (nickname, avatar_type, avatar_key, handicap_index) on public.profiles to authenticated;
--
--   drop policy if exists "profiles_update_own" on public.profiles;
--   create policy "profiles_update_own" on public.profiles
--     for update to authenticated
--     using (id = auth.uid())
--     with check (id = auth.uid());
--
-- Antes comprueba que ningún otro flujo (p. ej. admin) dependa de un UPDATE más amplio sobre `profiles`.
