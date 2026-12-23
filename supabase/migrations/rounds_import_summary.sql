-- Importación de partidas terminadas con datos generales (resumen federativo) y, opcionalmente, hoyo a hoyo. Idempotente.
-- Sin esta migración la app sigue funcionando, pero «Importar» mostrará un error al guardar el resumen.
--
-- Una partida importada solo con resumen no tiene filas en `scores`: sus golpes/puntos/diferencial se guardan aquí
-- y la app los usa en Histórico y Evolución hasta que se importen los hoyos (entonces mandan los scores).
alter table public.rounds
  add column if not exists import_gross  smallint,       -- Resultado Bruto (golpes)
  add column if not exists import_points smallint,       -- puntos Stableford de referencia (opcional)
  add column if not exists import_diff   numeric(4,1),   -- diferencial de referencia (opcional)
  add column if not exists import_source text;           -- 'summary' | 'activity'

-- Crear un «campo rápido» desde la app requiere permiso de INSERT en `courses` para el usuario (normalmente solo admin).
-- Si no lo tiene, la app avisa y hay que elegir un campo existente o pedir al admin que lo cree.
