// ADAPTADOR DE SALIDA 1: guarda en memoria (se pierde al reiniciar).
// Solo para desarrollo/pruebas internas (la guía exige Supabase en
// producción, sección 5.3) — pero debe cumplir el MISMO contrato que
// RepositorioSupabase para que los tests sirvan de documentación viva.
class RepositorioEnMemoria {
  constructor() { this.datos = new Map(); this.siguienteId = 1; }

  guardar(n) { if (!n.id) n.id = this.siguienteId++; this.datos.set(n.id, n); return n; }

  // Idempotencia (sección 6 de la guía): usado por CrearNotificacion antes
  // de guardar, para que un evento reintentado no cree una fila duplicada.
  buscarPorEventoId(eventoId) {
    if (!eventoId) return null;
    return [...this.datos.values()].find(n => n.eventoId === String(eventoId)) || null;
  }

  listarPorUsuario(usuarioId, { incluirEliminadas = false } = {}) {
    return [...this.datos.values()]
      .filter(n => n.usuarioId === usuarioId && (incluirEliminadas || !n.eliminada))
      .sort((a, b) => b.fecha - a.fecha || b.id - a.id);
  }

  // --- MÉTODOS NUEVOS PARA EL SPRINT 2 ---
  buscarPorId(id) {
    const idNum = Number(id);
    return this.datos.get(idNum) || null;
  }

  actualizar(n) {
    if (this.datos.has(n.id)) {
      this.datos.set(n.id, n);
      return n;
    }
    throw Object.assign(new Error(`Notificación con ID ${n.id} no encontrada`), { esNoEncontrado: true });
  }

  marcarTodasComoLeidas(usuarioId) {
    let actualizadas = 0;
    for (let n of this.datos.values()) {
      if (n.usuarioId === String(usuarioId) && !n.leida && !n.eliminada) {
        n.marcarComoLeida();
        actualizadas++;
      }
    }
    return actualizadas;
  }

  // Usado por reglasAutomaticas.js para no recorrer todo el sistema de
  // usuarios (que este módulo no conoce) sino solo los que ya tienen
  // notificaciones.
  listarUsuariosConActividadReciente() {
    return [...new Set([...this.datos.values()].map(n => n.usuarioId))];
  }

  // Antes faltaba este método acá (solo existía en RepositorioArchivoJSON):
  // con REPOSITORIO=memoria, DELETE /api/notificaciones tiraba
  // "borrarPorUsuario is not a function". Ahora archiva (ver nota de RF-24
  // en Notificacion.js), igual que el repositorio de Supabase.
  borrarPorUsuario(usuarioId, soloLeidas = false) {
    let archivadas = 0;
    for (let n of this.datos.values()) {
      if (n.usuarioId === String(usuarioId) && !n.eliminada && (!soloLeidas || n.leida)) {
        n.archivar();
        archivadas++;
      }
    }
    return archivadas;
  }
}
module.exports = { RepositorioEnMemoria };
