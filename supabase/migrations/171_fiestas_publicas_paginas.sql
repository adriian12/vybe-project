-- 171 · Páginas públicas de cada fiesta y de cada discoteca para Google
-- (16-12-2026).
--
-- `fiestea.es/fiesta/<sala>/<fiesta>`, `fiestea.es/discoteca/<sala>` y
-- `fiestea.es/sitemap-fiestas.xml` se pintan en una función de Vercel
-- (`api/seo.ts`). Como `get_public_region_events` (migración 170), estas
-- consultas sólo responden con la cabecera `x-fiestea-seo` = la clave
-- `seo_pages_key` del Vault, que sólo tiene esa función: con la clave `anon`
-- de la app no se pueden copiar las fiestas.
--
-- La discoteca se identifica por `fiestea_slug(place_name)` (o el nombre del
-- negocio), no por `events.place_slug`: el `place_slug` de una fiesta no
-- cambia nunca (los enlaces ya compartidos), así que una sala renombrada
-- («Social Club Mallorca» → «Social Club») tiene fiestas con los dos.

CREATE OR REPLACE FUNCTION public.fiestea_seo_ok()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(
        (NULLIF(current_setting('request.headers', TRUE), '')::json->>'x-fiestea-seo')
            = (SELECT s.decrypted_secret FROM vault.decrypted_secrets s WHERE s.name = 'seo_pages_key' LIMIT 1),
        FALSE);
$$;
REVOKE ALL ON FUNCTION public.fiestea_seo_ok() FROM PUBLIC, anon, authenticated;

-- Una fiesta, con todo lo que enseña su página.
CREATE OR REPLACE FUNCTION public.get_public_event_page(p_place_slug TEXT, p_slug TEXT)
RETURNS TABLE (
    id UUID, name TEXT, description TEXT, start_date TIMESTAMPTZ, end_date TIMESTAMPTZ,
    poster_url TEXT, place_name TEXT, sala_slug TEXT, address TEXT, city TEXT, region TEXT,
    latitude DOUBLE PRECISION, longitude DOUBLE PRECISION, price NUMERIC, min_age INTEGER,
    booking_url TEXT, lineup JSONB, dress_code TEXT, place_slug TEXT, slug TEXT, updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.fiestea_seo_ok() THEN
        RAISE EXCEPTION 'NOT_AUTHORIZED' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    SELECT e.id, e.name, e.description, e.start_date, e.end_date, e.poster_url,
           COALESCE(e.place_name, v.name), public.fiestea_slug(COALESCE(e.place_name, v.name)),
           COALESCE(e.address, v.address), e.city, e.region, e.latitude, e.longitude,
           e.price, e.min_age, e.booking_url, e.lineup, e.dress_code, e.place_slug, e.slug, e.updated_at
      FROM public.events e
      LEFT JOIN public.venues v ON v.id = e.venue_id
     WHERE e.place_slug = lower(p_place_slug)
       AND e.slug = lower(p_slug)
       AND NOT COALESCE(e.test_lab, FALSE)
     LIMIT 1;
END;
$$;
REVOKE ALL ON FUNCTION public.get_public_event_page(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_event_page(TEXT, TEXT) TO anon;

-- Las próximas fiestas de una discoteca (120 días).
CREATE OR REPLACE FUNCTION public.get_public_place_page(p_sala_slug TEXT)
RETURNS TABLE (
    id UUID, name TEXT, start_date TIMESTAMPTZ, end_date TIMESTAMPTZ, poster_url TEXT,
    place_name TEXT, address TEXT, city TEXT, region TEXT,
    latitude DOUBLE PRECISION, longitude DOUBLE PRECISION, price NUMERIC,
    place_slug TEXT, slug TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.fiestea_seo_ok() THEN
        RAISE EXCEPTION 'NOT_AUTHORIZED' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    SELECT e.id, e.name, e.start_date, e.end_date, e.poster_url,
           COALESCE(e.place_name, v.name), COALESCE(e.address, v.address), e.city, e.region,
           e.latitude, e.longitude, e.price, e.place_slug, e.slug
      FROM public.events e
      LEFT JOIN public.venues v ON v.id = e.venue_id
     WHERE public.fiestea_slug(COALESCE(e.place_name, v.name)) = lower(p_sala_slug)
       AND NOT COALESCE(e.test_lab, FALSE)
       AND COALESCE(e.end_date, e.start_date + INTERVAL '6 hours') > NOW()
       AND e.start_date < NOW() + INTERVAL '120 days'
     ORDER BY e.start_date, e.name
     LIMIT 100;
END;
$$;
REVOKE ALL ON FUNCTION public.get_public_place_page(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_place_page(TEXT) TO anon;

-- Lo que va en el sitemap: las fiestas de ayer a 120 días y sus salas.
CREATE OR REPLACE FUNCTION public.get_public_sitemap_events()
RETURNS TABLE (place_slug TEXT, slug TEXT, sala_slug TEXT, region TEXT, start_date TIMESTAMPTZ, updated_at TIMESTAMPTZ)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.fiestea_seo_ok() THEN
        RAISE EXCEPTION 'NOT_AUTHORIZED' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
    SELECT e.place_slug, e.slug, public.fiestea_slug(COALESCE(e.place_name, v.name)), e.region,
           e.start_date, e.updated_at
      FROM public.events e
      LEFT JOIN public.venues v ON v.id = e.venue_id
     WHERE NOT COALESCE(e.test_lab, FALSE)
       AND e.place_slug IS NOT NULL AND e.slug IS NOT NULL
       AND e.start_date > NOW() - INTERVAL '1 day'
       AND e.start_date < NOW() + INTERVAL '120 days'
     ORDER BY e.start_date
     LIMIT 10000;
END;
$$;
REVOKE ALL ON FUNCTION public.get_public_sitemap_events() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_sitemap_events() TO anon;
