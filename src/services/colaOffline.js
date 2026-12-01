// Cola de cambios sin conexión para el panel de administración (usuarios e inventario).
// Si una petición falla por falta de internet, se guarda aquí y se envía sola al volver la conexión.
import api from './api';
import { esErrorDeRed } from './offlineSoporte';

const K = 'cola_offline';

const leer = () => {
  try {
    return JSON.parse(localStorage.getItem(K)) ?? [];
  } catch {
    return [];
  }
};
const guardar = (cola) => {
  try {
    localStorage.setItem(K, JSON.stringify(cola));
  } catch {
    // Almacenamiento lleno o bloqueado
  }
};

export const leerCola = () => leer();
export const pendientesDe = (entidad) => leer().filter((i) => i.entidad === entidad);

/**
 * Guarda un cambio pendiente.
 * metodo/url/datos: la petición que se enviará a la API.
 * entidad/idEntidad: a qué registro afecta (ej. 'usuario', 5).
 * parche: cómo debe verse el registro mientras está pendiente (ej. { activo: false }).
 * descripcion: texto para avisar si el servidor lo rechaza.
 */
export function encolar({ metodo, url, datos = null, entidad, idEntidad, parche = {}, descripcion = '' }) {
  const item = {
    idLocal: `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    metodo,
    url,
    datos,
    entidad,
    idEntidad,
    parche,
    descripcion,
    fecha: new Date().toISOString(),
  };
  guardar([...leer(), item]);
  return item;
}

/**
 * Intenta la petición; si falla por falta de internet, la encola.
 * Devuelve 'ok' o 'encolado'. Cualquier otro error (validación, permisos) se lanza normal.
 */
export async function ejecutarOEncolar(peticion, pendiente) {
  try {
    await peticion();
    return 'ok';
  } catch (err) {
    if (esErrorDeRed(err)) {
      encolar(pendiente);
      return 'encolado';
    }
    throw err;
  }
}

// Muestra los cambios pendientes sobre la lista cargada (aunque se recargue la página sin internet)
export function aplicarPendientes(lista, entidad, campoId) {
  const pend = pendientesDe(entidad);
  if (pend.length === 0) return lista;
  return lista.map((item) => {
    const suyos = pend.filter((p) => p.idEntidad === item[campoId]);
    if (suyos.length === 0) return item;
    return suyos.reduce((acc, p) => ({ ...acc, ...p.parche }), { ...item, _pendiente: true });
  });
}

let sincronizando = false;

// Envía los pendientes en orden. Avisa a las pantallas con el evento "cola-sincronizada".
export async function sincronizar() {
  const resultado = { enviados: 0, rechazados: [] };
  if (sincronizando || !navigator.onLine) return resultado;
  sincronizando = true;
  try {
    let cola = leer();
    while (cola.length > 0) {
      const item = cola[0];
      try {
        await api.request({ method: item.metodo, url: item.url, data: item.datos });
        resultado.enviados++;
      } catch (e) {
        if (esErrorDeRed(e)) break; // sigue sin conexión: se conserva el resto
        // El servidor lo rechazó (ej. ya no hay stock): se descarta para no bloquear la cola
        resultado.rechazados.push(
          `${item.descripcion}: ${e.response?.data?.mensaje || 'rechazado por el servidor'}`
        );
      }
      cola = cola.slice(1);
      guardar(cola);
    }
  } finally {
    sincronizando = false;
  }
  if (resultado.enviados > 0 || resultado.rechazados.length > 0) {
    window.dispatchEvent(new CustomEvent('cola-sincronizada', { detail: resultado }));
  }
  return resultado;
}

// Llamar al cerrar sesión: los cambios pendientes son de esta cuenta
export function limpiarColaOffline() {
  try {
    localStorage.removeItem(K);
  } catch {
    // nada
  }
}