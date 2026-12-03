import { supabase } from './supabase-client.js';
import { exigirSesion, pintarEncabezado, escaparHtml, confirmarAccion } from './auth-guard.js';
import { formatoDuracionFija, iniciarActualizacionFija } from './tiempo.js';
import { tituloQueja, botonDetalle, establecerRolActual, ESTADOS_TERMINALES } from './detalle.js';

// Límites del plan de Supabase del proyecto (hoy: Free = 500 MB de base de datos y 1 GB de archivos).
// Si se cambia de plan (p. ej. Pro: 8 GB de base de datos y 100 GB de archivos), se ajusta aquí.
// Va ANTES del primer await del módulo (si no, queda en zona muerta temporal).
const MB = 1024 * 1024;
const PLAN = { nombre: 'Free', baseDatos: 500 * MB, archivos: 1024 * MB };

const sesion = await exigirSesion(['admin']);
if (sesion) {
  establecerRolActual(sesion.perfil.rol);
  pintarEncabezado(sesion.perfil, 'Administrador');
  await cargarTodo();
  iniciarActualizacionFija();
  escucharCambiosEnVivo();
}

const mensaje = document.getElementById('zx-mensaje');

function mostrarMensaje(texto, ok) {
  mensaje.textContent = texto;
  mensaje.className = 'zx-mensaje ' + (ok ? 'zx-mensaje-ok' : 'zx-mensaje-error');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function cargarTodo() {
  await Promise.all([cargarEspacio(), cargarQuejas(), cargarFolios()]);
}

// ---------- Espacio en Supabase ----------
// Los datos salen de la función admin_uso_espacio() (solo Admin), que también guarda una foto diaria del
// espacio usado (tabla uso_espacio_historial) para poder calcular qué tan rápido crece la base de datos.
function formatoTamano(bytes) {
  if (bytes >= 1024 * MB) return `${(bytes / (1024 * MB)).toFixed(2)} GB`;
  return `${(bytes / MB).toFixed(bytes >= 10 * MB ? 0 : 1)} MB`;
}
function formatoPlazo(meses) {
  if (!Number.isFinite(meses)) return 'sin crecimiento medible';
  if (meses < 1) return `${Math.max(1, Math.round(meses * 30))} días`;
  if (meses < 24) return `${meses < 10 ? meses.toFixed(1) : Math.round(meses)} meses`;
  return `${(meses / 12).toFixed(1)} años`;
}
function barraEspacio(titulo, usado, limite, detalle) {
  const pct = Math.min(100, (usado / limite) * 100);
  const clase = pct >= 90 ? 'zx-barra-peligro' : (pct >= 70 ? 'zx-barra-aviso' : '');
  return `<div class="zx-espacio-bloque">
    <div class="zx-espacio-titulo"><strong>${titulo}</strong><span>${formatoTamano(usado)} de ${formatoTamano(limite)} · ${pct < 1 ? '<1' : Math.round(pct)}%</span></div>
    <div class="zx-barra-espacio" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}" aria-label="${titulo}"><div class="zx-barra-espacio-relleno ${clase}" style="width:${Math.max(pct, 0.6)}%"></div></div>
    <div class="zx-fila-meta">${detalle}</div>
  </div>`;
}
// Ritmo de crecimiento (bytes por día) entre la primera y la última foto del historial, si hay al menos 3 días.
function ritmoHistorial(historial, campo) {
  if (historial.length < 2) return null;
  const a = historial[0]; const b = historial[historial.length - 1];
  const dias = (new Date(b.fecha) - new Date(a.fecha)) / 864e5;
  if (dias < 3) return null;
  return (b[campo] - a[campo]) / dias;
}
function textoRitmo(bytesPorDia, usado, limite) {
  if (bytesPorDia === null) return 'Ritmo de crecimiento: calculando (se toma una foto cada día; se necesitan al menos 3 días de historial).';
  const porMes = bytesPorDia * 30;
  if (porMes <= 0) return 'Ritmo de crecimiento: sin crecimiento medible por ahora.';
  const meses = (limite - usado) / porMes;
  return `Ritmo de crecimiento: ~${formatoTamano(porMes)} al mes. Al ritmo actual se llenaría en ${formatoPlazo(meses)}.`;
}

async function cargarEspacio() {
  const cont = document.getElementById('espacio-contenido');
  document.getElementById('espacio-plan').textContent = `Plan ${PLAN.nombre}`;
  const { data, error } = await supabase.rpc('admin_uso_espacio');
  if (error || !data) {
    cont.innerHTML = `<p class="zx-vacio">No se pudo leer el espacio (${escaparHtml(error ? error.message : 'sin datos')}). Si es la primera vez, falta aplicar el SQL de la ronda 20 en Supabase.</p>`;
    return;
  }
  const historial = data.historial || [];

  // Archivos: el ritmo sale de las fechas en que se subió cada archivo (sirve desde el primer día); si hay historial, se usa ese.
  const diasDeArchivos = data.primer_archivo ? Math.max(1, (Date.now() - new Date(data.primer_archivo).getTime()) / 864e5) : null;
  const ritmoArchivos = ritmoHistorial(historial, 'storage_bytes') ?? (diasDeArchivos && diasDeArchivos >= 3 ? data.storage_bytes / diasDeArchivos : null);
  const ritmoBase = ritmoHistorial(historial, 'db_bytes');

  const meses = (data.archivos_por_mes || []).slice(-6).reverse();
  const tablas = data.tablas || [];
  cont.innerHTML = `
    <div class="zx-espacio-grid">
      ${barraEspacio('Base de datos', data.db_bytes, PLAN.baseDatos, escaparHtml(textoRitmo(ritmoBase, data.db_bytes, PLAN.baseDatos)))}
      ${barraEspacio('Archivos (imágenes, PDF, adjuntos)', data.storage_bytes, PLAN.archivos, `${data.archivos} archivo${data.archivos === 1 ? '' : 's'}. ${escaparHtml(textoRitmo(ritmoArchivos, data.storage_bytes, PLAN.archivos))}`)}
    </div>
    <div class="zx-espacio-grid" style="margin-top:14px;">
      <div>
        <div class="zx-espacio-titulo"><strong>Archivos subidos por mes</strong></div>
        ${meses.length ? `<table class="zx-tabla-tiempos"><thead><tr><th>Mes</th><th>Archivos</th><th>Tamaño</th></tr></thead><tbody>${meses.map((m) => `<tr><td>${escaparHtml(m.mes)}</td><td>${m.archivos}</td><td>${formatoTamano(Number(m.bytes))}</td></tr>`).join('')}</tbody></table>` : '<p class="zx-vacio">Todavía no hay archivos.</p>'}
      </div>
      <div>
        <div class="zx-espacio-titulo"><strong>Tablas más grandes</strong></div>
        ${tablas.length ? `<table class="zx-tabla-tiempos"><thead><tr><th>Tabla</th><th>Tamaño</th></tr></thead><tbody>${tablas.map((t) => `<tr><td>${escaparHtml(t.tabla)}</td><td>${formatoTamano(Number(t.bytes))}</td></tr>`).join('')}</tbody></table>` : '<p class="zx-vacio">Sin datos.</p>'}
      </div>
    </div>
    <p class="zx-fila-meta" style="margin-top:12px;">Los límites son los del plan ${escaparHtml(PLAN.nombre)} de Supabase. La cifra de la base de datos puede diferir un poco de la que muestra el panel de Supabase. ${historial.length} foto${historial.length === 1 ? '' : 's'} diaria${historial.length === 1 ? '' : 's'} guardada${historial.length === 1 ? '' : 's'} (desde ${historial.length ? new Date(historial[0].fecha + 'T12:00:00').toLocaleDateString('es-MX') : '—'}).</p>`;
}

// ---------- Quejas abiertas ----------
// Las quejas cerradas ya no se traen ni se pintan aquí: desde esta ronda (30 de septiembre de
// 2026, séptima del día) viven únicamente en quejas-cerradas.html — accesible desde la pestaña
// "Quejas cerradas" de la barra superior — y en ningún otro lado, ni siquiera como conteo.
async function cargarQuejas() {
  const listaTerminales = `(${ESTADOS_TERMINALES.join(',')})`;
  const { data, error } = await supabase
    .from('quejas')
    .select('id, folio, cliente, tipo_queja, estado, creada_en, tempo_activo_desde, tempo_label_activo, catalogo_estados(etiqueta)')
    .not('estado', 'in', listaTerminales)
    .order('creada_en', { ascending: false });

  if (error) {
    document.getElementById('lista-abiertas').innerHTML = `<p class="zx-vacio">${escaparHtml(error.message)}</p>`;
    return;
  }

  pintarLista('lista-abiertas', 'c-abiertas', data, 'No hay quejas abiertas.');
}

// ---------- Folios sin queja asociada ----------
// Recolecciones con queja_id vacío. Solo Admin puede eliminarlas (función recoleccion_eliminar, migración de la ronda 22);
// el borrado queda registrado en la Bitácora.
function detalleFolio(r) {
  const partes = [];
  if (r.codigo) partes.push('Código ' + r.codigo);
  if (r.lote_rechazo) partes.push('Lote ' + r.lote_rechazo);
  if (r.cantidad !== null && r.cantidad !== undefined) partes.push('Cantidad ' + r.cantidad);
  partes.push(r.enviado_en ? 'Enviado a planta ' + new Date(r.enviado_en).toLocaleString('es-MX') : 'Pendiente de enviar a planta');
  return partes.map(escaparHtml).join(' · ');
}

async function cargarFolios() {
  const { data, error } = await supabase
    .from('recolecciones')
    .select('id, folio, generado_en, enviado_en, codigo, cantidad, lote_rechazo')
    .is('queja_id', null)
    .order('generado_en', { ascending: false });

  const contenedor = document.getElementById('lista-folios');
  if (error) {
    contenedor.innerHTML = `<p class="zx-vacio">${escaparHtml(error.message)}</p>`;
    return;
  }
  document.getElementById('c-folios').textContent = data.length;
  if (data.length === 0) {
    contenedor.innerHTML = '<p class="zx-vacio">No hay folios sin queja asociada.</p>';
    return;
  }
  contenedor.innerHTML = data.map((r) => `
    <div class="zx-fila" data-folio-id="${r.id}">
      <div class="zx-fila-info">
        <span class="zx-fila-folio">${escaparHtml(r.folio)}</span>
        <span class="zx-fila-meta">${new Date(r.generado_en).toLocaleString('es-MX')} · ${detalleFolio(r)}</span>
      </div>
      <div class="zx-fila-acciones">
        <button type="button" class="zx-btn zx-btn-peligro zx-btn-sm" data-accion="eliminar-folio">Eliminar</button>
      </div>
    </div>`).join('');

  contenedor.querySelectorAll('[data-accion="eliminar-folio"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const fila = btn.closest('[data-folio-id]');
      const folio = fila.querySelector('.zx-fila-folio').textContent;
      if (!(await confirmarAccion(`¿Eliminar definitivamente el folio ${folio}? Esta acción no se puede deshacer.`, { titulo: 'Eliminar folio', textoConfirmar: 'Eliminar', peligro: true }))) return;
      btn.disabled = true;
      const { error: errBorrar } = await supabase.rpc('recoleccion_eliminar', { p_id: fila.getAttribute('data-folio-id') });
      if (errBorrar) {
        const falta = /recoleccion_eliminar|schema cache/i.test(errBorrar.message || '');
        mostrarMensaje(falta ? 'Falta correr el SQL de la ronda 22 en Supabase para poder eliminar folios.' : 'No se pudo eliminar: ' + errBorrar.message, false);
        btn.disabled = false;
        return;
      }
      mostrarMensaje(`${folio} eliminado.`, true);
      await cargarFolios();
    });
  });
}

function pintarLista(contenedorId, contadorId, quejas, textoVacio) {
  const contenedor = document.getElementById(contenedorId);
  document.getElementById(contadorId).textContent = quejas.length;

  if (quejas.length === 0) {
    contenedor.innerHTML = `<p class="zx-vacio">${textoVacio}</p>`;
    return;
  }

  contenedor.innerHTML = quejas.map((q) => `
    <div class="zx-fila-expandible" data-id="${q.id}" data-estado="${escaparHtml(q.estado)}" data-desde-activo="${q.tempo_activo_desde || ''}" data-etiqueta-activa="${escaparHtml(q.tempo_label_activo || '')}">
      <div class="zx-fila">
        <div class="zx-fila-info">
          ${tituloQueja(q.folio, q.cliente)}
          <span class="zx-fila-meta">${escaparHtml(q.tipo_queja || 'Sin tipo')} · ${escaparHtml(q.catalogo_estados?.etiqueta || q.estado)} · ${new Date(q.creada_en).toLocaleString('es-MX')}</span>
        </div>
        <div class="zx-fila-acciones">
          ${botonDetalle(q.id)}
          <button type="button" class="zx-btn-expandir" data-accion="expandir">Ver tiempos</button>
          <button type="button" class="zx-btn zx-btn-peligro zx-btn-sm" data-accion="eliminar">Eliminar</button>
        </div>
      </div>
      <div class="zx-panel-tiempos zx-oculto" data-panel>
        <p class="zx-vacio">Cargando…</p>
      </div>
    </div>
  `).join('');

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
        await cargarTiemposDeQueja(id, panel, fila);
      }
    });

    fila.querySelector('[data-accion="eliminar"]').addEventListener('click', async (evento) => {
      const btn = evento.currentTarget;
      const folio = fila.querySelector('.zx-fila-folio').textContent;
      if (!(await confirmarAccion(`¿Eliminar definitivamente ${folio}? Esta acción no se puede deshacer.`, { titulo: 'Eliminar queja', textoConfirmar: 'Eliminar', peligro: true }))) return;
      btn.disabled = true;

      // Antes de borrar la queja, borra sus archivos adjuntos del bucket de Storage — si no,
      // el borrado en cascada solo quita el renglón de queja_adjuntos y el archivo se queda
      // huérfano ocupando espacio de Storage para siempre.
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
      await cargarQuejas();
    });
  });
}

/** Carga y pinta, dentro del panel desplegable de una queja, la duración fija de cada etapa cerrada y (si aplica) la etapa actual. */
async function cargarTiemposDeQueja(id, panel, fila) {
  const { data: tempos, error } = await supabase
    .from('tempos')
    .select('etiqueta, inicio, fin, duracion_ms, resultado')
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
        <strong>${escaparHtml(t.etiqueta)}${t.resultado ? ' · ' + escaparHtml(t.resultado) : ''}</strong>
        <span class="zx-lt-meta">${formatoDuracionFija(Number(t.duracion_ms) || 0)}</span>
      </div>
    </div>`).join('') || '<p class="zx-vacio">Todavía no hay etapas cerradas.</p>';

  const estado = fila.getAttribute('data-estado');
  const desdeActivo = fila.getAttribute('data-desde-activo');
  const etiquetaActiva = fila.getAttribute('data-etiqueta-activa');
  const esTerminal = ESTADOS_TERMINALES.includes(estado);

  const etapaActual = (!esTerminal && desdeActivo) ? `
    <div class="zx-etapa-actual">
      <span>Etapa actual: <strong>${escaparHtml(etiquetaActiva || '—')}</strong></span>
      <span class="zx-cronometro" data-desde="${desdeActivo}">${formatoDuracionFija(Date.now() - new Date(desdeActivo).getTime())}</span>
    </div>` : '';

  panel.innerHTML = `<div class="zx-linea-tiempo">${lineaTiempo}</div>${etapaActual}`;
}

function escucharCambiosEnVivo() {
  supabase
    .channel('admin-cambios')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'quejas' }, () => cargarTodo())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tempos' }, () => cargarTodo())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'recolecciones' }, () => cargarFolios())
    .subscribe();
}
