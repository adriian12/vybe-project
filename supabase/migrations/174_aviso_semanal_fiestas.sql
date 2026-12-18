-- 174 · Un solo aviso a la semana con las fiestas nuevas de Fiestea, 18-12-2026.
--
-- Las fiestas del local de la casa (escáner, Funout, scripts de la NAS y las
-- que se añaden a mano en el panel) entran en la app en cuanto se leen, pero
-- ya no avisan al momento: el usuario recibía «8 fiestas nuevas» y media hora
-- después «87 fiestas nuevas». Los lunes a las 12:00 (Madrid) el cron
-- `fiestea-aviso-semanal` manda un único «N fiestas nuevas» con las añadidas
-- desde el aviso anterior que aún no han pasado; abre «Recién añadidas»
-- (`DIAS_NUEVAS` = 7). Las fiestas de los negocios siguen avisando al momento.

-- 1. Las del local de la casa no avisan una a una.
CREATE OR REPLACE FUNCTION public.push_on_event_published()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
    -- Importación en bloque desde el escáner: se avisa una vez al final.
    IF current_setting('vybe.quiet_events', TRUE) = 'on' THEN
        RETURN NEW;
    END IF;
    -- Las de Fiestea (local de la casa) van en el aviso de los lunes (174).
    IF EXISTS (SELECT 1 FROM public.venues v WHERE v.id = NEW.venue_id AND v.is_platform) THEN
        RETURN NEW;
    END IF;
    IF NEW.start_date > NOW()
       AND EXISTS (SELECT 1 FROM public.venues v WHERE v.id = NEW.venue_id AND v.is_verified)
       AND EXISTS (SELECT 1 FROM public.venue_followers f WHERE f.venue_id = NEW.venue_id) THEN
        PERFORM public.queue_followers_notice(NEW.id);
    END IF;
    RETURN NEW;
END;
$function$;

-- 2. El aviso del panel y de Funout en bloque ya no se manda: lo hace el lunes.
CREATE OR REPLACE FUNCTION public.admin_announce_new_events(p_count integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
    IF NOT COALESCE(public.is_admin(), FALSE) THEN
        RAISE EXCEPTION 'NOT_AUTHORIZED';
    END IF;
    -- Desde la 174 no avisa: las fiestas nuevas van en `weekly_new_events_notice`.
    RETURN;
END;
$function$;

-- 3. La importación automática tampoco avisa.
DO $$
DECLARE
    v_def TEXT := pg_get_functiondef('public.scan_auto_import(text[])'::regprocedure);
    v_ini INTEGER := position('    -- Un solo aviso a los seguidores de Fiestea' IN v_def);
    v_fin INTEGER := position('    RETURN v_n;' IN v_def);
BEGIN
    IF v_ini > 0 THEN
        IF v_fin <= v_ini THEN
            RAISE EXCEPTION 'scan_auto_import: no se encuentra el aviso';
        END IF;
        v_def := left(v_def, v_ini - 1)
            || '    -- Sin aviso: van en el de los lunes (`weekly_new_events_notice`, 174).' || chr(10)
            || substr(v_def, v_fin);
        EXECUTE v_def;
    END IF;
END;
$$;

-- 4. Registro de los avisos semanales (sólo lo usa el cron).
CREATE TABLE IF NOT EXISTS public.new_events_notices (
    id BIGSERIAL PRIMARY KEY,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    event_count INTEGER NOT NULL
);
ALTER TABLE public.new_events_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.new_events_notices FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_api_rate_guard ON public.new_events_notices;
CREATE TRIGGER a_api_rate_guard
    BEFORE INSERT OR UPDATE OR DELETE ON public.new_events_notices
    FOR EACH STATEMENT EXECUTE FUNCTION public.api_rate_guard_trigger();

CREATE OR REPLACE FUNCTION public.weekly_new_events_notice()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    v_venue UUID := (SELECT v.id FROM public.venues v WHERE v.is_platform ORDER BY v.created_at LIMIT 1);
    v_desde TIMESTAMPTZ := COALESCE((SELECT max(n.sent_at) FROM public.new_events_notices n), now() - INTERVAL '7 days');
    v_n INTEGER;
BEGIN
    IF v_venue IS NULL THEN
        RETURN 0;
    END IF;
    SELECT count(*) INTO v_n FROM public.events e
    WHERE e.venue_id = v_venue AND e.created_at > v_desde AND e.start_date > now()
      AND NOT COALESCE(e.test_lab, FALSE);
    INSERT INTO public.new_events_notices (event_count) VALUES (v_n);
    IF v_n > 0 AND EXISTS (SELECT 1 FROM public.venue_followers f WHERE f.venue_id = v_venue) THEN
        PERFORM public.push_webhook(jsonb_build_object(
            'type', 'EVENTS_BULK', 'table', 'venue_events',
            'record', jsonb_build_object('venue_id', v_venue, 'count', v_n)
        ));
    END IF;
    RETURN v_n;
END;
$function$;
REVOKE ALL ON FUNCTION public.weekly_new_events_notice() FROM PUBLIC, anon, authenticated;

-- El aviso de hoy (BCM y Fabrik ya avisaron) cuenta como el último.
INSERT INTO public.new_events_notices (event_count) VALUES (0);

-- 5. Lunes a las 12:00 de Madrid (pg_cron va en GMT: 10 y 11, y se filtra la hora).
SELECT cron.unschedule('fiestea-aviso-semanal') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'fiestea-aviso-semanal');
SELECT cron.schedule('fiestea-aviso-semanal', '0 10,11 * * 1',
    $$SELECT public.weekly_new_events_notice() WHERE EXTRACT(HOUR FROM now() AT TIME ZONE 'Europe/Madrid') = 12$$);
