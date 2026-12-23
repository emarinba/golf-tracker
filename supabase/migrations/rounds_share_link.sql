-- Enlace corto público de solo lectura para compartir la tarjeta de una partida. Idempotente.
-- Sin esta migración la app sigue funcionando, pero «Compartir» mostrará un error.
--
-- Seguridad: NO se concede ningún acceso directo a tablas a `anon`. El visitante anónimo solo puede llamar a
-- get_shared_round(code), que devuelve un resumen acotado (campo, fecha, hoyos, golpes) sin emails, sin ids de
-- usuario/partida/jugador y sin listados. Activar/desactivar solo lo puede hacer el propietario (set_round_share).

alter table public.rounds
  add column if not exists share_code text,
  add column if not exists share_enabled boolean not null default false;

create unique index if not exists rounds_share_code_key on public.rounds (share_code) where share_code is not null;

-- ---------- Lectura pública (anon + authenticated) ----------
create or replace function public.get_shared_round(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r record;
  holes jsonb;
begin
  if p_code is null or length(p_code) < 8 or length(p_code) > 32 then
    return null;
  end if;

  select ro.id as round_id, ro.course_id, ro.created_at, ro.holes_played, ro.status,
         to_jsonb(ro)->>'name' as round_name,           -- tolerante a que falte la columna `name`
         c.name as course_name, c.city, c.province,
         rp.id as player_id, rp.tee_color, rp.playing_handicap
    into r
    from public.rounds ro
    join public.courses c on c.id = ro.course_id
    left join lateral (
      select p.id, p.tee_color, p.playing_handicap
        from public.round_players p
       where p.round_id = ro.id
       order by p.id
       limit 1
    ) rp on true
   where ro.share_code = p_code and ro.share_enabled = true;

  if not found then
    return null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'hole_number', s.hole_number,
           'par', h.par,
           'handicap_index', h.handicap_index,
           'handicap_index_men', to_jsonb(h)->'handicap_index_men',
           'handicap_index_women', to_jsonb(h)->'handicap_index_women',
           'strokes', s.strokes,
           'extra_strokes', s.extra_strokes,
           'picked_up', s.picked_up
         ) order by s.hole_number), '[]'::jsonb)
    into holes
    from public.scores s
    join public.holes h on h.course_id = r.course_id and h.hole_number = s.hole_number
   where s.round_player_id = r.player_id;

  return jsonb_build_object(
    'name', r.round_name,
    'course_name', r.course_name,
    'city', r.city,
    'province', r.province,
    'played_at', r.created_at,
    'holes_played', r.holes_played,
    'status', r.status,
    'tee_color', r.tee_color,
    'playing_handicap', r.playing_handicap,
    'holes', holes
  );
end;
$$;

revoke all on function public.get_shared_round(text) from public;
grant execute on function public.get_shared_round(text) to anon, authenticated;

-- ---------- Activar / desactivar (solo el propietario) ----------
create or replace function public.set_round_share(p_round_id uuid, p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  code text;
  tries int := 0;
begin
  if uid is null then
    raise exception 'Sesión requerida' using errcode = '42501';
  end if;
  if not exists (select 1 from public.rounds where id = p_round_id and created_by = uid) then
    raise exception 'Partida no encontrada' using errcode = '42501';
  end if;

  if p_enabled then
    select share_code into code from public.rounds where id = p_round_id;
    while code is null loop
      code := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
      begin
        update public.rounds set share_code = code where id = p_round_id and share_code is null;
      exception when unique_violation then
        code := null;
        tries := tries + 1;
        if tries > 5 then raise exception 'No se pudo generar el código'; end if;
      end;
      select share_code into code from public.rounds where id = p_round_id;
    end loop;
  end if;

  update public.rounds set share_enabled = p_enabled where id = p_round_id and created_by = uid;
  return (select jsonb_build_object('share_code', share_code, 'share_enabled', share_enabled) from public.rounds where id = p_round_id);
end;
$$;

revoke all on function public.set_round_share(uuid, boolean) from public, anon;
grant execute on function public.set_round_share(uuid, boolean) to authenticated;
