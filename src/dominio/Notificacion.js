// DOMINIO: modelo de datos de una notificación (B2, Sprint 2 - HU-NOT-07, y
// guía de Equipo 3 / requerimientos del 19-nov-2026).
// No depende de web, Supabase ni de ningún framework.
//
//   id         número/uuid que asigna el módulo
//   usuarioId  a quién va dirigida (UUID de Supabase Auth; se guarda como texto)
//   tipo       qué evento la originó (ver TIPOS)
//   mensaje    texto que ve el usuario en la campana
//   ordenId    orden relacionada (opcional)
//   origen     módulo que la solicitó (opcional, ver ORIGENES)
//   leida      false al crearla, true si ya fue revisada (HU-NOT-07)
//   fecha      cuándo se creó (ISO 8601 UTC)
//   eventoId   id del evento de origen (opcional); sirve para que un reintento
//              del mismo evento no cree una notificación duplicada (sección 6
//              de la guía: "idempotencia por eventoId")
//   eliminada  true si el usuario la archivó/borró (ver nota de RF-24 abajo)

const TIPOS = [
  'PAGO_APROBADO', 'PAGO_RECHAZADO', 'PAGO_PENDIENTE', 'CAMBIO_ESTADO_PEDIDO',
  'NUEVO_PEDIDO', 'PAGO_ACREDITADO', 'CANCELACION_REEMBOLSO', 'RECLAMO_CANCELACION',
  'RECORDATORIO_DESPACHO', 'ALERTA_PASARELA',
];
const ORIGENES = ['PAGOS', 'ORDENES', 'ENVIOS', 'SEGUIMIENTO', 'CONTABILIDAD', 'SISTEMA'];
const ROLES = ['Admin', 'Comprador', 'Vendedor'];

const vacio = v => v === undefined || v === null || String(v).trim() === '';

class Notificacion {
  constructor({
    id, usuarioId, tipo, mensaje, ordenId = null, origen = null, leida = false,
    fecha = new Date(), eventoId = null, eliminada = false,
  }) {
    if (vacio(usuarioId)) throw new Error('usuarioId es obligatorio');
    if (!TIPOS.includes(tipo)) throw new Error(`tipo no válido: ${tipo}. Tipos permitidos: ${TIPOS.join(', ')}`);
    if (vacio(mensaje)) throw new Error('mensaje es obligatorio');
    if (!vacio(origen) && !ORIGENES.includes(origen)) throw new Error(`origen no válido: ${origen}. Orígenes permitidos: ${ORIGENES.join(', ')}`);
    Object.assign(this, {
      id,
      usuarioId: String(usuarioId),
      tipo,
      mensaje: String(mensaje).trim(),
      ordenId: vacio(ordenId) ? null : String(ordenId),
      origen: vacio(origen) ? null : origen,
      leida: Boolean(leida),
      fecha: new Date(fecha),
      eventoId: vacio(eventoId) ? null : String(eventoId),
      eliminada: Boolean(eliminada),
    });
  }

  // NUEVO MÉTODO PARA EL SPRINT 2 (HU-NOT-07): Cambia el estado de lectura a true
  marcarComoLeida() {
    this.leida = true;
  }

  // RF-24 pide "borrado definitivo", pero la guía (sección 5.6) advierte que
  // choca con conservar auditoría e historial de 30 días. Mientras el equipo
  // no decida explícitamente lo contrario, este módulo ARCHIVA (soft delete)
  // en vez de borrar físicamente: la notificación deja de listarse para el
  // usuario pero el registro queda para auditoría/historial.
  // --> Si el equipo confirma que debe ser borrado físico, esto cambia en el
  //     repositorio (DELETE real) y aquí se puede quitar este método.
  archivar() {
    this.eliminada = true;
  }
}

module.exports = { Notificacion, TIPOS, ORIGENES, ROLES };
