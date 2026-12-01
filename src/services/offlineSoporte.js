// Guarda reportes y mensajes en el navegador y mantiene colas de mensajes y cambios pendientes
const K = {
  lista: 'soporte_cache_lista',
  msgs: 'soporte_cache_msgs_',
  cola: 'soporte_cola',
  cambios: 'soporte_cola_cambios',
};

const leer = (k, def) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? def;
  } catch {
    return def;
  }
};
const guardar = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    // Almacenamiento lleno o bloqueado: la app sigue funcionando sin caché
  }
};

export const guardarLista = (lista) => guardar(K.lista, lista);
export const leerLista = () => leer(K.lista, []);
export const guardarMensajes = (id, m) => guardar(K.msgs + id, m);
export const leerMensajes = (id) => leer(K.msgs + id, []);

// Error de red = la petición salió pero no hubo respuesta (sin internet o servidor caído)
export const esErrorDeRed = (e) =>
  !navigator.onLine || (e && !e.response && (e.request || e instanceof TypeError));

// ── Cola de mensajes ─────────────────────────────────────────
export const leerCola = () => leer(K.cola, []);
export const pendientesDe = (idReporte) => leerCola().filter((m) => m.idReporte === idReporte);

export function encolarMensaje(idReporte, texto) {
  const item = {
    idLocal: `l-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    idReporte,
    texto,
    fecha: new Date().toISOString(),
  };
  guardar(K.cola, [...leerCola(), item]);
  return item;
}

let vaciando = false;

// Envía los mensajes pendientes en orden. Devuelve cuántos se enviaron.
export async function vaciarCola(enviarFn) {
  if (vaciando) return 0;
  vaciando = true;
  let enviados = 0;
  try {
    let cola = leerCola();
    while (cola.length > 0) {
      const m = cola[0];
      try {
        await enviarFn(m.idReporte, m.texto, null);
        enviados++;
      } catch (e) {
        if (esErrorDeRed(e)) break; // sigue sin conexión: se conserva el resto
        // El servidor lo rechazó (por ejemplo, el reporte ya no existe): se descarta para no bloquear la cola
      }
      cola = cola.slice(1);
      guardar(K.cola, cola);
    }
  } finally {
    vaciando = false;
  }
  return enviados;
}

// ── Cola de cambios (estado, prioridad, asignación) ──────────
export const leerCambios = () => leer(K.cambios, []);

export function encolarCambio(idReporte, cambios) {
  const item = {
    idLocal: `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    idReporte,
    cambios,
    fecha: new Date().toISOString(),
  };
  guardar(K.cambios, [...leerCambios(), item]);
  return item;
}

// Muestra los cambios pendientes sobre la lista (admins sirve para mostrar el nombre del agente)
export function aplicarCambios(lista, admins = []) {
  const cola = leerCambios();
  if (cola.length === 0) return lista;
  return lista.map((r) => {
    const suyos = cola.filter((c) => c.idReporte === r.id);
    if (suyos.length === 0) return r;
    return suyos.reduce((acc, c) => {
      const { id_agente, ...resto } = c.cambios;
      const nuevo = { ...acc, ...resto };
      if ('id_agente' in c.cambios) {
        nuevo.agente = id_agente == null
          ? null
          : admins.find((a) => a.id === id_agente) ?? { id: id_agente, nombre: 'Asignado' };
      }
      return nuevo;
    }, { ...r, _pendiente: true });
  });
}

let vaciandoCambios = false;

// Envía los cambios pendientes en orden. Devuelve cuántos se enviaron.
export async function vaciarCambios(actualizarFn) {
  if (vaciandoCambios) return 0;
  vaciandoCambios = true;
  let enviados = 0;
  try {
    let cola = leerCambios();
    while (cola.length > 0) {
      const c = cola[0];
      try {
        await actualizarFn(c.idReporte, c.cambios);
        enviados++;
      } catch (e) {
        if (esErrorDeRed(e)) break;
        // Rechazado por el servidor: se descarta
      }
      cola = cola.slice(1);
      guardar(K.cambios, cola);
    }
  } finally {
    vaciandoCambios = false;
  }
  return enviados;
}

// Llamar al cerrar sesión: son datos privados
export function limpiarCacheSoporte() {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith('soporte_'))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    // nada
  }
}