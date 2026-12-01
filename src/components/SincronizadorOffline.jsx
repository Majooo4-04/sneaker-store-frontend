// Componente invisible: al volver internet envía los cambios pendientes de usuarios e inventario
import { useEffect } from 'react';
import { sincronizar } from '../services/colaOffline';
import { showToast } from './ToastProvider';

export default function SincronizadorOffline() {
  useEffect(() => {
    const intentar = async () => {
      const { enviados, rechazados } = await sincronizar();
      if (enviados > 0) {
        showToast({ icon: '✓', title: `${enviados} cambio(s) sincronizado(s)`, sub: 'Se enviaron los pendientes' });
      }
      rechazados.forEach((r) => showToast({ icon: '✕', title: 'Cambio no aplicado', sub: r }));
    };

    intentar();
    window.addEventListener('online', intentar);
    const t = setInterval(intentar, 10000); // por si el evento "online" no se dispara
    return () => {
      window.removeEventListener('online', intentar);
      clearInterval(t);
    };
  }, []);

  return null;
}