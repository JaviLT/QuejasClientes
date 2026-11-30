import { supabase } from './supabase-client.js';
import { exigirSesion, pintarEncabezado, escaparHtml } from './auth-guard.js';
import { botonDetalle, establecerRolActual, ESTADOS_TERMINALES } from './detalle.js';
import { botonDescargarPdf, activarBotonesPdf } from './pdf-dictamen.js';

const sesion = await exigirSesion(null, 'comercial');
if (sesion) {
  establecerRolActual(sesion.perfil.rol);
  // "Nueva queja" es una página propia (nueva-queja.html); el botón vive dentro de la cápsula del encabezado.
  pintarEncabezado(sesion.perfil, 'Comercial', {
    boton: { id: 'zx-btn-abrir-nueva', texto: 'Nueva queja', icono: '＋', href: 'nueva-queja.html' },
  });
  mostrarAvisoPendiente();
  await cargarMisQuejas();
  escucharCambiosEnVivo();
}

// Aviso que deja la página Nueva queja al registrar ("Queja registrada con folio Q-###").
function mostrarAvisoPendiente() {
  try {
    const crudo = sessionStorage.getItem('zx-aviso-comercial');
    if (!crudo) return;
    sessionStorage.removeItem('zx-aviso-comercial');
    const { texto, ok } = JSON.parse(crudo);
    const mensaje = document.getElementById('zx-mensaje');
    mensaje.textContent = texto;
    mensaje.className = 'zx-mensaje ' + (ok ? 'zx-mensaje-ok' : 'zx-mensaje-error');
  } catch (e) { /* sin almacenamiento: no hay aviso */ }
}

async function cargarMisQuejas() {
  const { data: { session } } = await supabase.auth.getSession();
  // "Mis quejas recientes" solo muestra quejas abiertas — las cerradas ya no aparecen aquí (ni
  // en ningún otro lado fuera de quejas-cerradas.html) desde esta ronda. El filtro va en la
  // consulta, no después, para que el límite de 20 siga trayendo las 20 más recientes que de
  // verdad importan aquí.
  const listaTerminales = `(${ESTADOS_TERMINALES.join(',')})`;
  // Quien solo consulta esta pantalla (p. ej. Admin, modo solo lectura) ve las quejas abiertas de todos;
  // quien actúa como Comercial ve las que él registró.
  const soloConsulta = document.body.classList.contains('zx-solo-lectura');
  let consulta = supabase
    .from('quejas')
    .select('id, folio, cliente, tipo_queja, estado, creada_en, catalogo_estados(etiqueta)')
    .not('estado', 'in', listaTerminales);
  if (!soloConsulta) consulta = consulta.eq('creada_por', session.user.id);
  const { data, error } = await consulta
    .order('creada_en', { ascending: false })
    .limit(20);

  const lista = document.getElementById('zx-lista-quejas');
  const contador = document.getElementById('zx-contador-quejas');

  if (error) {
    lista.innerHTML = `<p class="zx-vacio">No se pudo cargar la lista (${escaparHtml(error.message)}).</p>`;
    return;
  }

  contador.textContent = data.length;

  if (data.length === 0) {
    lista.innerHTML = '<p class="zx-vacio">Todavía no tienes quejas abiertas.</p>';
    return;
  }

  // Línea 1: Q-### - Cliente - Estatus. Línea 2: fecha de elaboración y "Ver detalles". A la derecha solo "Descargar PDF".
  lista.innerHTML = data.map((q) => `
    <div class="zx-fila">
      <div class="zx-fila-info">
        <span class="zx-fila-folio">${escaparHtml(q.folio)} - ${escaparHtml(q.cliente)} - ${escaparHtml(q.catalogo_estados?.etiqueta || q.estado)}</span>
        <div class="zx-fila-meta-acciones">
          <span class="zx-fila-meta">${new Date(q.creada_en).toLocaleDateString('es-MX')}</span>
          ${botonDetalle(q.id)}
        </div>
      </div>
      <div class="zx-fila-acciones">
        ${botonDescargarPdf(q)}
      </div>
    </div>
  `).join('');
  activarBotonesPdf(lista, (texto, ok) => {
    const mensaje = document.getElementById('zx-mensaje');
    mensaje.textContent = texto;
    mensaje.className = 'zx-mensaje ' + (ok ? 'zx-mensaje-ok' : 'zx-mensaje-error');
  });
}

function escucharCambiosEnVivo() {
  supabase
    .channel('comercial-quejas')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'quejas' }, () => cargarMisQuejas())
    .subscribe();
}
