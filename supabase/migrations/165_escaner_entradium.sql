-- 165 · Escáner: discotecas que venden en Entradium (12-12-2026)
--
-- Decapolis (Camí de Jesús, 8, Palma) vende en
-- https://entradium.com/es/organizers/decapolis-discoteca. Entradium da 403 a
-- los servidores, así que lo lee el PC (`tools/escaner-entradium.mjs`, fuente
-- `entradium`) y las fiestas pasan solas a la app con `scan_auto_import`.

ALTER TABLE public.scanned_events DROP CONSTRAINT IF EXISTS scanned_events_source_check;
ALTER TABLE public.scanned_events ADD CONSTRAINT scanned_events_source_check
    CHECK (source = ANY (ARRAY['xceed', 'ra', 'fourvenues', 'ticketclub', 'fever', 'social', 'moli', 'banana', 'texaco',
                               'entradium']));
