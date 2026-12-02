-- Actualiza el numero de WhatsApp oficial de la tienda a +57 318 9868331.
-- Aplica a todos los botones de contacto de la tienda (hero, footer, recibo, asesor IA).

update public.store_settings
set whatsapp_number = '573189868331',
    updated_at = now()
where id = 1;

insert into public.store_settings (id, whatsapp_number)
select 1, '573189868331'
where not exists (select 1 from public.store_settings where id = 1);
