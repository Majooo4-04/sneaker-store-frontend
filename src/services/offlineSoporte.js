// Guarda reportes y mensajes en el navegador y mantiene una cola de mensajes pendientes
const K = {
  lista: 'soporte_cache_lista',
  msgs: 'soporte_cache_msgs_',
  cola: 'soporte_cola',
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