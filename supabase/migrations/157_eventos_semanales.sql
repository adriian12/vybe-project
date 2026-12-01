-- 157 · Fiestas que se repiten cada semana (tardeos de viernes y sábado…).
--
-- Una serie guarda los días de la semana, la hora de inicio, la duración y
-- hasta cuándo dura. Cada día es una fiesta normal en `events` (con su
-- tablón, su gente y su flechazo) enlazada por `series_id`. Siempre hay
-- creadas las próximas 4 semanas; el proceso diario añade las que entran.
-- Al borrar un día suelto se apunta en `exdates` para no volver a crearlo.

CREATE TABLE IF NOT EXISTS public.event_series (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    days        SMALLINT[] NOT NULL CHECK (cardinality(days) BETWEEN 1 AND 7 AND days <@ ARRAY[1,2,3,4,5,6,7]::SMALLINT[]),
    start_time  TIME NOT NULL,
    duration    INTERVAL NOT NULL CHECK (duration > INTERVAL '0' AND duration <= INTERVAL '48 hours'),
    until       DATE,
    exdates     DATE[] NOT NULL DEFAULT '{}',
    active      BOOLEAN NOT NULL DEFAULT TRUE,
    created_by  UUID DEFAULT auth.uid(),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.event_series ENABLE ROW LEVEL SECURITY;

-- Sólo días y horas: cualquiera con sesión puede leerlo para pintar
-- «Cada viernes y sábado». Se escribe únicamente por las funciones de abajo.
DROP POLICY IF EXISTS "Anyone signed in can read series" ON public.event_series;
CREATE POLICY "Anyone signed in can read series" ON public.event_series
    FOR SELECT TO authenticated USING (TRUE);
REVOKE ALL ON public.event_series FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.event_series TO authenticated;

DROP TRIGGER IF EXISTS a_api_rate_guard ON public.event_series;
CREATE TRIGGER a_api_rate_guard
    BEFORE INSERT OR UPDATE OR DELETE ON public.event_series
    FOR EACH STATEMENT EXECUTE FUNCTION public.api_rate_guard_trigger();

ALTER TABLE public.events
    ADD COLUMN IF NOT EXISTS series_id UUID REFERENCES public.event_series(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS events_series_idx ON public.events (series_id, start_date) WHERE series_id IS NOT NULL;

-- ============================================================================
-- Rellenar una serie: crea los días que faltan hasta dentro de p_days días.
-- Interna (sin permisos para nadie): la llaman las funciones de abajo y cron.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.fill_event_series(p_series_id UUID, p_days INTEGER DEFAULT 28)
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
    v_s      public.event_series;
    v_tpl    public.events;
    v_from   DATE;
    v_today  DATE := (NOW() AT TIME ZONE 'Europe/Madrid')::DATE;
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

    -- Copias sin aviso a seguidores (ya se avisó con la primera) y con los
    -- campos protegidos tal cual.
    PERFORM set_config('vybe.quiet_events', 'on', TRUE);
    PERFORM set_config('vybe.event_system', 'on', TRUE);

    FOR v_day IN SELECT d::DATE FROM generate_series(v_from, v_today + p_days, INTERVAL '1 day') d LOOP
        CONTINUE WHEN NOT (EXTRACT(ISODOW FROM v_day)::SMALLINT = ANY (v_s.days));
        CONTINUE WHEN v_s.until IS NOT NULL AND v_day > v_s.until;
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
$$;

-- Quién puede tocar la serie de una fiesta: administración o su negocio.
CREATE OR REPLACE FUNCTION public.can_manage_event(p_event_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
    SELECT COALESCE(public.is_admin() OR EXISTS (
        SELECT 1 FROM public.events e
         WHERE e.id = p_event_id AND e.venue_id = public.current_venue_id()), FALSE);
$$;

-- ============================================================================
-- Convertir una fiesta en semanal (o cambiar sus días / fecha final).
-- p_days: 1 = lunes … 7 = domingo. p_until: último día (NULL = sin fin).
-- ============================================================================
CREATE OR REPLACE FUNCTION public.set_event_weekly(p_event_id UUID, p_days SMALLINT[], p_until DATE DEFAULT NULL)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
    v_ev     public.events;
    v_series UUID;
    v_days   SMALLINT[];
BEGIN
    IF NOT public.can_manage_event(p_event_id) THEN
        RAISE EXCEPTION 'NOT_ALLOWED';
    END IF;
    SELECT ARRAY(SELECT DISTINCT d FROM unnest(p_days) d WHERE d BETWEEN 1 AND 7 ORDER BY d) INTO v_days;
    IF cardinality(v_days) = 0 THEN
        RAISE EXCEPTION 'NO_DAYS';
    END IF;

    SELECT * INTO v_ev FROM public.events WHERE id = p_event_id;
    IF v_ev.end_date <= v_ev.start_date THEN
        RAISE EXCEPTION 'BAD_DATES';
    END IF;
    IF p_until IS NOT NULL AND p_until < (v_ev.start_date AT TIME ZONE 'Europe/Madrid')::DATE THEN
        RAISE EXCEPTION 'BAD_UNTIL';
    END IF;

    IF v_ev.series_id IS NULL THEN
        INSERT INTO public.event_series (days, start_time, duration, until)
        VALUES (v_days, (v_ev.start_date AT TIME ZONE 'Europe/Madrid')::TIME,
                v_ev.end_date - v_ev.start_date, p_until)
        RETURNING id INTO v_series;
        PERFORM set_config('vybe.event_system', 'on', TRUE);
        UPDATE public.events SET series_id = v_series WHERE id = p_event_id;
    ELSE
        v_series := v_ev.series_id;
        UPDATE public.event_series
           SET days = v_days, until = p_until, active = TRUE,
               start_time = (v_ev.start_date AT TIME ZONE 'Europe/Madrid')::TIME,
               duration = v_ev.end_date - v_ev.start_date
         WHERE id = v_series;
        -- Los días futuros que ya no tocan (otro día de la semana o después
        -- del final) se quitan; la fiesta desde la que se edita, no.
        DELETE FROM public.events e
         WHERE e.series_id = v_series AND e.id <> p_event_id AND e.start_date > NOW()
           AND (NOT (EXTRACT(ISODOW FROM e.start_date AT TIME ZONE 'Europe/Madrid')::SMALLINT = ANY (v_days))
                OR (p_until IS NOT NULL AND (e.start_date AT TIME ZONE 'Europe/Madrid')::DATE > p_until));
    END IF;

    PERFORM public.fill_event_series(v_series);
    RETURN v_series;
END;
$$;

-- ============================================================================
-- Borrar de una serie: 'one' (sólo este día), 'following' (este y los
-- siguientes) o 'all' (todos los que no han pasado). Devuelve cuántos borra.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.delete_event_occurrences(p_event_id UUID, p_scope TEXT)
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
    v_ev  public.events;
    v_day DATE;
    v_n   INTEGER;
BEGIN
    IF NOT public.can_manage_event(p_event_id) THEN
        RAISE EXCEPTION 'NOT_ALLOWED';
    END IF;
    IF p_scope NOT IN ('one', 'following', 'all') THEN
        RAISE EXCEPTION 'BAD_SCOPE';
    END IF;

    SELECT * INTO v_ev FROM public.events WHERE id = p_event_id;
    v_day := (v_ev.start_date AT TIME ZONE 'Europe/Madrid')::DATE;

    IF v_ev.series_id IS NULL OR p_scope = 'one' THEN
        IF v_ev.series_id IS NOT NULL THEN
            UPDATE public.event_series
               SET exdates = ARRAY(SELECT DISTINCT unnest(exdates || v_day))
             WHERE id = v_ev.series_id;
        END IF;
        DELETE FROM public.events WHERE id = p_event_id;
        RETURN 1;
    END IF;

    IF p_scope = 'following' THEN
        UPDATE public.event_series SET until = v_day - 1 WHERE id = v_ev.series_id;
        DELETE FROM public.events
         WHERE series_id = v_ev.series_id AND start_date >= v_ev.start_date;
    ELSE
        UPDATE public.event_series SET active = FALSE WHERE id = v_ev.series_id;
        -- Las que ya pasaron se quedan: tienen historial, entradas y datos.
        DELETE FROM public.events
         WHERE series_id = v_ev.series_id AND (end_date > NOW() OR id = p_event_id);
    END IF;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    RETURN v_n;
END;
$$;

-- ============================================================================
-- El proceso diario (cron «vybe-eventos-recurrentes») rellena las series.
-- La repetición antigua (una copia al acabar la anterior) no la usaba nadie.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.generate_recurring_events()
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
    v_total INTEGER := 0;
    v_id    UUID;
BEGIN
    UPDATE public.event_series SET active = FALSE
     WHERE active AND until IS NOT NULL AND until < (NOW() AT TIME ZONE 'Europe/Madrid')::DATE;
    FOR v_id IN SELECT id FROM public.event_series WHERE active LOOP
        v_total := v_total + public.fill_event_series(v_id);
    END LOOP;
    RETURN v_total;
END;
$$;

-- El límite de fiestas activas del plan cuenta una serie como una sola.
CREATE OR REPLACE FUNCTION public.enforce_venue_event_limit()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
    v_max INTEGER;
    v_current BIGINT;
BEGIN
    IF public.current_venue_id() IS NULL THEN
        RETURN NEW;
    END IF;
    IF NEW.series_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.events e WHERE e.series_id = NEW.series_id AND e.end_date > NOW()) THEN
        RETURN NEW;
    END IF;

    SELECT l.max_active_events INTO v_max
    FROM public.venue_plan_limits(public.venue_plan(NEW.venue_id)) l;

    SELECT COUNT(DISTINCT COALESCE(e.series_id, e.id)) INTO v_current
    FROM public.events e
    WHERE e.venue_id = NEW.venue_id AND e.end_date > NOW();

    IF v_current >= v_max THEN
        RAISE EXCEPTION 'PLAN_EVENT_LIMIT';
    END IF;

    RETURN NEW;
END;
$$;

-- Permisos: las dos de uso, sólo con sesión; las internas, para nadie.
REVOKE ALL ON FUNCTION public.fill_event_series(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.generate_recurring_events() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.can_manage_event(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_event_weekly(UUID, SMALLINT[], DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_event_occurrences(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_event(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_event_weekly(UUID, SMALLINT[], DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_event_occurrences(UUID, TEXT) TO authenticated;
