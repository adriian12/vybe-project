-- 163 · Escáner de Mallorca: Banana Club (Alcúdia y Cala Ratjada).
--
-- `scan-sync` lee bananaclub.es con la fuente `banana` dentro del escaneo de
-- Palma (cron `fiestea-escaner-palma`) y sus fiestas pasan solas a la app con
-- `scan_auto_import`. Llevan su propia localidad (Alcúdia o Cala Ratjada), así
-- que la región de `scan_auto_import` tiene que reconocerlas.

ALTER TABLE public.scanned_events DROP CONSTRAINT IF EXISTS scanned_events_source_check;
ALTER TABLE public.scanned_events ADD CONSTRAINT scanned_events_source_check
    CHECK (source = ANY (ARRAY['xceed', 'ra', 'fourvenues', 'ticketclub', 'fever', 'social', 'moli', 'banana']));

-- La región: las localidades de Mallorca de las discotecas que se escanean.
-- Se parchea la definición viva para no copiar la función entera.
DO $$
DECLARE
    v_def TEXT := pg_get_functiondef('public.scan_auto_import(text[])'::regprocedure);
BEGIN
    IF position('cala ratjada' IN v_def) = 0 THEN
        v_def := replace(v_def,
            'WHEN ''palma'' THEN ''Illes Balears''',
            'WHEN ''palma'' THEN ''Illes Balears''
                    WHEN ''alcúdia'' THEN ''Illes Balears''
                    WHEN ''cala ratjada'' THEN ''Illes Balears''');
        IF position('cala ratjada' IN v_def) = 0 THEN
            RAISE EXCEPTION 'scan_auto_import: no se encontró la región de Palma';
        END IF;
        EXECUTE v_def;
    END IF;
END;
$$;
