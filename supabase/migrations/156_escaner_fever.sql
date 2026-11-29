-- Escáner: nueva fuente «fever» (feverup.com, categoría de vida nocturna de
-- cada ciudad). La lee `scan-sync`.
ALTER TABLE public.scanned_events DROP CONSTRAINT IF EXISTS scanned_events_source_check;
ALTER TABLE public.scanned_events
    ADD CONSTRAINT scanned_events_source_check CHECK (source IN ('xceed', 'ra', 'fourvenues', 'ticketclub', 'fever'));
