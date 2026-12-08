-- 160 · Escáner de Palma: Es Molí d'es Comte (08-12-2026)
--
-- Es Molí d'es Comte (Carrer del Molí del Comte, 44, Palma) pone sus fiestas en
-- https://www.molidescomte.com/entradas/ (WordPress, compra en Fourvenues o
-- Entradium). `scan-sync` las lee con la fuente `moli` y pasan solas a la app
-- con `scan_auto_import`, igual que las de Social Club (migración 159).

ALTER TABLE public.scanned_events DROP CONSTRAINT IF EXISTS scanned_events_source_check;
ALTER TABLE public.scanned_events ADD CONSTRAINT scanned_events_source_check
    CHECK (source = ANY (ARRAY['xceed', 'ra', 'fourvenues', 'ticketclub', 'fever', 'social', 'moli']));
