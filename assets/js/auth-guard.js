// ZX · Procesos — control de sesión y de rol, compartido por comercial/calidad/cedis.
import { supabase } from './supabase-client.js';
import { APP_VERSION } from './version.js';
import { TODAS_LAS_PANTALLAS, PANTALLAS_SOLO_ADMIN, pantallaPorClave, pantallasDePerfil } from './pantallas.js';

/**
 * Exige que haya una sesión activa y (opcionalmente) un rol o una pantalla permitidos.
 * Si no se cumple, redirige al login o bloquea la pantalla.
 * @param {string[]|null} rolesPermitidos - ej. ['admin']. null = no se filtra por nombre de rol.
 * @param {string|null} pantalla - clave de pantalla (ver pantallas.js). Si se da, el rol de la
 *   persona debe tener esa pantalla asignada (en la pantalla Roles). Si la pantalla es de las que
 *   tienen un rol "nativo" (comercial/calidad/cedis) y la persona ni tiene ese rol ni "actúa como" él
 *   (roles.actua_como, ver pantalla Roles), la pantalla se abre en solo lectura (body.zx-solo-lectura: se esconden los botones que cambian el proceso).
 * @returns {Promise<{session, perfil}|null>} perfil incluye `rolNombre` y `pantallas` (claves).
 */
export async function exigirSesion(rolesPermitidos = null, pantalla = null) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    location.replace('login.html');
    return null;
  }

  const { data: perfil, error } = await supabase
    .from('profiles')
    .select('rol, nombre_completo, activo, roles(nombre, pantallas, actua_como)')
    .eq('id', session.user.id)
    .single();

  if (error || !perfil || perfil.activo === false) {
    await supabase.auth.signOut();
    location.replace('login.html?motivo=inactiva');
    return null;
  }

  if (!perfil.rol) {
    mostrarBloqueo('Tu cuenta todavía no tiene un rol asignado. Pide a un administrador que te lo asigne.');
    return null;
  }

  perfil.rolNombre = perfil.roles?.nombre || ETIQUETAS_ROL[perfil.rol] || perfil.rol;
  perfil.pantallas = pantallasDePerfil(perfil.rol, perfil.roles?.pantallas);
  // Roles de los que la persona puede ejecutar acciones: el suyo + los que le dio el admin en Roles ("actúa como").
  perfil.actuaComo = [perfil.rol, ...(perfil.roles?.actua_como || [])];

  // Quejas que puede ver en Comercial y Quejas cerradas:
  //  - veTodasQuejas: Admin, o un rol con la casilla "Ve todas las quejas" (p. ej. "Gerente Comercial", ver Roles).
  //    La columna roles.ve_todas_quejas llega con la migración de la ronda 21; si todavía no existe, se queda en false.
  //  - soloSusQuejas: quien actúa SOLO como Comercial (no como Calidad ni CEDIS) y no ve todas: solo ve las que él registró.
  //  Es un filtro de pantalla: en la base de datos todos los roles con sesión pueden leer las quejas (también lo necesitan Gráficas y los detalles).
  perfil.veTodasQuejas = perfil.rol === 'admin';
  if (!perfil.veTodasQuejas && !['calidad', 'cedis'].includes(perfil.rol)) {
    const { data: r } = await supabase.from('roles').select('ve_todas_quejas').eq('clave', perfil.rol).maybeSingle();
    perfil.veTodasQuejas = !!r?.ve_todas_quejas;
  }
  perfil.soloSusQuejas = !perfil.veTodasQuejas && perfil.actuaComo.includes('comercial') && !perfil.actuaComo.includes('calidad') && !perfil.actuaComo.includes('cedis');

  if (rolesPermitidos && !rolesPermitidos.includes(perfil.rol)) {
    mostrarBloqueo('Tu cuenta no tiene acceso a esta pantalla.');
    return null;
  }

  if (pantalla) {
    if (!perfil.pantallas.includes(pantalla)) {
      mostrarBloqueo('Tu rol no tiene acceso a esta pantalla.');
      return null;
    }
    const rolNativo = pantallaPorClave(pantalla)?.rolNativo;
    if (rolNativo && !perfil.actuaComo.includes(rolNativo)) {
      document.body.classList.add('zx-solo-lectura');
    }
  }

  return { session, perfil };
}

export async function cerrarSesion() {
  // Las cuentas locales de prueba regresan a su propia página de acceso; el resto, a la pantalla de Microsoft.
  const { data: { session } } = await supabase.auth.getSession();
  const esLocal = (session?.user?.email || '').endsWith('@zx-procesos.local');
  await supabase.auth.signOut();
  location.replace(esLocal ? 'login-pruebas.html' : 'login.html?salida=1'); // evita que la entrada directa a Microsoft la reabra sola
}

function mostrarBloqueo(mensaje) {
  document.body.innerHTML = `
    <div class="zx-bloqueo">
      <p>${mensaje}</p>
      <button id="zx-btn-salir-bloqueo" class="zx-btn zx-btn-primario">Cerrar sesión</button>
    </div>`;
  document.getElementById('zx-btn-salir-bloqueo').addEventListener('click', cerrarSesion);
}

/** Etiqueta legible de cada rol (para el botón de usuario del encabezado y otras pantallas). */
export const ETIQUETAS_ROL = { comercial: 'Comercial', calidad: 'Calidad', cedis: 'CEDIS', admin: 'Administrador' };

/**
 * Pinta el encabezado compartido (diseño "píldora"): a la izquierda el logo y el nombre de la
 * plataforma, al centro una cápsula con las pantallas de la persona (y, al final de la cápsula, el
 * botón de acción propio de la pantalla), y a la derecha el interruptor sol/luna (modo noche) y el
 * botón de usuario, que abre un menú con "Cerrar sesión". Las pantallas de administración
 * (Administrador, Usuarios, Roles) se agrupan en un solo menú "Administración".
 * @param {object} perfil
 * @param {string} tituloPantalla - solo se muestra cuando la pantalla no es una de la cápsula (ej. "Detalle de queja").
 * @param {{boton?: {id: string, texto: string, titulo?: string, icono?: string, href?: string}, activa?: string}} [opciones] -
 *   boton: acción propia de la pantalla, dentro de la cápsula. Con `href` se pinta como enlace a otra
 *   página (ej. "Nueva queja"); sin `href` se pinta un <button> al que quien llama debe engancharle su
 *   propio listener después de esta función (ej. "Folio sin queja").
 *   activa: href de la pantalla que se marca como activa cuando la página actual no está en la cápsula
 *   (ej. nueva-queja.html marca "Comercial").
 */
export function pintarEncabezado(perfil, tituloPantalla, opciones = {}) {
  const el = document.getElementById('zx-encabezado');
  if (!el) return;
  const paginaActual = opciones.activa || location.pathname.split('/').pop();
  const clavesAdmin = new Set(PANTALLAS_SOLO_ADMIN.map((p) => p.clave));
  const pantallasNav = (perfil.pantallas || []).map(pantallaPorClave).filter(Boolean);
  const normales = pantallasNav.filter((p) => !clavesAdmin.has(p.clave));
  const deAdmin = pantallasNav.filter((p) => clavesAdmin.has(p.clave));
  const hayActiva = pantallasNav.some((p) => p.href === paginaActual);
  const enlace = (p, extra = '') => `<a class="${['zx-pildora-item', p.href === paginaActual ? 'zx-nav-activo' : '', extra].filter(Boolean).join(' ')}" href="${p.href}">${p.etiqueta}</a>`;

  const menuAdmin = deAdmin.length ? `
      <div class="zx-menu-contenedor">
        <button type="button" class="zx-pildora-item${deAdmin.some((p) => p.href === paginaActual) ? ' zx-nav-activo' : ''}" id="zx-btn-menu-admin" aria-haspopup="true" aria-expanded="false">Administración <span aria-hidden="true">▾</span></button>
        <div id="zx-menu-admin" class="zx-menu-desplegable zx-menu-izquierda zx-oculto">
          ${deAdmin.map((p) => `<a class="zx-menu-item${p.href === paginaActual ? ' zx-menu-item-activo' : ''}" href="${p.href}">${p.etiqueta}</a>`).join('')}
        </div>
      </div>` : '';

  const b = opciones.boton;
  const contenidoAccion = b ? `${b.icono ? `<span class="zx-pildora-icono" aria-hidden="true">${escaparHtml(b.icono)}</span>` : ''}<span>${escaparHtml(b.texto)}</span>` : '';
  const titulo = b && b.titulo ? ` title="${escaparHtml(b.titulo)}"` : '';
  const accion = !b ? '' : (b.href
    ? `<a id="${b.id}" class="zx-pildora-accion" href="${b.href}"${titulo}>${contenidoAccion}</a>`
    : `<button type="button" id="${b.id}" class="zx-pildora-accion"${titulo}>${contenidoAccion}</button>`);

  const nombre = nombreVisible(perfil.nombre_completo);
  const iniciales = nombre === 'Sin nombre registrado' ? '?' : nombre.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();

  el.innerHTML = `
    <div class="zx-header-inner">
      <div class="zx-header-marca">
        <img class="zx-header-logo" src="assets/img/logo-zx.png" alt="ZX" />
        <div class="zx-header-textos">
          <span class="zx-header-titulo">Quejas de Clientes</span>
          ${hayActiva ? '' : `<span class="zx-header-subtitulo">${escaparHtml(tituloPantalla)}</span>`}
        </div>
      </div>
      <nav class="zx-pildora" aria-label="Pantallas">
        ${normales.map((p) => enlace(p)).join('')}
        ${menuAdmin}
        ${accion}
      </nav>
      <div class="zx-header-derecha">
        <button type="button" id="zx-btn-tema" class="zx-interruptor-tema" role="switch" aria-checked="false" aria-label="Modo noche" title="Modo noche">
          <span class="zx-interruptor-icono zx-icono-sol" aria-hidden="true">☀️</span>
          <span class="zx-interruptor-icono zx-icono-luna" aria-hidden="true">🌙</span>
          <span class="zx-interruptor-bola" aria-hidden="true"></span>
        </button>
        <div class="zx-menu-contenedor">
          <button type="button" id="zx-btn-usuario-menu" class="zx-btn-usuario" aria-haspopup="true" aria-expanded="false">
            <span class="zx-avatar" aria-hidden="true">${escaparHtml(iniciales)}</span>
            <span class="zx-usuario-nombre">${escaparHtml(nombre)}</span>
            <span class="zx-usuario-flecha" aria-hidden="true">▾</span>
          </button>
          <div id="zx-menu-usuario" class="zx-menu-desplegable zx-oculto">
            <div class="zx-menu-rol">${escaparHtml(perfil.rolNombre || '')}</div>
            <button type="button" id="zx-btn-salir" class="zx-menu-item zx-menu-item-peligro">Cerrar sesión</button>
          </div>
        </div>
      </div>
    </div>`;
  document.getElementById('zx-btn-salir').addEventListener('click', cerrarSesion);
  if (document.body.classList.contains('zx-solo-lectura') && !document.getElementById('zx-aviso-lectura')) {
    el.insertAdjacentHTML('afterend', '<div id="zx-aviso-lectura" class="zx-aviso-lectura">Estás viendo esta pantalla en modo solo lectura: tu rol puede consultar la información, pero no ejecutar acciones.</div>');
  }

  const btnTema = document.getElementById('zx-btn-tema');
  pintarIconoTema(btnTema);
  btnTema.addEventListener('click', () => {
    alternarTema();
    pintarIconoTema(btnTema);
  });

  // Menús desplegables (usuario y Administración): se cierran con clic fuera o con Escape.
  const menus = [['zx-btn-usuario-menu', 'zx-menu-usuario'], ['zx-btn-menu-admin', 'zx-menu-admin']]
    .map(([idBoton, idMenu]) => ({ boton: document.getElementById(idBoton), menu: document.getElementById(idMenu) }))
    .filter((m) => m.boton && m.menu);
  function cerrarMenus(excepto = null) {
    menus.forEach((m) => {
      if (m === excepto) return;
      m.menu.classList.add('zx-oculto');
      m.boton.setAttribute('aria-expanded', 'false');
    });
  }
  menus.forEach((m) => {
    m.boton.addEventListener('click', (evento) => {
      evento.stopPropagation();
      cerrarMenus(m);
      const abrir = m.menu.classList.contains('zx-oculto');
      m.menu.classList.toggle('zx-oculto', !abrir);
      m.boton.setAttribute('aria-expanded', abrir ? 'true' : 'false');
    });
  });
  document.addEventListener('click', (evento) => {
    if (!menus.some((m) => m.menu.contains(evento.target))) cerrarMenus();
  });
  document.addEventListener('keydown', (evento) => {
    if (evento.key === 'Escape') cerrarMenus();
  });

  pintarPie();
}

/** Escribe la versión de la app en el pie de página (assets/js/version.js), en cualquier pantalla que tenga <footer class="zx-pie">. */
export function pintarPie() {
  const el = document.querySelector('footer.zx-pie');
  if (el) el.textContent = `Quejas de Clientes — Zubex · v${APP_VERSION}`;
}

/**
 * Ventana de confirmación antes de una acción que cambia el proceso de una queja (para evitar
 * clics accidentales). Devuelve una promesa: true si la persona confirma, false si cancela, cierra
 * la ventana, da Escape o hace clic fuera. Úsala siempre con await:
 *   if (!(await confirmarAccion('¿Confirmas …?'))) return;
 * @param {string} mensaje
 * @param {{titulo?: string, textoConfirmar?: string, peligro?: boolean}} [opciones]
 */
export function confirmarAccion(mensaje, opciones = {}) {
  return new Promise((resolver) => {
    const previo = document.getElementById('zx-modal-confirmar-fondo');
    if (previo) previo.remove();
    const fondo = document.createElement('div');
    fondo.id = 'zx-modal-confirmar-fondo';
    fondo.className = 'zx-modal-fondo zx-modal-confirmar-fondo';
    fondo.innerHTML = `
      <div class="zx-modal zx-modal-confirmar" role="dialog" aria-modal="true" aria-labelledby="zx-confirmar-titulo">
        <div class="zx-modal-cabecera"><h2 id="zx-confirmar-titulo">${escaparHtml(opciones.titulo || 'Confirmar acción')}</h2></div>
        <p class="zx-confirmar-texto">${escaparHtml(mensaje)}</p>
        <div class="zx-fila-acciones zx-confirmar-botones">
          <button type="button" class="zx-btn zx-btn-detalle" data-cancelar>Cancelar</button>
          <button type="button" class="zx-btn ${opciones.peligro ? 'zx-btn-peligro' : 'zx-btn-primario'}" data-confirmar>${escaparHtml(opciones.textoConfirmar || 'Confirmar')}</button>
        </div>
      </div>`;
    document.body.appendChild(fondo);
    function cerrar(resultado) {
      document.removeEventListener('keydown', alTeclear, true);
      fondo.remove();
      resolver(resultado);
    }
    function alTeclear(evento) {
      if (evento.key === 'Escape') { evento.stopPropagation(); cerrar(false); }
    }
    document.addEventListener('keydown', alTeclear, true);
    fondo.addEventListener('click', (evento) => { if (evento.target === fondo) cerrar(false); });
    fondo.querySelector('[data-cancelar]').addEventListener('click', () => cerrar(false));
    // Se cierra y se resuelve en el mismo clic: un doble clic no puede confirmar dos veces.
    fondo.querySelector('[data-confirmar]').addEventListener('click', () => cerrar(true));
    // El foco empieza en "Cancelar": un Enter dado por costumbre no confirma la acción.
    fondo.querySelector('[data-cancelar]').focus();
  });
}

const CLAVE_TEMA = 'zx-tema';

function temaActual() {
  return document.documentElement.getAttribute('data-tema') === 'oscuro' ? 'oscuro' : 'claro';
}

function pintarIconoTema(boton) {
  const oscuro = temaActual() === 'oscuro';
  boton.setAttribute('aria-checked', oscuro ? 'true' : 'false');
  boton.title = oscuro ? 'Cambiar a modo día' : 'Cambiar a modo noche';
  boton.setAttribute('aria-label', boton.title);
}

/** Alterna entre modo claro/oscuro y lo guarda para futuras visitas. */
export function alternarTema() {
  const nuevo = temaActual() === 'oscuro' ? 'claro' : 'oscuro';
  if (nuevo === 'oscuro') {
    document.documentElement.setAttribute('data-tema', 'oscuro');
  } else {
    document.documentElement.removeAttribute('data-tema');
  }
  try { localStorage.setItem(CLAVE_TEMA, nuevo); } catch (e) { /* almacenamiento no disponible */ }
}

/** ¿El texto parece un correo? (algunas cuentas nuevas traían el correo como nombre). */
export function pareceCorreo(texto) {
  return /^\S+@\S+\.\S+$/.test(String(texto || '').trim());
}

/** Nombre para mostrar en pantallas y documentos: el nombre de la persona; nunca su correo. */
export function nombreVisible(nombre) {
  const t = String(nombre ?? '').trim();
  return t && !pareceCorreo(t) ? t : 'Sin nombre registrado';
}

export function escaparHtml(texto) {
  if (texto === null || texto === undefined) return '';
  return String(texto)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
