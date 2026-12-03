-- Ronda 21 (2 de diciembre de 2026) — v1.20.0.
-- Requiere haber aplicado antes la migración de la ronda 20 (20261201170000).
--  1) Rol con "Ve todas las quejas" (roles.ve_todas_quejas) + rol nuevo "Gerente Comercial".
--     Nota: es un filtro de la pantalla. La seguridad de fondo (RLS) de quejas no cambia: todo usuario con sesión puede leerlas.
--  2) Catálogo de defectos (catalogo_defectos, 69 registros) y validación en queja_dictamen():
--     el campo "Desviación reportada" sigue siendo opcional, pero si se escribe debe ser un defecto del catálogo.
--  3) Bitácora (solo Admin): qué, quién y cuándo se movió en la aplicación (movimientos de datos, no inicios de sesión).

-- ============================================================================
-- 1) Gerente Comercial
-- ============================================================================
alter table public.roles add column if not exists ve_todas_quejas boolean not null default false;

insert into public.roles (clave, nombre, pantallas, es_sistema, actua_como, ve_todas_quejas)
values ('gerente_comercial', 'Gerente Comercial',
        array['comercial','quejas_cerradas','graficas']::text[], false, array['comercial']::text[], true)
on conflict (clave) do nothing;

-- ============================================================================
-- 2) Catálogo de defectos
-- ============================================================================
create table if not exists public.catalogo_defectos (
  nombre text primary key check (char_length(btrim(nombre)) between 2 and 80),
  orden integer not null default 0,
  activo boolean not null default true
);
alter table public.catalogo_defectos enable row level security;

drop policy if exists defectos_select on public.catalogo_defectos;
drop policy if exists defectos_admin_insert on public.catalogo_defectos;
drop policy if exists defectos_admin_update on public.catalogo_defectos;
drop policy if exists defectos_admin_delete on public.catalogo_defectos;
create policy defectos_select on public.catalogo_defectos for select using (true);
create policy defectos_admin_insert on public.catalogo_defectos for insert with check (public.mi_rol() = 'admin');
create policy defectos_admin_update on public.catalogo_defectos for update using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');
create policy defectos_admin_delete on public.catalogo_defectos for delete using (public.mi_rol() = 'admin');

insert into public.catalogo_defectos (nombre, orden) values
  ('Ajustes', 10),
  ('Ancho Plano', 20),
  ('Apagones', 30),
  ('Arranque de línea', 40),
  ('Arrugas', 50),
  ('Atorones', 60),
  ('Bloqueo', 70),
  ('Bobina floja', 80),
  ('Bolsa para empaquetar', 90),
  ('Brincos', 100),
  ('Cambio de bobina', 110),
  ('Cambio de fórmula', 120),
  ('Cambio de medida', 130),
  ('Colilla', 140),
  ('Contaminación', 150),
  ('Contaminación por pigmento', 160),
  ('Correctivo', 170),
  ('Corte de Agua', 180),
  ('Costilla', 190),
  ('Descalibre', 200),
  ('Desestabilidad', 210),
  ('Desfase', 220),
  ('Deslamine', 230),
  ('Desprendimiento de tinta', 240),
  ('Diferencia de inventarios', 250),
  ('Diseño', 260),
  ('Efecto pañal', 270),
  ('Falla de materia prima', 280),
  ('Falta de personal', 290),
  ('Grabados', 300),
  ('Grumos', 310),
  ('Impresión porosa', 320),
  ('Limpieza de Pigmento', 330),
  ('Lote', 340),
  ('Mal embobinado', 350),
  ('Mal punteado', 360),
  ('Mal sello', 370),
  ('Mala aplicación de barniz', 380),
  ('Manchas', 390),
  ('Marcas de agua', 400),
  ('Marcas en pelicula', 410),
  ('Material opaco', 420),
  ('Medición de atributos', 430),
  ('Medida equivocada', 440),
  ('Micro pinchadura', 450),
  ('Olanuda', 460),
  ('Parches', 470),
  ('Paro de línea', 480),
  ('Piquetes/rajas', 490),
  ('Plastas', 500),
  ('Preventivo', 510),
  ('Pruebas', 520),
  ('Punción', 530),
  ('Refilado', 540),
  ('Registro', 550),
  ('Remisiones', 560),
  ('Remosqueo', 570),
  ('Repinte', 580),
  ('Reventones', 590),
  ('Sello débil', 600),
  ('Sello equivocado', 610),
  ('Sello quemado', 620),
  ('Semi bloqueo', 630),
  ('Sin impresión', 640),
  ('Sobrantes', 650),
  ('Tonalidad', 660),
  ('Variación de medida', 670),
  ('Variación de peso', 680),
  ('Otros', 690)
on conflict (nombre) do nothing;

-- Dictamen: la desviación reportada, si se captura, debe ser un defecto del catálogo (se guarda con su escritura oficial).
create or replace function public.queja_dictamen(p_id uuid, p_dictamen jsonb, p_aceptar boolean)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_q public.quejas;
  v_dictamen_id uuid;
  v_tipo_accion text;
  v_descripcion text;
  v_desviacion text;
begin
  if not public.rol_en(array['calidad','admin']) then raise exception 'No autorizado'; end if;
  select * into v_q from public.quejas where id = p_id and estado = 'dictamen_pendiente' for update;
  if not found then raise exception 'Estado inválido para esta acción'; end if;

  v_tipo_accion := p_dictamen->>'tipo_accion';
  v_descripcion := p_dictamen->>'descripcion_problema';
  if v_tipo_accion not in ('correctiva','preventiva') then
    raise exception 'tipo_accion inválido';
  end if;
  if coalesce(trim(v_descripcion), '') = '' then
    raise exception 'La descripción del problema es obligatoria';
  end if;

  v_desviacion := nullif(trim(p_dictamen->>'desviacion_reportada'), '');
  if v_desviacion is not null then
    select d.nombre into v_desviacion from public.catalogo_defectos d
      where d.activo and lower(d.nombre) = lower(v_desviacion);
    if not found then raise exception 'La desviación reportada debe ser un defecto del catálogo'; end if;
  end if;

  insert into public.dictamenes(
    queja_id, tipo_accion, cantidad, desviacion_reportada,
    descripcion_problema, identificacion_causa_raiz, comentarios_medidas, conclusion,
    recibido_por, aceptado, creado_por
  ) values (
    p_id, v_tipo_accion,
    nullif(trim(p_dictamen->>'cantidad'), ''),
    v_desviacion,
    v_descripcion,
    nullif(trim(p_dictamen->>'identificacion_causa_raiz'), ''),
    nullif(trim(p_dictamen->>'comentarios_medidas'), ''),
    nullif(trim(p_dictamen->>'conclusion'), ''),
    nullif(trim(p_dictamen->>'recibido_por'), ''),
    p_aceptar,
    auth.uid()
  )
  returning id into v_dictamen_id;

  insert into public.dictamen_equipo(dictamen_id, nombre, puesto, orden)
  select v_dictamen_id, trim(elem->>'nombre'), nullif(trim(elem->>'puesto'), ''), (ord - 1)::int
  from jsonb_array_elements(coalesce(p_dictamen->'equipo', '[]'::jsonb)) with ordinality as t(elem, ord)
  where coalesce(trim(elem->>'nombre'), '') <> '';

  insert into public.dictamen_medidas(dictamen_id, medida, responsable, fecha, sin_fecha, comentario_fecha, orden)
  select v_dictamen_id, trim(elem->>'medida'), nullif(trim(elem->>'responsable'), ''),
         case when coalesce((elem->>'sin_fecha')::boolean, false) then null else nullif(trim(elem->>'fecha'), '')::date end,
         coalesce((elem->>'sin_fecha')::boolean, false),
         case when coalesce((elem->>'sin_fecha')::boolean, false) then nullif(left(trim(elem->>'comentario_fecha'), 500), '') else null end,
         (ord - 1)::int
  from jsonb_array_elements(coalesce(p_dictamen->'medidas', '[]'::jsonb)) with ordinality as t(elem, ord)
  where coalesce(trim(elem->>'medida'), '') <> '';

  insert into public.tempos(queja_id, etiqueta, inicio, fin, texto, resultado, registrado_por)
    values (p_id, 'Dictamen', v_q.tempo_activo_desde, now(),
            coalesce(nullif(trim(p_dictamen->>'conclusion'), ''), v_descripcion),
            case when p_aceptar then 'aceptado' else 'rechazado' end, auth.uid());

  if p_aceptar then
    update public.quejas set estado = 'espera_recoleccion', tempo_activo_desde = now(), tempo_label_activo = 'Espera de recolección'
      where id = p_id;
    insert into public.correos_enviados(queja_id, evento, destinatarios, mensaje)
      values (p_id, 'en_espera_recoleccion', array['Calidad','CEDIS','Comercial','Josué','Fili'], 'En espera de recolección');
  else
    update public.quejas set estado = 'rechazada_dictamen', tempo_activo_desde = null, tempo_label_activo = null
      where id = p_id;
  end if;
end $function$;

-- ============================================================================
-- 3) Bitácora (solo Admin)
-- ============================================================================
create table if not exists public.bitacora (
  id bigint generated always as identity primary key,
  ocurrido_en timestamptz not null default now(),
  usuario_id uuid,
  usuario_nombre text not null,
  usuario_correo text,
  usuario_rol text,
  modulo text not null,
  accion text not null check (accion in ('crear','editar','eliminar')),
  tabla text not null,
  registro_id text,
  queja_id uuid,
  folio text,
  resumen text not null,
  detalle jsonb
);
create index if not exists bitacora_fecha_idx on public.bitacora (ocurrido_en desc, id desc);
create index if not exists bitacora_usuario_idx on public.bitacora (usuario_id);
create index if not exists bitacora_queja_idx on public.bitacora (queja_id);

alter table public.bitacora enable row level security;
drop policy if exists bitacora_select_admin on public.bitacora;
create policy bitacora_select_admin on public.bitacora for select to authenticated
  using (public.rol_en(array['admin']));
-- Nadie escribe desde la aplicación: solo los disparadores (security definer).
revoke all on public.bitacora from anon, authenticated;
grant select on public.bitacora to authenticated;

-- Recorta textos largos para que la bitácora no engorde la base.
create or replace function public.bitacora_recortar(j jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select coalesce(jsonb_object_agg(
           key,
           case when jsonb_typeof(value) = 'string' and char_length(value #>> '{}') > 300
                then to_jsonb(left(value #>> '{}', 300) || '…') else value end), '{}'::jsonb)
  from jsonb_each(coalesce(j, '{}'::jsonb));
$$;

create or replace function public.bitacora_registrar()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_row jsonb;
  v_cambios jsonb := '{}'::jsonb;
  v_accion text;
  v_modulo text;
  v_resumen text;
  v_queja uuid;
  v_folio text;
  v_uid uuid := auth.uid();
  v_nombre text;
  v_correo text;
  v_rol text;
  v_et_old text;
  v_et_new text;
  v_campos text;
  v_detalle jsonb;
begin
  v_row := coalesce(v_new, v_old);
  v_accion := case tg_op when 'INSERT' then 'crear' when 'UPDATE' then 'editar' else 'eliminar' end;

  if tg_op = 'UPDATE' then
    select coalesce(jsonb_object_agg(n.key, jsonb_build_object('antes', v_old -> n.key, 'despues', n.value)), '{}'::jsonb)
      into v_cambios
      from jsonb_each(v_new) n
      where n.value is distinct from (v_old -> n.key);
    if tg_table_name = 'quejas' then
      v_cambios := v_cambios - 'tempo_activo_desde' - 'tempo_label_activo';
    end if;
    if v_cambios = '{}'::jsonb then return null; end if;
    select string_agg(k, ', ' order by k) into v_campos from jsonb_object_keys(v_cambios) k;
  end if;

  v_modulo := case tg_table_name
    when 'quejas' then 'Quejas' when 'dictamenes' then 'Calidad' when 'recolecciones' then 'CEDIS'
    when 'queja_adjuntos' then 'Archivos' when 'profiles' then 'Usuarios' when 'correos_autorizados' then 'Usuarios'
    when 'roles' then 'Roles' when 'contactos_notificacion' then 'Notificaciones'
    else 'Catálogos' end;

  v_queja := case tg_table_name
    when 'quejas' then (v_row ->> 'id')::uuid
    when 'dictamenes' then (v_row ->> 'queja_id')::uuid
    when 'recolecciones' then (v_row ->> 'queja_id')::uuid
    when 'queja_adjuntos' then (v_row ->> 'queja_id')::uuid
    else null end;
  if v_queja is not null then
    if tg_table_name = 'quejas' then v_folio := v_row ->> 'folio';
    else select q.folio into v_folio from public.quejas q where q.id = v_queja; end if;
    -- Borrado en cascada de una queja: ya queda registrado con la queja, no se repite por cada hijo.
    if tg_op = 'DELETE' and tg_table_name <> 'quejas' and v_folio is null then return null; end if;
  end if;

  v_resumen := case tg_table_name
    when 'quejas' then
      case tg_op
        when 'INSERT' then 'Creó la queja ' || coalesce(v_row ->> 'folio', '') || ' (' || coalesce(v_row ->> 'cliente', 'sin cliente') || ')'
        when 'DELETE' then 'Eliminó la queja ' || coalesce(v_row ->> 'folio', '')
        else
          case when v_cambios ? 'estado' then
            'Cambió la etapa de la queja ' || coalesce(v_row ->> 'folio', '')
          else 'Editó los datos de la queja ' || coalesce(v_row ->> 'folio', '') || ' (' || v_campos || ')' end
      end
    when 'dictamenes' then
      case tg_op
        when 'INSERT' then 'Registró el dictamen de la queja ' || coalesce(v_folio, '') || ' (' ||
                           case when (v_row ->> 'aceptado')::boolean then 'aceptado' else 'rechazado' end || ')'
        when 'DELETE' then 'Eliminó el dictamen de la queja ' || coalesce(v_folio, '')
        else 'Editó el dictamen de la queja ' || coalesce(v_folio, '') || ' (' || v_campos || ')' end
    when 'recolecciones' then
      case tg_op
        when 'INSERT' then 'Generó el folio de recolección ' || coalesce(v_row ->> 'folio', '') || ' de la queja ' || coalesce(v_folio, '')
        when 'DELETE' then 'Eliminó la recolección ' || coalesce(v_row ->> 'folio', '')
        else case when v_cambios ? 'enviado_en' then 'Envió el material a planta (recolección ' || coalesce(v_row ->> 'folio', '') || ', queja ' || coalesce(v_folio, '') || ')'
                  else 'Editó la recolección ' || coalesce(v_row ->> 'folio', '') || ' (' || v_campos || ')' end
      end
    when 'queja_adjuntos' then
      case tg_op
        when 'INSERT' then 'Subió el archivo «' || coalesce(v_row ->> 'nombre_archivo', '') || '» a la queja ' || coalesce(v_folio, '')
        when 'DELETE' then 'Eliminó el archivo «' || coalesce(v_row ->> 'nombre_archivo', '') || '» de la queja ' || coalesce(v_folio, '')
        else 'Editó el archivo «' || coalesce(v_row ->> 'nombre_archivo', '') || '» de la queja ' || coalesce(v_folio, '') || ' (' || v_campos || ')' end
    when 'profiles' then
      case tg_op
        when 'INSERT' then 'Se registró el usuario ' || coalesce(v_row ->> 'nombre_completo', v_row ->> 'correo', '') || ' (rol ' || coalesce(v_row ->> 'rol', '') || ')'
        when 'DELETE' then 'Eliminó al usuario ' || coalesce(v_row ->> 'nombre_completo', v_row ->> 'correo', '')
        else 'Editó al usuario ' || coalesce(v_row ->> 'nombre_completo', v_row ->> 'correo', '') || ' (' || v_campos || ')' end
    when 'correos_autorizados' then
      case tg_op
        when 'INSERT' then 'Autorizó el correo ' || coalesce(v_row ->> 'correo', '') || ' con rol ' || coalesce(v_row ->> 'rol', '')
        when 'DELETE' then 'Quitó la autorización del correo ' || coalesce(v_row ->> 'correo', '')
        else 'Editó la autorización del correo ' || coalesce(v_row ->> 'correo', '') || ' (' || v_campos || ')' end
    when 'roles' then
      case tg_op
        when 'INSERT' then 'Creó el rol «' || coalesce(v_row ->> 'nombre', '') || '»'
        when 'DELETE' then 'Eliminó el rol «' || coalesce(v_row ->> 'nombre', '') || '»'
        else 'Editó el rol «' || coalesce(v_row ->> 'nombre', '') || '» (' || v_campos || ')' end
    when 'contactos_notificacion' then
      case tg_op
        when 'INSERT' then 'Agregó el contacto de notificación ' || coalesce(v_row ->> 'nombre', '')
        when 'DELETE' then 'Eliminó el contacto de notificación ' || coalesce(v_row ->> 'nombre', '')
        else 'Editó el contacto de notificación ' || coalesce(v_row ->> 'nombre', '') || ' (' || v_campos || ')' end
    else
      case tg_op
        when 'INSERT' then 'Agregó «' || coalesce(v_row ->> 'etiqueta', v_row ->> 'nombre', v_row ->> 'clave', '') || '» al catálogo ' || replace(replace(tg_table_name, 'catalogo_', ''), '_', ' ')
        when 'DELETE' then 'Quitó «' || coalesce(v_row ->> 'etiqueta', v_row ->> 'nombre', v_row ->> 'clave', '') || '» del catálogo ' || replace(replace(tg_table_name, 'catalogo_', ''), '_', ' ')
        else 'Editó «' || coalesce(v_row ->> 'etiqueta', v_row ->> 'nombre', v_row ->> 'clave', '') || '» del catálogo ' || replace(replace(tg_table_name, 'catalogo_', ''), '_', ' ') || ' (' || v_campos || ')' end
  end;

  -- Cambio de etapa: se muestra con los nombres legibles de las etapas.
  if tg_table_name = 'quejas' and tg_op = 'UPDATE' and v_cambios ? 'estado' then
    select e.etiqueta into v_et_old from public.catalogo_estados e where e.clave = v_old ->> 'estado';
    select e.etiqueta into v_et_new from public.catalogo_estados e where e.clave = v_new ->> 'estado';
    v_resumen := v_resumen || ': «' || coalesce(v_et_old, v_old ->> 'estado') || '» → «' || coalesce(v_et_new, v_new ->> 'estado') || '»';
  end if;

  v_detalle := case tg_op when 'UPDATE' then public.bitacora_recortar(v_cambios)
                          else public.bitacora_recortar(v_row) end;

  if v_uid is not null then
    select p.nombre_completo, p.correo, p.rol into v_nombre, v_correo, v_rol from public.profiles p where p.id = v_uid;
  end if;

  insert into public.bitacora(usuario_id, usuario_nombre, usuario_correo, usuario_rol, modulo, accion, tabla,
                              registro_id, queja_id, folio, resumen, detalle)
  values (v_uid,
          coalesce(v_nombre, v_correo, case when v_uid is null then 'Sistema' else 'Usuario desconocido' end),
          v_correo, v_rol, v_modulo, v_accion, tg_table_name,
          coalesce(v_row ->> 'id', v_row ->> 'clave', v_row ->> 'correo', v_row ->> 'nombre'),
          v_queja, v_folio, v_resumen, v_detalle);
  return null;
exception when others then
  -- La bitácora nunca debe impedir la operación real.
  raise warning 'bitacora_registrar: %', sqlerrm;
  return null;
end $$;
revoke all on function public.bitacora_registrar() from public, anon, authenticated;
revoke all on function public.bitacora_recortar(jsonb) from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['quejas','dictamenes','recolecciones','queja_adjuntos','profiles','roles',
                           'correos_autorizados','contactos_notificacion',
                           'catalogo_defectos','catalogo_tipos_queja','catalogo_estados']
  loop
    execute format('drop trigger if exists trg_bitacora on public.%I', t);
    execute format('create trigger trg_bitacora after insert or update or delete on public.%I
                    for each row execute function public.bitacora_registrar()', t);
  end loop;
end $$;
