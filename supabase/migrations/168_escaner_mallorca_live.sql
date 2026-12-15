-- 168 · Escáner de Mallorca: Mallorca Live Festival (Calvià), 15-12-2026.
--
-- `scan-sync` lee mallorcalivefestival.com con la fuente `mlf` dentro del
-- escaneo de Palma: una fiesta por día del festival, con su line-up. Pasan
-- solas a la app (`scan_auto_import`) con la localidad Calvià y el tipo de
-- lugar «aire_libre» (`events.place_type` sólo admite discoteca, terraza y
-- aire_libre).

ALTER TABLE public.scanned_events DROP CONSTRAINT IF EXISTS scanned_events_source_check;
ALTER TABLE public.scanned_events ADD CONSTRAINT scanned_events_source_check
    CHECK (source = ANY (ARRAY['xceed', 'ra', 'fourvenues', 'ticketclub', 'fever', 'social', 'moli', 'banana', 'texaco',
                               'entradium', 'mlf']));

-- Región de Calvià y tipo «aire_libre»: se parchea la definición viva (167).
DO $$
DECLARE
    v_def TEXT := pg_get_functiondef('public.scan_auto_import(text[])'::regprocedure);
BEGIN
    IF position('aire_libre' IN v_def) = 0 THEN
        v_def := replace(v_def,
            'WHEN ''cala ratjada'' THEN ''Illes Balears''',
            'WHEN ''cala ratjada'' THEN ''Illes Balears''
                    WHEN ''calvià'' THEN ''Illes Balears''');
        v_def := replace(v_def,
            't.place_name, t.address, ''discoteca'',',
            't.place_name, t.address, CASE WHEN t.source = ''mlf'' THEN ''aire_libre'' ELSE ''discoteca'' END,');
        IF position('calvià' IN v_def) = 0 OR position('''aire_libre''' IN v_def) = 0 THEN
            RAISE EXCEPTION 'scan_auto_import: no se pudo parchear (región o tipo)';
        END IF;
        EXECUTE v_def;
    END IF;
END;
$$;
