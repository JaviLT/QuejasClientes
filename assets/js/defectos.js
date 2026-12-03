// Catálogo de defectos para la "Desviación reportada" del dictamen (lista que dio Calidad, 2 de diciembre de 2026).
// La fuente de verdad es la tabla catalogo_defectos de la base de datos; esta lista es el respaldo si la tabla
// todavía no existe o no se puede leer (y la usan las gráficas de ejemplo).
import { supabase } from './supabase-client.js';

const LISTA = [
  'Ajustes', 'Ancho Plano', 'Apagones', 'Arranque de línea', 'Arrugas', 'Atorones', 'Bloqueo', 'Bobina floja',
  'Bolsa para empaquetar', 'Brincos', 'Cambio de bobina', 'Cambio de fórmula', 'Cambio de medida', 'Colilla',
  'Contaminación', 'Contaminación por pigmento', 'Correctivo', 'Costilla', 'Descalibre', 'Desestabilidad', 'Desfase',
  'Deslamine', 'Desprendimiento de tinta', 'Diseño', 'Efecto pañal', 'Falla de materia prima', 'Falta de personal',
  'Grumos', 'Lote', 'Mal embobinado', 'Mal sello', 'Mala aplicación de barniz', 'Manchas', 'Marcas de agua',
  'Medición de atributos', 'Medida equivocada', 'Micro pinchadura', 'Olanuda', 'Otros', 'Parches', 'Paro de línea',
  'Piquetes/rajas', 'Plastas', 'Preventivo', 'Pruebas', 'Refilado', 'Registro', 'Remisiones', 'Remosqueo', 'Repinte',
  'Reventones', 'Sello débil', 'Sello equivocado', 'Sello quemado', 'Semi bloqueo', 'Sin impresión', 'Sobrantes',
  'Tonalidad', 'Variación de medida', 'Variación de peso', 'Mal punteado', 'Limpieza de Pigmento', 'Impresión porosa',
  'Diferencia de inventarios', 'Marcas en pelicula', 'Material opaco', 'Grabados', 'Corte de Agua', 'Punción',
];

/** Orden alfabético (es) con "Otros" siempre al final. */
export const DEFECTOS = [...new Set(LISTA)].sort((a, b) => {
  if (a === 'Otros') return 1;
  if (b === 'Otros') return -1;
  return a.localeCompare(b, 'es');
});

/** Defectos activos del catálogo de la base de datos; si no se puede leer, devuelve el respaldo de arriba. */
export async function cargarDefectos() {
  try {
    const { data, error } = await supabase.from('catalogo_defectos').select('nombre, orden').eq('activo', true).order('orden').order('nombre');
    if (error || !data || data.length === 0) return DEFECTOS;
    return data.map((d) => d.nombre);
  } catch (e) {
    return DEFECTOS;
  }
}

const sinAcentos = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/** Devuelve el nombre exacto del catálogo que coincide con lo escrito (sin importar mayúsculas ni acentos), o null. */
export function defectoDelCatalogo(texto, lista) {
  const buscado = sinAcentos(texto);
  return lista.find((d) => sinAcentos(d) === buscado) || null;
}
