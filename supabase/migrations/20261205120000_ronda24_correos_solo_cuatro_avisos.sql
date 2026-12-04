-- Ronda 24 (5 de diciembre de 2026) — v1.23.0.
-- Correos: solo se envían avisos en 4 momentos, con destinatarios fijos:
--   1) Queja nueva (al registrarla)        → a.calidad@ y g.tavera@ (configurables en la pantalla Correos)
--   2) Dictamen ACEPTADO (espera de recolección) → auxcedis@ (configurable)
--   3) Material enviado a planta           → a.calidad@ y g.tavera@ (configurables)
--   4) Queja cerrada                       → únicamente a la persona que registró la queja
-- Los demás avisos (nota de crédito creada, rechazos) ya no generan correo. Sin respaldo por área: si un aviso
-- no tiene destinatarios configurados, queda "omitido".

-- 1) Destinatarios iniciales (no pisa lo que el Admin ya haya capturado) -----------------------------------------
insert into public.correo_destinatarios (evento, correo, nombre) values
  ('queja_nueva',             'a.calidad@zubex.com.mx', null),
  ('queja_nueva',             'g.tavera@zubex.com.mx',  null),
  ('en_espera_recoleccion',   'auxcedis@zubex.com.mx',  null),
  ('material_enviado_planta', 'a.calidad@zubex.com.mx', null),
  ('material_enviado_planta', 'g.tavera@zubex.com.mx',  null)
on conflict (evento, correo) do nothing;

-- Los avisos que ya no se mandan no deben conservar destinatarios (evita confusión en la pantalla).
delete from public.correo_destinatarios
 where evento in ('nc_creada','folio_cerrado','rechazada_calidad','rechazada_dictamen','rechazada_revision','rechazada_nc');

-- 2) Cola: solo 4 eventos; folio_cerrado va a quien registró la queja ----------------------------------------------
create or replace function public.correo_encolar()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_folio text; v_pl record; v_dest text[]; v_id uuid; v_creador text;
begin
  -- Solo estos avisos generan correo.
  if new.evento not in ('queja_nueva','en_espera_recoleccion','material_enviado_planta','folio_cerrado') then
    return new;
  end if;

  select folio into v_folio from public.quejas where id = new.queja_id;
  select * into v_pl from public.correo_plantilla(new.evento, coalesce(v_folio, 's/f'));
  if v_pl.rol_destino is null then return new; end if;

  if new.evento = 'folio_cerrado' then
    -- Únicamente la persona que registró (levantó) la queja.
    select lower(p.correo) into v_creador
    from public.quejas q join public.profiles p on p.id = q.creada_por
    where q.id = new.queja_id;
    v_dest := case when v_creador ~ '^[^\s@<>"]+@zubex\.com\.mx$' then array[v_creador] else '{}'::text[] end;
  else
    -- Correos que el Admin configuró para este aviso (pantalla Correos). Sin respaldo por área.
    select coalesce(array_agg(distinct d.correo), '{}') into v_dest
    from public.correo_destinatarios d
    where d.evento = new.evento;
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
revoke all on function public.correo_encolar() from public, anon, authenticated;

-- 3) Lo que estaba en cola de avisos que ya no se mandan, no se envía ---------------------------------------------
update public.notificaciones_correo
   set estado = 'omitido', ultimo_error = 'Aviso desactivado (ronda 24)'
 where estado = 'pendiente'
   and evento not in ('queja_nueva','en_espera_recoleccion','material_enviado_planta','folio_cerrado');

-- 4) Ya no hay "respaldo por área": se retira la función que la pantalla Correos usaba para mostrarlo ---------------
drop function if exists public.correo_areas_por_defecto();
