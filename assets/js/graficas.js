// Pantalla Gráficas (visible para todos los roles). Por ahora usa DATOS DE EJEMPLO generados aquí mismo:
// no se leen ni se guardan quejas reales. Para pasar a datos reales basta cambiar USAR_DATOS_REALES a true
// y completar obtenerDatosReales() (debe devolver la misma forma que generarDatosEjemplo()).
import { exigirSesion, pintarEncabezado } from './auth-guard.js';

const USAR_DATOS_REALES = false;
const graficas = []; // gráficas dibujadas (se destruyen antes de redibujar); va arriba porque el código de abajo usa await

const sesion = await exigirSesion(null, 'graficas');
if (sesion) {
  pintarEncabezado(sesion.perfil, 'Gráficas');
  const datos = USAR_DATOS_REALES ? await obtenerDatosReales() : generarDatosEjemplo();
  if (!USAR_DATOS_REALES) document.getElementById('zx-aviso-ejemplo').classList.remove('zx-oculto');
  pintar(datos);
  // Al cambiar entre modo día y noche se redibujan con los colores del tema.
  new MutationObserver(() => pintar(datos)).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
}

async function obtenerDatosReales() {
  // Pendiente: calcular estos mismos datos desde la tabla quejas (por mes, etapa, tipo, cliente, defecto, tiempos y dictamen).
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

function generarDatosEjemplo() {
  const azar = generador(2026);
  const entre = (min, max) => Math.round(min + azar() * (max - min));
  const nombresMes = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const hoy = new Date();
  const meses = [];
  for (let i = 11; i >= 0; i--) {
    const f = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1);
    meses.push(`${nombresMes[f.getMonth()]} ${String(f.getFullYear()).slice(2)}`);
  }
  const porMes = meses.map((_, i) => entre(15, 24) + Math.round(i * 0.6));
  const total = porMes.reduce((a, b) => a + b, 0);

  // Dictamen: procede / no procede por mes (casi todas las quejas llegan a dictamen).
  const procede = porMes.map((n) => Math.round(n * (0.68 + azar() * 0.14)));
  const noProcede = porMes.map((n, i) => Math.max(0, n - procede[i] - entre(0, 2)));

  // Reparto proporcional que suma exactamente `suma`.
  function repartir(pesos, suma) {
    const tot = pesos.reduce((a, b) => a + b, 0);
    const base = pesos.map((p) => Math.floor((p / tot) * suma));
    let resto = suma - base.reduce((a, b) => a + b, 0);
    for (let i = 0; resto > 0; i = (i + 1) % base.length, resto--) base[i]++;
    return base;
  }

  const tipos = ['Producto', 'Servicio', 'Logística', 'Producción'];
  const porTipo = repartir([46, 22, 20, 12], total);

  const clientes = ['Alimentos del Norte', 'Distribuidora Aurora', 'Panificadora Sol', 'Lácteos Monterrey', 'Empacadora Delta', 'Frutas Selectas', 'Congelados Polar', 'Comercial Pacífico'];
  const porCliente = repartir([20, 17, 14, 12, 10, 8, 7, 6], Math.round(total * 0.62));

  const defectos = ['Sellado deficiente', 'Impresión desalineada', 'Medidas fuera de especificación', 'Contaminación', 'Empaque dañado', 'Etiquetado incorrecto', 'Olor', 'Otro'];
  const porDefecto = repartir([22, 18, 15, 12, 10, 8, 6, 5], total);

  const etapas = ['Esperando muestra', 'Dictamen en proceso', 'Espera de recolección', 'Folio generado', 'Enviado a planta', 'Revisión en proceso', 'NC creada'];
  const abiertas = entre(24, 30);
  const porEtapa = repartir([5, 6, 5, 3, 4, 5, 3], abiertas);

  const etapasTiempo = ['Espera de muestra', 'Dictamen', 'Recolección', 'Material en planta', 'Revisión', 'Nota de crédito'];
  const diasEtapa = [2.4, 4.1, 3.2, 2.6, 3.8, 1.9];

  const prom = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const cierreAnterior = 17.8;
  const cierreActual = 15.6;
  const pctProcede = (i) => Math.round((procede[i] / (procede[i] + noProcede[i])) * 100);
  const n = meses.length;

  return {
    meses, porMes, procede, noProcede, tipos, porTipo, clientes, porCliente, defectos, porDefecto,
    etapas, porEtapa, etapasTiempo, diasEtapa, total,
    kpis: [
      { titulo: 'Quejas del mes', anterior: porMes[n - 2], actual: porMes[n - 1], unidad: '', menosEsMejor: true },
      { titulo: 'Quejas abiertas', actual: abiertas, unidad: '' },
      { titulo: 'Tiempo promedio de cierre', anterior: cierreAnterior, actual: cierreActual, unidad: ' días', menosEsMejor: true },
      { titulo: 'Dictámenes que proceden', anterior: pctProcede(n - 2), actual: pctProcede(n - 1), unidad: '%' },
    ],
    promedioDictamen: Math.round(prom(procede.map((p, i) => pctProcede(i)))),
  };
}

// ---------- Dibujo ----------
function variable(nombre) {
  return getComputedStyle(document.documentElement).getPropertyValue(nombre).trim();
}

function pintar(d) {
  graficas.splice(0).forEach((g) => g.destroy());
  const azul = variable('--zx-primario');
  const acento = variable('--zx-secundario');
  const texto = variable('--zx-texto-suave');
  const rejilla = variable('--zx-borde');
  const gris = '#94a3b8';

  pintarKpis(d.kpis);

  Chart.defaults.font.family = "'Poppins', 'Segoe UI', Arial, sans-serif";
  Chart.defaults.color = texto;

  const base = (extra = {}) => ({
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false }, tooltip: { backgroundColor: '#0f172a' } },
    scales: {
      x: { grid: { display: false }, ticks: { color: texto } },
      y: { beginAtZero: true, grid: { color: rejilla }, ticks: { color: texto, precision: 0 } },
    },
    ...extra,
  });
  const horizontal = (titulo) => base({
    indexAxis: 'y',
    scales: {
      x: { beginAtZero: true, grid: { color: rejilla }, ticks: { color: texto, precision: 0 }, title: { display: !!titulo, text: titulo, color: texto } },
      y: { grid: { display: false }, ticks: { color: texto } },
    },
  });
  const nueva = (id, config) => graficas.push(new Chart(document.getElementById(id), config));

  // Tendencia en el tiempo → línea
  nueva('g-mes', {
    type: 'line',
    data: { labels: d.meses, datasets: [{ label: 'Quejas', data: d.porMes, borderColor: acento, backgroundColor: acento, tension: 0.3, pointRadius: 4, borderWidth: 3 }] },
    options: base({ scales: { x: { grid: { display: false }, ticks: { color: texto } }, y: { beginAtZero: true, grid: { color: rejilla }, ticks: { color: texto, precision: 0 }, title: { display: true, text: 'Quejas', color: texto } } } }),
  });
  // Comparación entre categorías → barras
  nueva('g-etapa', { type: 'bar', data: { labels: d.etapas, datasets: [{ label: 'Quejas abiertas', data: d.porEtapa, backgroundColor: azul, borderRadius: 4 }] }, options: horizontal('Quejas') });
  nueva('g-tipo', { type: 'bar', data: { labels: d.tipos, datasets: [{ label: 'Quejas', data: d.porTipo, backgroundColor: azul, borderRadius: 4 }] }, options: base() });
  nueva('g-cliente', { type: 'bar', data: { labels: d.clientes, datasets: [{ label: 'Quejas', data: d.porCliente, backgroundColor: azul, borderRadius: 4 }] }, options: horizontal('Quejas') });
  nueva('g-defecto', { type: 'bar', data: { labels: d.defectos, datasets: [{ label: 'Quejas', data: d.porDefecto, backgroundColor: acento, borderRadius: 4 }] }, options: horizontal('Quejas') });
  nueva('g-tiempo', { type: 'bar', data: { labels: d.etapasTiempo, datasets: [{ label: 'Días promedio', data: d.diasEtapa, backgroundColor: azul, borderRadius: 4 }] }, options: base({ scales: { x: { grid: { display: false }, ticks: { color: texto } }, y: { beginAtZero: true, grid: { color: rejilla }, ticks: { color: texto }, title: { display: true, text: 'Días', color: texto } } } }) });
  // Composición de un total por categoría → barras apiladas
  nueva('g-dictamen', {
    type: 'bar',
    data: { labels: d.meses, datasets: [
      { label: 'Procede', data: d.procede, backgroundColor: azul, stack: 'a' },
      { label: 'No procede', data: d.noProcede, backgroundColor: gris, stack: 'a' },
    ] },
    options: base({
      plugins: { legend: { display: true, position: 'bottom', labels: { color: texto, boxWidth: 12 } }, tooltip: { backgroundColor: '#0f172a' } },
      scales: { x: { stacked: true, grid: { display: false }, ticks: { color: texto } }, y: { stacked: true, beginAtZero: true, grid: { color: rejilla }, ticks: { color: texto, precision: 0 }, title: { display: true, text: 'Quejas', color: texto } } },
    }),
  });

  const nota = document.getElementById('zx-nota-metodologica');
  nota.innerHTML = `<strong>Nota metodológica.</strong> ${USAR_DATOS_REALES
    ? 'Las cifras salen de las quejas registradas en la plataforma. Se cuentan por fecha de registro; el tiempo de cierre promedia solo las quejas ya cerradas.'
    : 'Todas las cifras son ficticias y se generan en la pantalla; no se leen ni se guardan quejas reales. Con datos reales, cada rol verá las cifras de toda la empresa.'}
    <br>Generado: ${new Date().toLocaleDateString('es-MX')}`;
}

// Tarjeta de indicador: valor anterior → actual → cambio. Verde = mejora, rojo = deterioro (según el sentido de cada métrica).
function pintarKpis(kpis) {
  document.getElementById('zx-kpis').innerHTML = kpis.map((k) => {
    let delta = '';
    if (k.anterior !== undefined) {
      const dif = Math.round((k.actual - k.anterior) * 10) / 10;
      const pct = k.unidad === '%' ? null : Math.round((dif / k.anterior) * 100);
      const signo = dif > 0 ? '▲' : (dif < 0 ? '▼' : '■');
      let clase = 'zx-kpi-neutral';
      if (k.menosEsMejor !== undefined && dif !== 0) clase = (dif < 0) === k.menosEsMejor ? 'zx-kpi-mejora' : 'zx-kpi-deterioro';
      const textoDif = k.unidad === '%' ? `${Math.abs(dif)} pts` : `${Math.abs(pct)}%`;
      delta = `<div class="zx-kpi-ant">Mes anterior: ${k.anterior}${k.unidad}</div><div class="zx-kpi-delta ${clase}">${signo} ${textoDif}</div>`;
    } else {
      delta = '<div class="zx-kpi-ant">Al día de hoy</div>';
    }
    return `<div class="zx-kpi"><div class="zx-kpi-titulo">${k.titulo}</div><div class="zx-kpi-valor">${k.actual}${k.unidad}</div>${delta}</div>`;
  }).join('');
}
