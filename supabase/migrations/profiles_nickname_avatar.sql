-- Nombre visible y avatar del perfil. Idempotente.
-- Sin esta migración la app sigue funcionando: guarda nickname/avatar solo en el dispositivo (localStorage).
alter table public.profiles
  add column if not exists nickname text,
  add column if not exists avatar_type text,   -- 'google' | 'initials' | 'icon'
  add column if not exists avatar_key text;    -- clave del icono de golf (si avatar_type = 'icon')

-- OJO: para que cada usuario pueda guardar estos campos en BD necesita una política de UPDATE sobre su propia fila.
-- No la creo aquí porque un UPDATE abierto permitiría también cambiar `is_admin`. Opciones seguras: una política
-- con column-level privileges (revoke update; grant update (nickname, avatar_type, avatar_key)) o una función RPC.
