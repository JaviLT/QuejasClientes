// Quejas de Clientes — pantalla "Tiempo de dictamen". Pensada para la gerencia de Calidad: cuánto tarda
// Calidad en dictaminar. El tiempo corre desde que se da clic en "Muestra recibida" (inicio de la etapa
// 'Dictamen') hasta que se acepta O se rechaza el dictamen (fin de esa etapa); cuenta días naturales
// (fines de semana incluidos). Es una pantalla asignable: solo la ve el rol al que el Admin se la dé
// (pantalla Roles) y el propio Admin. OJO: ocultar la pantalla no es un candado de datos — las fechas de
// cada etapa también salen en "Ver detalles" para todos los roles.
import { supabase } from './supabase-client.js';
import { exigirSesion, pintarEncabezado, escaparHtml } from './auth-guard.js';
import { iniciarActualizacionFija } from './tiempo.js';

// Estas declaraciones van ANTES del primer await del módulo (si no, quedan en zona muerta temporal).
let dictaminadas = [];
let pendientes = [];
let mesTocado = false;
const filtroMes = document.getElementById('filtro-mes');
filtroMes.addEventListener('change', () => { mesTocado = true; pintar(); });

const HORA = 3600e3;
const DIA = 24 * HORA;
/** "2 d 5 h", "5 h 10 min", "40 min": más preciso que el texto de Tiempos, porque aquí importan los detalles. */
function formatoDiasHoras(ms) {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const d = Math.floor(ms / DIA);
  const h = Math.floor((ms % DIA) / HORA);
  const m = Math.floor((ms % HORA) / 60e3);
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${Math.max(1, m)} min`;
}
const fechaHora = (iso) => (iso ? new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const claveMes = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
function etiquetaMes(clave) {
  const [a, m] = clave.split('-').map(Number);
  const t = new Date(a, m - 1, 1).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}
const enlaceFolio = (q) => `<a href="detalle-queja.html?id=${encodeURIComponent(q.id)}" title="Ver detalle de la queja">${escaparHtml(q.folio)}</a>`;

const sesion = await exigirSesion(null, 'tiempo_dictamen');
if (sesion) {
  pintarEncabezado(sesion.perfil, 'Tiempo de dictamen');
  await cargar();
  iniciarActualizacionFija();
  supabase
    .channel('tiempo-dictamen')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'quejas' }, () => cargar())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tempos' }, () => cargar())
    .subscribe();
}

async function cargar() {
  const [rq, rt] = await Promise.all([
    supabase.from('quejas').select('id, folio, cliente, estado, tempo_activo_desde'),
    supabase.from('tempos').select('queja_id, inicio, fin, duracion_ms, resultado').eq('etiqueta', 'Dictamen'),
  ]);
  const err = rq.error || rt.error;
  if (err) {
    document.getElementById('tabla-dictamen').innerHTML = `<tbody><tr><td>${escaparHtml(err.message)}</td></tr></tbody>`;
    return;
  }
  const quejas = new Map(rq.data.map((q) => [q.id, q]));

  // Una fila por dictamen terminado (aceptado o rechazado). Si por algún motivo una queja tuviera
  // más de una etapa 'Dictamen', cada una cuenta como fila.
  dictaminadas = rt.data
    .filter((t) => quejas.has(t.queja_id) && t.fin)
    .map((t) => ({ ...quejas.get(t.queja_id), inicio: t.inicio, fin: t.fin, ms: Number(t.duracion_ms) || (new Date(t.fin) - new Date(t.inicio)), resultado: t.resultado }))
    .sort((a, b) => new Date(b.fin) - new Date(a.fin));

  // Quejas con la muestra recibida y sin dictamen: el reloj de 'Dictamen' sigue corriendo.
  pendientes = rq.data
    .filter((q) => q.estado === 'dictamen_pendiente' && q.tempo_activo_desde)
    .sort((a, b) => new Date(a.tempo_activo_desde) - new Date(b.tempo_activo_desde));

  // Opciones de mes (mes del DICTAMEN). El mes actual siempre está en la lista.
  const actual = claveMes(new Date());
  const meses = [...new Set([actual, ...dictaminadas.map((d) => claveMes(d.fin))])].sort().reverse();
  const elegido = mesTocado ? filtroMes.value : actual;
  filtroMes.innerHTML = '<option value="">Todos los meses</option>' + meses.map((m) => `<option value="${m}">${escaparHtml(etiquetaMes(m))}${m === actual ? ' (actual)' : ''}</option>`).join('');
  filtroMes.value = elegido === '' || meses.includes(elegido) ? elegido : actual;
  pintar();
}

function pintar() {
  const mes = filtroMes.value;
  const filas = dictaminadas.filter((d) => !mes || claveMes(d.fin) === mes);
  document.getElementById('c-dictaminadas').textContent = filas.length;

  // Indicadores
  const kpi = (titulo, valor, sub) => `<div class="zx-kpi"><div class="zx-kpi-titulo">${titulo}</div><div class="zx-kpi-valor" style="font-size:1.6rem;">${valor}</div><div class="zx-kpi-ant">${sub}</div></div>`;
  if (filas.length === 0) {
    document.getElementById('zx-kpis').innerHTML = kpi('Tiempo promedio', '—', 'Sin dictámenes en este periodo') + kpi('Más rápido', '—', '') + kpi('Más lento', '—', '') + kpi('Dictaminadas', '0', '');
  } else {
    const prom = filas.reduce((a, d) => a + d.ms, 0) / filas.length;
    const rapido = filas.reduce((a, d) => (d.ms < a.ms ? d : a));
    const lento = filas.reduce((a, d) => (d.ms > a.ms ? d : a));
    const acept = filas.filter((d) => d.resultado === 'aceptado').length;
    document.getElementById('zx-kpis').innerHTML =
      kpi('Tiempo promedio', formatoDiasHoras(prom), `${filas.length} dictamen${filas.length === 1 ? '' : 'es'}`) +
      kpi('Más rápido', formatoDiasHoras(rapido.ms), escaparHtml(rapido.folio)) +
      kpi('Más lento', formatoDiasHoras(lento.ms), escaparHtml(lento.folio)) +
      kpi('Dictaminadas', String(filas.length), `${acept} aceptadas · ${filas.length - acept} rechazadas`);
  }

  const tabla = document.getElementById('tabla-dictamen');
  tabla.innerHTML = filas.length === 0
    ? '<tbody><tr><td class="zx-t-vacio">No hay dictámenes terminados en este periodo.</td></tr></tbody>'
    : `<thead><tr><th>Folio</th><th>Cliente</th><th>Muestra recibida</th><th>Dictamen realizado</th><th>Resultado</th><th>Tiempo</th></tr></thead><tbody>${
      filas.map((d) => `<tr><td class="zx-t-folio">${enlaceFolio(d)}</td><td>${escaparHtml(d.cliente || '—')}</td><td>${fechaHora(d.inicio)}</td><td>${fechaHora(d.fin)}</td><td>${d.resultado === 'rechazado' ? 'Rechazado' : 'Aceptado'}</td><td class="zx-t-total">${formatoDiasHoras(d.ms)}</td></tr>`).join('')
    }</tbody>`;

  // Pendientes (tiempo transcurrido hasta este momento; se refresca al recargar la pantalla)
  document.getElementById('c-pendientes').textContent = pendientes.length;
  const ahora = Date.now();
  document.getElementById('tabla-pendientes').innerHTML = pendientes.length === 0
    ? '<tbody><tr><td class="zx-t-vacio">No hay quejas esperando dictamen.</td></tr></tbody>'
    : `<thead><tr><th>Folio</th><th>Cliente</th><th>Muestra recibida</th><th>Tiempo transcurrido</th></tr></thead><tbody>${
      pendientes.map((q) => `<tr><td class="zx-t-folio">${enlaceFolio(q)}</td><td>${escaparHtml(q.cliente || '—')}</td><td>${fechaHora(q.tempo_activo_desde)}</td><td class="zx-t-curso">${formatoDiasHoras(ahora - new Date(q.tempo_activo_desde).getTime())}</td></tr>`).join('')
    }</tbody>`;

  document.getElementById('zx-nota-metodologica').innerHTML = `<strong>Nota metodológica.</strong> El tiempo se mide de corrido, en días naturales (fines de semana incluidos), desde que Calidad da clic en "Muestra recibida" hasta que acepta o rechaza el dictamen; los dictámenes rechazados también cuentan. El mes se toma de la fecha en que se realizó el dictamen. No incluye el tiempo previo de espera de la muestra.<br>Generado: ${new Date().toLocaleDateString('es-MX')}`;
}
