-- Migración inicial del Módulo de Notificaciones (Equipo 3 - Marketplace).
-- Correr en el SQL Editor del proyecto Supabase, o con `supabase db push`
-- si usan la CLI. Pensada para Postgres + Supabase Auth.
--
-- Decisiones reflejadas acá (ver también README y comentarios en el código):
--  * "usuarioId" referencia al usuario de Supabase Auth (auth.users.id, UUID).
--  * Borrado = archivado (columna eliminada), no DELETE físico, por el
--    conflicto que señala la guía entre RF-24 y conservar auditoría/historial
--    de 30 días. Si el equipo decide que debe ser borrado físico, cambien el
--    repositorio para hacer DELETE real en vez de UPDATE eliminada = true.
--  * "evento_id" es único por fila cuando no es nulo, para idempotencia: un
--    reintento del mismo evento de un módulo productor no duplica la fila.

create table if not exists public.notificaciones (
  id          bigint generated always as identity primary key,
  usuario_id  uuid not null references auth.users (id),
  tipo        text not null check (tipo in (
                'PAGO_APROBADO', 'PAGO_RECHAZADO', 'PAGO_PENDIENTE', 'CAMBIO_ESTADO_PEDIDO',
                'NUEVO_PEDIDO', 'PAGO_ACREDITADO', 'CANCELACION_REEMBOLSO', 'RECLAMO_CANCELACION',
                'RECORDATORIO_DESPACHO', 'ALERTA_PASARELA'
              )),
  mensaje     text not null,
  orden_id    text,
  origen      text check (origen is null or origen in (
                'PAGOS', 'ORDENES', 'ENVIOS', 'SEGUIMIENTO', 'CONTABILIDAD', 'SISTEMA'
              )),
  leida       boolean not null default false,
  eliminada   boolean not null default false,
  evento_id   text,
  fecha       timestamptz not null default now()
);

-- Idempotencia: el mismo evento_id no puede producir dos notificaciones.
-- (NULL no entra en el UNIQUE, así que notificaciones sin evento_id no chocan entre sí.)
create unique index if not exists notificaciones_evento_id_unico
  on public.notificaciones (evento_id)
  where evento_id is not null;

create index if not exists notificaciones_por_usuario
  on public.notificaciones (usuario_id, fecha desc);

create index if not exists notificaciones_no_leidas
  on public.notificaciones (usuario_id)
  where leida = false and eliminada = false;

-- RLS: cada usuario (Comprador/Vendedor) solo ve y modifica sus propias
-- notificaciones. El rol se guarda en auth.users.raw_app_meta_data->>'rol'
-- (app_metadata, administrado por el servidor; ver sección 6 de la guía).
alter table public.notificaciones enable row level security;

create policy "usuario ve sus propias notificaciones"
  on public.notificaciones for select
  using (
    usuario_id = auth.uid()
    or coalesce(auth.jwt() -> 'app_metadata' ->> 'rol', '') = 'Admin'
  );

create policy "usuario actualiza (marcar leída / archivar) sus propias notificaciones"
  on public.notificaciones for update
  using (
    usuario_id = auth.uid()
    or coalesce(auth.jwt() -> 'app_metadata' ->> 'rol', '') = 'Admin'
  );

-- El backend inserta usando la service_role key (que ignora RLS), porque
-- quien crea una notificación es un módulo productor autenticado con
-- credencial de servicio, no el usuario final (sección 6 de la guía).
-- Esta política queda para cubrir el caso de que, en el futuro, alguna
-- inserción se haga con el token del propio usuario.
create policy "insertar solo para uno mismo"
  on public.notificaciones for insert
  with check (usuario_id = auth.uid());
