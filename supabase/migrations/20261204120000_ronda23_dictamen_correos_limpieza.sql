-- Ronda 23 (4 de diciembre de 2026) — v1.22.0.
--  1) La desviación reportada del dictamen es OBLIGATORIA (y debe ser un defecto del catálogo).
--  2) Pantalla Correos (solo Admin): quién recibe cada aviso. Tabla correo_destinatarios y correo_encolar() la usa;
--     si un aviso no tiene a nadie configurado, sigue mandándose a las personas activas del área, como antes.
--  3) Se eliminan las 3 cuentas locales de prueba (@zx-procesos.local); no tienen quejas ni movimientos ligados.

-- ============================================================================
-- 1) Dictamen: desviación obligatoria
-- ============================================================================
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
  if v_desviacion is null then
    raise exception 'La desviación reportada es obligatoria';
  end if;
  select d.nombre into v_desviacion from public.catalogo_defectos d
    where d.activo and lower(d.nombre) = lower(v_desviacion);
  if not found then raise exception 'La desviación reportada debe ser un defecto del catálogo'; end if;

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
-- 2) Destinatarios de los avisos por correo
-- ============================================================================
create table if not exists public.correo_destinatarios (
  evento text not null check (evento in ('queja_nueva','en_espera_recoleccion','material_enviado_planta','nc_creada',
                                         'folio_cerrado','rechazada_calidad','rechazada_dictamen','rechazada_revision','rechazada_nc')),
  correo text not null check (correo = lower(correo) and correo ~ '^[^\s@<>"]+@zubex\.com\.mx$'),
  nombre text check (nombre is null or char_length(nombre) <= 80),
  creado_en timestamptz not null default now(),
  primary key (evento, correo)
);
alter table public.correo_destinatarios enable row level security;
drop policy if exists correo_dest_admin on public.correo_destinatarios;
create policy correo_dest_admin on public.correo_destinatarios for all to authenticated
  using (public.mi_rol() = 'admin') with check (public.mi_rol() = 'admin');


-- Nombre legible de cada aviso (para la Bitácora y la pantalla Correos).
create or replace function public.correo_evento_etiqueta(p_evento text)
returns text language sql immutable set search_path = public as $$
  select coalesce((select e from (values
    ('queja_nueva','Queja nueva'), ('en_espera_recoleccion','Dictamen aceptado (espera de recolección)'),
    ('material_enviado_planta','Material enviado a planta'), ('nc_creada','Nota de crédito creada'),
    ('folio_cerrado','Queja cerrada'), ('rechazada_calidad','Rechazada por Calidad'), ('rechazada_dictamen','Dictamen rechazado'),
    ('rechazada_revision','Revisión rechazada'), ('rechazada_nc','Nota de crédito rechazada')) t(k, e) where k = p_evento), p_evento) $$;

-- Bitácora: reconoce los movimientos de correo_destinatarios (módulo "Notificaciones").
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
    when 'roles' then 'Roles' when 'contactos_notificacion' then 'Notificaciones' when 'correo_destinatarios' then 'Notificaciones'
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
    when 'correo_destinatarios' then
      case tg_op
        when 'INSERT' then 'Agregó el correo ' || coalesce(v_row ->> 'correo', '') || ' a los destinatarios del aviso «' || public.correo_evento_etiqueta(v_row ->> 'evento') || '»'
        when 'DELETE' then 'Quitó el correo ' || coalesce(v_row ->> 'correo', '') || ' de los destinatarios del aviso «' || public.correo_evento_etiqueta(v_row ->> 'evento') || '»'
        else 'Editó el destinatario ' || coalesce(v_row ->> 'correo', '') || ' del aviso «' || public.correo_evento_etiqueta(v_row ->> 'evento') || '» (' || v_campos || ')' end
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
revoke all on function public.correo_evento_etiqueta(text) from public, anon;
grant execute on function public.correo_evento_etiqueta(text) to authenticated;

drop trigger if exists trg_bitacora on public.correo_destinatarios;
create trigger trg_bitacora after insert or update or delete on public.correo_destinatarios
  for each row execute function public.bitacora_registrar();

create or replace function public.correo_encolar()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_folio text; v_pl record; v_dest text[]; v_id uuid;
begin
  select folio into v_folio from public.quejas where id = new.queja_id;
  select * into v_pl from public.correo_plantilla(new.evento, coalesce(v_folio, 's/f'));
  if v_pl.rol_destino is null then return new; end if;

  -- 1) Personas que el Admin configuró para este aviso (pantalla Correos).
  select coalesce(array_agg(distinct d.correo), '{}') into v_dest
  from public.correo_destinatarios d
  where d.evento = new.evento;

  -- 2) Si no hay nadie configurado: personas activas del área, como antes.
  if cardinality(v_dest) = 0 then
    select coalesce(array_agg(distinct lower(p.correo)), '{}') into v_dest
    from public.profiles p
    where p.activo
      and p.correo ~* '^[^\s@<>"]+@zubex\.com\.mx$'
      and (p.rol = v_pl.rol_destino
           or exists (select 1 from public.roles r where r.clave = p.rol and v_pl.rol_destino = any (r.actua_como)));
  end if;

  insert into public.notificaciones_correo (clave_unica, origen_id, queja_id, evento, rol_destino, destinatarios, asunto, cuerpo_texto, estado)
  values (new.evento || '-' || coalesce(new.queja_id::text, 'sin-queja') || '-' || new.id::text, new.id, new.queja_id, new.evento,
          v_pl.rol_destino, v_dest, v_pl.asunto, v_pl.cuerpo,
          case when cardinality(v_dest) = 0 then 'omitido' else 'pendiente' end)
  on conflict (clave_unica) do nothing
  returning id into v_id;

  if v_id is not null and cardinality(v_dest) > 0 then
    perform public.correo_despertar_worker();
  end if;
  return new;
end;
$function$;

-- Lo que el Admin ve en la pantalla Correos como "se manda al área" cuando no hay nadie configurado.
create or replace function public.correo_areas_por_defecto()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if public.mi_rol() is distinct from 'admin' then raise exception 'No autorizado'; end if;
  return coalesce((
    select jsonb_object_agg(ev, jsonb_build_object('area', area, 'correos', correos))
    from (
      select t.ev, t.area,
             coalesce((select jsonb_agg(distinct lower(p.correo))
                       from public.profiles p
                       where p.activo and p.correo ~* '^[^\s@<>"]+@zubex\.com\.mx$'
                         and (p.rol = t.area
                              or exists (select 1 from public.roles r where r.clave = p.rol and t.area = any (r.actua_como)))), '[]'::jsonb) as correos
      from (values ('queja_nueva','calidad'), ('en_espera_recoleccion','cedis'), ('material_enviado_planta','calidad'),
                   ('nc_creada','comercial'), ('folio_cerrado','comercial'), ('rechazada_calidad','comercial'),
                   ('rechazada_dictamen','comercial'), ('rechazada_revision','comercial'), ('rechazada_nc','comercial')) as t(ev, area)
    ) x
  ), '{}'::jsonb);
end $function$;
revoke all on function public.correo_areas_por_defecto() from public, anon;
grant execute on function public.correo_areas_por_defecto() to authenticated;

-- ============================================================================
-- 3) Cuentas locales de prueba (sin quejas ni movimientos ligados)
-- ============================================================================
delete from auth.users
 where email in ('cedis@zx-procesos.local','comercial@zx-procesos.local','calidad@zx-procesos.local');
