// Cliente de Supabase compartido por el repositorio y por la autenticación.
//
// Variables de entorno requeridas (ver README > "Configurar Supabase"):
//   SUPABASE_URL              URL del proyecto (https://xxxx.supabase.co)
//   SUPABASE_SERVICE_ROLE_KEY clave "service_role" (SOLO en el servidor; nunca
//                             en el cliente/navegador ni en Git)
//
// La guía (sección 6) advierte que con la clave de servicio la conexión puede
// omitir RLS, así que la autorización (dueño de la notificación, rol) se
// valida explícitamente en la capa web (ver seguridad/autenticacion.js) y no
// se delega solo en las políticas de la base de datos.

const { createClient } = require('@supabase/supabase-js');

let cliente = null;

function obtenerClienteSupabase() {
  if (cliente) return cliente;

  const url = process.env.SUPABASE_URL;
  const llave = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !llave) {
    throw new Error(
      'Faltan SUPABASE_URL y/o SUPABASE_SERVICE_ROLE_KEY. ' +
      'Configuralas en el entorno (.env en local, variables de entorno en Render) ' +
      'o usá REPOSITORIO=archivo / REPOSITORIO=memoria para desarrollo sin Supabase.'
    );
  }

  cliente = createClient(url, llave, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cliente;
}

module.exports = { obtenerClienteSupabase };
