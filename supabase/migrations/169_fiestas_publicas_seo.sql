-- 169 · Páginas públicas de fiestas para Google (16-12-2026).
--
-- `fiestea.es/nochevieja/<ciudad>` (función de Vercel `api/fiestas.ts`) pinta
-- en HTML las fiestas de una región entre dos fechas, para que Google las
-- indexe sin ejecutar JavaScript. Sólo devuelve lo que ya enseña la ficha
-- pública de cada fiesta (`PublicEventPage`); nunca las de pruebas.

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
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT e.id, e.name, e.start_date, e.end_date, e.poster_url,
           COALESCE(e.place_name, v.name), e.city, e.price, e.place_slug, e.slug
      FROM public.events e
      LEFT JOIN public.venues v ON v.id = e.venue_id
     WHERE e.region = p_region
       AND NOT COALESCE(e.test_lab, FALSE)
       AND e.start_date >= p_from
       AND e.start_date < p_to
       -- Como mucho una semana de margen: no sirve para volcar la tabla.
       AND p_to - p_from <= INTERVAL '8 days'
     ORDER BY e.start_date, e.name
     LIMIT 200;
$$;

REVOKE ALL ON FUNCTION public.get_public_region_events(TEXT, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_region_events(TEXT, TIMESTAMPTZ, TIMESTAMPTZ) TO anon, authenticated;
