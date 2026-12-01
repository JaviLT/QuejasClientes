// ZX · Procesos — datos y HTML compartidos del detalle de una queja.
//
// El detalle vive en su propia página (detalle-queja.html?id=...) desde la ronda anterior, a
// petición del usuario — sobre todo para que los adjuntos de la queja tengan más espacio. Este
// módulo expone los datos (obtenerDatosQueja) y el HTML del contenido (construirContenidoDetalle)
// para que detalle-queja.js los pinte dentro de la página.
//
// Ronda 8 (8 de octubre de 2026): el botón "Ver detalles" volvió a cada fila (botonDetalle) y el
// título (folio · cliente) es otra vez texto simple (tituloQueja). Los adjuntos se ven distinto según el tipo: las imágenes se muestran completas (sin recortar)
// y el resto (PDF, video, etc.) muestra su ícono — en ambos casos con un botón de descarga
// individual por archivo (activarAdjuntos).
import { supabase } from './supabase-client.js';
import { escaparHtml, nombreVisible } from './auth-guard.js';
import { formatoTamano, iconoParaArchivo, esImagenAdjunto } from './adjuntos.js';

// Los tiempos (fechas/horas de cada etapa) son información exclusiva de Admin. Cada pantalla
// llama a establecerRolActual(rol) justo después de exigirSesion(); mientras no se llame, se
// asume el criterio más restrictivo (no-admin) para no filtrar fechas por accidente.
let rolActual = null;

/** Le dice a este módulo qué rol tiene la sesión actual, para decidir qué fechas mostrar en "Ver detalles". */
export function establecerRolActual(rol) {
  rolActual = rol;
}

function esAdmin() {
  return rolActual === 'admin';
}

// Nombre con que se muestra cada etapa en la tabla de Tiempos y en la línea de tiempo del detalle
// (los nombres de la izquierda son los que guarda la base en tempos.etiqueta y no cambian).
export const NOMBRE_ETAPA_VISIBLE = {
  'Espera de muestra': 'Muestra recibida',
  'Dictamen': 'Dictamen realizado',
  'Recolección': 'Material recibido en CEDIS',
  'Material en planta': 'Material en planta',
  'Revisión': 'Revisión',
  'Nota de crédito': 'Nota de crédito recibida',
};
export const nombreEtapaVisible = (etiqueta) => NOMBRE_ETAPA_VISIBLE[etiqueta] || etiqueta;

function formatoFecha(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
  } catch (e) {
    return iso;
  }
}

/** Lotes de una recolección como texto: "L1 (5), L2 (3)". Con un solo lote o datos antiguos, devuelve el lote tal cual. */
export function textoLotes(rec) {
  const lotes = Array.isArray(rec?.lotes) ? rec.lotes : [];
  if (lotes.length > 1) return lotes.map((l) => `${l.lote} (${l.cantidad})`).join(', ');
  return rec?.lote_rechazo || '';
}

function dato(etiqueta, valor) {
  return `<div class="zx-detalle-dato"><span>${escaparHtml(etiqueta)}</span>${escaparHtml(valor || '—')}</div>`;
}

/** Trae todo lo necesario para pintar el detalle de una queja: la queja misma, su línea de
 * tiempo, el dictamen (con equipo/medidas si existe), la recolección y los adjuntos. Se usa
 * desde detalle-queja.js; separado de construirContenidoDetalle para poder, si hace falta más
 * adelante, reusar los datos sin volver a pintar HTML (o al revés). */
export async function obtenerDatosQueja(id) {
  const [{ data: q, error: errQ }, { data: tempos }, { data: dictamenes }, { data: recolecciones }, { data: adjuntos }] = await Promise.all([
    supabase.from('quejas')
      .select('*, catalogo_estados(etiqueta), catalogo_tipos_queja(etiqueta), profiles!quejas_creada_por_fkey(nombre_completo)')
      .eq('id', id)
      .single(),
    supabase.from('tempos').select('*').eq('queja_id', id).order('creado_en', { ascending: true }),
    supabase.from('dictamenes').select('*').eq('queja_id', id).maybeSingle(),
    supabase.from('recolecciones').select('folio, generado_en, enviado_en, cantidad, lote_rechazo, lotes, codigo').eq('queja_id', id).maybeSingle(),
    supabase.from('queja_adjuntos').select('id, nombre_archivo, ruta_storage, tipo_mime, tamanio_bytes, comentario').eq('queja_id', id).order('subido_en', { ascending: true }),
  ]);

  if (errQ || !q) {
    return { error: errQ?.message || 'La queja no existe o ya no está disponible.' };
  }

  let equipo = [];
  let medidas = [];
  if (dictamenes) {
    const [{ data: eq }, { data: med }] = await Promise.all([
      supabase.from('dictamen_equipo').select('*').eq('dictamen_id', dictamenes.id).order('orden'),
      supabase.from('dictamen_medidas').select('*').eq('dictamen_id', dictamenes.id).order('orden'),
    ]);
    equipo = eq || [];
    medidas = med || [];
  }

  return { q, tempos: tempos || [], dictamenes, equipo, medidas, recolecciones, adjuntos: adjuntos || [] };
}

/** Construye el HTML completo del detalle (título, estado, datos generales, D2, dictamen,
 * recolección, adjuntos y línea de tiempo) a partir de lo que devuelve obtenerDatosQueja(). */
export function construirContenidoDetalle(datos) {
  const { q, tempos, dictamenes, equipo, medidas, recolecciones, adjuntos } = datos;

  // Línea de tiempo: mismos nombres de etapa que la tabla de Tiempos y, para TODOS los roles, la
  // fecha y hora en que terminó cada etapa. Las duraciones siguen siendo solo de Admin (pantalla
  // Tiempos). No se repite aquí el texto de la conclusión: ya está completo en el bloque Dictamen.
  const lineaTiempo = (tempos || []).map((t) => `
    <div class="zx-linea-tiempo-item">
      <span class="zx-linea-tiempo-punto"></span>
      <div class="zx-linea-tiempo-texto">
        <strong>${escaparHtml(nombreEtapaVisible(t.etiqueta))}${t.resultado ? ' · ' + escaparHtml(t.resultado) : ''}</strong>
        <span class="zx-lt-meta">${formatoFecha(t.fin)}</span>
      </div>
    </div>`).join('') || '<p class="zx-vacio">Todavía no hay etapas cerradas.</p>';

  const bloqueDictamen = dictamenes ? `
    <div class="zx-detalle-seccion">
      <h3>Dictamen (${dictamenes.aceptado ? 'aceptado' : 'rechazado'})</h3>
      <div class="zx-detalle-grid">
        ${dato('Tipo de acción', dictamenes.tipo_accion === 'correctiva' ? 'Acción correctiva' : 'Acción preventiva')}
        ${dato('Cantidad', dictamenes.cantidad)}
        ${dato('Desviación reportada', dictamenes.desviacion_reportada)}
        ${esAdmin() ? dato('Fecha de emisión', dictamenes.fecha_emision) : ''}
        ${dato('Recibido por', dictamenes.recibido_por)}
      </div>
      ${dictamenes.descripcion_problema ? `<p><strong>Descripción del problema:</strong> ${escaparHtml(dictamenes.descripcion_problema)}</p>` : ''}
      ${dictamenes.identificacion_causa_raiz ? `<p><strong>Causa raíz:</strong> ${escaparHtml(dictamenes.identificacion_causa_raiz)}</p>` : ''}
      ${equipo.length ? `<p><strong>Equipo multidisciplinario:</strong> ${equipo.map((e) => escaparHtml(e.nombre) + (e.puesto ? ' (' + escaparHtml(e.puesto) + ')' : '')).join(', ')}</p>` : ''}
      ${medidas.length ? `<p><strong>Medidas de contención/preventivas:</strong></p><ul>${medidas.map((m) => `<li>${escaparHtml(m.medida)}${m.responsable ? ' — ' + escaparHtml(m.responsable) : ''}${m.fecha ? ' (' + escaparHtml(m.fecha) + ')' : ''}${m.sin_fecha ? ' (sin fecha' + (m.comentario_fecha ? ': ' + escaparHtml(m.comentario_fecha) : '') + ')' : ''}</li>`).join('')}</ul>` : ''}
      ${dictamenes.comentarios_medidas ? `<p><strong>Comentarios de las medidas:</strong> ${escaparHtml(dictamenes.comentarios_medidas)}</p>` : ''}
      ${dictamenes.conclusion ? `<p><strong>Conclusión:</strong> ${escaparHtml(dictamenes.conclusion)}</p>` : ''}
    </div>` : '';

  const bloqueAdjuntos = `
    <div class="zx-detalle-seccion">
      <h3>Adjuntos <span class="zx-contador">${adjuntos.length}</span></h3>
      ${adjuntos.length > 0 ? `
      <div class="zx-galeria-adjuntos">
        ${adjuntos.map((a) => {
          const esImagen = esImagenAdjunto(a.tipo_mime, a.nombre_archivo);
          const vista = esImagen
            ? `<a class="zx-adjunto-vista zx-adjunto-vista-imagen" data-ver-imagen target="_blank" rel="noopener" title="Ver imagen completa"><img class="zx-adjunto-imagen" data-imagen-adjunto alt="${escaparHtml(a.nombre_archivo)}" /></a>`
            : `<span class="zx-adjunto-vista"><span class="zx-adjunto-icono" aria-hidden="true">${iconoParaArchivo(a.tipo_mime, a.nombre_archivo)}</span></span>`;
          return `
          <div class="zx-adjunto-tarjeta" data-ruta-adjunto="${escaparHtml(a.ruta_storage)}">
            ${vista}
            <div class="zx-adjunto-info">
              <span class="zx-adjunto-nombre" title="${escaparHtml(a.nombre_archivo)}">${escaparHtml(a.nombre_archivo)}</span>
              ${a.tamanio_bytes ? `<span class="zx-lt-meta">${formatoTamano(a.tamanio_bytes)}</span>` : ''}
              ${a.comentario ? `<span class="zx-adjunto-comentario">${escaparHtml(a.comentario)}</span>` : ''}
            </div>
            <button type="button" class="zx-btn zx-btn-secundario zx-btn-sm" data-descargar-adjunto="${escaparHtml(a.ruta_storage)}" data-nombre-adjunto="${escaparHtml(a.nombre_archivo)}">Descargar</button>
          </div>`;
        }).join('')}
      </div>` : '<p class="zx-vacio">Esta queja no tiene archivos adjuntos.</p>'}
    </div>`;

  const bloqueRecoleccion = recolecciones ? `
    <div class="zx-detalle-seccion">
      <h3>Recolección</h3>
      <div class="zx-detalle-grid">
        ${dato('Folio', recolecciones.folio)}
        ${recolecciones.cantidad !== null && recolecciones.cantidad !== undefined ? dato('Cantidad', recolecciones.cantidad) : ''}
        ${recolecciones.codigo ? dato('Código', recolecciones.codigo) : ''}
        ${textoLotes(recolecciones) ? dato(Array.isArray(recolecciones.lotes) && recolecciones.lotes.length > 1 ? 'Lotes de rechazo (cantidad)' : 'Lote de rechazo', textoLotes(recolecciones)) : ''}
        ${esAdmin() ? dato('Generado', formatoFecha(recolecciones.generado_en)) : ''}
        ${esAdmin() ? dato('Enviado', recolecciones.enviado_en ? formatoFecha(recolecciones.enviado_en) : 'Pendiente') : ''}
      </div>
    </div>` : '';

  return `
    <h2>${escaparHtml(q.folio)} · ${escaparHtml(q.cliente)} <span class="zx-detalle-estado">${escaparHtml(q.catalogo_estados?.etiqueta || q.estado)}</span></h2>

    <div class="zx-detalle-grid">
      ${dato('Tipo de queja', q.catalogo_tipos_queja?.etiqueta || q.tipo_queja)}
      ${dato('Producto', q.producto)}
      ${dato('Código', q.codigo)}
      ${dato('Pedido', q.pedido)}
      ${dato('Lote', q.lote)}
      ${dato('Factura', q.factura)}
      ${dato('ID\'s', q.ids)}
      ${q.folio_cliente ? dato('Folio de cliente', q.folio_cliente) : ''}
      ${dato('Prioridad', q.prioridad)}
      ${dato('Registrada por', q.profiles?.nombre_completo ? nombreVisible(q.profiles.nombre_completo) : '')}
      ${dato('Fecha de registro', formatoFecha(q.creada_en))}
    </div>

    <div class="zx-detalle-seccion">
      <h3>D2 — Descripción del problema</h3>
      <div class="zx-detalle-grid">
        ${dato('Quién', q.d2_quien)}
        ${dato('Qué', q.d2_que)}
        ${dato('Porqué', q.d2_porque)}
        ${dato('Cuándo', q.d2_cuando)}
        ${dato('Dónde', q.d2_donde)}
      </div>
      ${q.d2_cuanto ? `<p><strong>Cuánto:</strong> ${escaparHtml(q.d2_cuanto)}</p>` : ''}
    </div>

    ${bloqueDictamen}
    ${bloqueRecoleccion}
    ${bloqueAdjuntos}

    <div class="zx-detalle-seccion">
      <h3>Línea de tiempo</h3>
      <div class="zx-linea-tiempo">${lineaTiempo}</div>
    </div>
  `;
}

/** Activa la galería de adjuntos pintada por construirContenidoDetalle(): carga la vista previa
 * completa de cada imagen (sin recortar) y engancha el botón "Descargar" de cada archivo — uno
 * por uno, para que se pueda bajar solo el que hace falta sin tener que abrir los demás. Llamar
 * una vez después de insertar ese HTML en la página. */
export function activarAdjuntos(contenedor) {
  // Imágenes: se cargan de una vez, como vista previa — no hace falta darle clic a nada para verlas.
  contenedor.querySelectorAll('[data-imagen-adjunto]').forEach((img) => {
    (async () => {
      const tarjeta = img.closest('[data-ruta-adjunto]');
      const ruta = tarjeta?.getAttribute('data-ruta-adjunto');
      if (!ruta) return;
      const { data, error } = await supabase.storage.from('adjuntos-quejas').createSignedUrl(ruta, 3600);
      if (error || !data?.signedUrl) return; // se queda el marco vacío; no es crítico
      img.src = data.signedUrl;
      const enlace = img.closest('[data-ver-imagen]');
      if (enlace) enlace.href = data.signedUrl; // clic en la imagen = verla a tamaño completo en pestaña nueva
    })();
  });

  // Descarga individual: cada botón trae y descarga solo su propio archivo (con su nombre
  // original), nunca los demás — usa el modo "download" del enlace firmado para que el navegador
  // lo guarde directo en vez de solo abrirlo.
  contenedor.querySelectorAll('[data-descargar-adjunto]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ruta = btn.getAttribute('data-descargar-adjunto');
      const nombre = btn.getAttribute('data-nombre-adjunto') || true;
      btn.disabled = true;
      const textoOriginal = btn.textContent;
      btn.textContent = 'Descargando…';
      const { data, error } = await supabase.storage.from('adjuntos-quejas').createSignedUrl(ruta, 60, { download: nombre });
      btn.disabled = false;
      btn.textContent = textoOriginal;
      if (error || !data?.signedUrl) {
        window.alert('No se pudo descargar el archivo: ' + (error?.message || 'error desconocido'));
        return;
      }
      window.open(data.signedUrl, '_blank', 'noopener');
    });
  });
}

/** Título de una fila (folio · cliente) como texto simple. Desde la ronda 8 (8 de octubre de
 * 2026) el título vuelve a ser solo texto — para abrir el detalle se usa botonDetalle(). */
export function tituloQueja(folio, cliente) {
  return `<span class="zx-fila-folio">${escaparHtml(folio)} · ${escaparHtml(cliente)}</span>`;
}

/** Botón "Ver detalles": enlace con aspecto de botón a detalle-queja.html?id=... Va dentro de
 * .zx-fila-acciones en cada fila de queja (Comercial, Calidad, CEDIS, Admin, Quejas cerradas). */
export function botonDetalle(id) {
  return `<a href="detalle-queja.html?id=${encodeURIComponent(id)}" class="zx-btn zx-btn-detalle zx-btn-sm">Ver detalles</a>`;
}

// Lista de estados que se consideran "cerrados" (ya no están en proceso): aceptadas al final
// (cerrada) o rechazadas en cualquiera de las etapas donde eso es posible. admin.js,
// comercial.js y quejas-cerradas.js importan esta misma constante en vez de tener cada uno su
// propia copia — también sirve para que ninguna de esas pantallas muestre, ni por accidente,
// una queja ya cerrada (esas solo viven en quejas-cerradas.html desde esta ronda).
export const ESTADOS_TERMINALES = ['cerrada', 'rechazada_calidad', 'rechazada_dictamen', 'rechazada_revision', 'rechazada_nc'];
