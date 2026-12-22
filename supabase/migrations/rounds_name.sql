-- Nombre opcional de la partida (torneo, prácticas…). Idempotente.
alter table public.rounds add column if not exists name text;
