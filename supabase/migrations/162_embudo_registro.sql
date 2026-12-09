-- 162 · El registro paso a paso (admin › Métricas).
--
-- La app manda `signup_step` con `props.step` en cada paso: formulario visto,
-- formulario con errores (y qué campos), enviado, error (código), correo
-- enviado, correo confirmado, Google/Apple (pulsado, cuenta nueva, entrada,
-- cancelado, error) y el diálogo de completar el perfil (visto, guardado,
-- invitado, error). Con esto se ve en qué paso se queda quien no termina.
-- Mismos filtros que `admin_analytics_report`: sin administración, sin
-- instalaciones de prueba y sin cuentas de prueba.

CREATE OR REPLACE FUNCTION public.admin_signup_funnel(p_days INTEGER DEFAULT 30)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_since TIMESTAMPTZ;
BEGIN
    IF NOT COALESCE(public.is_admin(), FALSE) THEN
        RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
    END IF;
    v_since := NOW() - make_interval(days => LEAST(GREATEST(COALESCE(p_days, 30), 1), 400));

    RETURN (
        WITH pruebas AS (
            SELECT p.id
              FROM public.profiles p
              LEFT JOIN auth.users u ON u.id = p.user_id
             WHERE public.admin_is_test_account(p.id, u.email, p.role)
        ),
        ev AS (
            SELECT a.session_id, a.props
              FROM public.analytics_events a
             WHERE a.name = 'signup_step'
               AND a.created_at >= v_since
               AND a.session_id IS NOT NULL
               AND COALESCE(a.segment, '') <> 'admin'
               AND COALESCE(a.install_source, 'store') NOT IN ('test', 'testflight')
               AND (a.profile_id IS NULL OR a.profile_id NOT IN (SELECT id FROM pruebas))
        )
        SELECT jsonb_build_object(
            'pasos', (
                SELECT COALESCE(jsonb_agg(jsonb_build_object('paso', paso, 'n', n, 'sesiones', sesiones)), '[]'::JSONB)
                  FROM (
                      SELECT props->>'step' AS paso, COUNT(*) AS n, COUNT(DISTINCT session_id) AS sesiones
                        FROM ev GROUP BY 1
                  ) x
            ),
            'campos', (
                SELECT COALESCE(jsonb_agg(jsonb_build_object('campo', campo, 'n', n) ORDER BY n DESC), '[]'::JSONB)
                  FROM (
                      SELECT c AS campo, COUNT(*) AS n
                        FROM ev, unnest(string_to_array(ev.props->>'fields', ',')) c
                       WHERE ev.props->>'step' = 'form_invalid' AND btrim(c) <> ''
                       GROUP BY 1
                  ) x
            ),
            'errores', (
                SELECT COALESCE(jsonb_agg(jsonb_build_object('codigo', codigo, 'n', n) ORDER BY n DESC), '[]'::JSONB)
                  FROM (
                      SELECT COALESCE(props->>'code', props->>'provider', '?') AS codigo, COUNT(*) AS n
                        FROM ev WHERE props->>'step' IN ('error', 'social_error')
                       GROUP BY 1
                  ) x
            )
        )
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_signup_funnel(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_signup_funnel(INTEGER) TO authenticated;
