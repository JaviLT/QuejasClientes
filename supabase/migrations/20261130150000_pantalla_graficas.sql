-- Ronda 17 (30 de noviembre de 2026): nueva pantalla "Gráficas", visible para todos los roles. Registro de lo aplicado.
-- El rol Administrador está protegido por el trigger proteger_roles (no se modifica); la app le agrega
-- esta pantalla por código (pantallasDePerfil en assets/js/pantallas.js).
alter table public.roles drop constraint roles_pantallas_check;
alter table public.roles add constraint roles_pantallas_check
  check (pantallas <@ array['comercial','calidad','cedis','tiempos','quejas_cerradas','graficas']::text[]);
update public.roles set pantallas = array_append(pantallas, 'graficas')
  where clave <> 'admin' and not ('graficas' = any(pantallas));
