// ADAPTADOR DE SALIDA: persiste en Supabase/Postgres (obligatorio para
// producción según la guía de Equipo 3, sección 5.3).
//
// Implementa el MISMO contrato que RepositorioEnMemoria y
// RepositorioArchivoJSON, para que los casos de uso no sepan cuál repositorio
// están usando: guardar, listarPorUsuario, buscarPorId, actualizar,
// marcarTodasComoLeidas, borrarPorUsuario, y además buscarPorEventoId
// (idempotencia).
//
// Nombres de columnas en snake_case en la base de datos (ver
// migraciones/001_notificaciones.sql); este adaptador traduce a los nombres
// en camelCase que usa el dominio (Notificacion.js), que son los que
// expone la API al resto de módulos.

const { Notificacion } = require('../../dominio/Notificacion');

const TABLA = 'notificaciones';

function filaADominio(fila) {
  return new Notificacion({
    id: fila.id,
    usuarioId: fila.usuario_id,
    tipo: fila.tipo,
    mensaje: fila.mensaje,
    ordenId: fila.orden_id,
    origen: fila.origen,
    leida: fila.leida,
    eliminada: fila.eliminada,
    eventoId: fila.evento_id,
    fecha: fila.fecha,
  });
}

function dominioAFila(n) {
  return {
    usuario_id: n.usuarioId,
    tipo: n.tipo,
    mensaje: n.mensaje,
    orden_id: n.ordenId,
    origen: n.origen,
    leida: n.leida,
    eliminada: n.eliminada,
    evento_id: n.eventoId,
    fecha: n.fecha instanceof Date ? n.fecha.toISOString() : n.fecha,
  };
}

// Convierte un error de Postgres/Supabase en un error de dominio legible,
// y marca los que deben responder 404 o 409 en la capa web.
function errorSupabase(error, contexto) {
  const e = new Error(`${contexto}: ${error.message}`);
  e.causaSupabase = error;
  if (error.code === '23505') e.esConflicto = true; // unique_violation (p.ej. evento_id duplicado)
  return e;
}

class RepositorioSupabase {
  constructor(clienteSupabase) {
    if (!clienteSupabase) throw new Error('RepositorioSupabase necesita un cliente de Supabase');
    this.sb = clienteSupabase;
  }

  async guardar(n) {
    const { data, error } = await this.sb
      .from(TABLA)
      .insert(dominioAFila(n))
      .select()
      .single();
    if (error) throw errorSupabase(error, 'No se pudo guardar la notificación');
    return filaADominio(data);
  }

  // Idempotencia (sección 6 de la guía): el productor manda eventoId y, si ya
  // existe una notificación con ese eventoId, el caso de uso la reutiliza en
  // vez de crear una fila duplicada ante un reintento.
  async buscarPorEventoId(eventoId) {
    if (!eventoId) return null;
    const { data, error } = await this.sb
      .from(TABLA)
      .select('*')
      .eq('evento_id', eventoId)
      .maybeSingle();
    if (error) throw errorSupabase(error, 'No se pudo consultar idempotencia por eventoId');
    return data ? filaADominio(data) : null;
  }

  async listarPorUsuario(usuarioId, { incluirEliminadas = false } = {}) {
    let consulta = this.sb
      .from(TABLA)
      .select('*')
      .eq('usuario_id', usuarioId)
      .order('fecha', { ascending: false })
      .order('id', { ascending: false });
    if (!incluirEliminadas) consulta = consulta.eq('eliminada', false);

    const { data, error } = await consulta;
    if (error) throw errorSupabase(error, 'No se pudo listar las notificaciones');
    return (data || []).map(filaADominio);
  }

  async buscarPorId(id) {
    const { data, error } = await this.sb
      .from(TABLA)
      .select('*')
      .eq('id', Number(id))
      .maybeSingle();
    if (error) throw errorSupabase(error, 'No se pudo buscar la notificación');
    return data ? filaADominio(data) : null;
  }

  async actualizar(n) {
    const { data, error } = await this.sb
      .from(TABLA)
      .update(dominioAFila(n))
      .eq('id', n.id)
      .select()
      .maybeSingle();
    if (error) throw errorSupabase(error, 'No se pudo actualizar la notificación');
    if (!data) throw Object.assign(new Error(`Notificación con ID ${n.id} no encontrada`), { esNoEncontrado: true });
    return filaADominio(data);
  }

  // Usado por reglasAutomaticas.js. Limitado a los últimos N días para no
  // traer la tabla entera; ajustar la ventana según el volumen real.
  async listarUsuariosConActividadReciente(diasHaciaAtras = 2) {
    const desde = new Date(Date.now() - diasHaciaAtras * 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await this.sb
      .from(TABLA)
      .select('usuario_id')
      .gte('fecha', desde);
    if (error) throw errorSupabase(error, 'No se pudo listar usuarios con actividad reciente');
    return [...new Set((data || []).map(f => f.usuario_id))];
  }

  async marcarTodasComoLeidas(usuarioId) {
    const { data, error } = await this.sb
      .from(TABLA)
      .update({ leida: true })
      .eq('usuario_id', usuarioId)
      .eq('leida', false)
      .eq('eliminada', false)
      .select('id');
    if (error) throw errorSupabase(error, 'No se pudo marcar todas como leídas');
    return (data || []).length;
  }

  // Ver nota de RF-24 en Notificacion.js y en la migración: esto archiva
  // (soft delete), no borra la fila físicamente, hasta que el equipo
  // confirme lo contrario con el curso/profesor.
  async borrarPorUsuario(usuarioId, soloLeidas = false) {
    let consulta = this.sb
      .from(TABLA)
      .update({ eliminada: true })
      .eq('usuario_id', usuarioId)
      .eq('eliminada', false);
    if (soloLeidas) consulta = consulta.eq('leida', true);

    const { data, error } = await consulta.select('id');
    if (error) throw errorSupabase(error, 'No se pudo archivar las notificaciones');
    return (data || []).length;
  }
}

module.exports = { RepositorioSupabase };
