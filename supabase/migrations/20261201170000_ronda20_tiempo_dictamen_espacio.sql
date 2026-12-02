-- Ronda 20 (1 de diciembre de 2026) — v1.19.0. Registro de lo aplicado.
--  1) Nueva pantalla asignable "tiempo_dictamen" (Tiempo de dictamen).
--  2) "Tiempos" pasa a ser solo de Admin: se quita de los demás roles. El valor 'tiempos' se deja en el check
--     porque el rol Administrador (protegido por trigger, no se modifica) lo trae; la app le da sus pantallas por código.
--  3) Uso de espacio de Supabase para la sección del Administrador: historial diario + función admin_uso_espacio().

alter table public.roles drop constraint roles_pantallas_check;
alter table public.roles add constraint roles_pantallas_check
  check (pantallas <@ array['comercial','calidad','cedis','tiempos','quejas_cerradas','graficas','tiempo_dictamen']::text[]);

update public.roles set pantallas = array_remove(pantallas, 'tiempos') where clave <> 'admin';

create table if not exists public.uso_espacio_historial (
  fecha date primary key,
  db_bytes bigint not null,
  storage_bytes bigint not null,
  archivos integer not null,
  registrado_en timestamptz not null default now()
);
alter table public.uso_espacio_historial enable row level security;
drop policy if exists uso_espacio_select on public.uso_espacio_historial;
create policy uso_espacio_select on public.uso_espacio_historial for select to authenticated
  using (public.rol_en(array['admin']));

-- Foto del espacio usado hoy (una fila por día; si ya existe la de hoy, la actualiza).
create or replace function public.registrar_uso_espacio()
returns void
language plpgsql
security definer
set search_path = public, storage
as $$
begin
  insert into public.uso_espacio_historial(fecha, db_bytes, storage_bytes, archivos)
  select current_date,
         pg_database_size(current_database()),
         coalesce(sum((metadata->>'size')::bigint), 0),
         count(*)::int
  from storage.objects
  on conflict (fecha) do update
    set db_bytes = excluded.db_bytes, storage_bytes = excluded.storage_bytes,
        archivos = excluded.archivos, registrado_en = now();
end $$;
revoke all on function public.registrar_uso_espacio() from public, anon, authenticated;

-- Datos para la sección "Espacio en Supabase" del Administrador (solo Admin).
create or replace function public.admin_uso_espacio()
returns jsonb
language plpgsql
security definer
set search_path = public, storage
as $$
declare v jsonb;
begin
  if not public.rol_en(array['admin']) then raise exception 'No autorizado'; end if;
  perform public.registrar_uso_espacio();
  select jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'storage_bytes', (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects),
    'archivos', (select count(*) from storage.objects),
    'primer_archivo', (select min(created_at) from storage.objects),
    'proyecto_creado', (select min(fecha) from public.uso_espacio_historial),
    'historial', coalesce((select jsonb_agg(jsonb_build_object('fecha', fecha, 'db_bytes', db_bytes, 'storage_bytes', storage_bytes, 'archivos', archivos) order by fecha)
                           from public.uso_espacio_historial), '[]'::jsonb),
    'archivos_por_mes', coalesce((select jsonb_agg(jsonb_build_object('mes', mes, 'bytes', bytes, 'archivos', n) order by mes)
                                  from (select to_char(created_at, 'YYYY-MM') as mes, sum((metadata->>'size')::bigint) as bytes, count(*) as n
                                        from storage.objects group by 1) m), '[]'::jsonb),
    'tablas', coalesce((select jsonb_agg(jsonb_build_object('tabla', t.relname, 'bytes', t.bytes) order by t.bytes desc)
                        from (select c.relname, pg_total_relation_size(c.oid) as bytes
                              from pg_class c join pg_namespace n on n.oid = c.relnamespace
                              where n.nspname = 'public' and c.relkind = 'r'
                              order by 2 desc limit 6) t), '[]'::jsonb)
  ) into v;
  return v;
end $$;
revoke all on function public.admin_uso_espacio() from public, anon;
grant execute on function public.admin_uso_espacio() to authenticated;

-- Foto diaria automática (06:00 UTC) para poder calcular qué tan rápido crece la base de datos.
select cron.schedule('uso-espacio-diario', '0 6 * * *', 'select public.registrar_uso_espacio()');
select public.registrar_uso_espacio();
