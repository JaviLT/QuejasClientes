// ZX · Procesos — página con todas las quejas cerradas de la empresa. Es una página aparte desde
// la ronda anterior (antes vivía como una bandeja más dentro de cada pantalla de
// Comercial/Calidad/CEDIS/Admin); desde esta ronda (30 de septiembre de 2026, séptima del día) es
// además la ÚNICA pantalla donde aparecen las quejas cerradas — se llega aquí desde la pestaña
// "Quejas cerradas" de la barra superior, visible para cualquier rol.
import { supabase } from './supabase-client.js';
import { exigirSesion, pintarEncabezado, escaparHtml, confirmarAccion, nombreVisible } from './auth-guard.js';
import { formatoDuracionFija } from './tiempo.js';
import { botonDetalle, establecerRolActual, ESTADOS_TERMINALES, nombreEtapaVisible } from './detalle.js';
import { botonDescargarPdf, activarBotonesPdf } from './pdf-dictamen.js';

let esAdmin = false;
// Comercial (sin "Ve todas las quejas") solo ve las cerradas que él registró; el resto de los roles ve todas.
let soloPropias = false;
let usuarioId = null;

// Quejas cerradas cargadas y filtros. Van ANTES del primer await del módulo (si no, quedan en
// zona muerta temporal). Los filtros se aplican en pantalla y se conservan en las actualizaciones en vivo.
let cerradas = [];
const filtroPersona = document.getElementById('filtro-persona');
const filtroCliente = document.getElementById('filtro-cliente');
const filtroMes = document.getElementById('filtro-mes');
[filtroPersona, filtroCliente, filtroMes].forEach((f) => f.addEventListener('change', pintarCerradas));
let mesTocado = false; // si la persona eligió un mes, no se vuelve a forzar el mes actual
filtroMes.addEventListener('change', () => { mesTocado = true; });

const claveMes = (fecha) => { const d = new Date(fecha); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const etiquetaMes = (clave) => {
  const [a, m] = clave.split('-').map(Number);
  const t = new Date(a, m - 1, 1).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const fechaCorta = (iso) => new Date(iso).toLocaleDateString('es-MX');

const sesion = await exigirSesion(null, 'quejas_cerradas');
if (sesion) {
  esAdmin = sesion.perfil.rol === 'admin';
  soloPropias = !!sesion.perfil.soloSusQuejas;
  usuarioId = sesion.session.user.id;
  if (soloPropias) document.getElementById('filtro-persona').hidden = true;
  establecerRolActual(sesion.perfil.rol);
  pintarEncabezado(sesion.perfil, 'Quejas cerradas');

  document.getElementById('zx-btn-volver').addEventListener('click', (evento) => {
    evento.preventDefault();
    history.back();
  });

  await cargarQuejasCerradas();
  escucharCambiosEnVivo();
}

const mensaje = document.getElementById('zx-mensaje');

function mostrarMensaje(texto, ok) {
  mensaje.textContent = texto;
  mensaje.className = 'zx-mensaje ' + (ok ? 'zx-mensaje-ok' : 'zx-mensaje-error');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Quejas cerradas: todas las de la empresa, salvo para quien actúa solo como Comercial (sin "Ve todas las quejas"), que ve las suyas. Se muestran
// por defecto solo las del mes actual; el filtro de mes permite ver otros. El mes se toma de la
// FECHA DE CIERRE: la fecha en que terminó la última etapa registrada (tempos.fin); si una queja
// no tiene etapas registradas (p. ej. datos de demostración), se usa su fecha de creación.
async function cargarQuejasCerradas() {
  let consulta = supabase
    .from('quejas')
    .select('id, folio, cliente, tipo_queja, estado, creada_en, catalogo_estados(etiqueta), profiles!quejas_creada_por_fkey(nombre_completo)')
    .in('estado', ESTADOS_TERMINALES);
  if (soloPropias) consulta = consulta.eq('creada_por', usuarioId);
  const { data, error } = await consulta.order('creada_en', { ascending: false });

  const contenedor = document.getElementById('lista-cerradas-todas');
  if (error) {
    contenedor.innerHTML = `<p class="zx-vacio">${escaparHtml(error.message)}</p>`;
    return;
  }

  const { data: etapas } = await supabase.from('tempos').select('queja_id, fin').in('queja_id', data.map((q) => q.id));
  const cierre = new Map();
  for (const t of etapas || []) {
    if (!t.fin) continue;
    if (!cierre.has(t.queja_id) || new Date(t.fin) > new Date(cierre.get(t.queja_id))) cierre.set(t.queja_id, t.fin);
  }
  cerradas = data
    .map((q) => ({ ...q, cerrada_en: cierre.get(q.id) || q.creada_en, persona: q.profiles?.nombre_completo ? nombreVisible(q.profiles.nombre_completo) : 'Sin nombre registrado' }))
    // Más recientemente cerrada arriba.
    .sort((x, y) => new Date(y.cerrada_en) - new Date(x.cerrada_en));

  // Opciones de los filtros (se conserva la selección actual si todavía existe). El mes actual
  // siempre está en la lista, aunque todavía no haya quejas cerradas en él.
  llenarFiltro(filtroPersona, 'Todas las personas', [...new Set(cerradas.map((q) => q.persona))].sort((x, y) => x.localeCompare(y, 'es')).map((v) => [v, v]));
  llenarFiltro(filtroCliente, 'Todos los clientes', [...new Set(cerradas.map((q) => q.cliente).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'es')).map((v) => [v, v]));
  const actual = claveMes(new Date());
  const meses = [...new Set([actual, ...cerradas.map((q) => claveMes(q.cerrada_en))])].sort().reverse();
  const mesElegido = mesTocado ? filtroMes.value : actual;
  filtroMes.innerHTML = '<option value="">Todos los meses</option>' + meses.map((m) => `<option value="${m}">${escaparHtml(etiquetaMes(m))}${m === actual ? ' (actual)' : ''}</option>`).join('');
  filtroMes.value = meses.includes(mesElegido) || mesElegido === '' ? mesElegido : actual;

  pintarCerradas();
}

function llenarFiltro(select, textoTodos, pares) {
  const actual = select.value;
  select.innerHTML = `<option value="">${escaparHtml(textoTodos)}</option>` + pares.map(([v, t]) => `<option value="${escaparHtml(v)}">${escaparHtml(t)}</option>`).join('');
  select.value = pares.some(([v]) => v === actual) ? actual : '';
}

function pintarCerradas() {
  const contenedor = document.getElementById('lista-cerradas-todas');
  const persona = filtroPersona.value;
  const cliente = filtroCliente.value;
  const mes = filtroMes.value;
  const data = cerradas.filter((q) =>
    (!persona || q.persona === persona) && (!cliente || q.cliente === cliente) && (!mes || claveMes(q.cerrada_en) === mes));

  document.getElementById('c-cerradas-todas').textContent = data.length;

  if (data.length === 0) {
    contenedor.innerHTML = `<p class="zx-vacio">${cerradas.length === 0 ? 'No hay quejas cerradas.' : 'No hay quejas cerradas con ese filtro.'}</p>`;
    return;
  }

  // Línea 1: Q-### - Cliente. Línea 2: persona que levantó la queja, fecha de creación y fecha de cierre.
  // Sin el estatus a la derecha. El estatus final (cerrada o rechazada) se ve en "Ver detalles".
  const info = (q) => `
        <div class="zx-fila-info">
          <span class="zx-fila-folio">${escaparHtml(q.folio)} - ${escaparHtml(q.cliente)}</span>
          <span class="zx-fila-meta">${escaparHtml(q.persona)} · Creada ${fechaCorta(q.creada_en)} · Cerrada ${fechaCorta(q.cerrada_en)}</span>
        </div>`;

  if (!esAdmin) {
    // Comercial, Calidad y CEDIS: fila simple, de solo lectura — solo "Ver detalles".
    contenedor.innerHTML = data.map((q) => `
      <div class="zx-fila">
        ${info(q)}
        <div class="zx-fila-acciones">
          ${botonDetalle(q.id)}
          ${botonDescargarPdf(q)}
        </div>
      </div>
    `).join('');
    activarBotonesPdf(contenedor, mostrarMensaje);
    return;
  }

  // Admin: misma fila expandible con "Ver tiempos" + "Eliminar" que ya tenía su propia tarjeta
  // "Quejas cerradas" en admin.html (ver HANDOFF/FRONTEND.md) — ahora vive aquí, en la página
  // compartida con Comercial/Calidad/CEDIS, para no mantener dos listas de lo mismo.
  contenedor.innerHTML = data.map((q) => `
    <div class="zx-fila-expandible" data-id="${q.id}">
      <div class="zx-fila">
        ${info(q)}
        <div class="zx-fila-acciones">
          ${botonDetalle(q.id)}
          ${botonDescargarPdf(q)}
          <button type="button" class="zx-btn-expandir" data-accion="expandir">Ver tiempos</button>
          <button type="button" class="zx-btn zx-btn-peligro zx-btn-sm" data-accion="eliminar">Eliminar</button>
        </div>
      </div>
      <div class="zx-panel-tiempos zx-oculto" data-panel>
        <p class="zx-vacio">Cargando…</p>
      </div>
    </div>
  `).join('');

  activarBotonesPdf(contenedor, mostrarMensaje);
  contenedor.querySelectorAll('[data-id]').forEach((fila) => {
    const id = fila.getAttribute('data-id');
    const panel = fila.querySelector('[data-panel]');

    fila.querySelector('[data-accion="expandir"]').addEventListener('click', async (evento) => {
      const abierto = !panel.classList.contains('zx-oculto');
      if (abierto) {
        panel.classList.add('zx-oculto');
        evento.currentTarget.textContent = 'Ver tiempos';
        return;
      }
      panel.classList.remove('zx-oculto');
      evento.currentTarget.textContent = 'Ocultar tiempos';
      if (!panel.getAttribute('data-cargado')) {
        panel.setAttribute('data-cargado', '1');
        await cargarTiemposDeQueja(id, panel);
      }
    });

    fila.querySelector('[data-accion="eliminar"]').addEventListener('click', async (evento) => {
      const btn = evento.currentTarget;
      const folio = fila.querySelector('.zx-fila-folio').textContent.split(' - ')[0];
      if (!(await confirmarAccion(`¿Eliminar definitivamente ${folio}? Esta acción no se puede deshacer.`, { titulo: 'Eliminar queja', textoConfirmar: 'Eliminar', peligro: true }))) return;
      btn.disabled = true;

      // Igual que en admin.js: borrar primero los adjuntos del bucket de Storage, para no dejar
      // archivos huérfanos (el borrado en cascada de la fila de queja_adjuntos no borra el
      // archivo físico).
      const { data: adjuntos } = await supabase.from('queja_adjuntos').select('ruta_storage').eq('queja_id', id);
      if (adjuntos && adjuntos.length > 0) {
        await supabase.storage.from('adjuntos-quejas').remove(adjuntos.map((a) => a.ruta_storage));
      }

      const { error: errBorrar } = await supabase.rpc('queja_eliminar', { p_id: id });
      if (errBorrar) {
        mostrarMensaje('No se pudo eliminar: ' + errBorrar.message, false);
        btn.disabled = false;
        return;
      }
      mostrarMensaje(`${folio} eliminada.`, true);
      await cargarQuejasCerradas();
    });
  });
}

/** Duración fija de cada etapa ya cerrada (sin "etapa actual": todas las quejas de esta página
 * ya están cerradas, a diferencia de la lista de "Quejas abiertas" de admin.js). */
async function cargarTiemposDeQueja(id, panel) {
  const { data: tempos, error } = await supabase
    .from('tempos')
    .select('etiqueta, duracion_ms, resultado')
    .eq('queja_id', id)
    .order('creado_en', { ascending: true });

  if (error) {
    panel.innerHTML = `<p class="zx-vacio">${escaparHtml(error.message)}</p>`;
    return;
  }

  const lineaTiempo = (tempos || []).map((t) => `
    <div class="zx-linea-tiempo-item">
      <span class="zx-linea-tiempo-punto"></span>
      <div class="zx-linea-tiempo-texto">
        <strong>${escaparHtml(nombreEtapaVisible(t.etiqueta))}${t.resultado ? ' · ' + escaparHtml(t.resultado) : ''}</strong>
        <span class="zx-lt-meta">${formatoDuracionFija(Number(t.duracion_ms) || 0)}</span>
      </div>
    </div>`).join('') || '<p class="zx-vacio">Todavía no hay etapas cerradas.</p>';

  panel.innerHTML = `<div class="zx-linea-tiempo">${lineaTiempo}</div>`;
}

function escucharCambiosEnVivo() {
  supabase
    .channel('quejas-cerradas')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'quejas' }, () => cargarQuejasCerradas())
    .subscribe();
}
