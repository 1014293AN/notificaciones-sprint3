// ADAPTADOR DE ENTRADA WEB: Express REST API.
const express = require('express');
const path = require('path');
const swaggerUi = require('swagger-ui-express');

const { requerirUsuarioAutenticado } = require('../seguridad/autenticacion');
const { requerirCredencialDeServicio } = require('../seguridad/autorizacionServicio');
const { registrarRutaContabilidad } = require('./eventosContabilidad');

// Traduce un error de las capas de dominio/aplicación/persistencia al código
// HTTP que pide la sección 6 de la guía: "Distingan errores: 400 para datos
// inválidos, 404 cuando el recurso no existe y 500 ante fallo interno."
function responderError(res, e) {
  if (e.esNoEncontrado) return res.status(404).json({ error: e.message });
  if (e.esProhibido) return res.status(403).json({ error: e.message });
  if (e.causaSupabase) return res.status(500).json({ error: 'Error interno al acceder a la base de datos' });
  // Errores de validación de dominio (Notificacion.js, casos de uso con
  // "obligatorio") son Error planos sin marca especial: siguen siendo 400,
  // como ya hacía el servidor original.
  return res.status(400).json({ error: e.message });
}

function crearApp({ crear, listar, marcarLeida, marcarTodas, listarHistorial, borrarNotificaciones }, clienteSupabase) {
  const app = express();
  app.use(express.json());

  // JSON mal formado también debe responder como JSON con { "error": "..." }
  // (sección 6 de la guía), no con el HTML por defecto de Express.
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'JSON mal formado' });
    }
    next(err);
  });

  // Servir archivos estáticos del frontend de prueba del Sprint 1.
  // La guía aclara que este módulo NO construye interfaz gráfica (sección 1 y 6):
  // esto es solo una página de prueba manual para desarrollo, no el entregable.
  app.use(express.static(path.join(__dirname, '../../../public')));

  // Swagger / OpenAPI (sección 7 de la guía: "Swagger corresponda a la
  // versión publicada").
  const documentoOpenApi = require('../../../docs/openapi.json');
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(documentoOpenApi));

  app.get('/health', (req, res) => {
    // No exponer secretos ni datos personales acá (sección 6 de la guía).
    res.json({ estado: 'ok', servicio: 'notificaciones' });
  });

  const autenticar = requerirUsuarioAutenticado(clienteSupabase);

  // POST /api/notificaciones — SOLO para módulos productores (Pagos, Órdenes,
  // Envíos, Seguimiento, Contabilidad), con credencial de servicio a servicio,
  // nunca con el token de un usuario final (sección 6 de la guía).
  app.post('/api/notificaciones', requerirCredencialDeServicio, async (req, res) => {
    try {
      const n = await crear.ejecutar(req.body);
      res.status(201).json(n);
    } catch (e) {
      responderError(res, e);
    }
  });

  // Webhook de Contabilidad (Equipo 6): evento propio con x-api-key.
  registrarRutaContabilidad(app, crear);

  // GET /api/notificaciones?usuarioId=1&limite=50&historial=30dias
  // El usuario normal siempre consulta SUS propias notificaciones (se toma
  // del token, se ignora cualquier usuarioId que mande); un Admin puede pasar
  // ?usuarioId= para consultar las de otro usuario (sección 6: "Admin accede
  // según sus permisos").
  app.get('/api/notificaciones', autenticar, async (req, res) => {
    try {
      const { historial, limite } = req.query;
      const usuarioId = (req.usuario.rol === 'Admin' && req.query.usuarioId) || req.usuario.id;

      if (historial === '30dias' && listarHistorial) {
        const lista = await listarHistorial.ejecutar(usuarioId);
        return res.json(lista);
      }

      const lista = await listar.ejecutar(usuarioId, limite);
      res.json(lista);
    } catch (e) {
      responderError(res, e);
    }
  });

  // PATCH /api/notificaciones/:id/leer
  app.patch('/api/notificaciones/:id/leer', autenticar, async (req, res) => {
    try {
      const n = await marcarLeida.ejecutar(req.params.id, req.usuario);
      res.json(n);
    } catch (e) {
      responderError(res, e);
    }
  });

  // PUT /api/notificaciones/marcar-todas
  app.put('/api/notificaciones/marcar-todas', autenticar, async (req, res) => {
    try {
      const usuarioId = (req.usuario.rol === 'Admin' && req.body.usuarioId) || req.usuario.id;
      const actualizadas = await marcarTodas.ejecutar(usuarioId);
      res.json({ exito: true, actualizadas });
    } catch (e) {
      responderError(res, e);
    }
  });

  // DELETE /api/notificaciones?soloLeidas=true
  // Ver nota de RF-24 en Notificacion.js: esto archiva, no borra físicamente.
  app.delete('/api/notificaciones', autenticar, async (req, res) => {
    try {
      const { soloLeidas, usuarioId: usuarioIdConsulta } = req.query;
      const usuarioId = (req.usuario.rol === 'Admin' && usuarioIdConsulta) || req.usuario.id;
      const esSoloLeidas = soloLeidas === 'true';
      const borradas = await borrarNotificaciones.ejecutar(usuarioId, esSoloLeidas);
      res.json({ exito: true, archivadas: borradas });
    } catch (e) {
      responderError(res, e);
    }
  });

  return app;
}

module.exports = { crearApp };