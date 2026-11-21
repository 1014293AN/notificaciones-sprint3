const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { Notificacion } = require('../src/dominio/Notificacion');
const { RepositorioEnMemoria } = require('../src/infraestructura/persistencia/RepositorioEnMemoria');
const { RepositorioArchivoJSON } = require('../src/infraestructura/persistencia/RepositorioArchivoJSON');
const {
  CrearNotificacion, ListarNotificaciones, MarcarNotificacionLeida,
  MarcarTodasLeidas, ListarHistorial30Dias, BorrarNotificaciones,
} = require('../src/aplicacion/CasosDeUso');
const { crearApp } = require('../src/infraestructura/web/servidor');

const base = { usuarioId: 1, tipo: 'PAGO_APROBADO', mensaje: 'Pago aprobado', ordenId: 10, origen: 'PAGOS' };

function armar(repo = new RepositorioEnMemoria()) {
  return {
    crear: new CrearNotificacion(repo),
    listar: new ListarNotificaciones(repo),
    marcarLeida: new MarcarNotificacionLeida(repo),
    marcarTodas: new MarcarTodasLeidas(repo),
    listarHistorial: new ListarHistorial30Dias(repo),
    borrarNotificaciones: new BorrarNotificaciones(repo),
    repo,
  };
}

// --- Dominio ---------------------------------------------------------------

test('dominio: valida datos obligatorios, tipo y origen', () => {
  assert.throws(() => new Notificacion({ ...base, usuarioId: '' }), /usuarioId/);
  assert.throws(() => new Notificacion({ ...base, tipo: 'OTRO' }), /tipo/);
  assert.throws(() => new Notificacion({ ...base, mensaje: '  ' }), /mensaje/);
  assert.throws(() => new Notificacion({ ...base, origen: 'XYZ' }), /origen/);
  assert.strictEqual(new Notificacion(base).leida, false);
  assert.strictEqual(new Notificacion(base).eliminada, false);
});

test('dominio: archivar() marca eliminada=true sin borrar el registro', () => {
  const n = new Notificacion(base);
  n.archivar();
  assert.strictEqual(n.eliminada, true);
});

// --- Crear / listar (Sprint 1) ----------------------------------------------

test('crear: asigna id y fecha; usuarioId se guarda como texto', async () => {
  const n = await armar().crear.ejecutar(base);
  assert.ok(n.id); assert.ok(n.fecha instanceof Date); assert.strictEqual(n.usuarioId, '1');
});

test('listar: solo las del usuario, la más reciente primero, con límite y sin las archivadas', async () => {
  const { crear, listar, borrarNotificaciones } = armar();
  await crear.ejecutar({ ...base, mensaje: 'primera' });
  await crear.ejecutar({ ...base, mensaje: 'segunda' });
  await crear.ejecutar({ ...base, usuarioId: 2 });
  let l = await listar.ejecutar(1);
  assert.strictEqual(l.length, 2); assert.strictEqual(l[0].mensaje, 'segunda');
  assert.strictEqual((await listar.ejecutar(1, 1)).length, 1);
  await assert.rejects(() => listar.ejecutar(''), /usuarioId/);

  await borrarNotificaciones.ejecutar(1);
  l = await listar.ejecutar(1);
  assert.strictEqual(l.length, 0, 'las archivadas no deben listarse');
});

test('idempotencia: reintentar el mismo eventoId no crea una notificación duplicada', async () => {
  const { crear, listar } = armar();
  const primera = await crear.ejecutar({ ...base, eventoId: 'evt-1' });
  const reintento = await crear.ejecutar({ ...base, eventoId: 'evt-1', mensaje: 'texto distinto en el reintento' });
  assert.strictEqual(primera.id, reintento.id);
  assert.strictEqual((await listar.ejecutar(1)).length, 1);
});

test('repositorio archivo: los datos sobreviven a un reinicio', async () => {
  const ruta = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'notif-')), 'n.json');
  await armar(new RepositorioArchivoJSON(ruta)).crear.ejecutar(base);
  const { listar, crear } = armar(new RepositorioArchivoJSON(ruta));
  assert.strictEqual((await listar.ejecutar(1)).length, 1);
  assert.strictEqual((await crear.ejecutar(base)).id, 2);
});

// --- Sprint 2 / guía Equipo 3: marcar leída, marcar todas, historial, borrar --

test('marcarLeida: el dueño puede marcarla, otro usuario no puede (403), ID inexistente da 404', async () => {
  const { crear, marcarLeida } = armar();
  const n = await crear.ejecutar(base); // usuarioId '1'

  await assert.rejects(
    () => marcarLeida.ejecutar(n.id, { id: '2', rol: 'Comprador' }),
    e => e.esProhibido === true
  );

  const actualizada = await marcarLeida.ejecutar(n.id, { id: '1', rol: 'Comprador' });
  assert.strictEqual(actualizada.leida, true);

  await assert.rejects(
    () => marcarLeida.ejecutar(999999, { id: '1', rol: 'Comprador' }),
    e => e.esNoEncontrado === true
  );
});

test('marcarLeida: un Admin puede marcar notificaciones de otro usuario', async () => {
  const { crear, marcarLeida } = armar();
  const n = await crear.ejecutar(base);
  const actualizada = await marcarLeida.ejecutar(n.id, { id: 'admin-1', rol: 'Admin' });
  assert.strictEqual(actualizada.leida, true);
});

test('marcarTodas: solo cuenta las no leídas y no archivadas del usuario', async () => {
  const { crear, marcarTodas, borrarNotificaciones } = armar();
  await crear.ejecutar({ ...base, mensaje: 'a' });
  await crear.ejecutar({ ...base, mensaje: 'b' });
  const archivada = await crear.ejecutar({ ...base, mensaje: 'c' });
  await borrarNotificaciones.ejecutar(1); // archiva las 3 (ninguna leída todavía)

  await crear.ejecutar({ ...base, mensaje: 'd' });
  const actualizadas = await marcarTodas.ejecutar(1);
  assert.strictEqual(actualizadas, 1, 'no debe contar las archivadas');
});

test('historial 30 días: excluye notificaciones más viejas que 30 días', async () => {
  const { repo, listarHistorial } = armar();
  const vieja = new Notificacion({ ...base, fecha: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000) });
  const reciente = new Notificacion({ ...base, mensaje: 'reciente' });
  repo.guardar(vieja); repo.guardar(reciente);

  const lista = await listarHistorial.ejecutar(1);
  assert.strictEqual(lista.length, 1);
  assert.strictEqual(lista[0].mensaje, 'reciente');
});

test('borrar (archivar): soloLeidas=true solo archiva las leídas; no reactiva las ya archivadas', async () => {
  const { crear, marcarLeida, borrarNotificaciones, listar } = armar();
  const leida = await crear.ejecutar({ ...base, mensaje: 'leida' });
  await crear.ejecutar({ ...base, mensaje: 'no leida' });
  await marcarLeida.ejecutar(leida.id, { id: '1', rol: 'Comprador' });

  const archivadas = await borrarNotificaciones.ejecutar(1, true);
  assert.strictEqual(archivadas, 1);
  assert.strictEqual((await listar.ejecutar(1)).length, 1, 'la no leída sigue visible');
});

test('regression: RepositorioEnMemoria.borrarPorUsuario existe y funciona (antes faltaba este método)', () => {
  const repo = new RepositorioEnMemoria();
  repo.guardar(new Notificacion(base));
  assert.strictEqual(typeof repo.borrarPorUsuario, 'function');
  assert.strictEqual(repo.borrarPorUsuario('1'), 1);
});

// --- API HTTP: auth, autorización por rol/dueño y credencial de servicio ---

// Doble de prueba del cliente de Supabase: simula auth.getUser(token) sin
// pegarle a un proyecto Supabase real. Los tokens de prueba son literales
// ("token-usuario-1", etc.), no JWT de verdad.
function clienteSupabaseDePrueba() {
  const usuariosPorToken = {
    'token-usuario-1': { id: '1', app_metadata: { rol: 'Comprador' }, email: 'uno@test.com' },
    'token-usuario-2': { id: '2', app_metadata: { rol: 'Vendedor' }, email: 'dos@test.com' },
    'token-admin': { id: 'admin-1', app_metadata: { rol: 'Admin' }, email: 'admin@test.com' },
    'token-sin-rol': { id: '3', app_metadata: {}, email: 'sinrol@test.com' },
  };
  return {
    auth: {
      async getUser(token) {
        const user = usuariosPorToken[token];
        if (!user) return { data: null, error: new Error('token inválido') };
        return { data: { user }, error: null };
      },
    },
  };
}

test('API: crear requiere credencial de servicio válida para el origen', async () => {
  process.env.SERVICE_TOKENS = 'PAGOS:token-pagos-correcto';
  const servidor = crearApp(armar(), clienteSupabaseDePrueba()).listen(0);
  const url = `http://localhost:${servidor.address().port}`;
  try {
    const cuerpo = JSON.stringify(base);
    const sinToken = await fetch(url + '/api/notificaciones', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: cuerpo });
    assert.strictEqual(sinToken.status, 401);

    const tokenMalo = await fetch(url + '/api/notificaciones', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Service-Token': 'incorrecto' }, body: cuerpo });
    assert.strictEqual(tokenMalo.status, 403);

    const ok = await fetch(url + '/api/notificaciones', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Service-Token': 'token-pagos-correcto' }, body: cuerpo });
    assert.strictEqual(ok.status, 201);

    assert.strictEqual((await fetch(url + '/health')).status, 200);
  } finally { servidor.close(); delete process.env.SERVICE_TOKENS; }
});

test('API: listar exige Bearer token válido y cada quien ve lo suyo', async () => {
  process.env.SERVICE_TOKENS = 'PAGOS:token-pagos-correcto';
  const servidor = crearApp(armar(), clienteSupabaseDePrueba()).listen(0);
  const url = `http://localhost:${servidor.address().port}`;
  try {
    const crear = (usuarioId) => fetch(url + '/api/notificaciones', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Service-Token': 'token-pagos-correcto' },
      body: JSON.stringify({ ...base, usuarioId }),
    });
    await crear('1'); await crear('2');

    const sinToken = await fetch(url + '/api/notificaciones');
    assert.strictEqual(sinToken.status, 401);

    const comoUsuario1 = await (await fetch(url + '/api/notificaciones', { headers: { Authorization: 'Bearer token-usuario-1' } })).json();
    assert.strictEqual(comoUsuario1.length, 1);
    assert.strictEqual(comoUsuario1[0].usuarioId, '1');

    // Pasar ?usuarioId=2 como usuario normal se ignora: sigue viendo lo suyo.
    const intentaVerDeOtro = await (await fetch(url + '/api/notificaciones?usuarioId=2', { headers: { Authorization: 'Bearer token-usuario-1' } })).json();
    assert.strictEqual(intentaVerDeOtro.length, 1);
    assert.strictEqual(intentaVerDeOtro[0].usuarioId, '1');

    // Admin sí puede pedir las de otro usuario.
    const comoAdmin = await (await fetch(url + '/api/notificaciones?usuarioId=2', { headers: { Authorization: 'Bearer token-admin' } })).json();
    assert.strictEqual(comoAdmin.length, 1);
    assert.strictEqual(comoAdmin[0].usuarioId, '2');

    const sinRol = await fetch(url + '/api/notificaciones', { headers: { Authorization: 'Bearer token-sin-rol' } });
    assert.strictEqual(sinRol.status, 403);
  } finally { servidor.close(); delete process.env.SERVICE_TOKENS; }
});

test('API: marcar leída respeta dueño (403 cruzado), JSON mal formado da 400', async () => {
  process.env.SERVICE_TOKENS = 'PAGOS:token-pagos-correcto';
  const servidor = crearApp(armar(), clienteSupabaseDePrueba()).listen(0);
  const url = `http://localhost:${servidor.address().port}`;
  try {
    const creada = await (await fetch(url + '/api/notificaciones', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Service-Token': 'token-pagos-correcto' },
      body: JSON.stringify({ ...base, usuarioId: '1' }),
    })).json();

    const cruzado = await fetch(url + `/api/notificaciones/${creada.id}/leer`, { method: 'PATCH', headers: { Authorization: 'Bearer token-usuario-2' } });
    assert.strictEqual(cruzado.status, 403);

    const propio = await fetch(url + `/api/notificaciones/${creada.id}/leer`, { method: 'PATCH', headers: { Authorization: 'Bearer token-usuario-1' } });
    assert.strictEqual(propio.status, 200);

    const malFormado = await fetch(url + '/api/notificaciones', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Service-Token': 'token-pagos-correcto' },
      body: '{esto no es json',
    });
    assert.strictEqual(malFormado.status, 400);
  } finally { servidor.close(); delete process.env.SERVICE_TOKENS; }
});
