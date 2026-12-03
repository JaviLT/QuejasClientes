// Pantalla Gráficas (visible para todos los roles). Por ahora usa DATOS DE EJEMPLO generados aquí mismo:
// no se leen ni se guardan quejas reales. Para pasar a datos reales basta cambiar USAR_DATOS_REALES a true
// y completar obtenerDatosReales(): debe devolver una lista de quejas con la MISMA forma que cada elemento de
// generarQuejasEjemplo() (ver ese objeto). Todo lo demás (filtros, gráficas, indicadores) se calcula desde esa lista.
//
// Filtros: año y mes (por defecto el actual), tipo de queja, cliente, persona que levantó la queja, defecto y etapa.
// Al dar clic en una barra de "Quejas por mes", "por etapa", "por tipo", "clientes" o "defectos" se activa ese filtro
// (otro clic en la misma barra lo quita). Cada gráfica ignora SU PROPIO filtro para seguir mostrando todas sus barras.
import { exigirSesion, pintarEncabezado } from './auth-guard.js';
import { DEFECTOS } from './defectos.js';

const USAR_DATOS_REALES = false;

// Estas declaraciones van ANTES del primer await del módulo (si no, quedan en zona muerta temporal).
const graficas = []; // gráficas dibujadas (se destruyen antes de redibujar)
const hoy = new Date();
const NOMBRES_MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const NOMBRES_MES_LARGO = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
// Etapas en que puede estar una queja abierta (mismos nombres que usa la plataforma).
const ETAPAS_ABIERTAS = ['Esperando muestra', 'Dictamen en proceso', 'Espera de recolección', 'Folio generado', 'Enviado a planta', 'Revisión en proceso', 'NC creada'];
// Etapas medidas en Tiempos (mismos nombres visibles que la pantalla Tiempos).
const ETAPAS_TIEMPO = ['Muestra recibida', 'Dictamen realizado', 'Material recibido en CEDIS', 'Material en planta', 'Revisión', 'Nota de crédito recibida'];
// Defectos: el catálogo real de Calidad (assets/js/defectos.js). Con datos de ejemplo se reparten con pesos al azar.
const DEFECTOS_EJEMPLO = DEFECTOS;

const POR_DEFECTO = { anio: hoy.getFullYear(), mes: hoy.getMonth(), tipo: null, cliente: null, persona: null, defecto: null, etapa: null };
const filtros = { ...POR_DEFECTO };
let quejas = [];

async function obtenerDatosReales() {
  // Pendiente: leer las quejas reales (tabla quejas + dictamen + tempos) y devolver objetos con la forma de
  // generarQuejasEjemplo(): { anio, mes, tipo, cliente, persona, defecto, etapa, procede, diasEtapas }.
  throw new Error('Los datos reales de Gráficas todavía no están conectados.');
}

// ---------- Datos de ejemplo (siempre los mismos: generador con semilla fija) ----------
function generador(semilla) {
  let a = semilla;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Una queja de ejemplo = {
 *   anio, mes (0-11), tipo, cliente, persona (quien la levantó), defecto,
 *   etapa: una de ETAPAS_ABIERTAS si sigue abierta, o 'Cerrada',
 *   procede: true/false si ya hay dictamen (false = rechazado), null si todavía no hay dictamen,
 *   diasEtapas: días que duró cada etapa ya terminada, en el orden de ETAPAS_TIEMPO (las que faltan no aparecen).
 * }
 */
function generarQuejasEjemplo() {
  const azar = generador(2026);
  const entre = (min, max) => Math.round(min + azar() * (max - min));
  const elegir = (valores, pesos) => {
    let r = azar() * pesos.reduce((a, b) => a + b, 0);
    for (let i = 0; i < valores.length; i++) { r -= pesos[i]; if (r < 0) return valores[i]; }
    return valores[valores.length - 1];
  };
  const tipos = ['Producto', 'Servicio', 'Logística', 'Producción'];
  const clientes = ['Alimentos del Norte', 'Distribuidora Aurora', 'Panificadora Sol', 'Lácteos Monterrey', 'Empacadora Delta', 'Frutas Selectas', 'Congelados Polar', 'Comercial Pacífico', 'Granos y Semillas', 'Botanas del Valle'];
  const personas = ['Laura Méndez', 'Roberto Salinas', 'Ana Treviño', 'Diego Herrera', 'Marcela Fuentes'];
  const diasBase = [2.4, 4.1, 3.2, 2.6, 3.8, 1.9];
  // Cuántas etapas ya terminaron según dónde está la queja.
  const terminadas = { 'Esperando muestra': 0, 'Dictamen en proceso': 1, 'Espera de recolección': 2, 'Folio generado': 2, 'Enviado a planta': 3, 'Revisión en proceso': 4, 'NC creada': 5 };

  const lista = [];
  for (let anio = hoy.getFullYear() - 1; anio <= hoy.getFullYear(); anio++) {
    for (let mes = 0; mes < 12; mes++) {
      if (anio === hoy.getFullYear() && mes > hoy.getMonth()) break;
      const mesesAtras = (hoy.getFullYear() - anio) * 12 + (hoy.getMonth() - mes);
      const cuantas = entre(15, 24) + Math.round((24 - mesesAtras) * 0.3);
      for (let i = 0; i < cuantas; i++) {
        const q = {
          anio, mes,
          tipo: elegir(tipos, [46, 22, 20, 12]),
          cliente: elegir(clientes, [20, 17, 14, 12, 10, 8, 7, 6, 4, 3]),
          persona: elegir(personas, [30, 24, 20, 16, 10]),
          defecto: elegir(DEFECTOS_EJEMPLO, DEFECTOS_EJEMPLO.map((_, i) => 1 + ((i * 7) % 11) ** 2)),
          etapa: 'Cerrada', procede: null, diasEtapas: [],
        };
        // Las quejas recientes tienen más probabilidad de seguir abiertas.
        const abierta = azar() < (mesesAtras === 0 ? 0.8 : mesesAtras === 1 ? 0.3 : mesesAtras === 2 ? 0.1 : 0.02);
        const dias = (k) => diasBase.slice(0, k).map((d) => Math.round(d * (0.6 + azar() * 0.9) * 10) / 10);
        if (abierta) {
          q.etapa = elegir(ETAPAS_ABIERTAS, [5, 6, 5, 3, 4, 5, 3]);
          q.diasEtapas = dias(terminadas[q.etapa]);
          q.procede = terminadas[q.etapa] >= 2 ? true : null;
        } else {
          q.procede = azar() < 0.78;
          q.diasEtapas = dias(q.procede ? 6 : 2); // si el dictamen se rechaza, la queja termina tras 2 etapas
        }
        lista.push(q);
      }
    }
  }
  return lista;
}

// ---------- Filtros ----------
const pasa = (q, omitir = []) =>
  (omitir.includes('anio') || q.anio === filtros.anio) &&
  (omitir.includes('mes') || filtros.mes === null || q.mes === filtros.mes) &&
  (omitir.includes('tipo') || !filtros.tipo || q.tipo === filtros.tipo) &&
  (omitir.includes('cliente') || !filtros.cliente || q.cliente === filtros.cliente) &&
  (omitir.includes('persona') || !filtros.persona || q.persona === filtros.persona) &&
  (omitir.includes('defecto') || !filtros.defecto || q.defecto === filtros.defecto) &&
  (omitir.includes('etapa') || !filtros.etapa || q.etapa === filtros.etapa);

const selects = {
  anio: () => document.getElementById('f-anio'),
  mes: () => document.getElementById('f-mes'),
  tipo: () => document.getElementById('f-tipo'),
  cliente: () => document.getElementById('f-cliente'),
  persona: () => document.getElementById('f-persona'),
  defecto: () => document.getElementById('f-defecto'),
  etapa: () => document.getElementById('f-etapa'),
};

function prepararFiltros() {
  const unicos = (campo) => [...new Set(quejas.map((q) => q[campo]))].sort((a, b) => String(a).localeCompare(String(b), 'es'));
  const llenar = (clave, textoTodos, opciones) => {
    selects[clave]().innerHTML = `<option value="">${textoTodos}</option>` + opciones.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
  };
  llenar('anio', 'Todos los años', unicos('anio').sort((a, b) => b - a).map((a) => [a, a]));
  llenar('mes', 'Todos los meses', NOMBRES_MES_LARGO.map((m, i) => [i, m]));
  llenar('tipo', 'Todos los tipos', unicos('tipo').map((v) => [v, v]));
  llenar('cliente', 'Todos los clientes', unicos('cliente').map((v) => [v, v]));
  llenar('persona', 'Todas las personas', unicos('persona').map((v) => [v, v]));
  llenar('defecto', 'Todos los defectos', unicos('defecto').map((v) => [v, v]));
  llenar('etapa', 'Todas las etapas', [...ETAPAS_ABIERTAS, 'Cerrada'].map((v) => [v, v]));

  for (const clave of Object.keys(selects)) {
    selects[clave]().addEventListener('change', (e) => {
      const v = e.target.value;
      filtros[clave] = v === '' ? null : (clave === 'anio' || clave === 'mes' ? Number(v) : v);
      pintar();
    });
  }
  document.getElementById('f-restablecer').addEventListener('click', () => { Object.assign(filtros, POR_DEFECTO); pintar(); });
}

function mostrarFiltros() {
  for (const clave of Object.keys(selects)) selects[clave]().value = filtros[clave] === null ? '' : String(filtros[clave]);
}

// Clic en una barra: activa el filtro de esa dimensión con el valor de la barra; otro clic en la misma lo quita.
function alClicBarra(clave, valores) {
  return (evento, elementos) => {
    if (!elementos.length) return;
    const v = valores[elementos[0].index];
    filtros[clave] = filtros[clave] === v ? null : v;
    // Se redibuja en el siguiente ciclo: pintar() destruye las gráficas y no debe hacerlo dentro de su propio clic.
    setTimeout(pintar, 0);
  };
}

// ---------- Cálculos ----------
const contar = (lista, campo, valores) => valores.map((v) => lista.filter((q) => q[campo] === v).length);
const promedio = (nums) => (nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null);
const redondear = (n) => Math.round(n * 10) / 10;

function indicadores() {
  // Periodo anterior: si hay mes elegido, el mes previo; si solo hay año, el año previo.
  let previo = null;
  if (filtros.anio !== null && filtros.mes !== null) {
    previo = filtros.mes === 0 ? { anio: filtros.anio - 1, mes: 11 } : { anio: filtros.anio, mes: filtros.mes - 1 };
  } else if (filtros.anio !== null) {
    previo = { anio: filtros.anio - 1, mes: null };
  }
  const actual = quejas.filter((q) => pasa(q));
  const anterior = previo ? quejas.filter((q) => pasa(q, ['anio', 'mes']) && q.anio === previo.anio && (previo.mes === null || q.mes === previo.mes)) : [];
  const calc = (lista) => {
    const cerradas = lista.filter((q) => q.etapa === 'Cerrada');
    const dictaminadas = lista.filter((q) => q.procede !== null);
    return {
      total: lista.length,
      abiertas: lista.filter((q) => q.etapa !== 'Cerrada').length,
      cierre: promedio(cerradas.map((q) => q.diasEtapas.reduce((a, b) => a + b, 0))),
      procede: dictaminadas.length ? Math.round((dictaminadas.filter((q) => q.procede).length / dictaminadas.length) * 100) : null,
    };
  };
  const a = calc(actual);
  const p = previo && anterior.length ? calc(anterior) : null;
  const etiquetaPrevio = previo ? (previo.mes !== null ? `${NOMBRES_MES[previo.mes]} ${previo.anio}` : String(previo.anio)) : '';
  const ant = (v) => (p && v !== null && v !== undefined ? redondear(v) : undefined);
  return [
    { titulo: 'Quejas del periodo', actual: a.total, anterior: p ? p.total : undefined, unidad: '', menosEsMejor: true, etiquetaPrevio },
    { titulo: 'Quejas abiertas', actual: a.abiertas, unidad: '' },
    { titulo: 'Tiempo promedio de cierre', actual: a.cierre === null ? '—' : redondear(a.cierre), anterior: a.cierre === null ? undefined : ant(p && p.cierre), unidad: a.cierre === null ? '' : ' días', menosEsMejor: true, etiquetaPrevio },
    { titulo: 'Dictámenes que proceden', actual: a.procede === null ? '—' : a.procede, anterior: a.procede === null ? undefined : ant(p && p.procede), unidad: a.procede === null ? '' : '%', etiquetaPrevio },
  ];
}

// ---------- Dibujo ----------
function variable(nombre) {
  return getComputedStyle(document.documentElement).getPropertyValue(nombre).trim();
}
function conAlfa(color, alfa) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alfa})`;
}

// Plugin: escribe el número de cada barra (sin pasar el mouse) y "Sin datos" si la gráfica está vacía.
const etiquetasValor = {
  id: 'etiquetasValor',
  afterDatasetsDraw(chart, _args, opciones) {
    const { ctx } = chart;
    const vacio = chart.data.datasets.every((d) => d.data.every((v) => !v));
    if (vacio) {
      ctx.save();
      ctx.fillStyle = opciones.color; ctx.font = '600 13px Poppins, "Segoe UI", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('Sin datos con estos filtros', chart.chartArea.left + chart.chartArea.width / 2, chart.chartArea.top + chart.chartArea.height / 2);
      ctx.restore();
      return;
    }
    const horizontal = chart.options.indexAxis === 'y';
    const apilada = !!chart.options.scales?.x?.stacked;
    chart.data.datasets.forEach((ds, i) => {
      chart.getDatasetMeta(i).data.forEach((barra, j) => {
        const v = ds.data[j];
        if (!v) return;
        const texto = Number(v).toLocaleString('es-MX', { maximumFractionDigits: 1 });
        ctx.save();
        ctx.font = '700 12px Poppins, "Segoe UI", sans-serif';
        if (apilada) {
          const alto = Math.abs(barra.base - barra.y);
          if (alto < 14) { ctx.restore(); return; } // segmento muy bajo: no cabe el número
          ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(texto, barra.x, barra.y + (barra.base - barra.y) / 2);
        } else if (horizontal) {
          ctx.fillStyle = opciones.color; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
          ctx.fillText(texto, barra.x + 6, barra.y);
        } else {
          ctx.fillStyle = opciones.color; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
          ctx.fillText(texto, barra.x, barra.y - 5);
        }
        ctx.restore();
      });
    });
  },
};

function pintar() {
  mostrarFiltros();
  graficas.splice(0).forEach((g) => g.destroy());
  const azul = variable('--zx-primario');
  const acento = variable('--zx-secundario');
  const texto = variable('--zx-texto-suave');
  const textoFuerte = variable('--zx-texto') || texto;
  const rejilla = variable('--zx-borde');
  const gris = '#94a3b8';

  pintarKpis(indicadores());

  Chart.defaults.font.family = "'Poppins', 'Segoe UI', Arial, sans-serif";
  Chart.defaults.color = texto;

  // Barras de una dimensión filtrable: la barra elegida se ve completa y las demás atenuadas.
  const colores = (valores, elegido, color) => valores.map((v) => (elegido === null || elegido === undefined || v === elegido ? color : conAlfa(color, 0.3)));
  const cursor = (evento, elementos) => { evento.native.target.style.cursor = elementos.length ? 'pointer' : 'default'; };
  const opcionesBase = (extra = {}) => ({
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false }, tooltip: { backgroundColor: '#0f172a' }, etiquetasValor: { color: textoFuerte } },
    ...extra,
  });
  const vertical = (titulo, clic, margen = '18%') => opcionesBase({
    onClick: clic, onHover: clic ? cursor : undefined,
    scales: {
      x: { grid: { display: false }, ticks: { color: texto } },
      y: { beginAtZero: true, grace: margen, grid: { color: rejilla }, ticks: { color: texto, precision: 0 }, title: { display: !!titulo, text: titulo, color: texto } },
    },
  });
  const horizontal = (titulo, clic) => opcionesBase({
    indexAxis: 'y', onClick: clic, onHover: clic ? cursor : undefined,
    scales: {
      x: { beginAtZero: true, grace: '14%', grid: { color: rejilla }, ticks: { color: texto, precision: 0 }, title: { display: !!titulo, text: titulo, color: texto } },
      y: { grid: { display: false }, ticks: { color: texto } },
    },
  });
  const nueva = (id, config) => graficas.push(new Chart(document.getElementById(id), { ...config, plugins: [etiquetasValor] }));

  // 1) Quejas por mes — meses del año elegido (ignora el filtro de mes para poder elegir uno con clic).
  const anioMostrado = filtros.anio ?? hoy.getFullYear();
  const mesesVisibles = NOMBRES_MES.map((_, i) => i).filter((i) => !(anioMostrado === hoy.getFullYear() && i > hoy.getMonth()));
  const baseMes = quejas.filter((q) => pasa(q, ['mes', 'anio']) && (filtros.anio === null || q.anio === filtros.anio));
  const porMes = mesesVisibles.map((m) => baseMes.filter((q) => q.mes === m).length);
  nueva('g-mes', {
    type: 'bar',
    data: { labels: mesesVisibles.map((m) => NOMBRES_MES[m]), datasets: [{ label: 'Quejas', data: porMes, backgroundColor: colores(mesesVisibles, filtros.mes, acento), borderRadius: 4 }] },
    options: vertical('Quejas', alClicBarra('mes', mesesVisibles)),
  });

  // 2) Quejas abiertas por etapa (ignora el filtro de etapa)
  const baseEtapa = quejas.filter((q) => pasa(q, ['etapa']) && q.etapa !== 'Cerrada');
  nueva('g-etapa', {
    type: 'bar',
    data: { labels: ETAPAS_ABIERTAS, datasets: [{ label: 'Quejas abiertas', data: contar(baseEtapa, 'etapa', ETAPAS_ABIERTAS), backgroundColor: colores(ETAPAS_ABIERTAS, filtros.etapa, azul), borderRadius: 4 }] },
    options: horizontal('Quejas', alClicBarra('etapa', ETAPAS_ABIERTAS)),
  });

  // 3) Quejas por tipo (ignora el filtro de tipo)
  const tipos = [...new Set(quejas.map((q) => q.tipo))].sort((a, b) => a.localeCompare(b, 'es'));
  const baseTipo = quejas.filter((q) => pasa(q, ['tipo']));
  nueva('g-tipo', {
    type: 'bar',
    data: { labels: tipos, datasets: [{ label: 'Quejas', data: contar(baseTipo, 'tipo', tipos), backgroundColor: colores(tipos, filtros.tipo, azul), borderRadius: 4 }] },
    options: vertical('Quejas', alClicBarra('tipo', tipos)),
  });

  // 4) Clientes con más quejas: top 8 (si hay un cliente elegido que no está en el top, se agrega para que se vea)
  const baseCliente = quejas.filter((q) => pasa(q, ['cliente']));
  const todosClientes = [...new Set(quejas.map((q) => q.cliente))];
  const cuentaCliente = todosClientes.map((c) => [c, baseCliente.filter((q) => q.cliente === c).length]).sort((a, b) => b[1] - a[1]);
  let top = cuentaCliente.slice(0, 8);
  if (filtros.cliente && !top.some(([c]) => c === filtros.cliente)) top = [...top.slice(0, 7), cuentaCliente.find(([c]) => c === filtros.cliente)];
  nueva('g-cliente', {
    type: 'bar',
    data: { labels: top.map(([c]) => c), datasets: [{ label: 'Quejas', data: top.map(([, n]) => n), backgroundColor: colores(top.map(([c]) => c), filtros.cliente, azul), borderRadius: 4 }] },
    options: horizontal('Quejas', alClicBarra('cliente', top.map(([c]) => c))),
  });

  // 5) Defectos más frecuentes: top 10 (el catálogo tiene decenas); si hay un defecto elegido que no está en el top, se agrega
  const baseDefecto = quejas.filter((q) => pasa(q, ['defecto']));
  const defectos = [...new Set(quejas.map((q) => q.defecto))];
  const cuentaDefecto = defectos.map((d) => [d, baseDefecto.filter((q) => q.defecto === d).length]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'));
  let topDefectos = cuentaDefecto.slice(0, 10);
  if (filtros.defecto && !topDefectos.some(([d]) => d === filtros.defecto)) topDefectos = [...topDefectos.slice(0, 9), cuentaDefecto.find(([d]) => d === filtros.defecto)];
  nueva('g-defecto', {
    type: 'bar',
    data: { labels: topDefectos.map(([d]) => d), datasets: [{ label: 'Quejas', data: topDefectos.map(([, n]) => n), backgroundColor: colores(topDefectos.map(([d]) => d), filtros.defecto, acento), borderRadius: 4 }] },
    options: horizontal('Quejas', alClicBarra('defecto', topDefectos.map(([d]) => d))),
  });

  // 6) Tiempo promedio por etapa (todos los filtros)
  const filtradas = quejas.filter((q) => pasa(q));
  const diasEtapa = ETAPAS_TIEMPO.map((_, k) => {
    const p = promedio(filtradas.filter((q) => q.diasEtapas.length > k).map((q) => q.diasEtapas[k]));
    return p === null ? 0 : redondear(p);
  });
  nueva('g-tiempo', { type: 'bar', data: { labels: ETAPAS_TIEMPO, datasets: [{ label: 'Días promedio', data: diasEtapa, backgroundColor: azul, borderRadius: 4 }] }, options: vertical('Días') });

  // 7) Resultado del dictamen por mes (barras apiladas; meses del año elegido, ignora el filtro de mes)
  const dictaminadas = baseMes.filter((q) => q.procede !== null);
  nueva('g-dictamen', {
    type: 'bar',
    data: { labels: mesesVisibles.map((m) => NOMBRES_MES[m]), datasets: [
      { label: 'Procede', data: mesesVisibles.map((m) => dictaminadas.filter((q) => q.mes === m && q.procede).length), backgroundColor: azul, stack: 'a' },
      { label: 'No procede', data: mesesVisibles.map((m) => dictaminadas.filter((q) => q.mes === m && !q.procede).length), backgroundColor: gris, stack: 'a' },
    ] },
    options: opcionesBase({
      plugins: { legend: { display: true, position: 'bottom', labels: { color: texto, boxWidth: 12 } }, tooltip: { backgroundColor: '#0f172a' }, etiquetasValor: { color: textoFuerte } },
      scales: { x: { stacked: true, grid: { display: false }, ticks: { color: texto } }, y: { stacked: true, beginAtZero: true, grid: { color: rejilla }, ticks: { color: texto, precision: 0 }, title: { display: true, text: 'Quejas', color: texto } } },
    }),
  });

  const nota = document.getElementById('zx-nota-metodologica');
  nota.innerHTML = `<strong>Nota metodológica.</strong> ${USAR_DATOS_REALES
    ? 'Las cifras salen de las quejas registradas en la plataforma. Se cuentan por fecha de registro; el tiempo de cierre promedia solo las quejas ya cerradas.'
    : 'Todas las cifras son ficticias y se generan en la pantalla; no se leen ni se guardan quejas reales. Con datos reales, cada rol verá las cifras de toda la empresa.'}
    Las quejas se cuentan por fecha de registro. "Quejas abiertas por etapa" muestra dónde están hoy las quejas que cumplen los filtros. El periodo anterior de los indicadores es el mes previo (si hay mes elegido) o el año previo.
    <br>Generado: ${new Date().toLocaleDateString('es-MX')}`;
}

// Tarjeta de indicador: valor anterior → actual → cambio. Verde = mejora, rojo = deterioro (según el sentido de cada métrica).
function pintarKpis(kpis) {
  document.getElementById('zx-kpis').innerHTML = kpis.map((k) => {
    let delta = '';
    if (k.anterior !== undefined && typeof k.actual === 'number') {
      const dif = Math.round((k.actual - k.anterior) * 10) / 10;
      const pct = k.unidad === '%' || k.anterior === 0 ? null : Math.round((dif / k.anterior) * 100);
      const signo = dif > 0 ? '▲' : (dif < 0 ? '▼' : '■');
      let clase = 'zx-kpi-neutral';
      if (k.menosEsMejor !== undefined && dif !== 0) clase = (dif < 0) === k.menosEsMejor ? 'zx-kpi-mejora' : 'zx-kpi-deterioro';
      const textoDif = k.unidad === '%' ? `${Math.abs(dif)} pts` : (pct === null ? `${Math.abs(dif)}` : `${Math.abs(pct)}%`);
      delta = `<div class="zx-kpi-ant">${k.etiquetaPrevio || 'Periodo anterior'}: ${k.anterior}${k.unidad}</div><div class="zx-kpi-delta ${clase}">${signo} ${textoDif}</div>`;
    } else if (k.titulo === 'Quejas abiertas') {
      delta = '<div class="zx-kpi-ant">Con los filtros actuales</div>';
    } else {
      delta = '<div class="zx-kpi-ant">Sin datos del periodo anterior</div>';
    }
    return `<div class="zx-kpi"><div class="zx-kpi-titulo">${k.titulo}</div><div class="zx-kpi-valor">${k.actual}${k.unidad}</div>${delta}</div>`;
  }).join('');
}

// ---------- Arranque ----------
// Va al FINAL del archivo a propósito: tiene un await de nivel superior y todo lo de arriba (constantes, plugins)
// tiene que estar ya definido cuando corra (si no: "Cannot access … before initialization").
const sesion = await exigirSesion(null, 'graficas');
if (sesion) {
  pintarEncabezado(sesion.perfil, 'Gráficas');
  quejas = USAR_DATOS_REALES ? await obtenerDatosReales() : generarQuejasEjemplo();
  if (!USAR_DATOS_REALES) document.getElementById('zx-aviso-ejemplo').classList.remove('zx-oculto');
  prepararFiltros();
  pintar();
  // Al cambiar entre modo día y noche se redibujan con los colores del tema.
  new MutationObserver(() => pintar()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
}
