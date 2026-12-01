import { useEffect, useState } from 'react';

export default function AvisoOffline() {
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    const subir = () => setOnline(true);
    const bajar = () => setOnline(false);
    window.addEventListener('online', subir);
    window.addEventListener('offline', bajar);
    return () => {
      window.removeEventListener('online', subir);
      window.removeEventListener('offline', bajar);
    };
  }, []);

  if (online) return null;
  return (
    <div
      style={{
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: 9999,
        background: '#1B1B1A',
        color: '#fff',
        textAlign: 'center',
        padding: '10px 16px',
        fontSize: 14,
      }}
    >
      Sin conexión. Estás viendo la última información guardada.
    </div>
  );
}