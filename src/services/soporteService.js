import api from './api'; // el mismo axios que usa AdminDashboard

const datos = (r) => r.data;

// Mensaje de error legible a partir de la respuesta del backend
export const mensajeError = (e) =>
  e?.response?.data?.error || e?.response?.data?.mensaje || e?.message || 'Error del servidor';

export function listarReportes({ estado, mios } = {}) {
  const params = {};
  if (estado) params.estado = estado;
  if (mios) params.asignados = 1;
  return api.get('/soporte', { params }).then(datos);
}

export const obtenerAdmins = () => api.get('/soporte/admins').then(datos);
export const obtenerMensajes = (id) => api.get(`/soporte/${id}/mensajes`).then(datos);

export function enviarMensaje(id, texto, archivo) {
  const fd = new FormData();
  fd.append('texto', texto);
  if (archivo) fd.append('foto', archivo);
  return api.post(`/soporte/${id}/mensajes`, fd).then(datos);
}

export const actualizarReporte = (id, cambios) => api.patch(`/soporte/${id}`, cambios).then(datos);
export const eliminarReporte = (id) => api.delete(`/soporte/${id}`);
export const limpiarHistorial = (id) => api.delete(`/soporte/${id}/mensajes`);