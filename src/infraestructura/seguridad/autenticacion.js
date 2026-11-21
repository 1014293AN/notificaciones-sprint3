// SEGURIDAD: valida el token de Supabase Auth de un usuario final y adjunta
// req.usuario = { id, rol, email }. Sección 6 de la guía: "no basta con
// decodificar el JWT"; hay que validarlo contra Supabase Auth.
//
// Usamos supabase.auth.getUser(token), que Supabase documenta como la forma
// estándar de validar un access_token contra el servidor de Auth (hace una
// llamada real, no solo decodifica). Si el proyecto prefiere verificar el JWT
// localmente con las claves del proyecto (más rápido, sin llamada de red),
// pueden cambiar esto por supabase.auth.getClaims(token); la guía acepta
// cualquiera de las dos. Dejamos getUser por defecto porque no exige
// configurar las claves de verificación del JWT.

const { ROLES } = require('../../dominio/Notificacion');

function requerirUsuarioAutenticado(clienteSupabase) {
  return async function (req, res, next) {
    const encabezado = req.headers.authorization || '';
    const [esquema, token] = encabezado.split(' ');

    if (esquema !== 'Bearer' || !token) {
      return res.status(401).json({ error: 'Falta el encabezado Authorization: Bearer <access_token>' });
    }

    try {
      const { data, error } = await clienteSupabase.auth.getUser(token);
      if (error || !data || !data.user) {
        return res.status(401).json({ error: 'Token inválido o expirado' });
      }

      const rol = data.user.app_metadata && data.user.app_metadata.rol;
      if (!ROLES.includes(rol)) {
        // El rol se asigna en app_metadata (administrado por el servidor,
        // ver sección 6 de la guía); si falta o no es uno de los 3 roles
        // válidos, el usuario no está correctamente aprovisionado todavía.
        return res.status(403).json({ error: `El usuario no tiene un rol de aplicación válido (${ROLES.join(', ')})` });
      }

      req.usuario = { id: data.user.id, rol, email: data.user.email };
      next();
    } catch (e) {
      res.status(500).json({ error: 'No se pudo validar el token contra Supabase Auth' });
    }
  };
}

// Autorización por propiedad: el usuario autenticado solo opera sobre SUS
// propias notificaciones, salvo que sea Admin (sección 6: "El usuario
// autenticado debe ser propietario de las notificaciones que consulta,
// marca o borra").
function esDuenoOAdmin(req, usuarioIdDelRecurso) {
  return req.usuario.rol === 'Admin' || req.usuario.id === usuarioIdDelRecurso;
}

function requerirRol(...rolesPermitidos) {
  return (req, res, next) => {
    if (!req.usuario || !rolesPermitidos.includes(req.usuario.rol)) {
      return res.status(403).json({ error: `Requiere rol: ${rolesPermitidos.join(' o ')}` });
    }
    next();
  };
}

module.exports = { requerirUsuarioAutenticado, esDuenoOAdmin, requerirRol };
