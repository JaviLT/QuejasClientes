-- Ronda 16: el aviso de seguridad pedía fijar el search_path de la plantilla de correos.
alter function public.correo_plantilla(text, text) set search_path = public;
