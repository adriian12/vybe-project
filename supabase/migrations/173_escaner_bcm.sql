-- 173 · Escáner de Mallorca: BCM (Magaluf), 18-12-2026.
--
-- `scan-sync` lee la agenda de bcmmallorca.com con la fuente `bcm` dentro del
-- escaneo de Palma y sus fiestas pasan solas a la app. Funout ya trae algunas
-- con otro nombre («Nochevieja RESET BCM» frente a «RESET») y «BCM» es
-- demasiado corto para `scan_name_key`, así que una de BCM se da por hecha si
-- ya hay otra ese día en BCM (a menos de 1 km) que no venga de su web (hay
-- noches con dos fiestas: la sala grande y el Basement). Magaluf → Illes Balears.

ALTER TABLE public.scanned_events DROP CONSTRAINT IF EXISTS scanned_events_source_check;
ALTER TABLE public.scanned_events ADD CONSTRAINT scanned_events_source_check
    CHECK (source = ANY (ARRAY['xceed', 'ra', 'fourvenues', 'ticketclub', 'fever', 'social', 'moli', 'banana', 'texaco',
                               'entradium', 'mlf', 'fabrik', 'bcm']));

DO $$
DECLARE
    v_def TEXT := pg_get_functiondef('public.scan_auto_import(text[])'::regprocedure);
BEGIN
    IF position('''bcm''' IN v_def) = 0 THEN
        v_def := replace(v_def,
            '        ORDER BY (e.external_id = t.source || '':'' || t.source_id) DESC NULLS LAST',
            '           OR (t.source = ''bcm''
               AND (e.start_date AT TIME ZONE ''Europe/Madrid'')::date = v_dia
               AND (e.place_name ILIKE ''%bcm%'' OR e.name ILIKE ''%bcm%'')
               -- Sólo las de otras webs: BCM tiene noches con dos salas (Basement).
               AND COALESCE(e.external_id, '''') NOT LIKE ''bcm:%''
               AND e.latitude IS NOT NULL AND e.longitude IS NOT NULL
               AND abs(e.latitude - t.latitude) < 0.009 AND abs(e.longitude - t.longitude) < 0.012)
        ORDER BY (e.external_id = t.source || '':'' || t.source_id) DESC NULLS LAST');
        v_def := replace(v_def,
            'WHEN ''calvià'' THEN ''Illes Balears''',
            'WHEN ''calvià'' THEN ''Illes Balears''
                    WHEN ''magaluf'' THEN ''Illes Balears''');
        IF position('''bcm''' IN v_def) = 0 OR position('magaluf' IN v_def) = 0 THEN
            RAISE EXCEPTION 'scan_auto_import: no se pudo parchear (bcm o Magaluf)';
        END IF;
        EXECUTE v_def;
    END IF;
END;
$$;
