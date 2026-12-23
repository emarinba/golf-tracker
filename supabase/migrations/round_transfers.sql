-- Copiar/transferir una partida terminada propia a otra cuenta mediante un código de un solo uso. Idempotente.
-- Sin esta migración la app sigue funcionando, pero «Copiar a otra cuenta» mostrará un error.
--
-- Diseño y seguridad:
--  * Tabla `round_transfers` SIN acceso directo (RLS activada, sin políticas, sin grants a anon/authenticated).
--  * Todo pasa por RPC `security definer` solo para usuarios autenticados (nunca anon):
--      create_round_transfer(round_id)  -> solo el propietario de una partida terminada; caduca a los 7 días.
--      preview_round_transfer(code)     -> estado + resumen mínimo (sin emails ni ids) para la vista previa.
--      claim_round_transfer(code)       -> clona la partida en la cuenta de quien reclama y marca el código como usado.
--  * NO usa el enlace público de solo lectura (share_code) y la copia NO arrastra share_code/share_enabled.
--  * La copia conserva el hándicap de la ronda original (exact_handicap / playing_handicap) y los scores hoyo a hoyo.
--  * Doble pulsación: el código se bloquea con `for update`; repetir el reclamo con la misma cuenta devuelve la misma copia.

create table if not exists public.round_transfers (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique,
  round_id     uuid not null references public.rounds(id) on delete cascade,
  created_by   uuid not null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  used_at      timestamptz,
  used_by      uuid,
  new_round_id uuid references public.rounds(id) on delete set null
);
alter table public.round_transfers enable row level security;
revoke all on public.round_transfers from public, anon, authenticated;

-- ---------- Generar (solo el propietario) ----------
create or replace function public.create_round_transfer(p_round_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  v_code text;
  v_exp timestamptz := now() + interval '7 days';
begin
  if uid is null then
    raise exception 'Sesión requerida' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.rounds
     where id = p_round_id and created_by = uid and status in ('completed', 'finished')
  ) then
    raise exception 'Solo puedes copiar partidas terminadas que sean tuyas' using errcode = '42501';
  end if;

  -- Un único código vigente por partida: se retiran los anteriores sin usar.
  delete from public.round_transfers where round_id = p_round_id and used_at is null;

  loop
    v_code := substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
    begin
      insert into public.round_transfers (code, round_id, created_by, expires_at)
      values (v_code, p_round_id, uid, v_exp);
      exit;
    exception when unique_violation then
      null; -- reintentar con otro código
    end;
  end loop;

  return jsonb_build_object('code', v_code, 'expires_at', v_exp);
end;
$$;

-- ---------- Vista previa (receptor) ----------
create or replace function public.preview_round_transfer(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  t record;
  r record;
  v_state text;
  holes jsonb;
begin
  if uid is null then
    raise exception 'Sesión requerida' using errcode = '42501';
  end if;
  if p_code is null or length(p_code) < 8 or length(p_code) > 32 then
    return jsonb_build_object('state', 'missing');
  end if;

  select * into t from public.round_transfers where code = p_code;
  if not found then
    return jsonb_build_object('state', 'missing');
  end if;

  v_state := case
    when t.created_by = uid then 'own'
    when t.used_at is not null then 'used'
    when t.expires_at <= now() then 'expired'
    else 'ok'
  end;
  if v_state in ('used', 'expired') then
    return jsonb_build_object('state', v_state);
  end if;

  select ro.course_id, ro.created_at, ro.holes_played, ro.status, to_jsonb(ro)->>'name' as round_name,
         c.name as course_name, c.city, c.province, rp.id as player_id, rp.tee_color, rp.playing_handicap
    into r
    from public.rounds ro
    join public.courses c on c.id = ro.course_id
    left join lateral (
      select p.id, p.tee_color, p.playing_handicap from public.round_players p where p.round_id = ro.id order by p.id limit 1
    ) rp on true
   where ro.id = t.round_id;
  if not found then
    return jsonb_build_object('state', 'missing');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'hole_number', s.hole_number, 'par', h.par, 'handicap_index', h.handicap_index,
           'handicap_index_men', to_jsonb(h)->'handicap_index_men',
           'handicap_index_women', to_jsonb(h)->'handicap_index_women',
           'strokes', s.strokes, 'extra_strokes', s.extra_strokes, 'picked_up', s.picked_up
         ) order by s.hole_number), '[]'::jsonb)
    into holes
    from public.scores s
    join public.holes h on h.course_id = r.course_id and h.hole_number = s.hole_number
   where s.round_player_id = r.player_id;

  return jsonb_build_object('state', v_state, 'round', jsonb_build_object(
    'name', r.round_name, 'course_name', r.course_name, 'city', r.city, 'province', r.province,
    'played_at', r.created_at, 'holes_played', r.holes_played, 'status', r.status,
    'tee_color', r.tee_color, 'playing_handicap', r.playing_handicap, 'holes', holes));
end;
$$;

-- ---------- Reclamar (receptor): clona la partida ----------
create or replace function public.claim_round_transfer(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  t record;
  src record;
  v_round uuid;
  v_player uuid;
begin
  if uid is null then
    raise exception 'Sesión requerida' using errcode = '42501';
  end if;
  if p_code is null or length(p_code) < 8 or length(p_code) > 32 then
    raise exception 'Código no válido' using errcode = 'P0002';
  end if;

  select * into t from public.round_transfers where code = p_code for update;
  if not found then
    raise exception 'Código no válido' using errcode = 'P0002';
  end if;

  -- Doble pulsación / reintento de la misma cuenta: devuelve la copia ya creada.
  if t.used_at is not null and t.used_by = uid and t.new_round_id is not null then
    return jsonb_build_object('round_id', t.new_round_id, 'already', true);
  end if;
  if t.created_by = uid then
    raise exception 'Esta partida ya es tuya' using errcode = 'P0001';
  end if;
  if t.used_at is not null then
    raise exception 'Este código ya se ha usado' using errcode = 'P0001';
  end if;
  if t.expires_at <= now() then
    raise exception 'Este código ha caducado' using errcode = 'P0001';
  end if;

  select ro.course_id, ro.created_at, ro.holes_played, ro.status, to_jsonb(ro)->>'name' as round_name
    into src from public.rounds ro where ro.id = t.round_id;
  if not found then
    raise exception 'La partida original ya no existe' using errcode = 'P0002';
  end if;

  -- Cabecera (sin share_code / share_enabled: se quedan en sus valores por defecto).
  insert into public.rounds (created_by, course_id, holes_played, status, created_at)
  values (uid, src.course_id, src.holes_played, src.status, src.created_at)
  returning id into v_round;

  if src.round_name is not null and exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'rounds' and column_name = 'name'
  ) then
    execute 'update public.rounds set name = $1 where id = $2' using src.round_name, v_round;
  end if;

  -- Jugador: tee y hándicap originales, sin recalcular.
  insert into public.round_players (round_id, tee_color, exact_handicap, playing_handicap)
  select v_round, p.tee_color, p.exact_handicap, p.playing_handicap
    from public.round_players p
   where p.round_id = t.round_id
   order by p.id
   limit 1
  returning id into v_player;

  -- Detalle hoyo a hoyo.
  insert into public.scores (round_player_id, hole_id, hole_number, strokes, putts, picked_up, extra_strokes)
  select v_player, s.hole_id, s.hole_number, s.strokes, s.putts, s.picked_up, s.extra_strokes
    from public.scores s
   where s.round_player_id = (select p.id from public.round_players p where p.round_id = t.round_id order by p.id limit 1);

  update public.round_transfers set used_at = now(), used_by = uid, new_round_id = v_round where id = t.id;

  return jsonb_build_object('round_id', v_round, 'already', false);
end;
$$;

revoke all on function public.create_round_transfer(uuid) from public, anon;
revoke all on function public.preview_round_transfer(text) from public, anon;
revoke all on function public.claim_round_transfer(text) from public, anon;
grant execute on function public.create_round_transfer(uuid) to authenticated;
grant execute on function public.preview_round_transfer(text) to authenticated;
grant execute on function public.claim_round_transfer(text) to authenticated;
