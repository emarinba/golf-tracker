-- OPCIONAL: índices de dificultad distintos para caballeros y damas.
-- Seguro de ejecutar varias veces. No modifica filas existentes ni toca `handicap_index`.
alter table public.holes
  add column if not exists handicap_index_men   smallint check (handicap_index_men   between 1 and 18),
  add column if not exists handicap_index_women smallint check (handicap_index_women between 1 and 18);

comment on column public.holes.handicap_index       is 'Índice general (o de caballeros si hay distinción por sexo).';
comment on column public.holes.handicap_index_men   is 'Índice de caballeros (opcional; si es null se usa handicap_index).';
comment on column public.holes.handicap_index_women is 'Índice de damas (opcional; si es null se usa handicap_index).';
