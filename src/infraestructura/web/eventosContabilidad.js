// ADAPTADOR DE ENTRADA: webhook del módulo de Contabilidad (Equipo 6).
//
// Contabilidad NO usa nuestro formato ni X-Service-Token: nos manda su propio
// evento "contabilidad.pago-vendedor.registrado" (v2) por POST, con la clave
// en el header x-api-key, y reintenta si no respondemos 2xx en 5 s.
//
// Variables de entorno:
//   CONTABILIDAD_API_KEY   clave que le dimos a Contabilidad (header x-api-key)
//   MAPEO_USUARIOS         "V-001:<uuid>,V-002:<uuid>" — Contabilidad manda
//                          vendedorId como "V-001", pero nuestra tabla exige el
//                          UUID de Supabase Auth. Si vendedorId ya es un UUID
//                          se usa tal cual.

const crypto = require('crypto');

const TIPO_EVENTO = 'contabilidad.pago-vendedor.registrado';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function leerMapeoUsuarios() {
  const mapa = {};
  (process.env.MAPEO_USUARIOS || '').split(',').map(s => s.trim()).filter(Boolean).forEach(par => {
    const i = par.indexOf(':');
    if (i > 0) mapa[par.slice(0, i).trim()] = par.slice(i + 1).trim();
  });
  return mapa;
}

function resolverUsuarioId(vendedorId) {
  if (UUID_RE.test(String(vendedorId))) return String(vendedorId);
  return leerMapeoUsuarios()[String(vendedorId)] || null;
}

function claveValida(recibida, esperada) {
  const a = Buffer.from(String(recibida || ''));
  const b = Buffer.from(String(esperada || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function formatearValor(valor, moneda) {
  const n = Number(valor);
  const texto = Number.isFinite(n) ? n.toLocaleString('es-CO', { maximumFractionDigits: 2 }) : String(valor);
  return `$${texto} ${moneda || 'COP'}`;
}

function crearManejador(crear) {
  return async function (req, res) {
    const esperada = process.env.CONTABILIDAD_API_KEY;
    if (!esperada) {
      return res.status(500).json({ error: 'CONTABILIDAD_API_KEY no está configurada en el servidor' });
    }
    if (!claveValida(req.headers['x-api-key'], esperada)) {
      return res.status(401).json({ error: 'x-api-key inválida o ausente' });
    }

    const evento = req.body || {};
    const tipo = evento.tipo || req.headers['x-event-type'];
    if (tipo !== TIPO_EVENTO) {
      // Otro tipo de evento: respondemos 2xx para que no lo reintenten.
      return res.status(202).json({ ignorado: true, motivo: `tipo de evento no manejado: ${tipo}` });
    }

    const p = evento.payload;
    const eventId = evento.eventId || req.headers['x-event-id'];
    if (!p || !p.vendedorId || !eventId) {
      return res.status(400).json({ error: 'Evento inválido: faltan payload.vendedorId o eventId' });
    }

    const usuarioId = resolverUsuarioId(p.vendedorId);
    if (!usuarioId) {
      // 2xx a propósito: un 4xx haría que Contabilidad reintente 8 veces y
      // mande el evento a dead-letter. Queda en el log para configurar el mapeo.
      console.warn(`⚠️  Contabilidad: vendedorId "${p.vendedorId}" sin mapeo a UUID (MAPEO_USUARIOS). Evento ${eventId} ignorado.`);
      return res.status(202).json({ ignorado: true, motivo: `vendedorId sin mapeo: ${p.vendedorId}` });
    }

    const ordenes = Array.isArray(p.ordenes) ? p.ordenes : [];
    const detalleOrdenes = ordenes.length ? ` (órdenes: ${ordenes.join(', ')})` : '';
    const referencia = p.referencia ? ` Ref. ${p.referencia}.` : '';

    try {
      const n = await crear.ejecutar({
        usuarioId,
        tipo: 'PAGO_ACREDITADO',
        origen: 'CONTABILIDAD',
        mensaje: `Se te acreditó un pago de ${formatearValor(p.valor, p.moneda)}${detalleOrdenes}.${referencia}`,
        ordenId: ordenes[0] || null,
        eventoId: eventId, // idempotencia: un reintento del mismo evento no duplica
      });
      return res.status(200).json({ recibido: true, notificacionId: n.id });
    } catch (e) {
      console.error('Error al procesar evento de Contabilidad:', e.message);
      // 500: que Contabilidad reintente.
      return res.status(500).json({ error: 'No se pudo registrar la notificación' });
    }
  };
}

function registrarRutaContabilidad(app, crear) {
  app.post('/api/eventos/contabilidad', crearManejador(crear));
}

module.exports = { registrarRutaContabilidad, crearManejador, resolverUsuarioId };