// ADAPTADOR DE SALIDA 2: guarda en un archivo JSON (sobrevive a reinicios,
// sin instalar nada). Solo para desarrollo interno (la guía exige Supabase
// en producción, sección 5.3) — pero cumple el MISMO contrato que
// RepositorioSupabase.
const fs = require('fs');
const path = require('path');
const { Notificacion } = require('../../dominio/Notificacion');

class RepositorioArchivoJSON {
  constructor(ruta) {
    this.ruta = ruta;
    fs.mkdirSync(path.dirname(ruta), { recursive: true });
    this.datos = fs.existsSync(ruta)
      ? JSON.parse(fs.readFileSync(ruta, 'utf8')).map(o => new Notificacion(o))
      : [];
    this.siguienteId = this.datos.reduce((m, n) => Math.max(m, n.id), 0) + 1;
  }

  guardar(n) {
    if (!n.id) { n.id = this.siguienteId++; this.datos.push(n); }
    fs.writeFileSync(this.ruta, JSON.stringify(this.datos, null, 2));
    return n;
  }

  // Idempotencia (sección 6 de la guía): usado por CrearNotificacion antes
  // de guardar, para que un evento reintentado no cree una fila duplicada.
  buscarPorEventoId(eventoId) {
    if (!eventoId) return null;
    return this.datos.find(n => n.eventoId === String(eventoId)) || null;
  }

  listarPorUsuario(usuarioId, { incluirEliminadas = false } = {}) {
    return this.datos
      .filter(n => n.usuarioId === String(usuarioId) && (incluirEliminadas || !n.eliminada))
      .sort((a, b) => b.fecha - a.fecha || b.id - a.id);
  }

  buscarPorId(id) {
    const idNum = Number(id);
    return this.datos.find(n => n.id === idNum) || null;
  }

  actualizar(n) {
    const index = this.datos.findIndex(item => item.id === n.id);
    if (index !== -1) {
      this.datos[index] = n;
      fs.writeFileSync(this.ruta, JSON.stringify(this.datos, null, 2));
      return n;
    }
    throw Object.assign(new Error(`Notificación con ID ${n.id} no encontrada`), { esNoEncontrado: true });
  }

  marcarTodasComoLeidas(usuarioId) {
    let actualizadas = 0;
    this.datos.forEach(n => {
      if (n.usuarioId === String(usuarioId) && !n.leida && !n.eliminada) {
        n.marcarComoLeida();
        actualizadas++;
      }
    });
    if (actualizadas > 0) {
      fs.writeFileSync(this.ruta, JSON.stringify(this.datos, null, 2));
    }
    return actualizadas;
  }

  // Usado por reglasAutomaticas.js para no recorrer todo el sistema de
  // usuarios (que este módulo no conoce) sino solo los que ya tienen
  // notificaciones.
  listarUsuariosConActividadReciente() {
    return [...new Set(this.datos.map(n => n.usuarioId))];
  }

  // Ver nota de RF-24 en Notificacion.js: archiva (soft delete), no borra
  // la fila físicamente, igual que el repositorio de Supabase.
  borrarPorUsuario(usuarioId, soloLeidas = false) {
    const idStr = String(usuarioId);
    let archivadas = 0;
    this.datos.forEach(n => {
      if (n.usuarioId === idStr && !n.eliminada && (!soloLeidas || n.leida)) {
        n.archivar();
        archivadas++;
      }
    });
    if (archivadas > 0) {
      fs.writeFileSync(this.ruta, JSON.stringify(this.datos, null, 2));
    }
    return archivadas;
  }
}

module.exports = { RepositorioArchivoJSON };
