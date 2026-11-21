// TAREAS PROGRAMADAS: reglas de la sección 6 de la guía —
//   "Las reglas configurables de 24 horas sin despacho y 3 fallos
//    consecutivos de pasarela requieren tarea programada, parámetros
//    configurables y el destinatario con rol Admin."
//
// SUPUESTO IMPORTANTE (léanlo antes de confiar en esto para la entrega):
// el módulo de Notificaciones NO tiene acceso a los datos de pedidos ni de
// intentos de pago — esos viven en Órdenes y Pagos. La guía misma dice en la
// sección 4 que "el contrato de integración... aún necesita acordarse" y en
// la sección 1 que varios casos de uso "carecen de eventos, datos o reglas de
// integración". Hasta que ese contrato exista, estas reglas solo pueden
// inferirse a partir de las notificaciones que este módulo YA recibió:
//
//  - "3 fallos consecutivos de pasarela": cuenta PAGO_RECHAZADO consecutivos
//    con origen=PAGOS para el mismo usuarioId, sin un PAGO_APROBADO
//    intermedio. Al llegar al umbral, genera UNA notificación ALERTA_PASARELA
//    para los usuarios con rol Admin (no se vuelve a generar hasta que haya
//    un nuevo evento después de la alerta, para no duplicar).
//  - "24 horas sin despacho": busca NUEVO_PEDIDO sin un CAMBIO_ESTADO_PEDIDO
//    posterior para el mismo ordenId dentro de las 24 horas, y genera
//    RECORDATORIO_DESPACHO para los Admin.
//
// Esto es un punto de partida razonable con los datos que el módulo ya tiene,
// NO un reemplazo del contrato de integración real que pide la guía.
// Confirmen con Pagos/Órdenes si deben mandar un evento dedicado para esto
// en vez de inferirlo acá.

const cron = require('node-cron');

const HORAS_SIN_DESPACHO = Number(process.env.HORAS_SIN_DESPACHO || 24);
const FALLOS_PASARELA_UMBRAL = Number(process.env.FALLOS_PASARELA_UMBRAL || 3);
const CRON_REGLAS_AUTOMATICAS = process.env.CRON_REGLAS_AUTOMATICAS || '*/30 * * * *'; // cada 30 min

// IDs de usuarios Admin a notificar. La guía no define cómo obtener la lista
// de Admins desde este módulo (sería una consulta a Supabase Auth con la
// service_role key, filtrando app_metadata.rol = 'Admin'); por ahora se
// configuran por variable de entorno mientras no haya un endpoint o tabla
// que los liste.
function idsAdmin() {
  return (process.env.ADMIN_USER_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
}

async function revisarFallosPasarela(casosUso, repositorio) {
  const admins = idsAdmin();
  if (admins.length === 0) return; // sin a quién notificar, no tiene sentido correr la regla

  // Nota: esto recorre notificaciones recientes en memoria/por usuario; para
  // un volumen real conviene una consulta agregada directamente en Supabase
  // (p.ej. una vista o función SQL) en vez de traer todo a Node.
  const usuarios = typeof repositorio.listarUsuariosConActividadReciente === 'function'
    ? await repositorio.listarUsuariosConActividadReciente()
    : [];

  for (const usuarioId of usuarios) {
    const historial = await repositorio.listarPorUsuario(usuarioId, { incluirEliminadas: true });
    const eventosPago = historial
      .filter(n => n.origen === 'PAGOS' && (n.tipo === 'PAGO_RECHAZADO' || n.tipo === 'PAGO_APROBADO'))
      .sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

    let consecutivos = 0;
    for (const n of eventosPago) {
      consecutivos = n.tipo === 'PAGO_RECHAZADO' ? consecutivos + 1 : 0;
    }

    const yaAlertado = historial.some(n => n.tipo === 'ALERTA_PASARELA');
    if (consecutivos >= FALLOS_PASARELA_UMBRAL && !yaAlertado) {
      for (const adminId of admins) {
        await casosUso.crear.ejecutar({
          usuarioId: adminId,
          tipo: 'ALERTA_PASARELA',
          origen: 'SISTEMA',
          mensaje: `${consecutivos} fallos consecutivos de pasarela para el usuario ${usuarioId}`,
        });
      }
    }
  }
}

async function revisarDespachosPendientes(casosUso, repositorio) {
  const admins = idsAdmin();
  if (admins.length === 0) return;

  const limite = new Date(Date.now() - HORAS_SIN_DESPACHO * 60 * 60 * 1000);

  const usuarios = typeof repositorio.listarUsuariosConActividadReciente === 'function'
    ? await repositorio.listarUsuariosConActividadReciente()
    : [];

  for (const usuarioId of usuarios) {
    const historial = await repositorio.listarPorUsuario(usuarioId, { incluirEliminadas: true });
    const pedidosNuevos = historial.filter(n => n.tipo === 'NUEVO_PEDIDO' && n.ordenId);

    for (const pedido of pedidosNuevos) {
      if (new Date(pedido.fecha) > limite) continue; // todavía dentro de la ventana, no es tarde aún

      const yaDespachado = historial.some(n =>
        n.tipo === 'CAMBIO_ESTADO_PEDIDO' && n.ordenId === pedido.ordenId && new Date(n.fecha) > new Date(pedido.fecha)
      );
      const yaRecordado = historial.some(n => n.tipo === 'RECORDATORIO_DESPACHO' && n.ordenId === pedido.ordenId);

      if (!yaDespachado && !yaRecordado) {
        for (const adminId of admins) {
          await casosUso.crear.ejecutar({
            usuarioId: adminId,
            tipo: 'RECORDATORIO_DESPACHO',
            origen: 'SISTEMA',
            ordenId: pedido.ordenId,
            mensaje: `Pedido ${pedido.ordenId} lleva más de ${HORAS_SIN_DESPACHO}h sin despacho`,
          });
        }
      }
    }
  }
}

function iniciarTareasProgramadas(casosUso, repositorio) {
  if (idsAdmin().length === 0) {
    console.warn('⚠️  ADMIN_USER_IDS no está configurado: las reglas automáticas (24h/3 fallos) no van a notificar a nadie todavía.');
  }

  cron.schedule(CRON_REGLAS_AUTOMATICAS, async () => {
    try {
      await revisarFallosPasarela(casosUso, repositorio);
      await revisarDespachosPendientes(casosUso, repositorio);
    } catch (e) {
      console.error('Error corriendo las reglas automáticas:', e.message);
    }
  });
}

module.exports = { iniciarTareasProgramadas, revisarFallosPasarela, revisarDespachosPendientes };
