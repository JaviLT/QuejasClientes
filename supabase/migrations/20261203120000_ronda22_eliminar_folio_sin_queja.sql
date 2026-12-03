-- Ronda 22 (3 de diciembre de 2026) — v1.21.0.
-- Administrador puede eliminar un folio de recolección que NO tiene queja asociada.
-- Solo Admin, y solo si queja_id es null (los folios ligados a una queja se conservan; la queja los desliga al borrarse).
-- La eliminación queda en la Bitácora (disparador trg_bitacora de recolecciones).

create or replace function public.recoleccion_eliminar(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_r public.recolecciones;
begin
  if coalesce(public.mi_rol(), '') <> 'admin' then raise exception 'No autorizado'; end if;
  select * into v_r from public.recolecciones where id = p_id for update;
  if not found then raise exception 'El folio no existe'; end if;
  if v_r.queja_id is not null then raise exception 'Este folio tiene una queja asociada; no se puede eliminar desde aquí'; end if;
  delete from public.recolecciones where id = p_id;
end $$;
revoke all on function public.recoleccion_eliminar(uuid) from public, anon;
grant execute on function public.recoleccion_eliminar(uuid) to authenticated;
