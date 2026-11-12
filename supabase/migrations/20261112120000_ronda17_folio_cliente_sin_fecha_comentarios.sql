-- Ronda 17 (12 de noviembre de 2026)
--  1) quejas.folio_cliente: folio propio del cliente, opcional y aparte del folio automático (quejas.folio no cambia).
--  2) dictamen_medidas.sin_fecha / comentario_fecha: una medida puede quedar sin fecha, con un comentario.
--  3) queja_adjuntos.comentario: comentario opcional sobre cada archivo adjunto.
--  4) queja_dictamen(): guarda los campos nuevos de las medidas.
-- Sin DROP ni DELETE. Los permisos por tabla ya cubren las columnas nuevas; las políticas RLS no cambian.

alter table public.quejas
  add column if not exists folio_cliente text
  constraint quejas_folio_cliente_largo check (folio_cliente is null or char_length(folio_cliente) <= 60);

alter table public.dictamen_medidas
  add column if not exists sin_fecha boolean not null default false,
  add column if not exists comentario_fecha text
  constraint dictamen_medidas_comentario_fecha_largo check (comentario_fecha is null or char_length(comentario_fecha) <= 500);

alter table public.queja_adjuntos
  add column if not exists comentario text
  constraint queja_adjuntos_comentario_largo check (comentario is null or char_length(comentario) <= 500);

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

  insert into public.dictamenes(
    queja_id, tipo_accion, cantidad, desviacion_reportada,
    descripcion_problema, identificacion_causa_raiz, comentarios_medidas, conclusion,
    recibido_por, aceptado, creado_por
  ) values (
    p_id, v_tipo_accion,
    nullif(trim(p_dictamen->>'cantidad'), ''),
    nullif(trim(p_dictamen->>'desviacion_reportada'), ''),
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

  -- Una medida marcada "sin fecha" guarda fecha vacía y su comentario; si trae fecha, el comentario se ignora.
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
