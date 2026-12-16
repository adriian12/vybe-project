-- 170 · `get_public_region_events` sólo para fiestea.es (16-12-2026).
--
-- La llamaba cualquiera con la clave `anon` (que va en la app), así que
-- servía para copiar las fiestas saltándose el firewall de Vercel. Ahora
-- exige la cabecera `x-fiestea-seo` con la clave `seo_pages_key` del Vault,
-- que sólo tiene la función de Vercel (`SEO_PAGES_KEY`). Sin ella, no
-- devuelve nada.

CREATE OR REPLACE FUNCTION public.get_public_region_events(
    p_region TEXT,
    p_from TIMESTAMPTZ,
    p_to TIMESTAMPTZ
)
RETURNS TABLE (
    id UUID,
    name TEXT,
    start_date TIMESTAMPTZ,
    end_date TIMESTAMPTZ,
    poster_url TEXT,
    place_name TEXT,
    city TEXT,
    price NUMERIC,
    place_slug TEXT,
    slug TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_clave TEXT := NULLIF(current_setting('request.headers', TRUE), '')::json->>'x-fiestea-seo';
    v_buena TEXT := (SELECT s.decrypted_secret FROM vault.decrypted_secrets s WHERE s.name = 'seo_pages_key' LIMIT 1);
BEGIN
    IF v_clave IS NULL OR v_buena IS NULL OR v_clave <> v_buena THEN
        RAISE EXCEPTION 'NOT_AUTHORIZED' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    SELECT e.id, e.name, e.start_date, e.end_date, e.poster_url,
           COALESCE(e.place_name, v.name), e.city, e.price, e.place_slug, e.slug
      FROM public.events e
      LEFT JOIN public.venues v ON v.id = e.venue_id
     WHERE e.region = p_region
       AND NOT COALESCE(e.test_lab, FALSE)
       AND e.start_date >= p_from
       AND e.start_date < p_to
       AND p_to - p_from <= INTERVAL '8 days'
     ORDER BY e.start_date, e.name
     LIMIT 200;
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_region_events(TEXT, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_region_events(TEXT, TIMESTAMPTZ, TIMESTAMPTZ) TO anon;
