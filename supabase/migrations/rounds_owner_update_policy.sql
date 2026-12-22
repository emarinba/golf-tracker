-- Permite al creador actualizar sus partidas (p. ej. status = 'completed').
-- Sin una política de UPDATE, Supabase devuelve 0 filas SIN error y la partida nunca se cierra.
-- Idempotente: solo crea la política si «rounds» no tiene ya ninguna de UPDATE/ALL.
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'rounds' and cmd in ('UPDATE', 'ALL')
  ) then
    create policy rounds_owner_update on public.rounds
      for update to authenticated
      using (created_by = auth.uid())
      with check (created_by = auth.uid());
  end if;
end $$;
