// Quejas de Clientes — pantalla "Correos" (solo Administrador). Por cada aviso de la aplicación, el administrador
// pone los correos exactos que lo reciben (tabla correo_destinatarios, ronda 23). Si un aviso no tiene a nadie
// configurado, la base de datos lo manda al área que lo atiende (rpc correo_areas_por_defecto muestra quiénes son).
import { supabase } from './supabase-client.js';
import { exigirSesion, pintarEncabezado, escaparHtml, confirmarAccion } from './auth-guard.js';

// Declaraciones antes del primer await del módulo.
const AVISOS = [
  { evento: 'queja_nueva',             etiqueta: 'Queja nueva',                         cuando: 'Comercial registra una queja' },
  { evento: 'en_espera_recoleccion',   etiqueta: 'Dictamen aceptado (espera de recolección)', cuando: 'Calidad acepta el dictamen' },
  { evento: 'material_enviado_planta', etiqueta: 'Material enviado a planta',           cuando: 'CEDIS envía el material a planta' },
  { evento: 'nc_creada',               etiqueta: 'Nota de crédito creada',              cuando: 'Calidad acepta la revisión' },
  { evento: 'folio_cerrado',           etiqueta: 'Queja cerrada',                       cuando: 'se cierra el folio' },
  { evento: 'rechazada_calidad',       etiqueta: 'Rechazada por Calidad',               cuando: 'Calidad rechaza la queja' },
  { evento: 'rechazada_dictamen',      etiqueta: 'Dictamen rechazado',                  cuando: 'Calidad rechaza en el dictamen' },
  { evento: 'rechazada_revision',      etiqueta: 'Revisión rechazada',                  cuando: 'Calidad rechaza en la revisión' },
  { evento: 'rechazada_nc',            etiqueta: 'Nota de crédito rechazada',           cuando: 'CEDIS rechaza la nota de crédito' },
];
const ETIQUETA_AREA = { calidad: 'Calidad', cedis: 'CEDIS', comercial: 'Comercial', admin: 'Administrador' };
const ESTADO_ENVIO = { enviado: 'Enviado', simulado: 'Simulado (modo de prueba)', pendiente: 'Pendiente', error: 'Con error', omitido: 'Sin destinatarios' };
const REGEX_CORREO = /^[^\s@<>"]+@zubex\.com\.mx$/;
let configurados = {}; // evento -> [{correo, nombre}]
let porDefecto = {};   // evento -> {area, correos[]}

const el = (id) => document.getElementById(id);
const mensaje = el('zx-mensaje');
const fechaHora = (iso) => new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });

function mostrarMensaje(texto, ok) {
  mensaje.textContent = texto;
  mensaje.className = 'zx-mensaje ' + (ok ? 'zx-mensaje-ok' : 'zx-mensaje-error');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

const sesion = await exigirSesion(['admin']);
if (sesion) {
  pintarEncabezado(sesion.perfil, 'Correos');
  await recargar();
  el('lista-avisos').addEventListener('click', alHacerClick);
  el('lista-avisos').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('[data-correo]')) { e.preventDefault(); agregar(e.target.closest('[data-evento]')); }
  });
}

async function recargar() {
  await Promise.all([cargarConfigurados(), cargarPorDefecto(), cargarEnviados()]);
  pintarAvisos();
}

async function cargarConfigurados() {
  const { data, error } = await supabase.from('correo_destinatarios').select('evento, correo, nombre').order('correo');
  if (error) {
    const falta = /correo_destinatarios|relation|schema cache|does not exist/i.test(error.message || '');
    mostrarMensaje(falta
      ? 'Esta pantalla todavía no está activada en la base de datos. Falta correr el SQL de la ronda 23 en Supabase (SQL Editor).'
      : 'No se pudieron cargar los destinatarios: ' + error.message, false);
    configurados = {};
    return;
  }
  mensaje.className = 'zx-mensaje zx-oculto';
  configurados = {};
  (data || []).forEach((r) => { (configurados[r.evento] ||= []).push(r); });
}

async function cargarPorDefecto() {
  const { data, error } = await supabase.rpc('correo_areas_por_defecto');
  porDefecto = error || !data ? {} : data;
}

async function cargarEnviados() {
  const tabla = el('tabla-enviados');
  const { data, error } = await supabase
    .from('correos_enviados')
    .select('id, evento, destinatarios, estado_envio, enviado_en, quejas(folio)')
    .order('enviado_en', { ascending: false })
    .limit(15);
  if (error) { tabla.innerHTML = `<tbody><tr><td class="zx-t-vacio">${escaparHtml(error.message)}</td></tr></tbody>`; return; }
  if (!data || !data.length) { tabla.innerHTML = '<tbody><tr><td class="zx-t-vacio">Todavía no se ha generado ningún aviso.</td></tr></tbody>'; return; }
  const etiqueta = Object.fromEntries(AVISOS.map((a) => [a.evento, a.etiqueta]));
  tabla.innerHTML = `<thead><tr><th>Cuándo</th><th>Aviso</th><th>Queja</th><th>Estado</th></tr></thead><tbody>${data.map((c) => `
    <tr><td>${c.enviado_en ? fechaHora(c.enviado_en) : '—'}</td>
    <td>${escaparHtml(etiqueta[c.evento] || c.evento)}</td>
    <td class="zx-t-folio">${escaparHtml(c.quejas?.folio || '—')}</td>
    <td>${escaparHtml(ESTADO_ENVIO[c.estado_envio] || c.estado_envio || '—')}</td></tr>`).join('')}</tbody>`;
}

function pintarAvisos() {
  el('c-avisos').textContent = AVISOS.length;
  el('lista-avisos').innerHTML = AVISOS.map((a) => {
    const lista = configurados[a.evento] || [];
    const d = porDefecto[a.evento];
    const respaldo = d
      ? `Sin nadie configurado se envía a ${escaparHtml(ETIQUETA_AREA[d.area] || d.area)}: ${d.correos?.length ? escaparHtml(d.correos.join(', ')) : 'nadie (no hay personas activas con ese rol)'}.`
      : '';
    return `<div class="zx-correo-aviso" data-evento="${escaparHtml(a.evento)}">
      <div class="zx-fila-info">
        <span class="zx-fila-folio">${escaparHtml(a.etiqueta)}</span>
        <span class="zx-fila-meta">Se envía cuando ${escaparHtml(a.cuando)}.</span>
      </div>
      <div class="zx-correo-lista">
        ${lista.length
          ? lista.map((r) => `<span class="zx-correo-chip" data-correo-chip="${escaparHtml(r.correo)}" title="${escaparHtml(r.nombre || '')}">${escaparHtml(r.nombre ? `${r.nombre} · ${r.correo}` : r.correo)}<button type="button" data-quitar="${escaparHtml(r.correo)}" aria-label="Quitar ${escaparHtml(r.correo)}">×</button></span>`).join('')
          : `<span class="zx-fila-meta">${respaldo}</span>`}
      </div>
      <div class="zx-correo-alta">
        <input type="text" data-nombre maxlength="80" placeholder="Nombre (opcional)" aria-label="Nombre" />
        <input type="email" data-correo placeholder="nombre.apellido@zubex.com.mx" aria-label="Correo" autocomplete="off" />
        <button type="button" class="zx-btn zx-btn-sm" data-agregar>Agregar</button>
      </div>
    </div>`;
  }).join('');
}

async function alHacerClick(e) {
  const quitar = e.target.closest('[data-quitar]');
  if (quitar) { await quitarCorreo(quitar.closest('[data-evento]').dataset.evento, quitar.dataset.quitar); return; }
  const agregarBtn = e.target.closest('[data-agregar]');
  if (agregarBtn) await agregar(agregarBtn.closest('[data-evento]'));
}

async function agregar(tarjeta) {
  const evento = tarjeta.dataset.evento;
  const correo = tarjeta.querySelector('[data-correo]').value.trim().toLowerCase();
  const nombre = tarjeta.querySelector('[data-nombre]').value.trim().replace(/\s+/g, ' ');
  if (!REGEX_CORREO.test(correo)) { mostrarMensaje('Escribe un correo completo de Zubex, por ejemplo nombre.apellido@zubex.com.mx.', false); return; }
  if ((configurados[evento] || []).some((r) => r.correo === correo)) { mostrarMensaje('Ese correo ya recibe este aviso.', false); return; }
  const { error } = await supabase.from('correo_destinatarios').insert({ evento, correo, nombre: nombre || null });
  if (error) { mostrarMensaje('No se pudo agregar: ' + error.message, false); return; }
  await recargar();
  mostrarMensaje(`Listo: ${correo} recibirá el aviso «${AVISOS.find((a) => a.evento === evento).etiqueta}».`, true);
}

async function quitarCorreo(evento, correo) {
  const aviso = AVISOS.find((a) => a.evento === evento);
  const ultimo = (configurados[evento] || []).length === 1;
  const texto = `¿Quitar ${correo} del aviso «${aviso.etiqueta}»?` + (ultimo ? ' Como es el último, el aviso volverá a enviarse al área que lo atiende.' : '');
  if (!(await confirmarAccion(texto, { titulo: 'Quitar destinatario', textoConfirmar: 'Quitar', peligro: true }))) return;
  const { error } = await supabase.from('correo_destinatarios').delete().eq('evento', evento).eq('correo', correo);
  if (error) { mostrarMensaje('No se pudo quitar: ' + error.message, false); return; }
  await recargar();
  mostrarMensaje(`Se quitó ${correo} del aviso «${aviso.etiqueta}».`, true);
}
