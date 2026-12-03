import { supabase } from './supabase-client.js';
import { exigirSesion, pintarEncabezado, escaparHtml, nombreVisible } from './auth-guard.js';
import { botonDetalle, establecerRolActual, ESTADOS_TERMINALES } from './detalle.js';
import { botonDescargarPdf, activarBotonesPdf } from './pdf-dictamen.js';

// Estas declaraciones van ANTES del primer await del módulo (si no, quedan en zona muerta temporal).
// Quejas abiertas cargadas (sin límite) y filtros activos. Los filtros se aplican en pantalla,
// sobre lo ya cargado, y se conservan cuando una actualización en vivo vuelve a traer la lista.
let quejasAbiertas = [];
const filtroCliente = document.getElementById('filtro-cliente');
const filtroEstatus = document.getElementById('filtro-estatus');
const filtroPersona = document.getElementById('filtro-persona');
let perfilActual = null;
let verTodas = false; // true: Admin / solo lectura / rol con "Ve todas las quejas" (se ve la persona y el filtro de persona)
filtroCliente.addEventListener('change', pintarMisQuejas);
filtroEstatus.addEventListener('change', pintarMisQuejas);
filtroPersona.addEventListener('change', pintarMisQuejas);

const sesion = await exigirSesion(null, 'comercial');
if (sesion) {
  establecerRolActual(sesion.perfil.rol);
  perfilActual = sesion.perfil;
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

// (function declaration: se usa desde cargarMisQuejas, que corre antes de que el módulo llegue a esta línea)
function etiquetaEstatus(q) { return q.catalogo_estados?.etiqueta || q.estado; }

async function cargarMisQuejas() {
  const { data: { session } } = await supabase.auth.getSession();
  // "Quejas abiertas": solo las que siguen en proceso, de la más nueva a la más antigua y sin
  // límite. Las cerradas viven únicamente en quejas-cerradas.html. El filtro de estados va en la
  // consulta, no después.
  const listaTerminales = `(${ESTADOS_TERMINALES.join(',')})`;
  // Quien solo consulta esta pantalla (p. ej. Admin, modo solo lectura) ve las quejas abiertas de todos;
  // quien actúa como Comercial ve las que él registró.
  const soloConsulta = document.body.classList.contains('zx-solo-lectura');
  verTodas = soloConsulta || !!perfilActual?.veTodasQuejas;
  let consulta = supabase
    .from('quejas')
    .select('id, folio, cliente, tipo_queja, estado, creada_en, catalogo_estados(etiqueta), profiles!quejas_creada_por_fkey(nombre_completo)')
    .not('estado', 'in', listaTerminales);
  if (!verTodas) consulta = consulta.eq('creada_por', session.user.id);
  const { data, error } = await consulta.order('creada_en', { ascending: false });

  if (error) {
    document.getElementById('zx-lista-quejas').innerHTML = `<p class="zx-vacio">No se pudo cargar la lista (${escaparHtml(error.message)}).</p>`;
    return;
  }
  quejasAbiertas = data;

  // Opciones de los filtros: solo clientes y estatus que existen entre las quejas abiertas.
  // Se conserva la selección actual si todavía existe.
  llenarFiltro(filtroCliente, 'Todos los clientes', [...new Set(data.map((q) => q.cliente).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'es')));
  const estatus = new Map(data.map((q) => [q.estado, etiquetaEstatus(q)]));
  llenarFiltro(filtroEstatus, 'Todos los estatus', [...estatus.values()].sort((x, y) => x.localeCompare(y, 'es')));
  // Persona que levantó la queja: solo cuando se ven las quejas de todos.
  filtroPersona.hidden = !verTodas;
  llenarFiltro(filtroPersona, 'Todas las personas', [...new Set(data.map(personaDe))].sort((x, y) => x.localeCompare(y, 'es')));
  pintarMisQuejas();
}

function personaDe(q) { return q.profiles?.nombre_completo ? nombreVisible(q.profiles.nombre_completo) : 'Sin nombre registrado'; }

function llenarFiltro(select, textoTodos, valores) {
  const actual = select.value;
  select.innerHTML = `<option value="">${escaparHtml(textoTodos)}</option>` + valores.map((v) => `<option value="${escaparHtml(v)}">${escaparHtml(v)}</option>`).join('');
  select.value = valores.includes(actual) ? actual : '';
}

function pintarMisQuejas() {
  const lista = document.getElementById('zx-lista-quejas');
  const contador = document.getElementById('zx-contador-quejas');
  const cliente = filtroCliente.value;
  const estatus = filtroEstatus.value;
  const persona = verTodas ? filtroPersona.value : '';
  const data = quejasAbiertas.filter((q) => (!cliente || q.cliente === cliente) && (!estatus || etiquetaEstatus(q) === estatus) && (!persona || personaDe(q) === persona));

  contador.textContent = data.length;

  if (data.length === 0) {
    lista.innerHTML = `<p class="zx-vacio">${quejasAbiertas.length === 0 ? 'No hay quejas abiertas.' : 'No hay quejas abiertas con ese filtro.'}</p>`;
    return;
  }

  // Línea 1: Q-### - Cliente - Estatus. Línea 2: fecha de elaboración y "Ver detalles". A la derecha solo "Descargar PDF".
  lista.innerHTML = data.map((q) => `
    <div class="zx-fila">
      <div class="zx-fila-info">
        <span class="zx-fila-folio">${escaparHtml(q.folio)} - ${escaparHtml(q.cliente)} - ${escaparHtml(etiquetaEstatus(q))}</span>
        <div class="zx-fila-meta-acciones">
          <span class="zx-fila-meta">${verTodas ? escaparHtml(personaDe(q)) + ' · ' : ''}${new Date(q.creada_en).toLocaleDateString('es-MX')}</span>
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
