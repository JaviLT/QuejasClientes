// Quejas de Clientes — pantalla "Bitácora" (solo Administrador). Muestra qué se movió en la aplicación, quién y
// cuándo (altas, cambios y bajas de datos; no inicios de sesión). La tabla `bitacora` la llenan únicamente los
// disparadores de la base de datos (migración de la ronda 21) y solo el rol admin puede leerla (RLS).
import { supabase } from './supabase-client.js';
import { exigirSesion, pintarEncabezado, escaparHtml } from './auth-guard.js';

// Estas declaraciones van ANTES del primer await del módulo (si no, quedan en zona muerta temporal).
const POR_PAGINA = 50;
const MODULOS = ['Quejas', 'Calidad', 'CEDIS', 'Archivos', 'Usuarios', 'Roles', 'Notificaciones', 'Catálogos'];
const ETIQUETA_ACCION = { crear: 'Alta', editar: 'Cambio', eliminar: 'Baja' };
let filas = [];
let total = 0;
let cargando = false;
let hayMas = false;
let version = 0; // para ignorar respuestas viejas si el filtro cambia mientras se carga

const el = (id) => document.getElementById(id);
const tabla = el('tabla-bitacora');
const btnMas = el('btn-mas');
const estado = el('bitacora-estado');
const mensaje = el('zx-mensaje');

const fechaHora = (iso) => new Date(iso).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'medium' });

function mostrarError(texto) {
  mensaje.textContent = texto;
  mensaje.className = 'zx-mensaje zx-mensaje-error';
}

const sesion = await exigirSesion(['admin']);
if (sesion) {
  pintarEncabezado(sesion.perfil, 'Bitácora');
  el('filtro-modulo').insertAdjacentHTML('beforeend', MODULOS.map((m) => `<option value="${m}">${m}</option>`).join(''));
  await cargarPersonas();
  ['filtro-usuario', 'filtro-modulo', 'filtro-accion', 'filtro-desde', 'filtro-hasta'].forEach((id) => el(id).addEventListener('change', () => cargar(true)));
  let espera;
  el('filtro-texto').addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(() => cargar(true), 300); });
  btnMas.addEventListener('click', () => cargar(false));
  el('btn-limpiar').addEventListener('click', () => {
    el('filtro-texto').value = '';
    ['filtro-usuario', 'filtro-modulo', 'filtro-accion', 'filtro-desde', 'filtro-hasta'].forEach((id) => { el(id).value = ''; });
    cargar(true);
  });
  await cargar(true);
}

async function cargarPersonas() {
  const { data } = await supabase.from('profiles').select('id, nombre_completo').order('nombre_completo');
  const opciones = (data || []).filter((p) => p.nombre_completo).map((p) => `<option value="${escaparHtml(p.id)}">${escaparHtml(p.nombre_completo)}</option>`);
  el('filtro-usuario').insertAdjacentHTML('beforeend', `<option value="__sistema">Sistema</option>${opciones.join('')}`);
}

/** Arma la consulta con los filtros actuales. */
function consulta(desde) {
  let q = supabase
    .from('bitacora')
    .select('id, ocurrido_en, usuario_id, usuario_nombre, usuario_rol, modulo, accion, tabla, queja_id, folio, resumen, detalle', { count: 'exact' })
    .order('ocurrido_en', { ascending: false })
    .order('id', { ascending: false })
    .range(desde, desde + POR_PAGINA - 1);
  const usuario = el('filtro-usuario').value;
  if (usuario === '__sistema') q = q.is('usuario_id', null);
  else if (usuario) q = q.eq('usuario_id', usuario);
  if (el('filtro-modulo').value) q = q.eq('modulo', el('filtro-modulo').value);
  if (el('filtro-accion').value) q = q.eq('accion', el('filtro-accion').value);
  const d = el('filtro-desde').value;
  const h = el('filtro-hasta').value;
  if (d) q = q.gte('ocurrido_en', new Date(`${d}T00:00:00`).toISOString());
  if (h) { const fin = new Date(`${h}T00:00:00`); fin.setDate(fin.getDate() + 1); q = q.lt('ocurrido_en', fin.toISOString()); }
  // Se quitan los caracteres que rompen el filtro "or" de PostgREST.
  const texto = el('filtro-texto').value.trim().replace(/[,()%*\\]/g, ' ').replace(/\s+/g, ' ');
  if (texto) q = q.or(`resumen.ilike.%${texto}%,folio.ilike.%${texto}%,usuario_nombre.ilike.%${texto}%`);
  return q;
}

async function cargar(desdeCero) {
  if (cargando && !desdeCero) return;
  const mia = ++version;
  cargando = true;
  btnMas.disabled = true;
  if (desdeCero) { filas = []; estado.textContent = 'Cargando…'; }
  const { data, error, count } = await consulta(desdeCero ? 0 : filas.length);
  if (mia !== version) return;
  cargando = false;
  btnMas.disabled = false;
  if (error) {
    const falta = /bitacora|relation|schema cache|does not exist/i.test(error.message || '');
    mostrarError(falta
      ? 'La bitácora todavía no está activada en la base de datos. Falta correr el SQL de la ronda 21 en Supabase (SQL Editor).'
      : 'No se pudo cargar la bitácora: ' + error.message);
    tabla.innerHTML = '';
    btnMas.classList.add('zx-oculto');
    estado.textContent = '';
    return;
  }
  mensaje.className = 'zx-mensaje zx-oculto';
  filas = filas.concat(data || []);
  total = count ?? filas.length;
  hayMas = filas.length < total;
  pintar();
}

/** Texto corto de lo que cambió (solo en cambios): campo: antes → después. */
function textoDetalle(f) {
  const d = f.detalle;
  if (!d || typeof d !== 'object') return '';
  const val = (v) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  if (f.accion === 'editar') {
    return Object.entries(d)
      .map(([campo, c]) => `${campo}: ${val(c?.antes)} → ${val(c?.despues)}`)
      .join('\n');
  }
  return Object.entries(d)
    .filter(([, v]) => v !== null && v !== '')
    .map(([campo, v]) => `${campo}: ${val(v)}`)
    .join('\n');
}

function pintar() {
  el('c-movimientos').textContent = total;
  if (!filas.length) {
    tabla.innerHTML = '<tbody><tr><td class="zx-t-vacio">No hay movimientos con estos filtros.</td></tr></tbody>';
  } else {
    tabla.innerHTML = `<thead><tr><th>Cuándo</th><th>Quién</th><th>Módulo</th><th>Acción</th><th>Qué se hizo</th><th>Queja</th><th></th></tr></thead>
      <tbody>${filas.map((f) => {
        const folio = f.folio
          ? (f.queja_id ? `<a href="detalle-queja.html?id=${encodeURIComponent(f.queja_id)}" title="Ver detalle de la queja">${escaparHtml(f.folio)}</a>` : escaparHtml(f.folio))
          : '—';
        const quien = escaparHtml(f.usuario_nombre) + (f.usuario_rol ? ` <span class="zx-fila-meta">(${escaparHtml(f.usuario_rol)})</span>` : '');
        const det = textoDetalle(f);
        return `<tr data-id="${f.id}">
          <td>${fechaHora(f.ocurrido_en)}</td>
          <td>${quien}</td>
          <td>${escaparHtml(f.modulo)}</td>
          <td><span class="zx-etq-accion zx-accion-${escaparHtml(f.accion)}">${ETIQUETA_ACCION[f.accion] || escaparHtml(f.accion)}</span></td>
          <td class="zx-bit-resumen">${escaparHtml(f.resumen)}</td>
          <td class="zx-t-folio">${folio}</td>
          <td>${det ? `<button type="button" class="zx-btn zx-btn-detalle zx-btn-sm" data-det="${f.id}">Datos</button>` : ''}</td>
        </tr>${det ? `<tr class="zx-bit-detalle zx-oculto" data-det-fila="${f.id}"><td colspan="7"><pre>${escaparHtml(det)}</pre></td></tr>` : ''}`;
      }).join('')}</tbody>`;
    tabla.querySelectorAll('[data-det]').forEach((b) => b.addEventListener('click', () => {
      const fila = tabla.querySelector(`[data-det-fila="${b.dataset.det}"]`);
      const oculto = fila.classList.toggle('zx-oculto');
      b.textContent = oculto ? 'Datos' : 'Ocultar';
    }));
  }
  btnMas.classList.toggle('zx-oculto', !hayMas);
  estado.textContent = filas.length ? `Mostrando ${filas.length} de ${total}` : '';
}
