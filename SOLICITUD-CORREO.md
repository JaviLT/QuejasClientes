Solicitud de integración de correo (Microsoft Graph)

> Solicitud lista para enviar a TI por Teams (10 de noviembre de 2026). NO incluye ningún secreto.

1. Aplicativo y repositorio:
   Quejas de Clientes (ZX Procesos). Repositorio: https://github.com/JaviLT/QuejasClientes (cuenta personal; ver DESVIACIONES.md, D-03). Una sola app: páginas estáticas + base de datos Supabase.
2. Responsable funcional (persona del negocio): Felix Javier Leiva Trevino
3. Desarrollador(es): Felix Javier Leiva Trevino
4. Entorno:  [ ] Desarrollo   [x] Producción   (hoy en pruebas reales con cuentas propias; el envío se prueba en modo simulado MAIL_MODE=mock)
5. Dónde correrá el backend:
   [ ] VM de Zubex
   [ ] Equipo de desarrollo
   [x] Servicio gratuito en la nube: **Supabase (Edge Function `enviar-correos`)** — anotado en DESVIACIONES.md (D-01, regla M5).
6. Clasificación de datos de la app (0 / 1 / 2): **2** (la app guarda nombre de cliente, producto y lote de las quejas). El **correo no lleva datos del cliente**: solo folio de la queja y un enlace con identificador opaco (M7).
7. Eventos que disparan correos (una línea por regla de negocio):
   - Queja nueva registrada por Comercial -> usuarios activos del área Calidad -> una vez por queja
   - Dictamen aceptado (en espera de recolección) -> usuarios activos del área CEDIS -> una vez por queja
   - Material enviado a planta -> usuarios activos del área Calidad -> una vez por queja
   - Nota de crédito creada -> usuarios activos del área Comercial -> una vez por queja
   - Queja cerrada -> usuarios activos del área Comercial -> una vez por queja
   - Rechazo en cualquier etapa (calidad, dictamen, revisión, nota de crédito) -> usuarios activos del área Comercial -> una vez por rechazo
   (Los destinatarios salen de la propia app: personas con el rol del área. Solo se aceptan direcciones @zubex.com.mx.)
8. Volumen estimado: correos por día **30** (hasta 5 quejas nuevas al día, unos 5 o 6 correos por queja)  /  máximo en un minuto **5**
   Referencia técnica: un correo por cambio de etapa, con las personas del área en un solo mensaje (tope de 20 destinatarios por correo); 5 reintentos máximo, sin ciclos infinitos; envío de a 10 correos por corrida.
9. Destinatarios:  [x] Solo dominios de Zubex (zubex.com.mx, zubex.com)   [ ] Incluye externos
10. ¿El correo contendrá datos personales, financieros o de SAP?: No. Solo folio y enlace.
11. ¿Necesita adjuntos?: No.
12. Fecha en que lo necesitas: lo antes posible

Registro que se solicita (resumen técnico):
- Registro de aplicación propio de este aplicativo (M2), distinto del de "App Quejas" que se usa para el inicio de sesión.
- Permiso Mail.Send de tipo Aplicación, restringido en Exchange al buzón remitente notifications@zubex.com.mx.
- Entrega esperada: ENTREGA-CORREO.md (TENANT_ID, CLIENT_ID, MAIL_SENDER, vencimiento, límites) y, por canal privado aparte, el Valor del secreto.

Cómo se cargará el secreto (sin pasar por el chat ni por el repo): el responsable lo escribe directamente en Supabase → Edge Functions → Secrets (ENTRA_TENANT_ID, ENTRA_MAIL_CLIENT_ID, ENTRA_MAIL_CLIENT_SECRET, MAIL_SENDER, APP_URL; y deja MAIL_MODE vacío/eliminado en producción).

Qué ya está construido y probado sin credenciales: cola de salida con clave única, validación de destinatarios en el servidor, modo simulado, registro de cada envío sin cuerpo ni tokens (ver DESVIACIONES.md y docs/BASE-DE-DATOS.md, "Ronda 16").
