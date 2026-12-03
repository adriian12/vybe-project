-- Series semanales con fecha final: se crean todos los días hasta esa fecha
-- (antes, sólo las 4 semanas siguientes), y se pueden renovar N semanas más.

-- 1. Con `until`, se rellena hasta `until` (como mucho un año); sin `until`,
--    las próximas `p_days` (el cron sigue añadiendo cada noche).
CREATE OR REPLACE FUNCTION public.fill_event_series(p_series_id uuid, p_days integer DEFAULT 28)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_s      public.event_series;
    v_tpl    public.events;
    v_from   DATE;
    v_today  DATE := (NOW() AT TIME ZONE 'Europe/Madrid')::DATE;
    v_end    DATE;
    v_day    DATE;
    v_start  TIMESTAMPTZ;
    v_new    UUID;
    v_n      INTEGER := 0;
BEGIN
    SELECT * INTO v_s FROM public.event_series WHERE id = p_series_id AND active;
    IF NOT FOUND THEN RETURN 0; END IF;

    -- Se copia la última fiesta de la serie: si el negocio cambia el cartel o
    -- la descripción de la más reciente, las nuevas salen ya cambiadas.
    SELECT * INTO v_tpl FROM public.events
     WHERE series_id = p_series_id ORDER BY start_date DESC LIMIT 1;
    IF NOT FOUND THEN
        UPDATE public.event_series SET active = FALSE WHERE id = p_series_id;
        RETURN 0;
    END IF;

    -- Nunca antes del primer día de la serie.
    SELECT GREATEST(v_today, MIN((start_date AT TIME ZONE 'Europe/Madrid')::DATE)) INTO v_from
      FROM public.events WHERE series_id = p_series_id;

    v_end := CASE WHEN v_s.until IS NOT NULL THEN LEAST(v_s.until, v_today + 366)
                  ELSE v_today + p_days END;

    -- Copias sin aviso a seguidores (ya se avisó con la primera) y con los
    -- campos protegidos tal cual.
    PERFORM set_config('vybe.quiet_events', 'on', TRUE);
    PERFORM set_config('vybe.event_system', 'on', TRUE);

    FOR v_day IN SELECT d::DATE FROM generate_series(v_from, v_end, INTERVAL '1 day') d LOOP
        CONTINUE WHEN NOT (EXTRACT(ISODOW FROM v_day)::SMALLINT = ANY (v_s.days));
        CONTINUE WHEN v_day = ANY (v_s.exdates);
        CONTINUE WHEN EXISTS (
            SELECT 1 FROM public.events e
             WHERE e.series_id = p_series_id
               AND (e.start_date AT TIME ZONE 'Europe/Madrid')::DATE = v_day);

        v_start := (v_day + v_s.start_time) AT TIME ZONE 'Europe/Madrid';
        CONTINUE WHEN v_start + v_s.duration < NOW();

        v_new := gen_random_uuid();
        INSERT INTO public.events
        SELECT (jsonb_populate_record(NULL::public.events, to_jsonb(v_tpl) || jsonb_build_object(
            'id', v_new,
            'start_date', v_start,
            'end_date', v_start + v_s.duration,
            'created_at', NOW(), 'updated_at', NOW(),
            'slug', NULL, 'place_slug', NULL, 'qr_code', NULL,
            'entry_closed_at', NULL, 'queue_level', NULL, 'queue_updated_at', NULL,
            'now_playing', NULL, 'now_playing_at', NULL,
            'featured_until', NULL, 'followers_notified_at', NULL,
            'external_source', NULL, 'external_id', NULL,
            'recurrence', 'none', 'recurrence_parent_id', NULL
        ))).*;

        -- Los tipos de entrada, con la venta movida a la fecha nueva.
        INSERT INTO public.ticket_types (event_id, venue_id, kind, name, description, price_cents,
            capacity, guests, min_spend_cents, max_per_order, active, min_age, dress_code,
            sales_start_at, sales_end_at)
        SELECT v_new, t.venue_id, t.kind, t.name, t.description, t.price_cents,
            t.capacity, t.guests, t.min_spend_cents, t.max_per_order, t.active, t.min_age, t.dress_code,
            t.sales_start_at + (v_start - v_tpl.start_date), t.sales_end_at + (v_start - v_tpl.start_date)
          FROM public.ticket_types t
         WHERE t.event_id = v_tpl.id AND t.deleted_at IS NULL;

        v_n := v_n + 1;
    END LOOP;

    RETURN v_n;
END;
$function$;

-- 2. Renovar: la fecha final avanza `p_weeks` semanas (desde la final actual,
--    o desde hoy si ya pasó) y se crean esos días. Devuelve la nueva final.
CREATE OR REPLACE FUNCTION public.renew_event_series(p_event_id uuid, p_weeks integer)
 RETURNS date
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_series UUID;
    v_until  DATE;
    v_today  DATE := (NOW() AT TIME ZONE 'Europe/Madrid')::DATE;
BEGIN
    IF NOT COALESCE(public.can_manage_event(p_event_id), FALSE) THEN
        RAISE EXCEPTION 'NOT_ALLOWED';
    END IF;
    IF p_weeks IS NULL OR p_weeks < 1 OR p_weeks > 52 THEN
        RAISE EXCEPTION 'BAD_WEEKS';
    END IF;
    SELECT series_id INTO v_series FROM public.events WHERE id = p_event_id;
    IF v_series IS NULL THEN
        RAISE EXCEPTION 'NO_SERIES';
    END IF;

    SELECT until INTO v_until FROM public.event_series WHERE id = v_series;
    IF v_until IS NULL THEN
        -- Sin final ya se repite siempre: no hay nada que renovar.
        RAISE EXCEPTION 'NO_END';
    END IF;

    v_until := GREATEST(v_until, v_today) + p_weeks * 7;
    IF v_until > v_today + 366 THEN
        RAISE EXCEPTION 'TOO_FAR';
    END IF;

    UPDATE public.event_series SET until = v_until, active = TRUE WHERE id = v_series;
    PERFORM public.fill_event_series(v_series);
    RETURN v_until;
END;
$function$;

REVOKE ALL ON FUNCTION public.renew_event_series(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.renew_event_series(uuid, integer) TO authenticated;

REVOKE ALL ON FUNCTION public.fill_event_series(uuid, integer) FROM PUBLIC, anon, authenticated;
