-- 164 · Escáner de Alicante: Texaco y las discotecas de Fourvenues (11-12-2026)
--
-- · Texaco (Playa de San Juan) vende en su web: `scan-sync` la lee con la
--   fuente `texaco` y sus fiestas pasan solas a la app (`scan_auto_import`).
-- · Marmarela, Copity, Upikum, Magma Club y The One venden por Fourvenues, que
--   no se deja leer desde el servidor: las lee el PC (`tools/escaner-alicante.mjs`,
--   fuente `fourvenues`), como Zar Society (migración 159).
-- Cada fiesta lleva la sala en `place_name`, así que cada discoteca tiene su
-- ficha `/sala/<nombre>` con sus fiestas.

ALTER TABLE public.scanned_events DROP CONSTRAINT IF EXISTS scanned_events_source_check;
ALTER TABLE public.scanned_events ADD CONSTRAINT scanned_events_source_check
    CHECK (source = ANY (ARRAY['xceed', 'ra', 'fourvenues', 'ticketclub', 'fever', 'social', 'moli', 'banana', 'texaco']));

-- Microsite de Fourvenues de cada sala (enlaces de entradas).
INSERT INTO public.fourvenues_microsites (place_key, slug) VALUES
    ('marmarela', 'marmarela'),
    ('copity', 'copity'),
    ('upikum', 'upikum-club'),
    ('upikum club', 'upikum-club'),
    ('magma', 'magma-club'),
    ('magma club', 'magma-club'),
    ('the one', 'sala-the-one1'),
    ('sala the one', 'sala-the-one1')
ON CONFLICT (place_key) DO NOTHING;

-- Cada día a las 10:05 de Madrid (el cron va en UTC: se lanza a las 8 y a las
-- 9 y sólo pasa la que cae a las 10 en Madrid, en invierno y en verano).
SELECT cron.unschedule('fiestea-escaner-alicante')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'fiestea-escaner-alicante');
SELECT cron.schedule(
    'fiestea-escaner-alicante',
    '5 8,9 * * *',
    $$SELECT public.trigger_scan_sync(ARRAY['alicante']) WHERE EXTRACT(HOUR FROM now() AT TIME ZONE 'Europe/Madrid') = 10$$
);
