// SEGURIDAD: los módulos productores (Pagos, Órdenes, Envíos, Seguimiento,
// Contabilidad) llaman a POST /api/notificaciones para generar avisos, pero
// NO deben hacerlo con el token de un usuario final (sección 6 de la guía:
// "Los eventos de módulos requieren credencial de servicio a servicio...
// no deben hacerse pasar por el token de un usuario final").
//
// Implementación simple: un token compartido por encabezado, uno por módulo
// productor, para poder saber (y revocar) cuál módulo llama sin compartir una
// sola clave maestra. Si el curso ya define un mecanismo distinto entre
// equipos (JWT firmado service-to-service, mTLS, etc.), esto se reemplaza acá
// sin tocar los casos de uso.

const ORIGENES_VALIDOS = ['PAGOS', 'ORDENES', 'ENVIOS', 'SEGUIMIENTO', 'CONTABILIDAD', 'SISTEMA'];

function leerTokensDeServicio() {
  // Formato en el entorno: SERVICE_TOKENS="PAGOS:token1,ORDENES:token2,..."
  const crudo = process.env.SERVICE_TOKENS || '';
  const mapa = {};
  crudo.split(',').map(s => s.trim()).filter(Boolean).forEach(par => {
    const [origen, token] = par.split(':');
    if (origen && token) mapa[origen.trim()] = token.trim();
  });
  return mapa;
}

function requerirCredencialDeServicio(req, res, next) {
  const origenDeclarado = req.body && req.body.origen;
  const token = req.headers['x-service-token'];

  if (!token) {
    return res.status(401).json({ error: 'Falta el encabezado X-Service-Token (credencial de servicio a servicio)' });
  }
  if (!origenDeclarado || !ORIGENES_VALIDOS.includes(origenDeclarado)) {
    return res.status(400).json({ error: `origen inválido u omitido. Orígenes permitidos: ${ORIGENES_VALIDOS.join(', ')}` });
  }

  const tokens = leerTokensDeServicio();
  const tokenEsperado = tokens[origenDeclarado];

  if (!tokenEsperado) {
    return res.status(500).json({ error: `No hay credencial de servicio configurada para el origen ${origenDeclarado} (SERVICE_TOKENS en el entorno)` });
  }
  if (token !== tokenEsperado) {
    return res.status(403).json({ error: 'Credencial de servicio inválida para ese origen' });
  }

  next();
}

module.exports = { requerirCredencialDeServicio };
