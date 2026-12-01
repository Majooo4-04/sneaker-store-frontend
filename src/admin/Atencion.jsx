import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  listarReportes, obtenerAdmins, obtenerMensajes, enviarMensaje,
  actualizarReporte, eliminarReporte, limpiarHistorial, mensajeError,
} from '../services/soporteService';
import {
  guardarLista, leerLista, guardarMensajes, leerMensajes,
  encolarMensaje, pendientesDe, vaciarCola, esErrorDeRed,
  encolarCambio, aplicarCambios, vaciarCambios,
} from '../services/offlineSoporte';

const TIPOS = {
  PEDIDO_EQUIVOCADO: 'Me llegó otro producto',
  TALLA: 'No me quedó la talla',
  PRODUCTO_DANADO: 'Producto dañado',
  RESENA: 'Problema con reseña',
  ACCESO: 'Problema de acceso',
  OTRO: 'Otro',
};
const ESTADOS = [
  { v: 'ABIERTO', t: 'Abierto' },
  { v: 'ASIGNADO', t: 'Asignado' },
  { v: 'EN_ATENCION', t: 'En atención' },
  { v: 'RESUELTO', t: 'Resuelto' },
];
const PRIORIDADES = [
  { v: 'BAJA', t: 'Baja' },
  { v: 'MEDIA', t: 'Media' },
  { v: 'ALTA', t: 'Alta' },
];
const MAX_FOTO = 5 * 1024 * 1024; // el backend rechaza fotos de más de 5 MB

const textoEstado = (v) => ESTADOS.find((e) => e.v === v)?.t ?? v;
const textoPrioridad = (v) => PRIORIDADES.find((p) => p.v === v)?.t ?? v;
const fecha = (d) =>
  new Date(d).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const hora = (d) => new Date(d).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });

export default function Atencion() {
  const [reportes, setReportes] = useState([]);
  const [admins, setAdmins] = useState([]);
  const [filtro, setFiltro] = useState('');
  const [soloMios, setSoloMios] = useState(false);
  const [selId, setSelId] = useState(null);
  const [mensajes, setMensajes] = useState([]);
  const [texto, setTexto] = useState('');
  const [archivo, setArchivo] = useState(null);
  const [vista, setVista] = useState('');
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [pendientes, setPendientes] = useState([]); // mensajes en cola del reporte abierto

  const chatRef = useRef(null);
  const cuenta = useRef(0);
  const adminsRef = useRef([]); // para mostrar el nombre del agente en cambios pendientes

  const avisar = (ok, titulo, sub = '') => {
    setAviso({ ok, titulo, sub });
    setTimeout(() => setAviso(null), 2500);
  };

  const bajarChat = () => {
    setTimeout(() => {
      if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
    }, 50);
  };

  useEffect(() => {
    obtenerAdmins().then((a) => { adminsRef.current = a; setAdmins(a); }).catch(() => {});
  }, []);

  // Vista previa de la foto elegida (se libera al cambiarla)
  useEffect(() => {
    if (!archivo) { setVista(''); return undefined; }
    const url = URL.createObjectURL(archivo);
    setVista(url);
    return () => URL.revokeObjectURL(url);
  }, [archivo]);

  // Lista de reportes: se actualiza sola cada 5 segundos.
  // Con internet se guarda una copia; sin internet se muestra la última guardada.
  const cargarLista = useCallback(async () => {
    try {
      const lista = await listarReportes({ estado: filtro, mios: soloMios });
      if (!filtro && !soloMios) guardarLista(lista); // solo se guarda la lista completa
      setReportes(aplicarCambios(lista, adminsRef.current)); // cambios pendientes encima
      setError('');
    } catch (e) {
      if (esErrorDeRed(e)) {
        const guardada = aplicarCambios(leerLista(), adminsRef.current);
        setReportes(guardada.filter((r) => !filtro || r.estado === filtro));
        setError('');
      } else {
        setError(e.message === 'Acceso denegado' ? 'Solo los administradores pueden ver esta sección.' : mensajeError(e));
      }
    } finally {
      setCargando(false);
    }
  }, [filtro, soloMios]);

  useEffect(() => {
    cargarLista();
    const t = setInterval(cargarLista, 5000);
    return () => clearInterval(t);
  }, [cargarLista]);

  // Chat del reporte seleccionado: se actualiza cada 4 segundos.
  // Muestra al instante lo guardado y luego lo actualiza.
  useEffect(() => {
    if (!selId) return undefined;
    cuenta.current = 0;
    setMensajes(leerMensajes(selId));
    setPendientes(pendientesDe(selId));
    let activo = true;

    const cargar = async () => {
      try {
        const m = await obtenerMensajes(selId);
        if (!activo) return;
        guardarMensajes(selId, m);
        const hayNuevos = m.length > cuenta.current;
        const ultimo = m[m.length - 1];
        if (hayNuevos && cuenta.current > 0 && ultimo && !ultimo.esMio) {
          avisar(true, 'Nuevo mensaje', ultimo.emisorNombre);
        }
        cuenta.current = m.length;
        setMensajes(m);
        if (hayNuevos) bajarChat();
      } catch (e) {
        // Si falla una consulta periódica no molestamos; se reintenta sola
        if (activo && esErrorDeRed(e)) setMensajes(leerMensajes(selId));
      }
    };

    cargar();
    const t = setInterval(cargar, 4000);
    return () => { activo = false; clearInterval(t); };
  }, [selId]);

  // Conexión: avisa si se pierde y envía los mensajes pendientes cuando vuelve
  useEffect(() => {
    const intentar = async () => {
      if (!navigator.onLine) return;

      // Primero los cambios de estado/prioridad/asignación
      const c = await vaciarCambios(actualizarReporte);
      if (c > 0) {
        avisar(true, `${c} cambio(s) enviado(s)`, 'Se sincronizaron los pendientes');
        cargarLista();
      }

      const n = await vaciarCola(enviarMensaje);
      if (n > 0) {
        avisar(true, `${n} mensaje(s) enviado(s)`, 'Se enviaron los pendientes');
        if (selId) {
          try {
            const m = await obtenerMensajes(selId);
            guardarMensajes(selId, m);
            setMensajes(m);
            cuenta.current = m.length;
            bajarChat();
          } catch {
            // se actualizará en el siguiente ciclo
          }
        }
      }
      if (selId) setPendientes(pendientesDe(selId));
    };

    const subir = () => {
      setOnline(true);
      intentar();
    };
    const bajar = () => setOnline(false);
    window.addEventListener('online', subir);
    window.addEventListener('offline', bajar);
    const t = setInterval(intentar, 10000); // por si el evento "online" no se dispara
    return () => {
      window.removeEventListener('online', subir);
      window.removeEventListener('offline', bajar);
      clearInterval(t);
    };
  }, [selId, cargarLista]);

  const sel = reportes.find((r) => r.id === selId) || null;
  const cuentas = mensajes.reduce((acc, m) => {
    acc[m.rolEtiqueta] = (acc[m.rolEtiqueta] || 0) + 1;
    return acc;
  }, {});

  const elegirFoto = (e) => {
    const f = e.target.files[0];
    e.target.value = ''; // permite elegir de nuevo la misma foto
    if (!f) return;
    if (!f.type.startsWith('image/')) return avisar(false, 'Archivo no válido', 'Elige una imagen');
    if (f.size > MAX_FOTO) return avisar(false, 'Foto muy pesada', 'El máximo es 5 MB');
    setArchivo(f);
  };

  // Mensaje de error: distingue "no hay internet" de un error del servidor
  const falla = (e) =>
    esErrorDeRed(e)
      ? avisar(false, 'Requiere conexión', 'Inténtalo cuando haya internet')
      : avisar(false, 'Error', mensajeError(e));

  const cambiar = async (cambios, titulo) => {
    try {
      const act = await actualizarReporte(selId, cambios);
      setReportes((rs) => rs.map((r) => (r.id === act.id ? act : r)));
      avisar(true, titulo, act.folio);
    } catch (e) {
      if (esErrorDeRed(e)) {
        // Sin internet: el cambio se ve al instante y se envía solo al volver la conexión
        encolarCambio(selId, cambios);
        setReportes((rs) => aplicarCambios(rs, admins));
        avisar(true, 'Sin conexión', 'El cambio se enviará cuando vuelva internet');
      } else {
        falla(e);
      }
    }
  };

  const enviar = async () => {
    if (!texto.trim() && !archivo) {
      avisar(false, 'Mensaje vacío', 'Escribe algo antes de enviar');
      return;
    }
    if (archivo && !navigator.onLine) {
      avisar(false, 'Sin conexión', 'Las fotos se envían cuando haya internet');
      return;
    }
    try {
      setEnviando(true);
      await enviarMensaje(selId, texto.trim(), archivo);
      setTexto('');
      setArchivo(null);
      avisar(true, 'Mensaje enviado', sel?.folio);
      const m = await obtenerMensajes(selId);
      guardarMensajes(selId, m);
      cuenta.current = m.length;
      setMensajes(m);
      bajarChat();
    } catch (e) {
      if (esErrorDeRed(e) && !archivo) {
        // Sin internet: el mensaje queda en cola y se envía solo al volver la conexión
        encolarMensaje(selId, texto.trim());
        setPendientes(pendientesDe(selId));
        setTexto('');
        avisar(true, 'Sin conexión', 'Se enviará cuando vuelva internet');
        bajarChat();
      } else {
        avisar(false, 'Error', mensajeError(e));
      }
    } finally {
      setEnviando(false);
    }
  };

  const limpiar = async () => {
    if (!window.confirm('¿Limpiar todo el historial de mensajes de este reporte?')) return;
    try {
      await limpiarHistorial(selId);
      cuenta.current = 0;
      setMensajes([]);
      guardarMensajes(selId, []);
      avisar(true, 'Historial limpio', sel?.folio);
    } catch (e) {
      falla(e);
    }
  };

  const eliminar = async () => {
    if (!window.confirm('¿Eliminar este reporte? Dejará de aparecer en las listas.')) return;
    try {
      await eliminarReporte(selId);
      avisar(true, 'Reporte eliminado', sel?.folio);
      setSelId(null);
      cargarLista();
    } catch (e) {
      falla(e);
    }
  };

  return (
    <div style={s.root}>
      <style>{CSS}</style>

      {aviso && (
        <div style={{ ...s.toast, borderColor: aviso.ok ? '#F0E040' : '#ff6b6b' }}>
          <strong>{aviso.ok ? '✓' : '✕'} {aviso.titulo}</strong>
          {aviso.sub && <span style={{ color: '#888', fontSize: 11 }}>{aviso.sub}</span>}
        </div>
      )}

      <div style={s.eyebrow}>— Panel de administración</div>
      <h1 style={s.title}>Atención</h1>

      {!online && (
        <div style={s.offline}>
          Sin conexión: estás viendo los reportes guardados. Los mensajes y cambios se enviarán cuando vuelva internet.
        </div>
      )}

      <div className="at-grid">
        {/* ── Lista de reportes ─────────────────────────────── */}
        <div>
          <div style={s.filtros}>
            <select value={filtro} onChange={(e) => setFiltro(e.target.value)} style={s.select}>
              <option value="">Todos los estados</option>
              {ESTADOS.map((e) => <option key={e.v} value={e.v}>{e.t}</option>)}
            </select>
            <label style={s.check}>
              <input type="checkbox" checked={soloMios} onChange={(e) => setSoloMios(e.target.checked)} />
              Solo mis casos
            </label>
          </div>

          {cargando && <div style={s.msg}>Cargando reportes...</div>}
          {error && <div style={{ ...s.msg, color: '#ff6b6b' }}>{error}</div>}
          {!cargando && !error && reportes.length === 0 && (
            <div style={s.msg}>No hay reportes con este filtro.</div>
          )}

          <div style={s.lista}>
            {reportes.map((r) => (
              <div
                key={r.id}
                onClick={() => setSelId(r.id)}
                style={{ ...s.card, ...(r.id === selId ? s.cardActive : {}) }}
              >
                <div style={s.cardTop}>
                  <span style={s.folio}>{r.folio}</span>
                  <span style={{ ...s.badge, ...(r.estado === 'RESUELTO' ? s.badgeOk : r.estado === 'ABIERTO' ? s.badgeNew : s.badgeMid) }}>
                    {textoEstado(r.estado)}
                  </span>
                </div>
                <div style={s.cardTipo}>{TIPOS[r.tipo] || r.tipo}</div>
                <div style={s.cardMeta}>
                  {r.cliente?.nombre} · Pedido {r.pedidoId} · {fecha(r.fecha)}
                </div>
                <div style={s.cardMeta}>
                  Prioridad {textoPrioridad(r.prioridad)}
                  {r.agente ? ` · Atiende: ${r.agente.nombre}` : ' · Sin asignar'}
                </div>
                {r._pendiente && (
                  <div style={{ ...s.cardMeta, color: '#F0E040' }}>⏳ Cambio pendiente de enviar</div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* ── Detalle y chat ────────────────────────────────── */}
        <div>
          {!sel ? (
            <div style={s.vacio}>Selecciona un reporte para ver el detalle y responder.</div>
          ) : (
            <div style={s.panel}>
              <h2 style={s.panelTitle}>{sel.folio} · {TIPOS[sel.tipo] || sel.tipo}</h2>
              <div style={s.cardMeta}>
                Cliente: {sel.cliente?.nombre} · {sel.productoNombre} · Pedido {sel.pedidoId}
              </div>
              <p style={s.desc}>{sel.descripcion}</p>
              {sel.fotoUrl && (
                <a href={sel.fotoUrl} target="_blank" rel="noreferrer">
                  <img src={sel.fotoUrl} alt="Foto del reporte" style={s.foto} />
                </a>
              )}

              <div style={s.controles}>
                <label style={s.ctl}>
                  Estado
                  <select value={sel.estado} onChange={(e) => cambiar({ estado: e.target.value }, 'Estado actualizado')} style={s.select}>
                    {ESTADOS.map((e) => <option key={e.v} value={e.v}>{e.t}</option>)}
                  </select>
                </label>
                <label style={s.ctl}>
                  Prioridad
                  <select value={sel.prioridad} onChange={(e) => cambiar({ prioridad: e.target.value }, 'Prioridad actualizada')} style={s.select}>
                    {PRIORIDADES.map((p) => <option key={p.v} value={p.v}>{p.t}</option>)}
                  </select>
                </label>
                <label style={s.ctl}>
                  Atiende
                  <select
                    value={sel.agente?.id ?? ''}
                    onChange={(e) =>
                      cambiar({ id_agente: e.target.value === '' ? null : Number(e.target.value) }, 'Asignación actualizada')
                    }
                    style={s.select}
                  >
                    <option value="">Sin asignar</option>
                    {admins.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
                  </select>
                </label>
              </div>

              <div style={s.contador}>
                Cliente: {cuentas['Cliente'] || 0} · Administrador: {cuentas['Administrador'] || 0}
              </div>

              <div ref={chatRef} style={s.chat}>
                {mensajes.length === 0 && pendientes.length === 0 && (
                  <div style={s.msg}>Aún no hay mensajes.</div>
                )}
                {mensajes.map((m) => (
                  <div key={m.id} style={{ ...s.burbuja, ...(m.esMio ? s.burbujaMia : {}) }}>
                    <span style={s.emisor}>
                      {m.esMio ? 'Tú' : m.emisorNombre} · {m.rolEtiqueta}
                    </span>
                    {m.fotoUrl && (
                      <a href={m.fotoUrl} target="_blank" rel="noreferrer">
                        <img src={m.fotoUrl} alt="Adjunto" style={s.fotoMsg} />
                      </a>
                    )}
                    {m.texto && <span style={s.textoMsg}>{m.texto}</span>}
                    <span style={s.horaMsg}>{hora(m.fecha)}</span>
                  </div>
                ))}
                {pendientes.map((p) => (
                  <div key={p.idLocal} style={{ ...s.burbuja, ...s.burbujaMia, opacity: 0.6 }}>
                    <span style={s.emisor}>Tú · pendiente de enviar</span>
                    <span style={s.textoMsg}>{p.texto}</span>
                    <span style={s.horaMsg}>⏳ {hora(p.fecha)}</span>
                  </div>
                ))}
              </div>

              {sel.estado === 'RESUELTO' ? (
                <div style={s.msg}>Este reporte está resuelto. Cambia el estado para volver a escribir.</div>
              ) : (
                <>
                  {vista && (
                    <div style={s.prev}>
                      <img src={vista} alt="Vista previa" style={s.prevImg} />
                      <span style={{ fontSize: 11, color: '#888', flex: 1 }}>{archivo?.name}</span>
                      <button onClick={() => setArchivo(null)} style={s.btnSec}>Quitar</button>
                    </div>
                  )}
                  <div style={s.barra}>
                    <label style={s.adjuntar}>
                      📎 {archivo ? 'Cambiar foto' : 'Foto'}
                      <input type="file" accept="image/*" style={{ display: 'none' }} onChange={elegirFoto} />
                    </label>
                    <input
                      value={texto}
                      onChange={(e) => setTexto(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && enviar()}
                      placeholder="Escribe un mensaje"
                      style={s.input}
                    />
                    <button onClick={enviar} disabled={enviando} style={s.btnPrimary}>
                      {enviando ? 'Enviando...' : 'Enviar'}
                    </button>
                  </div>
                </>
              )}

              <div style={s.acciones}>
                <button onClick={limpiar} style={s.btnSec}>Limpiar historial</button>
                <button onClick={eliminar} style={{ ...s.btnSec, color: '#ff6b6b', borderColor: '#5a2a2a' }}>
                  Eliminar reporte
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const CSS = `
  .at-grid { display: grid; grid-template-columns: 360px 1fr; gap: 28px; align-items: start; }
  @media (max-width: 900px) { .at-grid { grid-template-columns: 1fr; } }
`;

const s = {
  root: { color: '#F5F5F0', fontFamily: 'inherit', position: 'relative' },
  toast: { position: 'fixed', top: 20, right: 20, zIndex: 50, background: '#111', border: '1px solid', padding: '10px 16px', display: 'flex', flexDirection: 'column', gap: 2, fontSize: 13 },
  eyebrow: { fontSize: 10, letterSpacing: '0.2em', textTransform: 'uppercase', color: '#F0E040', fontWeight: 900, marginBottom: 12 },
  title: { fontSize: 'clamp(28px, 4vw, 40px)', fontWeight: 900, letterSpacing: '-0.03em', textTransform: 'uppercase', margin: '0 0 28px' },
  offline: { fontSize: 12, color: '#F0E040', border: '1px solid #3a3510', background: '#1a1808', padding: '10px 14px', marginBottom: 20 },
  filtros: { display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', marginBottom: 16 },
  select: { background: '#1A1A1A', color: '#F5F5F0', border: '1px solid #2A2A2A', padding: '10px 12px', fontSize: 12, fontFamily: 'inherit' },
  check: { fontSize: 12, color: '#888', display: 'flex', gap: 6, alignItems: 'center' },
  msg: { fontSize: 12, color: '#666', letterSpacing: '0.06em', padding: '12px 0' },
  lista: { display: 'flex', flexDirection: 'column', gap: 10 },
  card: { background: '#0F0F0F', border: '1px solid #1E1E1E', padding: 14, cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 4 },
  cardActive: { borderColor: '#F0E040' },
  cardTop: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  folio: { fontWeight: 900, fontSize: 14, letterSpacing: '0.06em' },
  cardTipo: { fontSize: 13, color: '#F5F5F0' },
  cardMeta: { fontSize: 11, color: '#666' },
  badge: { fontSize: 10, fontWeight: 900, letterSpacing: '0.08em', textTransform: 'uppercase', padding: '3px 8px' },
  badgeNew: { background: '#F0E040', color: '#0A0A0A' },
  badgeMid: { background: '#2A2A2A', color: '#F0E040' },
  badgeOk: { background: '#1E2A1E', color: '#7ad67a' },
  vacio: { border: '1px dashed #2A2A2A', padding: 40, fontSize: 13, color: '#666', textAlign: 'center' },
  panel: { background: '#0F0F0F', border: '1px solid #1E1E1E', padding: 20, display: 'flex', flexDirection: 'column', gap: 12 },
  panelTitle: { fontSize: 18, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '-0.02em', margin: 0 },
  desc: { fontSize: 13, color: '#aaa', lineHeight: 1.6, margin: 0, overflowWrap: 'anywhere' },
  foto: { width: '100%', maxHeight: 220, objectFit: 'cover', display: 'block' },
  controles: { display: 'flex', gap: 12, flexWrap: 'wrap', borderTop: '1px solid #1E1E1E', paddingTop: 12 },
  ctl: { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 10, color: '#666', letterSpacing: '0.1em', textTransform: 'uppercase' },
  contador: { fontSize: 11, color: '#666', letterSpacing: '0.06em', textAlign: 'center' },
  chat: { background: '#0A0A0A', border: '1px solid #1E1E1E', height: 300, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 8 },
  burbuja: { maxWidth: '80%', background: '#1A1A1A', padding: '8px 12px', alignSelf: 'flex-start', display: 'flex', flexDirection: 'column', gap: 3 },
  burbujaMia: { alignSelf: 'flex-end', background: '#F0E040', color: '#0A0A0A' },
  emisor: { fontSize: 10, fontWeight: 900, letterSpacing: '0.06em', opacity: 0.75 },
  textoMsg: { fontSize: 13, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  horaMsg: { fontSize: 10, opacity: 0.6, alignSelf: 'flex-end' },
  fotoMsg: { width: '100%', maxWidth: 220, display: 'block' },
  prev: { display: 'flex', gap: 10, alignItems: 'center', border: '1px solid #1E1E1E', padding: 8 },
  prevImg: { width: 52, height: 52, objectFit: 'cover' },
  barra: { display: 'flex', gap: 8, alignItems: 'center' },
  adjuntar: { fontSize: 11, color: '#888', border: '1px solid #2A2A2A', padding: '12px 10px', cursor: 'pointer', whiteSpace: 'nowrap' },
  input: { flex: 1, background: '#1A1A1A', color: '#F5F5F0', border: '1px solid #2A2A2A', padding: 12, fontSize: 13, fontFamily: 'inherit' },
  btnPrimary: { background: '#F0E040', color: '#0A0A0A', border: 'none', padding: '12px 18px', fontSize: 11, fontWeight: 900, letterSpacing: '0.12em', textTransform: 'uppercase', cursor: 'pointer', fontFamily: 'inherit' },
  acciones: { display: 'flex', gap: 10, flexWrap: 'wrap', borderTop: '1px solid #1E1E1E', paddingTop: 12 },
  btnSec: { background: 'transparent', border: '1px solid #2A2A2A', color: '#888', padding: '10px 14px', fontSize: 10, fontWeight: 900, letterSpacing: '0.12em', textTransform: 'uppercase', cursor: 'pointer', fontFamily: 'inherit' },
};