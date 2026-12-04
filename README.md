# Quejas de Clientes — Zubex

Front real (HTML/CSS/JS estático) conectado a Supabase, para registrar y dar seguimiento a quejas de cliente (formato VEN-F-03) por las áreas de Comercial, Calidad y CEDIS, más una pantalla de Administrador.

## Estructura

```
index.html              Redirige a login.html (se deja por si algo apunta a la raíz del sitio)
login.html              Login con Microsoft (Entra ID)
comercial.html           Quejas abiertas (todas, de la más nueva a la más antigua; filtros de cliente y estatus; línea 1: Q-### - Cliente - Estatus; línea 2: fecha + Ver detalles; a la derecha Descargar PDF)
nueva-queja.html         Formulario de nueva queja (página propia, antes era un modal); el botón "Nueva queja" vive en la cápsula del encabezado
graficas.html            Pantalla de Gráficas para todos los roles (hoy con DATOS DE EJEMPLO generados en pantalla; Chart.js local en assets/js/vendor/)
calidad.html             Bandejas de Calidad (esperando muestra, dictamen, revisión…)
cedis.html               Bandejas de CEDIS (espera de recolección con popup "Material recibido", envío a planta, nota de crédito recibida con un solo botón "NC recibida" que cierra la queja) + botón "Folio sin queja" (en la cápsula del encabezado, abre un pop up)
admin.html               Solo Admin: quejas separadas en "Abiertas" y "Cerradas", con Ver detalles, Eliminar y tiempos por etapa desplegables
tiempos.html             Redirige a admin.html (nombre anterior de esa pantalla; se deja por si hay enlaces viejos)
usuarios.html            Solo Admin: usuarios, roles y altas previas por correo
correos.html             Solo Admin: quién recibe cada aviso por correo
dictamen.html            Calidad: formato de dictamen (VEN-F-08) de una queja
assets/img/logo-zx.png   Ícono de la marca (usado en el encabezado de cada pantalla y en el login)
assets/css/estilos.css   Estilos compartidos (paleta de marca Zubex)
assets/js/
  supabase-client.js     Inicializa el cliente de Supabase (URL + publishable key)
  version.js             Número de versión visible de la app (ver "Versión de la app" abajo)
  auth-guard.js          Exige sesión + rol correcto en cada pantalla, pinta el encabezado en cápsula (pantallas, botón de acción, interruptor de modo noche, usuario con menú de cerrar sesión, y la versión en el pie), y centraliza la ventana de confirmación (`confirmarAccion`, asíncrona)
  tiempo.js               Duración fija y legible de cada etapa (minutos/horas/días/semanas/meses/años) — nunca un reloj en vivo, y solo la usa `admin.js`
  detalle.js              Modal compartido "Ver detalles" de una queja (datos + línea de tiempo + dictamen + adjuntos) — la línea de tiempo y otras fechas de proceso solo se muestran completas si quien mira la pantalla es Admin (ver "Tiempos: solo para Admin")
  adjuntos.js             Lógica compartida de adjuntos (límite de 15 MB, íconos por tipo de archivo, subida a Storage + registro en queja_adjuntos) — la usan comercial.js, calidad.js y detalle.js
  selector-archivos.js    Widget reutilizable "elegir archivos": botón + lista de chips con ícono y botón de quitar, permite ir agregando archivos en varias selecciones sin perder los anteriores — lo usan comercial.js (Nueva queja) y calidad.js (dictamen)
  nueva-queja.js, graficas.js   Lógica de las pantallas nuevas de la ronda 18
  vendor/chart.umd.js    Chart.js 4.4.1 (MIT), local para no depender de un CDN
  pantallas.js (catálogo de pantallas), tiempos-quejas.js, roles.js, login.js, login-comun.js, comercial.js, calidad.js, cedis.js, admin.js, usuarios.js   Lógica de cada pantalla
supabase/migrations/     Esquema completo de la base de datos (SQL)
supabase/functions/admin-crear-usuario/   DESACTIVADA (responde 410): la app ya no crea usuarios locales
supabase/functions/enviar-correos/        Edge Function que envía por Microsoft Graph los correos pendientes (ver SOLICITUD-CORREO.md)
SOLICITUD-CORREO.md      Borrador de la solicitud a TI para el registro de la aplicación de correo (sin secretos)
DESVIACIONES.md          Desviaciones del estándar de TI (D-01 backend de correo en Supabase, D-02 Supabase como base)
```

Es un sitio 100% estático: no necesita build ni servidor propio. Se puede publicar tal cual en GitHub Pages, Netlify, Vercel o cualquier hosting de archivos estáticos.

## Base de datos (Supabase)

- Proyecto: `Quejas-Clientes` (`zxtlnciowqcwhbfbkokv`)
- El esquema completo (tablas, RLS, funciones RPC) vive en [`supabase/migrations/`](supabase/migrations). Aplícalo con la CLI de Supabase:
  ```
  supabase link --project-ref zxtlnciowqcwhbfbkokv
  supabase db push
  ```
  o pegando el contenido del archivo en el SQL Editor del dashboard.
- La `publishable key` que usa el front (`assets/js/supabase-client.js`) es segura para exponer en el navegador: por diseño, solo puede hacer lo que las políticas de RLS y los permisos de cada función permiten. **Nunca** pongas aquí la `service_role key`.

### Usuarios

Este repositorio **no** crea usuarios. Todas las personas entran con su cuenta de Microsoft de Zubex (Supabase Auth, proveedor `azure`); la primera vez quedan registradas sin rol y un administrador se los asigna en la pantalla Usuarios. Ya no existen cuentas locales con usuario y contraseña.

Hoy existen 4 cuentas compartidas (Comercial/Calidad/CEDIS/Admin); en el futuro se planea pasar a una cuenta por empleado.

### Login sin formato de correo

La pantalla `login.html` no tiene formulario: al abrir la app sin sesión manda directo a Microsoft (`assets/js/login.js`). Cada persona se muestra siempre con su nombre, nunca con su correo.

El archivo con el formulario es `login.html` (antes era `index.html`); el logo y "Quejas de Clientes" van centrados arriba de la tarjeta, sin subtítulo, el campo de usuario tiene `autocomplete="off"` para no ofrecer sugerencias del navegador, y la página usa un layout de columna a pantalla completa para que el pie de página con la versión no genere scroll de más.

## Cómo se mueve el flujo

Todas las transiciones de estatus de una queja pasan por funciones RPC en la base de datos (`queja_aceptar`, `queja_dictamen`, `recoleccion_enviar`, etc.), nunca por `update` directo desde el cliente. Cada función valida el rol de quien llama y el estatus actual antes de cambiar cualquier cosa. El detalle completo del flujo y de cada función está documentado en el proyecto de Claude de Zubex (documento `BASE-DE-DATOS.md`).

## Dictamen de Calidad (VEN-F-08)

El dictamen ya no es un texto libre: Calidad llena un formulario con los campos del formato oficial VEN-F-08 (tipo de acción, cantidad, desviación reportada, descripción del problema, causa raíz, equipo multidisciplinario, medidas de contención y preventivas, conclusión, recibido por). Se guarda estructurado en `dictamenes`/`dictamen_equipo`/`dictamen_medidas` (`supabase/migrations/20260928171133_dictamen_estructurado.sql`) vía el RPC `queja_dictamen(p_id, p_dictamen jsonb, p_aceptar)`.

## El encabezado

Cada pantalla comparte el mismo encabezado ("píldora", ronda 18), pintado por `pintarEncabezado()` en `auth-guard.js`:

- A la izquierda, el ícono de la marca y "ZX Procesos" (si la pantalla no es una de la cápsula, p. ej. "Detalle de queja", debajo aparece su nombre).
- Al centro, una cápsula con las pantallas de la persona; la activa va en azul sólido. Para el Administrador, Administrador / Usuarios / Roles se agrupan en un menú "Administración ▾". Al final de la cápsula va el botón de acción de la pantalla (Comercial: "Nueva queja", enlace a `nueva-queja.html`; CEDIS: "Folio sin queja", abre un pop up).
- A la derecha, el interruptor sol/luna (modo noche) y un botón con las iniciales y el nombre de la persona; al darle clic abre un menú con su rol y "Cerrar sesión".

## Ver detalles

Cada queja tiene un botón "Ver detalles" que abre un modal de solo lectura con todos sus datos, el dictamen si existe, sus adjuntos si tiene (con botón "Descargar") y una línea de tiempo de sus etapas. Esa línea de tiempo (compartida por todas las pantallas) siempre muestra la etiqueta de cada etapa ya cerrada; la fecha/hora junto a cada una, y las demás fechas de proceso del modal (fecha de emisión del dictamen, fecha de generado/enviado de la recolección), solo se pintan si quien mira la pantalla es Admin — para el resto de los roles esas fechas se ocultan por completo (ver "Tiempos: solo para Admin"). La única fecha que ven todos los roles, sin excepción, es la "Fecha de registro" de la queja (cuándo se creó), que aparece en los datos generales del modal.

## Tiempos: solo para Admin

Ninguna pantalla de Comercial, Calidad o CEDIS muestra duraciones, cronómetros, ni ninguna fecha de proceso más allá de la fecha en que se creó la queja — ni en sus bandejas ni en "Ver detalles". Esa información (fechas exactas y duración por etapa) vive únicamente en `admin.html`, la pantalla de Admin. `assets/js/detalle.js` sabe qué rol tiene la sesión actual porque cada pantalla llama a `establecerRolActual(rol)` justo después de `exigirSesion()`.

## Pantallas de Admin (Administrador / Usuarios)

La cuenta `admin` entra directo a `admin.html` (ya no elige entre 4 pantallas, y ya no tiene acceso a Comercial/Calidad/CEDIS). Desde el encabezado se mueve entre sus dos pantallas:

- **Administrador** (`admin.html`, antes `tiempos.html`) — lista todas las quejas separadas en dos tarjetas, **"Quejas abiertas"** y **"Quejas cerradas"** (según si su estatus está en la lista de estatus terminales), cada una con botones "Ver detalles" y "Eliminar" (RPC `queja_eliminar`, borra en cascada el dictamen, la bitácora de tiempos y desliga cualquier folio de recolección). Al darle clic a "Ver tiempos" se abre una sección desplegable por queja con la duración de cada etapa ya cerrada y, si la queja sigue abierta, la etapa actual con su tiempo transcurrido. Ninguna duración se muestra como reloj en vivo: siempre es un texto fijo (minutos/horas/días/semanas/meses/años) que se actualiza cada minuto (`assets/js/tiempo.js`) — Admin sigue viendo este formato de texto (no fechas exactas) en este panel; lo que cambió es que "Ver detalles" ahora sí le muestra a Admin las fechas exactas de cada etapa (ver arriba). El reporte agregado por etapa (promedio/mínimo/máximo) se había quitado del front en la ronda anterior; la vista `vw_tiempos_por_etapa` sigue existiendo en la base de datos por si se vuelve a necesitar, pero ya no se consulta desde ningún lado.
- **Usuarios** (`usuarios.html`) — crea cuentas nuevas llamando a la Edge Function `admin-crear-usuario` (`supabase/functions/admin-crear-usuario/`), que valida que quien llama sea admin y usa la `service_role key` del lado del servidor.

`tiempos.html` sigue existiendo como una página que solo redirige a `admin.html` (por si algún enlace o marcador viejo la usa).

Desde el 28 de septiembre de 2026 una queja nueva ya no pasa por el estatus `nueva`: arranca directo en `esperando_muestra` (por eso Calidad ya no tiene bandeja de "Quejas nuevas").

## Versión de la app

`assets/js/version.js` exporta `APP_VERSION`, un número de versión visible que se pinta en el pie de página de cada pantalla (incluyendo el login) vía `pintarPie()` en `auth-guard.js`. Sirve para que cualquiera — sobre todo Admin — pueda confirmar de un vistazo que ya tiene la versión más reciente desplegada. **Convención:** cada ronda de cambios que se entregue debe subir este número (minor para pantallas/funciones nuevas o cambiadas, patch para una corrección chica). Actual: `1.13.0`.

## Ícono de la marca

`assets/img/logo-zx.png` (128×128) es el ícono oficial de la app: se usa en el encabezado de cada pantalla (con un pequeño fondo blanco para que resalte sobre el azul), en el logo del login y como favicon (`<link rel="icon">`) de cada página HTML. Reemplaza a las letras "ZX" que se dibujaban como texto en rondas anteriores.

## Botones de acción en la barra superior

El botón principal de cada pantalla (Comercial: "Nueva queja"; CEDIS: "Folio sin queja") vive dentro de la cápsula del encabezado. Se pinta pasando `opciones.boton = { id, texto, titulo?, icono?, href? }` a `pintarEncabezado(perfil, tituloPantalla, opciones)`. Con `href` es un enlace a otra página (Nueva queja); sin `href` es un `<button>` y quien llama debe engancharle su propio listener después. `opciones.activa` marca como activa otra pantalla de la cápsula (nueva-queja.html marca "Comercial"). En modo solo lectura el botón se oculta.

## Dictamen de Calidad: pop up

La bandeja "Dictamen en proceso" de Calidad ya no muestra el formulario VEN-F-08 completo por cada queja: cada fila solo tiene "Ver detalles" y un botón "Iniciar dictamen". Al darle clic se abre un pop up (`#zx-modal-dictamen-fondo` en `calidad.html`, construido por `abrirModalDictamen` en `calidad.js`) con el formulario completo, más una sección de Adjuntos (opcional) con el mismo selector de archivos que usa Comercial — pensada para subir evidencia del dictamen (fotos del defecto, etc.). Al darle Aceptado/Rechazado, primero se llama al RPC `queja_dictamen` y, si el dictamen se guarda bien, se suben los archivos elegidos (si había alguno).

## Campo nuevo "ID's" en Comercial

El formulario "Nueva queja" tiene un campo de texto más, "ID's" (columna `quejas.ids`), junto a Código/Pedido/Lote/Factura. Es de texto libre y opcional, visible en "Ver detalles" para cualquier rol.

## Adjuntos: selector reutilizable (Comercial y Calidad)

El modal "Nueva queja" (Comercial) y el pop up del dictamen (Calidad, ver abajo) usan el mismo widget, `crearSelectorArchivos()` en `assets/js/selector-archivos.js`: un botón con el mismo estilo que el resto de los botones de la app (en vez del `<input type="file">` a secas de antes) que abre el explorador de archivos, más una lista de "chips" — uno por archivo elegido, con un ícono según el tipo (📄 PDF, 🖼️ imagen, 🎞️ video, 🎵 audio, 📝 Word, 📊 Excel/CSV, 🗜️ comprimido, 📎 cualquier otro), el nombre, el tamaño y un botón "✕" para quitarlo. A diferencia del `<input type="file">` nativo (que reemplaza toda la selección cada vez que se abre el explorador), este widget guarda los archivos en una lista propia: cada clic en "Elegir archivos" **agrega** a lo ya elegido en vez de reemplazarlo, así que se puede ir agregando uno por uno, o completar un archivo olvidado sin perder los demás, y quitar cualquiera antes de guardar.

Los archivos se suben a un bucket privado de Supabase Storage (`adjuntos-quejas`, `file_size_limit` de 15 MB por archivo — el widget ya descarta al elegirlos los que pasen de ese tamaño) y en Postgres solo se guarda una referencia por archivo en la tabla `queja_adjuntos` (nombre, ruta, tipo, tamaño) — así los adjuntos no tocan el cupo de la base de datos, que es un cupo aparte del de Storage en el plan free de Supabase. La lógica de subida es compartida (`assets/js/adjuntos.js`, función `subirAdjuntos`), la usan tanto `comercial.js` como `calidad.js`. Se ven y se descargan desde "Ver detalles" (con una URL firmada de 60 segundos, porque el bucket es privado, y el mismo ícono por tipo de archivo), para cualquier rol, no solo Admin. Al eliminar una queja desde `admin.html`, el front borra primero sus archivos del bucket antes de llamar al RPC `queja_eliminar`, para no dejar archivos huérfanos ocupando espacio.

Calidad también puede adjuntar archivos como evidencia al capturar el dictamen (pop up "Iniciar dictamen", ver abajo) — las políticas de Storage y de la tabla `queja_adjuntos` se ampliaron para permitir subir también al rol `calidad`, no solo a `comercial`/`admin` (el borrado sigue siendo solo de `admin`).

## CEDIS: popup de "Material recibido"

Al marcar "Material recibido" en la bandeja de espera de recolección se abre un popup que pide **Cantidad** (obligatoria) y **Lote de rechazo** (opcional) antes de generar el folio — ambos se guardan en `recolecciones.cantidad`/`recolecciones.lote_rechazo` vía el RPC `recoleccion_material_recibido(p_queja_id, p_cantidad, p_lote_rechazo)`, y se muestran en "Ver detalles" para todos los roles (son contenido del folio, no un indicador de tiempos).

## Doble check antes de cambiar el proceso de una queja

Todo botón que dispara un cambio de etapa sobre una queja (aceptar, rechazar, muestra/material recibido, dictamen, revisión, NC recibida, enviar a planta, eliminar, generar folio, registrar una queja nueva, etc.) abre una ventana de confirmación propia (Cancelar / Confirmar) antes de ejecutar la acción. Está centralizada en `confirmarAccion(mensaje, opciones?)` (`assets/js/auth-guard.js`), que devuelve una promesa: úsala siempre con `await` (`if (!(await confirmarAccion('¿Confirmas …?'))) return;`). El foco empieza en "Cancelar", Escape o un clic fuera cancelan, y Confirmar se resuelve en un solo clic (no se puede confirmar dos veces). `opciones`: `{ titulo, textoConfirmar, peligro }`. "Iniciar dictamen" no pide confirmación porque solo abre el formulario; la confirmación va al enviar el dictamen. Crear un usuario (Admin → Usuarios) sigue fuera de la regla.

## Ronda 18 (30 de noviembre de 2026) — v1.17.0

- Encabezado nuevo (cápsula) para todos los roles, con "Nueva queja" y "Folio sin queja" dentro de la cápsula.
- Comercial: nuevo formato de "Mis quejas recientes" y "Nueva queja" como página propia (`nueva-queja.html`, con barra fija "Registrar queja" y aviso del navegador si se sale con datos escritos). Al registrar, regresa a Comercial y muestra el folio (aviso guardado en `sessionStorage`, clave `zx-aviso-comercial`).
- Calidad y CEDIS: bandejas con borde y franja azul más marcados; "Ver detalles" pasa a la segunda línea de cada fila, junto a la prioridad/tipo. CEDIS: "Ver detalles" también en folios que vienen de una queja; "Nota de crédito recibida" con un solo botón "NC recibida" (llama a `queja_nc_decidir(p_id, p_aceptar := true)`: la queja queda cerrada; ya no hay botón para rechazar la NC desde CEDIS).
- Confirmación con ventana propia en todas las acciones que cambian de etapa (ver arriba).
- Pantalla Gráficas (`graficas.html` + `assets/js/graficas.js`) para todos los roles, con datos de ejemplo. Para conectar datos reales: cambiar `USAR_DATOS_REALES` y completar `obtenerDatosReales()`. Chart.js 4.4.1 (MIT) va como archivo local en `assets/js/vendor/`.
- Base de datos: migración `20261130150000_pantalla_graficas.sql` agrega `graficas` al check de `roles.pantallas` y a los roles Comercial, Calidad y CEDIS (y cualquier rol personalizado). El rol Administrador está protegido por trigger, así que la app le da "Gráficas" por código (`pantallasDePerfil`).

## Ronda 19 (1 de diciembre de 2026) — v1.18.0

- Barra superior: la marca dice "Quejas de Clientes" (antes "ZX Procesos"). Orden de la cápsula: Quejas cerradas, Gráficas, Tiempos (orden de `PANTALLAS_ASIGNABLES` en `pantallas.js`).
- Tiempos: se quita la columna "Esperando muestra" (el nombre de la etapa en curso `Esperando muestra` ahora se alinea con la columna de la primera etapa); nueva columna "Fecha y hora de creación" después de Cliente; el folio es un enlace a `detalle-queja.html`. Nombres visibles de las etapas (`NOMBRE_ETAPA_VISIBLE` en `detalle.js`; la base sigue guardando los nombres anteriores en `tempos.etiqueta`): Muestra recibida, Dictamen realizado, Material recibido en CEDIS (OJO: sigue cerrando en "Enviar a planta"), Material en planta, Revisión, Nota de crédito recibida.
- Detalle de queja: la línea de tiempo usa los mismos nombres que Tiempos y muestra, para TODOS los roles, la fecha y hora de fin de cada etapa (las duraciones siguen siendo solo de Admin). Ya no repite el texto de la conclusión del dictamen.
- Comercial: el título es "Quejas abiertas"; solo abiertas, de la más nueva a la más antigua, sin límite de 20; filtros de cliente y estatus (por defecto "Todos").
- Calidad y CEDIS: las bandejas ya ordenaban de la más antigua a la más nueva (`creada_en` ascendente); se confirmó, sin cambios de código.
- Quejas cerradas: línea 1 `Q-### - Cliente`, línea 2 persona que levantó la queja · fecha de creación · fecha de cierre; sin estatus a la derecha. Filtros de persona, cliente y mes; por defecto solo el mes actual. El mes se toma de la FECHA DE CIERRE = fin de la última etapa registrada en `tempos` (si la queja no tiene etapas, su fecha de creación).
- Nota técnica: en módulos con `await` de nivel superior, las constantes y variables que usan las funciones deben declararse ANTES del primer `await` (o ser `function`); si no, falla con "Cannot access … before initialization".
- Sin cambios en la base de datos.

## Ronda 20 (2 de diciembre de 2026) — v1.19.0

- **Tiempo de dictamen** (`tiempo-dictamen.html` + `assets/js/tiempo-dictamen.js`, clave `tiempo_dictamen`): pantalla asignable pensada para la gerencia de Calidad. Mide desde "Muestra recibida" (inicio de la etapa `Dictamen` en `tempos`) hasta que se acepta o se rechaza el dictamen (ambos cuentan), en días naturales. Indicadores (promedio, más rápido, más lento, dictaminadas), filtro de mes (por defecto el actual, mes del dictamen), tabla por queja con folio enlazado y una tarjeta de quejas en espera de dictamen. Para que solo la vea ella: crear un rol (p. ej. "Gerente de Calidad") en Roles con las pantallas de Calidad más esta. Ocultar la pantalla no es un candado de datos (las fechas de etapa salen en "Ver detalles" para todos).
- **Tiempos solo Admin:** `tiempos` pasa a `PANTALLAS_SOLO_ADMIN` (menú Administración). `pantallasDePerfil` ya no le da pantallas solo-admin a otros roles aunque la base las traiga. La migración quita `tiempos` de los roles que no son Administrador (hoy solo `super`).
- **Gráficas:** datos de ejemplo por queja (`generarQuejasEjemplo`, misma forma que se necesitará con datos reales) y filtros de año y mes (por defecto el actual), tipo, cliente, persona que levantó la queja, defecto y etapa, con "Restablecer filtros". Las barras muestran su número sin pasar el mouse (plugin propio `etiquetasValor`, sin librerías nuevas). "Quejas por mes" ahora es de barras; clic en una barra de mes, etapa, tipo, cliente o defecto activa ese filtro (otro clic lo quita); cada gráfica ignora su propio filtro. La lista de defectos es PROVISIONAL (`DEFECTOS_EJEMPLO`): se reemplaza cuando se defina el catálogo real.
- **Administrador → Espacio en Supabase** (`admin.js`, límites del plan en `PLAN`, hoy Free: 500 MB base de datos y 1 GB archivos): barras de uso, ritmo de crecimiento y proyección de cuándo se llena, archivos subidos por mes y tablas más grandes. Datos de la función `admin_uso_espacio()` (solo Admin) e historial diario `uso_espacio_historial` (foto con pg_cron a las 06:00 UTC y cada vez que Admin abre la pantalla).
- Encabezado: la marca ya no se parte en dos líneas y la cápsula del Admin cabe en una (menos relleno por botón; nombre de usuario oculto entre 1000 y 1360 px).
- **Base de datos:** migración `20261201170000_ronda20_tiempo_dictamen_espacio.sql` (check de pantallas, quitar `tiempos` a roles no admin, historial de espacio, funciones y tarea de pg_cron). Al entregar esta versión la migración estaba PENDIENTE de correrse (el conector de Supabase no mostró la ventana de aprobación): hay que ejecutarla en el SQL Editor de Supabase.
- Catálogo de defectos: definido en la ronda 21.

## Ronda 21 (2 de diciembre de 2026) — v1.20.0

- **Cada quien ve sus quejas; el gerente ve todas.** En Comercial (quejas abiertas) y Quejas cerradas, quien actúa solo como Comercial ve únicamente las quejas que él registró (`perfil.soloSusQuejas` en `auth-guard.js`). Admin y los roles con la casilla **"Ve todas las quejas"** (`roles.ve_todas_quejas`, pantalla Roles; también al crear un rol) ven todas y tienen el filtro de persona. Se creó el rol **Gerente Comercial** (Comercial + Quejas cerradas + Gráficas, actúa como Comercial, ve todas). Es un filtro de pantalla: en la base de datos (RLS) todo usuario con sesión sigue pudiendo leer las quejas, porque Gráficas, Tiempos y los detalles lo necesitan.
- **Catálogo de defectos** (`catalogo_defectos`, 69 registros; `assets/js/defectos.js` trae la lista de la base y usa una copia local si no está). En el dictamen, "Desviación reportada" es un solo campo con búsqueda al escribir (lista desplegable del navegador); sigue siendo opcional, pero si se escribe debe ser un defecto del catálogo (se valida en la pantalla y en `queja_dictamen`, que guarda la escritura oficial). Gráficas usa esa misma lista y muestra el Top 10 de defectos.
- **Bitácora** (`bitacora.html` + `assets/js/bitacora.js`, solo Admin, menú Administración): qué, quién y cuándo se movieron datos (altas, cambios y bajas de quejas, dictámenes, recolecciones, archivos, usuarios, roles, correos autorizados, contactos y catálogos; no inicios de sesión). La llena la base con el disparador `bitacora_registrar()` (security definer; falla en silencio para no frenar la operación real). Los cambios de etapa se muestran con el nombre legible de la etapa; los datos completos se ven con el botón "Datos" (campo: antes → después). Filtros: texto, persona (incluye "Sistema" = acciones hechas directo en Supabase), módulo, acción y fechas; carga de 50 en 50. La tabla no tiene permisos de escritura para la app y solo Admin puede leerla (RLS). Los borrados en cascada de una queja se registran una sola vez (con la queja).
- **Base de datos:** migración `20261202120000_ronda21_gerente_defectos_bitacora.sql` (requiere la de la ronda 20 antes). Se entrega además `SQL-ronda20-y-21.sql` con las dos juntas, probado en Postgres 16 local, para correrse en el SQL Editor de Supabase (el conector de Supabase no muestra la ventana de aprobación, así que no se pudo aplicar desde aquí).
- Después de correr el SQL: crear/asignar a la gerente de ventas el rol "Gerente Comercial" en Usuarios. Si se borran las quejas de demostración, la bitácora registrará esas bajas (se puede vaciar con `truncate public.bitacora restart identity;` desde el SQL Editor).

## Ronda 22 (3 de diciembre de 2026) — v1.21.0

- **Administrador → Folios sin queja asociada** (`admin.html` + `admin.js`): lista las recolecciones con `queja_id` vacío (las de CEDIS "Folio sin queja" y las que quedaron sueltas al eliminar una queja), con fecha, código, lote, cantidad y si ya se envió a planta. Cada una tiene botón **Eliminar** (con confirmación) que llama a `recoleccion_eliminar(p_id)`: solo Admin y solo si el folio no tiene queja (migración `20261203120000_ronda22_eliminar_folio_sin_queja.sql`). La baja queda en la Bitácora. Si la función aún no existe, la pantalla avisa que falta correr el SQL.
- **Gráficas con datos reales:** se quitaron los datos de ejemplo, el aviso y el generador. Lee `quejas` (con la persona que la levantó), `dictamenes` y `tempos` (de 1000 en 1000) y arma un objeto por queja con la misma forma de antes. Defecto = desviación del dictamen ("Sin dictamen" si todavía no hay; "Sin defecto indicado" si se dictaminó sin capturarlo). Etapa = estado actual (cerrada y rechazadas cuentan como "Cerrada"). El tiempo por etapa sale de `tempos` (etapas terminadas, días corridos). El año actual siempre aparece en el filtro aunque no haya quejas. Mismos filtros, clic en barras y números en barras.
- **Base de datos:** solo la función nueva `recoleccion_eliminar`; el archivo `SQL-ronda22.sql` es esa migración, probada en Postgres 16 local (no autorizado para otros roles, rechaza folios con queja, registra en bitácora).

## Ronda 23 (4 de diciembre de 2026) — v1.22.0

- **Correos** (`correos.html` + `assets/js/correos.js`, solo Admin, menú Administración): por cada uno de los 9 avisos de la app el administrador agrega o quita los correos @zubex.com.mx que lo reciben (pueden ser personas que no entran a la app). Se guardan en `correo_destinatarios` (minúsculas, nombre opcional). Si un aviso no tiene a nadie configurado, `correo_encolar()` lo manda como antes a las personas activas del área; la pantalla muestra quiénes serían (`correo_areas_por_defecto()`). Incluye los últimos 15 avisos generados. Altas y bajas quedan en la Bitácora (módulo Notificaciones). Reemplaza la idea de llenar `contactos_notificacion`, que el envío nunca usó.
- **Usuarios → Dados de alta, aún sin entrar:** lista `correos_autorizados` sin `usado_en`, formulario para dar de alta un correo @zubex.com.mx con rol (cualquier rol, también Administrador con confirmación) y nombre opcional, cambio de rol y "Quitar alta". Al entrar con Microsoft, `handle_new_user` le asigna el rol y el nombre.
- **Dictamen en pantalla propia** (`dictamen.html` + `assets/js/dictamen.js`): "Iniciar dictamen" en Calidad abre la página con el resumen de la queja y el formato VEN-F-08 completo (ya no es un modal). **La desviación reportada es obligatoria** y debe ser un defecto del catálogo; la base de datos también lo exige (`queja_dictamen`). Si la queja ya no está en dictamen, la página lo avisa.
- **Cuentas de prueba eliminadas:** se quitaron `login-pruebas.html` y su script; al cerrar sesión se va a `login.html`. La migración borra `cedis@/comercial@/calidad@zx-procesos.local`. Todo el acceso es con Microsoft (desviación D-04 resuelta).
- **Base de datos:** migración `20261204120000_ronda23_dictamen_correos_limpieza.sql` (se entrega también como `SQL-ronda23.sql`), probada en Postgres 16 local: defecto obligatorio, configurados vs. respaldo por área, restricciones de correo, bitácora y borrado de las cuentas de prueba.
- Pendiente del usuario: asignar el rol Gerente Comercial; enviar a TI `SOLICITUD-CORREO.md`/`DESVIACIONES.md`.

## Ronda 24 (5 de diciembre de 2026) — v1.23.0

- **Correos: solo 4 avisos.** (1) Queja nueva → a.calidad@ y g.tavera@; (2) dictamen ACEPTADO (espera de recolección) → auxcedis@; (3) material enviado a planta → a.calidad@ y g.tavera@; (4) queja cerrada → únicamente la persona que registró la queja (`quejas.creada_por` → `profiles.correo`). Nota de crédito creada y los rechazos ya no generan correo. Sin respaldo por área: un aviso sin destinatarios configurados queda `omitido`.
- **Pantalla Correos** (`correos.html`): muestra solo esos 4 avisos; los tres primeros se administran (agregar/quitar correos @zubex.com.mx) y «Queja cerrada» es fijo. La lista de «últimos avisos» se limita a esos eventos.
- **Base de datos:** migración `20261205120000_ronda24_correos_solo_cuatro_avisos.sql` (= `SQL-ronda24.sql`; requiere la de la ronda 23): inserta los destinatarios iniciales, borra los de los avisos desactivados, reescribe `correo_encolar()`, marca como `omitido` lo pendiente de avisos desactivados y elimina `correo_areas_por_defecto()`. Probada en Postgres 16 local (los 4 casos, creador sin correo = omitido, NC y rechazos no generan cola).
- `SOLICITUD-CORREO.md` actualizado con los 4 eventos y destinatarios.

## Pendientes conocidos

- Activar "Leaked Password Protection" en el dashboard de Supabase (Authentication → Providers) — no se puede hacer por SQL/migración.
- Confirmar en la pantalla **Correos** los destinatarios (se precargan a.calidad@, g.tavera@ y auxcedis@ @zubex.com.mx) antes de conectar el envío real.
- Conectar el envío real de avisos (Outlook/M365); hoy `correos_enviados` solo lleva el registro (`estado_envio = 'simulado'`).
