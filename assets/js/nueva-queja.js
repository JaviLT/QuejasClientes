// Página "Nueva queja" (Comercial). Antes era un pop up dentro de comercial.html; ahora es una página
// propia para que una captura larga no se pierda por un clic fuera de la ventana.
import { supabase } from './supabase-client.js';
import { exigirSesion, pintarEncabezado, confirmarAccion } from './auth-guard.js';
import { establecerRolActual } from './detalle.js';
import { subirAdjuntos } from './adjuntos.js';
import { crearSelectorArchivos } from './selector-archivos.js';

const sesion = await exigirSesion(null, 'comercial');
if (sesion) {
  establecerRolActual(sesion.perfil.rol);
  pintarEncabezado(sesion.perfil, 'Nueva queja', { activa: 'comercial.html' });
  if (document.body.classList.contains('zx-solo-lectura')) {
    // Quien solo consulta Comercial (p. ej. Administrador) no puede registrar quejas.
    document.getElementById('zx-form-queja').remove();
    const m = document.getElementById('zx-mensaje');
    m.textContent = 'Tu rol solo puede consultar Comercial; no puede registrar quejas.';
    m.className = 'zx-mensaje zx-mensaje-info';
  } else {
    await iniciar();
  }
}

async function iniciar() {
  await cargarCatalogoTiposQueja();

  const form = document.getElementById('zx-form-queja');
  const modalMensaje = document.getElementById('zx-modal-mensaje');
  const selectorAdjuntos = crearSelectorArchivos({
    contenedor: document.getElementById('zx-selector-adjuntos'),
    textoBoton: 'Elegir archivos',
  });

  // Aviso del navegador si se intenta salir con datos escritos y sin registrar.
  let sucio = false;
  let registrada = false;
  form.addEventListener('input', () => { sucio = true; });
  window.addEventListener('beforeunload', (evento) => {
    if (sucio && !registrada) { evento.preventDefault(); evento.returnValue = ''; }
  });

  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    modalMensaje.classList.add('zx-oculto');

    if (!(await confirmarAccion('¿Confirmas registrar esta queja? Se le asignará un folio y pasará a espera de muestra.', { titulo: 'Registrar queja', textoConfirmar: 'Registrar' }))) return;

    const archivos = selectorAdjuntos.obtenerArchivos();
    const btn = document.getElementById('zx-btn-guardar');
    btn.disabled = true;
    btn.textContent = 'Guardando…';

    const prioridadTexto = document.getElementById('prioridad').value;
    const nuevaQueja = {
      cliente: valorOTexto('cliente'),
      tipo_queja: valorOTexto('tipo_queja'),
      producto: valorOTexto('producto'),
      codigo: valorOTexto('codigo'),
      pedido: valorOTexto('pedido'),
      factura: valorOTexto('factura'),
      lote: valorOTexto('lote'),
      ids: valorOTexto('ids'),
      folio_cliente: valorOTexto('folio_cliente'), // folio propio del cliente; no toca el folio automático (Q-###)
      prioridad: prioridadTexto === '' ? null : Number(prioridadTexto),
      d2_quien: valorOTexto('d2_quien'),
      d2_que: valorOTexto('d2_que'),
      d2_porque: valorOTexto('d2_porque'),
      d2_cuando: valorOTexto('d2_cuando'),
      d2_donde: valorOTexto('d2_donde'),
      d2_cuanto: valorOTexto('d2_cuanto'),
    };
    // Nota: estado, creada_por, tempo_activo_desde y tempo_label_activo los fija
    // el servidor (trigger trg_inicializar_queja) — el cliente nunca los manda.

    const { data, error } = await supabase.from('quejas').insert(nuevaQueja).select('id, folio').single();
    if (error) {
      btn.disabled = false;
      btn.textContent = 'Registrar queja';
      console.error(error);
      modalMensaje.textContent = 'No se pudo registrar la queja: ' + error.message;
      modalMensaje.className = 'zx-mensaje zx-mensaje-error';
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    registrada = true;
    let avisoAdjuntos = '';
    if (archivos.length > 0) {
      btn.textContent = `Subiendo ${archivos.length} archivo(s)…`;
      const fallos = await subirAdjuntos(data.id, archivos, selectorAdjuntos.obtenerComentarios());
      if (fallos.length > 0) avisoAdjuntos = ` No se pudieron subir estos archivos: ${fallos.join(', ')}.`;
    }

    // Se regresa a Comercial, que muestra este aviso al cargar.
    try {
      sessionStorage.setItem('zx-aviso-comercial', JSON.stringify({
        texto: `Queja registrada con folio ${data.folio}.${avisoAdjuntos}`,
        ok: !avisoAdjuntos,
      }));
    } catch (e) { /* sin almacenamiento: no se muestra el aviso */ }
    location.href = 'comercial.html';
  });
}

async function cargarCatalogoTiposQueja() {
  const { data, error } = await supabase
    .from('catalogo_tipos_queja')
    .select('clave, etiqueta')
    .order('orden', { ascending: true });
  const select = document.getElementById('tipo_queja');
  if (error) { console.error(error); return; }
  for (const fila of data) {
    const opcion = document.createElement('option');
    opcion.value = fila.clave;
    opcion.textContent = fila.etiqueta;
    select.appendChild(opcion);
  }
}

function valorOTexto(id) {
  const v = document.getElementById(id).value.trim();
  return v === '' ? null : v;
}
