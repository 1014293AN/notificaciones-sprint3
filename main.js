// Intenta cargar variables de entorno desde un .env local (no falla si no
// existe el paquete o el archivo; en Render las variables se configuran en
// el panel del servicio, no con un .env).
try { require('dotenv').config(); } catch (_) { /* dotenv es opcional */ }

const path = require('path');
const { RepositorioArchivoJSON } = require('./src/infraestructura/persistencia/RepositorioArchivoJSON');
const { RepositorioEnMemoria } = require('./src/infraestructura/persistencia/RepositorioEnMemoria');
const { RepositorioSupabase } = require('./src/infraestructura/persistencia/RepositorioSupabase');
const { obtenerClienteSupabase } = require('./src/infraestructura/supabase/cliente');
const {
  CrearNotificacion,
  ListarNotificaciones,
  MarcarNotificacionLeida,
  MarcarTodasLeidas,
  ListarHistorial30Dias,
  BorrarNotificaciones,
} = require('./src/aplicacion/CasosDeUso');
const { crearApp } = require('./src/infraestructura/web/servidor');
const { iniciarTareasProgramadas } = require('./src/infraestructura/tareas/reglasAutomaticas');

// --- Persistencia ---------------------------------------------------------
// REPOSITORIO=supabase (o sin definir, si hay credenciales)  -> producción
// REPOSITORIO=archivo  -> JSON en disco, solo desarrollo interno
// REPOSITORIO=memoria  -> en RAM, solo desarrollo interno
// La guía (sección 5.3) exige Supabase en producción; memoria/archivo quedan
// solo para que el equipo desarrolle sin depender de un proyecto Supabase.
const modoRepositorio = process.env.REPOSITORIO || (process.env.SUPABASE_URL ? 'supabase' : 'archivo');

let repositorio;
if (modoRepositorio === 'memoria') {
  repositorio = new RepositorioEnMemoria();
  console.warn('⚠️  Usando RepositorioEnMemoria (los datos se pierden al reiniciar). Solo para desarrollo.');
} else if (modoRepositorio === 'archivo') {
  repositorio = new RepositorioArchivoJSON(path.join(__dirname, 'datos', 'notificaciones.json'));
  console.warn('⚠️  Usando RepositorioArchivoJSON (datos/notificaciones.json). La guía exige Supabase en producción (sección 5.3); configuralo antes de desplegar.');
} else {
  repositorio = new RepositorioSupabase(obtenerClienteSupabase());
}

// --- Autenticación ---------------------------------------------------------
// Supabase Auth se usa SIEMPRE para validar el token de los usuarios finales,
// incluso si la persistencia es memoria/archivo durante el desarrollo interno
// (sección 6 de la guía). Si todavía no existe el proyecto Supabase, el
// servidor no puede arrancar la API autenticada: lean migraciones/001_notificaciones.sql
// y la sección "Configurar Supabase" del README para crearlo.
let clienteSupabaseAuth;
try {
  clienteSupabaseAuth = obtenerClienteSupabase();
} catch (e) {
  console.error('✗ No se pudo inicializar Supabase Auth:', e.message);
  console.error('  El servidor necesita un proyecto Supabase aunque la persistencia sea memoria/archivo.');
  console.error('  Ver README.md > "Configurar Supabase" para los pasos de creación.');
  process.exit(1);
}

const casosUso = {
  crear: new CrearNotificacion(repositorio),
  listar: new ListarNotificaciones(repositorio),
  marcarLeida: new MarcarNotificacionLeida(repositorio),
  marcarTodas: new MarcarTodasLeidas(repositorio),
  listarHistorial: new ListarHistorial30Dias(repositorio),
  borrarNotificaciones: new BorrarNotificaciones(repositorio),
};

const app = crearApp(casosUso, clienteSupabaseAuth);

// Reglas automáticas (sección 6 de la guía: 24h sin despacho, 3 fallos
// consecutivos de pasarela). Ver src/infraestructura/tareas/reglasAutomaticas.js
// para los supuestos y lo que falta confirmar con el equipo.
iniciarTareasProgramadas(casosUso, repositorio);

const PUERTO = process.env.PORT || 3000;
app.listen(PUERTO, () => {
  console.log(`🚀 Servidor de Notificaciones corriendo en el puerto ${PUERTO} (repositorio: ${modoRepositorio})`);
});
