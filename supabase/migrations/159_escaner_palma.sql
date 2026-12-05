-- 159 · Escáner de Palma: Social Club Mallorca y Zar Society, que pasan solas
-- a la app (sin elegirlas en el panel).
--
-- · Social Club Mallorca vende en su propia taquilla (tickets.socialclubmallorca.com,
--   motor h.ospitality.co.uk): `scan-sync` lee su API pública (fuente `social`).
-- · Zar Society vende por Fourvenues y su web incrusta el widget, cuya API pide
--   un token de invitado: no se lee desde el servidor. La lee el PC
--   (`tools/escaner-zar.mjs`, tarea de Windows) abriendo zarsociety.es como un
--   visitante, con la fuente `fourvenues` que ya admitía la tabla.
-- · `scan_auto_import(fuentes)` crea las fiestas de esas fuentes en el local de
--   la casa nada más escanearlas, sin un aviso por fiesta: uno solo al final.
-- · `trigger_scan_sync(ciudades)` y el cron `fiestea-escaner-palma` (cada día a
--   las 10:00 de Madrid) escanean Palma sin abrir el panel.

ALTER TABLE public.scanned_events DROP CONSTRAINT IF EXISTS scanned_events_source_check;
ALTER TABLE public.scanned_events ADD CONSTRAINT scanned_events_source_check
    CHECK (source = ANY (ARRAY['xceed', 'ra', 'fourvenues', 'ticketclub', 'fever', 'social']));
ALTER TABLE public.scanned_events ADD COLUMN IF NOT EXISTS description TEXT
    CHECK (description IS NULL OR char_length(description) <= 4000);

-- Las 32 del 05-12-2026 se añadieron a mano con `fv:<id>`; la fuente es `fourvenues`.
UPDATE public.events SET external_id = 'fourvenues:' || substr(external_id, 4)
WHERE external_source = 'scan' AND external_id LIKE 'fv:%';

-- Las de Palma importadas desde el panel, con su comunidad.
DO $$
DECLARE v_def TEXT;
BEGIN
    v_def := pg_get_functiondef('public.admin_import_scanned(jsonb, boolean)'::regprocedure);
    IF position('''palma''' IN v_def) = 0 THEN
        EXECUTE replace(v_def,
            'WHEN ''alicante'' THEN ''Comunitat Valenciana''',
            'WHEN ''alicante'' THEN ''Comunitat Valenciana''
                WHEN ''palma'' THEN ''Illes Balears''');
    END IF;
END $$;

-- Primera palabra con sustancia de un nombre («Les Castizos - Intro» → castizos).
CREATE OR REPLACE FUNCTION public.scan_name_key(p TEXT)
RETURNS TEXT LANGUAGE sql STABLE SET search_path TO 'public' AS $$
    SELECT (regexp_match(public.venue_search_key(COALESCE(p, '')), '([a-z0-9]{4,})'))[1];
$$;
REVOKE ALL ON FUNCTION public.scan_name_key(TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.scan_auto_import(p_sources TEXT[])
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
    -- `admin_house_venue()` exige admin; esto lo llaman el cron y el PC.
    v_venue UUID := (SELECT v.id FROM public.venues v WHERE v.is_platform ORDER BY v.created_at LIMIT 1);
    t public.scanned_events%ROWTYPE;
    v_dia DATE;
    v_id UUID;
    v_n INTEGER := 0;
BEGIN
    IF v_venue IS NULL THEN
        RAISE EXCEPTION 'HOUSE_VENUE_MISSING';
    END IF;
    PERFORM set_config('vybe.quiet_events', 'on', TRUE);

    FOR t IN
        SELECT * FROM public.scanned_events s
        WHERE s.source = ANY (p_sources)
          AND s.imported_event_id IS NULL
          AND COALESCE(s.end_at, s.start_at + INTERVAL '6 hours') > now()
        ORDER BY s.start_at
    LOOP
        v_dia := (t.start_at AT TIME ZONE 'Europe/Madrid')::date;

        -- Ya está: la misma fiesta de esta web, o una de ese día en esa sala
        -- con el mismo nombre (o la misma primera palabra: Funout trae
        -- «Les Castizos x Social Club» y la taquilla «Les Castizos - Intro»).
        SELECT e.id INTO v_id FROM public.events e
        WHERE (e.external_source = 'scan' AND e.external_id = t.source || ':' || t.source_id)
           OR ((e.start_date AT TIME ZONE 'Europe/Madrid')::date = v_dia
               AND (lower(e.name) = lower(t.title)
                    OR (public.scan_name_key(e.name) = public.scan_name_key(t.title)
                        AND public.scan_name_key(e.place_name) = public.scan_name_key(t.place_name))))
        ORDER BY (e.external_id = t.source || ':' || t.source_id) DESC NULLS LAST
        LIMIT 1;

        IF v_id IS NULL THEN
            INSERT INTO public.events (
                venue_id, name, description, start_date, end_date, latitude, longitude, theme,
                price, min_age, booking_url, poster_url, city, region, place_name, address,
                place_type, requires_location, entry_enabled, swipe_enabled,
                external_source, external_id, lineup
            ) VALUES (
                v_venue, left(t.title, 120), t.description, t.start_at,
                COALESCE(t.end_at, t.start_at + INTERVAL '6 hours'),
                t.latitude, t.longitude, t.genres[1], t.price,
                CASE WHEN t.min_age >= 18 THEN t.min_age END,
                t.ticket_url, t.image_url, t.city,
                CASE lower(t.city)
                    WHEN 'barcelona' THEN 'Cataluña'
                    WHEN 'madrid' THEN 'Comunidad de Madrid'
                    WHEN 'alicante' THEN 'Comunitat Valenciana'
                    WHEN 'palma' THEN 'Illes Balears'
                END,
                t.place_name, t.address, 'discoteca',
                t.latitude IS NOT NULL AND t.longitude IS NOT NULL,
                t.latitude IS NOT NULL AND t.longitude IS NOT NULL,
                t.latitude IS NOT NULL AND t.longitude IS NOT NULL,
                'scan', t.source || ':' || t.source_id,
                COALESCE((SELECT jsonb_agg(jsonb_build_object('name', left(btrim(n), 80)))
                          FROM unnest(t.lineup) n WHERE btrim(n) <> ''), '[]'::jsonb)
            )
            ON CONFLICT (external_source, external_id) WHERE external_id IS NOT NULL DO NOTHING
            RETURNING id INTO v_id;
            IF v_id IS NOT NULL THEN
                v_n := v_n + 1;
            END IF;
        END IF;

        IF v_id IS NOT NULL THEN
            UPDATE public.scanned_events SET imported_event_id = v_id WHERE id = t.id;
        END IF;
    END LOOP;

    PERFORM set_config('vybe.quiet_events', 'off', TRUE);

    -- Un solo aviso a los seguidores de Fiestea (como el panel con varias).
    IF v_n > 0 AND EXISTS (SELECT 1 FROM public.venue_followers f WHERE f.venue_id = v_venue) THEN
        PERFORM public.push_webhook(jsonb_build_object(
            'type', 'EVENTS_BULK', 'table', 'venue_events',
            'record', jsonb_build_object('venue_id', v_venue, 'count', v_n)
        ));
    END IF;
    RETURN v_n;
END;
$$;

REVOKE ALL ON FUNCTION public.scan_auto_import(TEXT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.scan_auto_import(TEXT[]) TO service_role;

CREATE OR REPLACE FUNCTION public.trigger_scan_sync(p_cities TEXT[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
    v_secret TEXT;
    v_url TEXT;
BEGIN
    -- `scan-sync` y `funout-sync` comparten `CRON_SECRET`.
    SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'funout_cron_secret';
    SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'functions_url';
    IF v_secret IS NULL OR v_url IS NULL THEN
        RAISE WARNING 'Sin funout_cron_secret o functions_url en Vault: no se escanea.';
        RETURN;
    END IF;
    PERFORM net.http_post(
        url := v_url || '/scan-sync',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
        body := jsonb_build_object('cities', to_jsonb(p_cities)),
        timeout_milliseconds := 120000
    );
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_scan_sync(TEXT[]) FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule('fiestea-escaner-palma') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'fiestea-escaner-palma');
SELECT cron.schedule('fiestea-escaner-palma', '0 8,9 * * *',
    $c$SELECT public.trigger_scan_sync(ARRAY['palma']) WHERE EXTRACT(HOUR FROM now() AT TIME ZONE 'Europe/Madrid') = 10$c$);
