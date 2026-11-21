// APLICACIÓN: casos de uso (Sprint 1, Sprint 2, y guía de Equipo 3).
//
// Estos casos de uso no saben nada de HTTP ni de Supabase Auth: reciben los
// datos ya validados/autenticados por la capa web (servidor.js) y trabajan
// contra la interfaz de repositorio (memoria, archivo o Supabase).
//
// Autorización por propiedad (sección 6 de la guía: "El usuario autenticado
// debe ser propietario de las notificaciones que consulta, marca o borra"):
// MarcarNotificacionLeida necesita validar dueño DESPUÉS de leer la
// notificación (no conoce su usuarioId hasta buscarla), así que recibe un
// `solicitante` opcional { id, rol }. Los demás casos de uso reciben el
// usuarioId directamente como argumento; la capa web es la que decide ese
// usuarioId (el del propio token, o el que pida un Admin) antes de llamarlos.

const { Notificacion } = require('../dominio/Notificacion');

function errorNoEncontrado(mensaje) {
  return Object.assign(new Error(mensaje), { esNoEncontrado: true });
}
function errorProhibido(mensaje) {
  return Object.assign(new Error(mensaje), { esProhibido: true });
}

class CrearNotificacion {
  constructor(repositorio) {
    this.repositorio = repositorio;
  }
  async ejecutar(datos) {
    // Idempotencia (sección 6 de la guía): si el productor reintenta el mismo
    // evento (mismo eventoId), devolvemos la notificación ya creada en vez de
    // insertar una fila duplicada.
    if (datos.eventoId) {
      const existente = await this.repositorio.buscarPorEventoId(datos.eventoId);
      if (existente) return existente;
    }
    try {
      return await this.repositorio.guardar(new Notificacion(datos));
    } catch (e) {
      // Carrera entre el check y el insert: el índice único de evento_id en
      // Supabase (ver migraciones/001_notificaciones.sql) es la garantía
      // real; si choca, devolvemos la fila existente en vez de fallar.
      if (e.esConflicto && datos.eventoId) {
        const existente = await this.repositorio.buscarPorEventoId(datos.eventoId);
        if (existente) return existente;
      }
      throw e;
    }
  }
}

class ListarNotificaciones {
  constructor(repositorio) {
    this.repositorio = repositorio;
  }
  async ejecutar(usuarioId, limite = 50) {
    if (usuarioId === undefined || String(usuarioId).trim() === '') throw new Error('usuarioId es obligatorio');
    const n = Math.min(Math.max(parseInt(limite, 10) || 50, 1), 200);
    const lista = await this.repositorio.listarPorUsuario(String(usuarioId));
    return lista.slice(0, n);
  }
}

class MarcarNotificacionLeida {
  constructor(repositorio) {
    this.repositorio = repositorio;
  }
  async ejecutar(id, solicitante = null) {
    if (!id) throw new Error('El ID de la notificación es obligatorio');
    const notificacion = await this.repositorio.buscarPorId(id);
    if (!notificacion) throw errorNoEncontrado(`No se encontró la notificación con ID ${id}`);

    if (solicitante && solicitante.rol !== 'Admin' && notificacion.usuarioId !== solicitante.id) {
      throw errorProhibido('No podés marcar como leída una notificación de otro usuario');
    }

    notificacion.marcarComoLeida();
    return await this.repositorio.actualizar(notificacion);
  }
}

class MarcarTodasLeidas {
  constructor(repositorio) {
    this.repositorio = repositorio;
  }
  async ejecutar(usuarioId) {
    if (usuarioId === undefined || String(usuarioId).trim() === '') throw new Error('usuarioId es obligatorio');
    return await this.repositorio.marcarTodasComoLeidas(String(usuarioId));
  }
}

class ListarHistorial30Dias {
  constructor(repositorio) {
    this.repositorio = repositorio;
  }
  async ejecutar(usuarioId) {
    if (usuarioId === undefined || String(usuarioId).trim() === '') throw new Error('usuarioId es obligatorio');
    const todas = await this.repositorio.listarPorUsuario(String(usuarioId));

    const hace30Dias = new Date();
    hace30Dias.setDate(hace30Dias.getDate() - 30);

    return todas.filter(n => new Date(n.fecha) >= hace30Dias);
  }
}

class BorrarNotificaciones {
  constructor(repositorio) {
    this.repositorio = repositorio;
  }
  // Ver nota de RF-24 en Notificacion.js: "borrar" acá archiva, no hace
  // DELETE físico, mientras el equipo no confirme lo contrario.
  async ejecutar(usuarioId, soloLeidas = false) {
    if (usuarioId === undefined || String(usuarioId).trim() === '') throw new Error('usuarioId es obligatorio');
    return await this.repositorio.borrarPorUsuario(String(usuarioId), soloLeidas);
  }
}

module.exports = {
  CrearNotificacion,
  ListarNotificaciones,
  MarcarNotificacionLeida,
  MarcarTodasLeidas,
  ListarHistorial30Dias,
  BorrarNotificaciones,
};
