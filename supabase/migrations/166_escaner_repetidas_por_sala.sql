-- 166 · Escáner: dos fiestas con el mismo nombre el mismo día en salas
-- distintas ya no se toman por la misma (12-12-2026)
--
-- `scan_auto_import` daba por repetida cualquier fiesta de ese día con el mismo
-- nombre, estuviera donde estuviera: la «NOCHEVIEJA 2026» de Decapolis (Palma)
-- se quedó enganchada a la de Banana Club Alcúdia. Ahora, si las dos tienen
-- ubicación, además tienen que estar a menos de 1 km. Sin ubicación en alguna
-- de las dos se sigue mirando sólo el nombre (Funout trae salas escritas de
-- otra forma). El resto, igual que en la migración 163.

CREATE OR REPLACE FUNCTION public.scan_auto_import(p_sources TEXT[])
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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
        -- Con ubicación en las dos, además a menos de 1 km.
        SELECT e.id INTO v_id FROM public.events e
        WHERE (e.external_source = 'scan' AND e.external_id = t.source || ':' || t.source_id)
           OR ((e.start_date AT TIME ZONE 'Europe/Madrid')::date = v_dia
               AND (lower(e.name) = lower(t.title)
                    OR (public.scan_name_key(e.name) = public.scan_name_key(t.title)
                        AND public.scan_name_key(e.place_name) = public.scan_name_key(t.place_name)))
               AND (e.latitude IS NULL OR e.longitude IS NULL OR t.latitude IS NULL OR t.longitude IS NULL
                    OR (abs(e.latitude - t.latitude) < 0.009
                        AND abs(e.longitude - t.longitude) < 0.012)))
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
                    WHEN 'alcúdia' THEN 'Illes Balears'
                    WHEN 'cala ratjada' THEN 'Illes Balears'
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

-- La de Decapolis que se quedó enganchada a la de Banana: se suelta para que
-- la próxima importación la cree en su sala.
UPDATE public.scanned_events SET imported_event_id = NULL
WHERE source = 'entradium' AND source_id = 'nochevieja-2026-07011-palma-de-mallorca';
