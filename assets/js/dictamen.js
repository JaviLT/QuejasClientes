// Quejas de Clientes — pantalla "Dictamen" (formato VEN-F-08). Antes era una ventana emergente dentro de Calidad;
// ahora es una página propia: calidad.html → "Iniciar dictamen" abre dictamen.html?id=<queja>. Solo se puede dictaminar
// una queja en estado 'dictamen_pendiente' (la base de datos lo vuelve a validar en queja_dictamen).
// La desviación reportada es OBLIGATORIA y debe ser un defecto del catálogo (se puede escribir para buscarlo).
import { supabase } from './supabase-client.js';
import { exigirSesion, pintarEncabezado, escaparHtml, confirmarAccion } from './auth-guard.js';
import { establecerRolActual } from './detalle.js';
import { subirAdjuntos } from './adjuntos.js';
import { crearSelectorArchivos } from './selector-archivos.js';
import { DEFECTOS, cargarDefectos, defectoDelCatalogo } from './defectos.js';

// Estas declaraciones van ANTES del primer await del módulo (si no, quedan en zona muerta temporal).
let listaDefectos = DEFECTOS;
const contenido = document.getElementById('zx-dictamen-contenido');
const mensaje = document.getElementById('zx-mensaje');
const idQueja = new URLSearchParams(location.search).get('id');

function mostrarMensaje(texto, ok) {
  mensaje.textContent = texto;
  mensaje.className = 'zx-mensaje ' + (ok ? 'zx-mensaje-ok' : 'zx-mensaje-error');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function filaEquipo() {
  return `
    <div class="zx-subtabla-fila" data-fila-equipo>
      <input type="text" placeholder="Nombre" data-equipo-nombre />
      <input type="text" placeholder="Puesto" data-equipo-puesto />
      <button type="button" class="zx-btn-quitar-fila" data-quitar-fila title="Quitar">✕</button>
    </div>`;
}

function filaMedida() {
  return `
    <div class="zx-subtabla-fila zx-subtabla-3" data-fila-medida>
      <input type="text" placeholder="Medida" data-medida-texto />
      <input type="text" placeholder="Responsable" data-medida-responsable />
      <div class="zx-medida-fecha">
        <input type="date" data-medida-fecha />
        <label class="zx-sin-fecha"><input type="checkbox" data-medida-sinfecha /> Sin fecha</label>
      </div>
      <button type="button" class="zx-btn-quitar-fila" data-quitar-fila title="Quitar">✕</button>
      <textarea class="zx-textarea-inline zx-medida-comentario zx-oculto" data-medida-comentario-fecha maxlength="500"
        placeholder="Comentarios (por ejemplo, por qué esta medida no lleva fecha)" aria-label="Comentarios de la medida sin fecha"></textarea>
    </div>`;
}

function activarSubtabla(raiz, selectorFilas, crearFila, nombre) {
  const listaEl = raiz.querySelector(`[data-lista="${nombre}"]`);
  function ligarQuitar() {
    listaEl.querySelectorAll('[data-quitar-fila]').forEach((btn) => {
      btn.onclick = () => {
        if (listaEl.querySelectorAll(selectorFilas).length > 1) btn.closest(selectorFilas).remove();
      };
    });
  }
  ligarQuitar();
  raiz.querySelector(`[data-agregar="${nombre}"]`).addEventListener('click', () => {
    listaEl.insertAdjacentHTML('beforeend', crearFila());
    ligarQuitar();
  });
}

const sesion = await exigirSesion(null, 'calidad');
if (sesion) {
  establecerRolActual(sesion.perfil.rol);
  pintarEncabezado(sesion.perfil, 'Calidad');
  await iniciar();
}

async function iniciar() {
  if (!idQueja) { contenido.innerHTML = '<p class="zx-vacio">Falta indicar la queja. Vuelve a Calidad y da clic en "Iniciar dictamen".</p>'; return; }
  const [{ data: q, error }, defectos] = await Promise.all([
    supabase.from('quejas').select('id, folio, cliente, producto, codigo, lote, tipo_queja, estado, d2_que').eq('id', idQueja).maybeSingle(),
    cargarDefectos(),
  ]);
  listaDefectos = defectos;
  if (error || !q) { contenido.innerHTML = `<p class="zx-vacio">${escaparHtml(error?.message || 'No se encontró la queja.')}</p>`; return; }
  if (q.estado !== 'dictamen_pendiente') {
    contenido.innerHTML = `<h2>Dictamen · ${escaparHtml(q.folio)}</h2><p class="zx-vacio">Esta queja ya no está en dictamen (o todavía no llega a esa etapa). <a href="calidad.html">Volver a Calidad</a>.</p>`;
    return;
  }
  pintarFormulario(q);
}

function pintarFormulario(q) {
  const dato = (etiqueta, valor) => `<div class="zx-campo"><label>${etiqueta}</label><div>${escaparHtml(valor || '—')}</div></div>`;
  contenido.innerHTML = `
    <h2>Dictamen · ${escaparHtml(q.folio)}</h2>
    <p class="zx-fila-meta" style="margin-top:-6px;">Formato VEN-F-08. Los campos con * son obligatorios.</p>

    <div class="zx-form-grid zx-dictamen-resumen">
      ${dato('Cliente', q.cliente)}${dato('Producto', q.producto)}${dato('Código', q.codigo)}
      ${dato('Lote', q.lote)}${dato('Tipo de queja', q.tipo_queja)}${dato('Lo que reportó el cliente', q.d2_que)}
    </div>

    <div class="zx-dictamen-form">
      <div class="zx-dictamen-seccion">
        <span class="zx-etiqueta-seccion">Tipo de acción</span>
        <div class="zx-radio-grupo">
          <label><input type="radio" name="tipo_accion" value="correctiva" data-tipo-accion checked /> Acción correctiva</label>
          <label><input type="radio" name="tipo_accion" value="preventiva" data-tipo-accion /> Acción preventiva</label>
        </div>
      </div>

      <div class="zx-form-grid zx-dictamen-seccion">
        <div class="zx-campo">
          <label>Cantidad</label>
          <input type="text" data-cantidad />
        </div>
        <div class="zx-campo">
          <label>Desviación reportada <span class="req">*</span></label>
          <input type="text" data-desviacion list="zx-lista-defectos" placeholder="Escribe para buscar el defecto…" autocomplete="off" required />
          <datalist id="zx-lista-defectos">${listaDefectos.map((d) => `<option value="${escaparHtml(d)}"></option>`).join('')}</datalist>
        </div>
      </div>

      <div class="zx-dictamen-seccion">
        <span class="zx-etiqueta-seccion">1. Descripción del problema <span class="req">*</span></span>
        <textarea class="zx-textarea-inline" data-descripcion required></textarea>
        <span class="zx-etiqueta-seccion" style="margin-top:10px;">Adjuntos (evidencia del dictamen — opcional)</span>
        <div data-selector-adjuntos-dictamen></div>
        <span class="zx-fila-meta" style="display:block; margin-top:4px;">Máximo 15 MB por archivo.</span>
      </div>

      <div class="zx-dictamen-seccion">
        <span class="zx-etiqueta-seccion">2. Identificación de la causa raíz</span>
        <textarea class="zx-textarea-inline" data-causa-raiz></textarea>
        <span class="zx-etiqueta-seccion" style="margin-top:10px;">Equipo multidisciplinario</span>
        <div class="zx-subtabla" data-lista="equipo">${filaEquipo()}</div>
        <button type="button" class="zx-btn-agregar-fila" data-agregar="equipo">+ Agregar integrante</button>
      </div>

      <div class="zx-dictamen-seccion">
        <span class="zx-etiqueta-seccion">3. Medidas de contención y preventivas</span>
        <div class="zx-subtabla" data-lista="medidas">${filaMedida()}</div>
        <button type="button" class="zx-btn-agregar-fila" data-agregar="medidas">+ Agregar medida</button>
        <textarea class="zx-textarea-inline" data-comentarios-medidas placeholder="Agregar comentarios" aria-label="Agregar comentarios" style="margin-top:10px;"></textarea>
      </div>

      <div class="zx-dictamen-seccion">
        <span class="zx-etiqueta-seccion">4. Conclusión</span>
        <textarea class="zx-textarea-inline" data-conclusion></textarea>
      </div>

      <div class="zx-form-grid zx-dictamen-seccion">
        <div class="zx-campo">
          <label>Recibido por</label>
          <input type="text" data-recibido-por />
        </div>
      </div>

      <div class="zx-fila-acciones" style="margin-top:14px;">
        <button class="zx-btn zx-btn-exito zx-btn-sm" data-accion="aceptar">Aceptado</button>
        <button class="zx-btn zx-btn-peligro zx-btn-sm" data-accion="rechazar">Rechazado</button>
        <a href="calidad.html" class="zx-btn zx-btn-detalle zx-btn-sm">Cancelar</a>
      </div>
    </div>`;

  const raiz = contenido;
  // "Sin fecha": apaga el selector de fecha de esa medida y abre su cuadro de comentarios.
  raiz.addEventListener('change', (evento) => {
    const caja = evento.target.closest?.('[data-medida-sinfecha]');
    if (!caja) return;
    const fila = caja.closest('[data-fila-medida]');
    const fecha = fila.querySelector('[data-medida-fecha]');
    const comentario = fila.querySelector('[data-medida-comentario-fecha]');
    fecha.disabled = caja.checked;
    if (caja.checked) fecha.value = '';
    comentario.classList.toggle('zx-oculto', !caja.checked);
    if (caja.checked) comentario.focus();
  });
  activarSubtabla(raiz, '[data-fila-equipo]', filaEquipo, 'equipo');
  activarSubtabla(raiz, '[data-fila-medida]', filaMedida, 'medidas');
  const selectorAdjuntos = crearSelectorArchivos({
    contenedor: raiz.querySelector('[data-selector-adjuntos-dictamen]'),
    textoBoton: 'Elegir archivos',
  });

  raiz.querySelectorAll('[data-accion]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const aceptar = btn.getAttribute('data-accion') === 'aceptar';
      const descripcion = raiz.querySelector('[data-descripcion]').value.trim();
      if (!descripcion) {
        mostrarMensaje('La descripción del problema es obligatoria antes de continuar.', false);
        raiz.querySelector('[data-descripcion]').focus();
        return;
      }

      // La desviación reportada es obligatoria: se elige del catálogo de defectos (se puede escribir para buscar).
      const escrito = raiz.querySelector('[data-desviacion]').value.trim();
      if (!escrito) {
        mostrarMensaje('La desviación reportada es obligatoria. Escribe para buscar el defecto y elígelo de la lista.', false);
        raiz.querySelector('[data-desviacion]').focus();
        return;
      }
      const desviacion = defectoDelCatalogo(escrito, listaDefectos);
      if (!desviacion) {
        mostrarMensaje('La desviación reportada tiene que ser un defecto de la lista. Escribe para buscarlo y elígelo.', false);
        raiz.querySelector('[data-desviacion]').focus();
        return;
      }

      const mensajeConfirmacion = aceptar
        ? `¿Confirmas registrar este dictamen de ${q.folio} como ACEPTADO? La queja avanzará a espera de recolección.`
        : `¿Confirmas registrar este dictamen de ${q.folio} como RECHAZADO? La queja quedará cerrada como rechazada.`;
      if (!(await confirmarAccion(mensajeConfirmacion))) return;

      raiz.querySelectorAll('[data-accion]').forEach((b) => (b.disabled = true));

      const equipo = Array.from(raiz.querySelectorAll('[data-fila-equipo]')).map((f) => ({
        nombre: f.querySelector('[data-equipo-nombre]').value.trim(),
        puesto: f.querySelector('[data-equipo-puesto]').value.trim(),
      })).filter((e) => e.nombre);

      const medidas = Array.from(raiz.querySelectorAll('[data-fila-medida]')).map((f) => {
        const sinFecha = f.querySelector('[data-medida-sinfecha]').checked;
        return {
          medida: f.querySelector('[data-medida-texto]').value.trim(),
          responsable: f.querySelector('[data-medida-responsable]').value.trim(),
          fecha: sinFecha ? null : (f.querySelector('[data-medida-fecha]').value || null),
          sin_fecha: sinFecha,
          comentario_fecha: sinFecha ? f.querySelector('[data-medida-comentario-fecha]').value.trim() : null,
        };
      }).filter((m) => m.medida);

      const p_dictamen = {
        tipo_accion: raiz.querySelector('[data-tipo-accion]:checked').value,
        cantidad: raiz.querySelector('[data-cantidad]').value.trim(),
        desviacion_reportada: desviacion,
        descripcion_problema: descripcion,
        identificacion_causa_raiz: raiz.querySelector('[data-causa-raiz]').value.trim(),
        comentarios_medidas: raiz.querySelector('[data-comentarios-medidas]').value.trim(),
        conclusion: raiz.querySelector('[data-conclusion]').value.trim(),
        recibido_por: raiz.querySelector('[data-recibido-por]').value.trim(),
        equipo,
        medidas,
      };

      const archivos = selectorAdjuntos.obtenerArchivos();
      const comentarios = selectorAdjuntos.obtenerComentarios();
      const { error } = await supabase.rpc('queja_dictamen', { p_id: q.id, p_dictamen, p_aceptar: aceptar });
      if (error) {
        mostrarMensaje('No se pudo completar la acción: ' + error.message, false);
        raiz.querySelectorAll('[data-accion]').forEach((b) => (b.disabled = false));
        return;
      }
      let fallos = [];
      if (archivos.length > 0) fallos = await subirAdjuntos(q.id, archivos, comentarios);
      if (fallos.length > 0) {
        mostrarMensaje(`Dictamen guardado, pero no se pudieron subir estos archivos: ${fallos.join(', ')}. Puedes volver a Calidad.`, false);
        return;
      }
      mostrarMensaje(aceptar ? 'Dictamen registrado como aceptado. Regresando a Calidad…' : 'Dictamen registrado como rechazado. Regresando a Calidad…', true);
      setTimeout(() => { location.href = 'calidad.html'; }, 1200);
    });
  });
}
