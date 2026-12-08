-- 161 · Funout: un solo aviso cuando se añaden más de 5 fiestas de golpe.
--
-- `admin_import_funout` creaba las fiestas una a una y el disparador
-- `push_on_event_published` avisaba a los seguidores por cada una: al añadir
-- 15 de golpe llegaban 15 avisos. El escáner ya lo evitaba (119/120). Ahora,
-- con más de 5 fiestas en una llamada, se silencian los avisos por fiesta y
-- al acabar se manda uno solo («Fiestea ha añadido varias fiestas nuevas»)
-- con el número de fiestas que sean nuevas de verdad (las que ya estaban sólo
-- se ponen al día y no cuentan).

CREATE OR REPLACE FUNCTION public.admin_import_funout(p_ids BIGINT[])
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
    v_venue UUID;
    v_id BIGINT;
    v_n INTEGER := 0;
    v_nuevas INTEGER := 0;
    v_existia BOOLEAN;
    v_bloque BOOLEAN := COALESCE(array_length(p_ids, 1), 0) > 5;
BEGIN
    IF NOT COALESCE(public.is_admin(), FALSE) THEN
        RAISE EXCEPTION 'NOT_AUTHORIZED';
    END IF;
    v_venue := public.admin_house_venue();

    IF v_bloque THEN
        PERFORM set_config('vybe.quiet_events', 'on', TRUE);
    END IF;

    FOREACH v_id IN ARRAY COALESCE(p_ids, '{}') LOOP
        v_existia := EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.external_source = 'funout' AND e.external_id = v_id::TEXT
        );
        IF public.funout_upsert_event(v_id, v_venue) IS NOT NULL THEN
            v_n := v_n + 1;
            IF NOT v_existia THEN
                v_nuevas := v_nuevas + 1;
            END IF;
        END IF;
    END LOOP;

    IF v_bloque THEN
        PERFORM set_config('vybe.quiet_events', 'off', TRUE);
        IF v_nuevas > 0 THEN
            PERFORM public.admin_announce_new_events(v_nuevas);
        END IF;
    END IF;
    RETURN v_n;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_import_funout(BIGINT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_import_funout(BIGINT[]) TO authenticated;
