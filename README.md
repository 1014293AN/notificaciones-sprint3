# Módulo de Notificaciones – Marketplace (Equipo 3)

Backend de notificaciones: Node.js + Express, arquitectura hexagonal
(dominio / aplicación / infraestructura), persistencia en **Supabase**
(Postgres + Auth), siguiendo `GUIA_EQUIPO_3.md` (requerimientos del
19-nov-2026).

> **Estado:** el código está listo, pero **todavía no hay un proyecto
> Supabase creado**. Sin esos pasos (abajo) el servidor arranca con
> `REPOSITORIO=memoria` o `archivo` para desarrollo, pero **no** con auth real
> ni con persistencia definitiva.

## 1. Instalar y correr

```bash
npm install
cp .env.ejemplo .env     # completar con los valores de su proyecto Supabase
npm start                # http://localhost:3000
npm test                 # pruebas automáticas (no requieren Supabase)
```

## 2. Configurar Supabase (pendiente — nadie del equipo lo ha creado aún)

1. Crear un proyecto en [supabase.com](https://supabase.com).
2. En **SQL Editor**, correr `migraciones/001_notificaciones.sql` (crea la
   tabla `notificaciones`, el índice único de `evento_id` para idempotencia,
   y las políticas RLS).
3. En **Authentication**, crear los usuarios de prueba y asignarles el rol en
   `app_metadata` (NO en los datos de perfil editables por el usuario):
   ```json
   { "rol": "Comprador" }   // o "Vendedor" / "Admin"
   ```
   Esto se hace con la API de administración de Supabase Auth (`service_role`
   key), por ejemplo:
   ```bash
   curl -X PUT 'https://<proyecto>.supabase.co/auth/v1/admin/users/<user-id>' \
     -H "apikey: <service_role_key>" -H "Authorization: Bearer <service_role_key>" \
     -H "Content-Type: application/json" \
     -d '{"app_metadata": {"rol": "Comprador"}}'
   ```
4. Copiar `Project URL` y la **`service_role` key** (Settings → API) a `.env`:
   ```
   SUPABASE_URL=https://xxxx.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=ey...   # NUNCA la expongan en el frontend ni en Git
   ```

La `service_role` key ignora RLS (sección 6 de la guía lo advierte), así que
la autorización por dueño/rol se valida en el código (`servidor.js` +
`seguridad/autenticacion.js`), no solo en las políticas de la base de datos.
RLS queda igual habilitado como segunda capa de defensa.

## 3. Variables de entorno

| Variable | Obligatoria | Qué es |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Sí (incluso en desarrollo) | Supabase Auth valida el token de los usuarios siempre, aunque la persistencia sea memoria/archivo |
| `REPOSITORIO` | No | `supabase` (default si hay credenciales), `archivo` o `memoria` — estas dos últimas solo para desarrollo interno (sección 5.3 de la guía) |
| `SERVICE_TOKENS` | Sí, para que los productores puedan crear notificaciones | Formato `PAGOS:token1,ORDENES:token2,...` — credencial de servicio a servicio, ver sección 6 |
| `ADMIN_USER_IDS` | Para las reglas automáticas | UUIDs de usuarios con rol Admin, separados por coma, a quienes notificar |
| `HORAS_SIN_DESPACHO` | No (default 24) | Umbral de la regla de despacho |
| `FALLOS_PASARELA_UMBRAL` | No (default 3) | Umbral de la regla de pasarela |
| `CRON_REGLAS_AUTOMATICAS` | No (default cada 30 min) | Expresión cron |
| `PORT` | No (default 3000) | Puerto del servicio |

## 4. Contrato HTTP

Ver `docs/openapi.json`, servido como Swagger en `/docs` cuando el servidor
está corriendo.

- `POST /api/notificaciones` — **solo módulos productores**, con
  `X-Service-Token` (no con el token de un usuario). Acepta `eventoId`
  opcional para idempotencia: reintentar el mismo `eventoId` devuelve la
  notificación ya creada en vez de duplicarla.
- `GET /api/notificaciones` — requiere `Authorization: Bearer <access_token>`
  de Supabase Auth. Un usuario normal siempre ve las suyas (se ignora
  `usuarioId` si lo manda); un Admin puede pasar `?usuarioId=` para ver las
  de otro.
- `PATCH /api/notificaciones/:id/leer`, `PUT /api/notificaciones/marcar-todas`,
  `DELETE /api/notificaciones` — mismo esquema de auth y de dueño/Admin.
- `GET /health` — sin auth, no expone datos.

Errores: `400` datos inválidos, `401` falta/token inválido, `403` rol o dueño
incorrecto, `404` no existe, `500` falla interna (Supabase, etc.).

## 5. Decisiones abiertas — **confirmar con el equipo / profesor antes de entregar**

1. **RF-24 (borrado) vs. auditoría/historial de 30 días:** la guía señala el
   conflicto y pide decidir. Por ahora `DELETE /api/notificaciones` **archiva**
   (`eliminada = true`), no borra la fila físicamente. Si el equipo confirma
   que debe ser borrado físico, hay que cambiar `borrarPorUsuario` en los tres
   repositorios para hacer un DELETE real.
2. **Reglas automáticas (24h sin despacho / 3 fallos de pasarela):** este
   módulo no tiene los datos de pedidos ni de intentos de pago (viven en
   Órdenes y Pagos), y la guía misma dice que ese contrato de integración
   todavía no está cerrado. `src/infraestructura/tareas/reglasAutomaticas.js`
   infiere ambas reglas a partir de las notificaciones que el módulo ya
   recibió, como punto de partida razonable — no como el contrato definitivo.
   Está documentado con detalle en los comentarios de ese archivo.
3. **Numeración de equipos:** la guía advierte que "Equipo 3" aparece también
   como Órdenes en otro backlog. Usamos nombres de módulo (`PAGOS`, `ORDENES`,
   etc.) como identificadores estables en vez de números de equipo.
4. **Lista de Admins:** no hay (todavía) un endpoint para listarlos desde
   Supabase Auth, así que se configuran por `ADMIN_USER_IDS` en el entorno.

## 6. Despliegue en Render

1. Crear un *Web Service* en Render apuntando a este repo, build `npm install`,
   start `npm start`.
2. Cargar las variables de entorno de la sección 3 en el panel de Render (no
   subir `.env` a Git — ver `.gitignore`).
3. Verificar `GET /health` y que `/docs` muestre la versión publicada de
   Swagger.
4. Entregar al resto de equipos: URL base, `/docs`, tipos/orígenes vigentes
   (sección 3 de la guía) y el comportamiento de errores/reintentos (sección 4).

```text
API Base URL: https://<nombre-del-servicio>.onrender.com/api
Swagger URL:  https://<nombre-del-servicio>.onrender.com/docs
```

## 7. Arquitectura

```
src/dominio/Notificacion.js                           entidad, validaciones, archivar()
src/aplicacion/CasosDeUso.js                           casos de uso (idempotencia, dueño/rol)
src/infraestructura/web/servidor.js                    adaptador de entrada: API REST + Swagger
src/infraestructura/seguridad/autenticacion.js         valida Supabase Auth, roles
src/infraestructura/seguridad/autorizacionServicio.js  credencial de servicio para productores
src/infraestructura/supabase/cliente.js                cliente de Supabase
src/infraestructura/persistencia/RepositorioSupabase.js   adaptador de salida: Supabase (producción)
src/infraestructura/persistencia/RepositorioArchivoJSON.js adaptador de salida: JSON (solo dev)
src/infraestructura/persistencia/RepositorioEnMemoria.js   adaptador de salida: memoria (solo dev)
src/infraestructura/tareas/reglasAutomaticas.js        tarea programada (24h / 3 fallos)
migraciones/001_notificaciones.sql                     tabla + RLS
docs/openapi.json                                      contrato servido en /docs
main.js                                                conecta todo
```

Para usar otro repositorio: implementar `guardar`, `listarPorUsuario`,
`buscarPorId`, `actualizar`, `marcarTodasComoLeidas`, `borrarPorUsuario`,
`buscarPorEventoId` y `listarUsuariosConActividadReciente`, y cambiarlo en
`main.js`.
