-- Ronda 16 (10 de noviembre de 2026): cola de envío de correos (patrón "outbox" de la Guía de TI, sección 8.5).
--
-- Qué hace: cada vez que la queja pasa de un departamento a otro se deja un correo PENDIENTE en
-- notificaciones_correo, en la misma transacción que el cambio. Un proceso aparte (Edge Function
-- "enviar-correos") lo manda por Microsoft Graph desde el buzón compartido y marca el resultado.
-- Si Graph falla, la operación de la queja NO se ve afectada (solo se reintenta el correo).
--
-- Remitente: buzón compartido de notificaciones de Zubex (variable MAIL_SENDER de la función), NO la cuenta de quien
-- inició sesión. Destinatarios: usuarios ACTIVOS con el rol del área destino (o que "actúan como" ese rol) y correo
-- @zubex.com.mx. Los correos de las personas viven solo aquí y en profiles; nunca se muestran en la app.
-- Sin datos de clientes en el cuerpo (M7): solo folio y enlace.
--
-- Esta migración no contiene secretos. El secreto de Entra lo carga TI/el responsable en las variables de la función.

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- 1) Tabla de salida --------------------------------------------------------------------------------------------
create table if not exists public.notificaciones_correo (
  id             uuid primary key default gen_random_uuid(),
  clave_unica    text not null unique,            -- 'evento-queja-idDelRegistroOrigen': evita duplicados
  origen_id      uuid,                            -- correos_enviados.id que lo originó
  queja_id       uuid references public.quejas(id) on delete cascade,
  evento         text not null,
  rol_destino    text not null,
  destinatarios  text[] not null default '{}',
  asunto         text not null,
  cuerpo_texto   text not null,                   -- lleva {{URL}}; la función lo sustituye al enviar
  estado         text not null default 'pendiente'
                 check (estado in ('pendiente','enviado','error','omitido','simulado')),
  intentos       int  not null default 0,
  reintentar_despues timestamptz,
  ultimo_error   text,                            -- código de error y request-id, nunca el cuerpo
  creado_en      timestamptz not null default now(),
  enviado_en     timestamptz
);
create index if not exists notificaciones_correo_pendientes_idx
  on public.notificaciones_correo (creado_en) where estado = 'pendiente';

alter table public.notificaciones_correo enable row level security;
alter table public.notificaciones_correo force row level security;
-- Sin políticas para anon/authenticated: solo el rol de servicio (la Edge Function) la toca.
revoke all on public.notificaciones_correo from anon, authenticated;

-- 2) Llave interna para que solo nuestra base pueda despertar a la función (no es el secreto de Entra) ------------
select vault.create_secret(encode(gen_random_bytes(32), 'hex'), 'correo_worker_key', 'Llave interna base de datos -> función enviar-correos')
 where not exists (select 1 from vault.secrets where name = 'correo_worker_key');

create or replace function public.correo_worker_clave_valida(p_clave text)
returns boolean language sql security definer set search_path = public, vault as $$
  select coalesce(p_clave is not null and p_clave = (select decrypted_secret from vault.decrypted_secrets where name = 'correo_worker_key'), false);
$$;
revoke all on function public.correo_worker_clave_valida(text) from public, anon, authenticated;
grant execute on function public.correo_worker_clave_valida(text) to service_role;

-- 3) Plantillas por evento (a quién y qué dice) ----------------------------------------------------------------------
create or replace function public.correo_plantilla(p_evento text, p_folio text)
returns table (rol_destino text, asunto text, cuerpo text) language sql immutable as $$
  select r, '[Quejas de Clientes] Queja ' || p_folio || ': ' || a,
         'Hola,' || E'\n\n' || c || E'\n\nRevísala en: {{URL}}\n\nMensaje automático de Quejas de Clientes. No respondas a este correo.'
  from (values
    ('queja_nueva',              'calidad',   'nueva queja para Calidad',      'Comercial registró la queja con folio ' || p_folio || '. Calidad debe atenderla.'),
    ('en_espera_recoleccion',    'cedis',     'en espera de recolección',      'Calidad aceptó el dictamen de la queja ' || p_folio || '. CEDIS debe recolectar el material.'),
    ('material_enviado_planta',  'calidad',   'material enviado a planta',     'El material de la queja ' || p_folio || ' ya fue enviado a planta. Calidad debe hacer la revisión.'),
    ('nc_creada',                'comercial', 'nota de crédito creada',        'Calidad aceptó la revisión de la queja ' || p_folio || ' y quedó pendiente la nota de crédito.'),
    ('folio_cerrado',            'comercial', 'queja cerrada',                 'La queja ' || p_folio || ' quedó cerrada.'),
    ('rechazada_calidad',        'comercial', 'rechazada por Calidad',         'Calidad rechazó la queja ' || p_folio || '.'),
    ('rechazada_dictamen',       'comercial', 'dictamen rechazado',            'Calidad rechazó la queja ' || p_folio || ' en el dictamen.'),
    ('rechazada_revision',       'comercial', 'revisión rechazada',            'Calidad rechazó la queja ' || p_folio || ' en la revisión.'),
    ('rechazada_nc',             'comercial', 'nota de crédito rechazada',     'CEDIS rechazó la nota de crédito de la queja ' || p_folio || '.')
  ) as t(ev, r, a, c)
  where ev = p_evento;
$$;

-- 4) Despertar a la función (inmediato al encolar y cada 5 minutos para reintentos) ----------------------------------
create or replace function public.correo_despertar_worker()
returns void language plpgsql security definer set search_path = public, vault, net as $$
declare v_clave text;
begin
  select decrypted_secret into v_clave from vault.decrypted_secrets where name = 'correo_worker_key';
  perform net.http_post(
    url := 'https://zxtlnciowqcwhbfbkokv.supabase.co/functions/v1/enviar-correos',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-worker-key', v_clave),
    timeout_milliseconds := 10000);
exception when others then
  null; -- nunca debe romper la operación de la queja; el cron de reintentos lo vuelve a intentar
end;
$$;
revoke all on function public.correo_despertar_worker() from public, anon, authenticated;

create or replace function public.correo_despertar_si_hay_pendientes()
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.notificaciones_correo where estado = 'pendiente' and intentos < 5) then
    perform public.correo_despertar_worker();
  end if;
end;
$$;
revoke all on function public.correo_despertar_si_hay_pendientes() from public, anon, authenticated;

select cron.schedule('correos-reintentos', '*/5 * * * *', $$select public.correo_despertar_si_hay_pendientes()$$);

-- 5) Encolar cuando se registra un evento en correos_enviados --------------------------------------------------------
create or replace function public.correo_encolar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_folio text; v_pl record; v_dest text[]; v_id uuid;
begin
  select folio into v_folio from public.quejas where id = new.queja_id;
  select * into v_pl from public.correo_plantilla(new.evento, coalesce(v_folio, 's/f'));
  if v_pl.rol_destino is null then return new; end if;   -- evento sin correo definido

  select coalesce(array_agg(distinct lower(p.correo)), '{}') into v_dest
  from public.profiles p
  where p.activo
    and p.correo ~* '^[^\s@<>"]+@zubex\.com\.mx$'
    and (p.rol = v_pl.rol_destino
         or exists (select 1 from public.roles r where r.clave = p.rol and v_pl.rol_destino = any (r.actua_como)));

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
$$;
revoke all on function public.correo_encolar() from public, anon, authenticated;

create or replace trigger trg_correo_encolar
  after insert on public.correos_enviados
  for each row execute function public.correo_encolar();

-- 6) Los rechazos no generaban evento: se registran al cambiar el estado de la queja -------------------------------
create or replace function public.avisar_queja_rechazada()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.estado in ('rechazada_calidad','rechazada_dictamen','rechazada_revision','rechazada_nc')
     and new.estado is distinct from old.estado then
    insert into public.correos_enviados (queja_id, evento, destinatarios, mensaje)
    values (new.id, new.estado, array['Comercial'], 'Queja rechazada (' || new.estado || ')');
  end if;
  return new;
end;
$$;
revoke all on function public.avisar_queja_rechazada() from public, anon, authenticated;

create or replace trigger trg_avisar_queja_rechazada
  after update of estado on public.quejas
  for each row execute function public.avisar_queja_rechazada();

-- 7) Funciones que usa la Edge Function (solo rol de servicio) -------------------------------------------------------
create or replace function public.correo_tomar_pendientes(p_limite int default 10)
returns setof public.notificaciones_correo language sql security definer set search_path = public as $$
  update public.notificaciones_correo n
     set intentos = n.intentos + 1, reintentar_despues = now() + interval '5 minutes'
   where n.id in (select id from public.notificaciones_correo
                   where estado = 'pendiente' and intentos < 5
                     and (reintentar_despues is null or reintentar_despues <= now())
                   order by creado_en limit greatest(1, least(p_limite, 20))
                   for update skip locked)
  returning n.*;
$$;

create or replace function public.correo_registrar_resultado(p_id uuid, p_estado text, p_error text default null, p_proveedor text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_n public.notificaciones_correo;
begin
  if p_estado not in ('enviado','simulado','error','pendiente') then raise exception 'Estado inválido'; end if;
  select * into v_n from public.notificaciones_correo where id = p_id for update;
  if not found then return; end if;
  update public.notificaciones_correo
     set estado = case when p_estado = 'pendiente' and v_n.intentos >= 5 then 'error' else p_estado end,
         ultimo_error = left(p_error, 300),
         enviado_en = case when p_estado in ('enviado','simulado') then now() else enviado_en end
   where id = p_id;
  if v_n.origen_id is not null then
    update public.correos_enviados
       set estado_envio = case when p_estado in ('enviado','simulado') then p_estado
                               when p_estado = 'error' or v_n.intentos >= 5 then 'error' else estado_envio end,
           proveedor = coalesce(p_proveedor, proveedor)
     where id = v_n.origen_id;
  end if;
end;
$$;

revoke all on function public.correo_tomar_pendientes(int) from public, anon, authenticated;
revoke all on function public.correo_registrar_resultado(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.correo_tomar_pendientes(int) to service_role;
grant execute on function public.correo_registrar_resultado(uuid, text, text, text) to service_role;
