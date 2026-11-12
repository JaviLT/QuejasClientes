# Desviaciones del estándar de TI

Cada fila: qué, por qué, quién lo decidió, fecha. TI decide en la revisión si las acepta.

| ID | Qué se desvía | Regla | Por qué | Quién lo decidió | Fecha |
|---|---|---|---|---|---|
| D-01 | El backend de correo es una **Edge Function de Supabase** (servicio gratuito en la nube), no un servicio en la VM de Zubex. Supabase pasaría a custodiar el secreto de la identidad que envía correo como Zubex. | Guía de correos M5; estándar de desarrollo (servicios gratuitos / Edge Functions fuera del estándar) | La app completa ya vive en Supabase (páginas + base de datos + autenticación con Microsoft); no existe un backend propio en la VM. | Javi (Felix Javier Leiva Trevino), responsable del desarrollo | 10-nov-2026 |
| D-02 | La app usa Supabase (base de datos, autenticación y almacenamiento) en lugar de PostgreSQL en contenedor dentro de la VM. | R4, R2 | Decisión de arquitectura anterior a la guía de correos; ver docs/BASE-DE-DATOS.md. | Javi | Anterior al 10-nov-2026 |
| D-03 | El código vive en un repositorio de una **cuenta personal de GitHub** (JaviLT/QuejasClientes), no en la organización `zubexdev` con prefijo `lab-`. | R1 | El repositorio ya existía antes de la guía; pendiente moverlo a la organización cuando TI invite al desarrollador. | Javi | 10-nov-2026 |
| D-04 | Existen 3 **cuentas locales de prueba** (usuario y contraseña) en la base de producción y una página `login-pruebas.html` para entrar con ellas. | R7 (autenticación con Entra ID), R14 (usuarios de prueba solo con seed) | Validaciones funcionales pedidas por el responsable. TEMPORAL: se eliminan al terminar las pruebas. Las contraseñas no están en el repo ni en los documentos. | Javi | 12-nov-2026 |

Mitigaciones de D-01: el secreto solo existe como variable de entorno de la función (nunca en el repo ni en chats); la función solo responde a la base de datos (cabecera con llave interna), no recibe destinatarios ni texto de nadie; destinatarios validados contra dominios de Zubex; `MAIL_MODE=mock` prohibido con `APP_ENV=produccion`; fecha de vencimiento del secreto la anota el responsable en su calendario.
