-- 172 · Escáner de Madrid: Fabrik (Humanes de Madrid), 18-12-2026.
--
-- `scan-sync` lee la API pública de fabrikmadrid.com con la fuente `fabrik`
-- dentro del escaneo de Madrid. Sus fiestas pasan solas a la app
-- (`scan_auto_import`), que no repite las que ya llegaron por Ticketclub o RA
-- (mismo día, mismo nombre y misma sala).

ALTER TABLE public.scanned_events DROP CONSTRAINT IF EXISTS scanned_events_source_check;
ALTER TABLE public.scanned_events ADD CONSTRAINT scanned_events_source_check
    CHECK (source = ANY (ARRAY['xceed', 'ra', 'fourvenues', 'ticketclub', 'fever', 'social', 'moli', 'banana', 'texaco',
                               'entradium', 'mlf', 'fabrik']));
