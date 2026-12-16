import { APP_URL, SUPABASE_URL } from './_share.js';

/**
 * `fiestea.es/nochevieja` y `fiestea.es/nochevieja/<ciudad>` (las reglas están
 * en `vercel.json`): páginas para Google con las fiestas de Nochevieja de cada
 * ciudad, en HTML ya pintado (la app es una SPA y Google apenas la lee). Los
 * datos salen de `get_public_region_events` (migración 169), que puede llamar
 * `anon`. Cada fiesta enlaza a su ficha pública y la página empuja a bajar la
 * app. Vercel la guarda una hora en caché.
 */

declare const process: { env: Record<string, string | undefined> };

const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? '';
// Sin ella `get_public_region_events` no responde (migración 170); está en el Vault de Supabase (`seo_pages_key`).
const SEO_KEY = process.env.SEO_PAGES_KEY ?? '';
const WEB = 'https://fiestea.es';
const MADRID = 'Europe/Madrid';
// La ficha de Google Play guarda de dónde viene la descarga (Play Console → Adquisición).
const PLAY = 'https://play.google.com/store/apps/details?id=es.fiestea.app&referrer=utm_source%3Dfiestea_web%26utm_medium%3Dseo%26utm_campaign%3Dnochevieja';
const APPLE = 'https://apps.apple.com/es/app/fiestea/id6824473615';

interface Ciudad {
  nombre: string;
  region: string;
  /** Cómo se busca: «Nochevieja en Madrid», «Nochevieja en Mallorca»… */
  en: string;
}

const CIUDADES: Record<string, Ciudad> = {
  madrid: { nombre: 'Madrid', region: 'Comunidad de Madrid', en: 'Madrid' },
  barcelona: { nombre: 'Barcelona', region: 'Cataluña', en: 'Barcelona' },
  mallorca: { nombre: 'Mallorca', region: 'Illes Balears', en: 'Mallorca' },
  alicante: { nombre: 'Alicante', region: 'Comunitat Valenciana', en: 'Alicante' },
};

interface Fiesta {
  id: string;
  name: string;
  start_date: string;
  end_date: string | null;
  poster_url: string | null;
  place_name: string | null;
  city: string | null;
  price: number | string | null;
  place_slug: string | null;
  slug: string | null;
}

const escapar = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** El año de la próxima Nochevieja: hasta el 1 de enero a mediodía, la que acaba de pasar. */
const anioNochevieja = (ahora = new Date()): number => {
  const enMadrid = new Date(ahora.toLocaleString('en-US', { timeZone: MADRID }));
  const y = enMadrid.getFullYear();
  return enMadrid.getMonth() === 0 && enMadrid.getDate() === 1 && enMadrid.getHours() < 12 ? y - 1 : y;
};

/** Del 31 de diciembre a las 15:00 al 1 de enero a las 10:00, hora de Madrid (UTC+1 en invierno). */
const ventana = (anio: number) => ({
  desde: `${anio}-12-31T14:00:00Z`,
  hasta: `${anio + 1}-01-01T09:00:00Z`,
});

const cargar = async (region: string, anio: number): Promise<Fiesta[]> => {
  if (!SUPABASE_URL || !ANON_KEY || !SEO_KEY) return [];
  const { desde, hasta } = ventana(anio);
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_public_region_events`, {
      method: 'POST',
      headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}`, 'Content-Type': 'application/json', 'x-fiestea-seo': SEO_KEY },
      body: JSON.stringify({ p_region: region, p_from: desde, p_to: hasta }),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const filas = (await res.json()) as Fiesta[];
    return Array.isArray(filas) ? filas : [];
  } catch {
    return [];
  }
};

const enlaceFiesta = (f: Fiesta) =>
  f.place_slug && f.slug ? `${APP_URL}/event/${f.place_slug}/${f.slug}` : `${APP_URL}/event/${f.id}`;

const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: MADRID });

const euros = (p: Fiesta['price']): string | null => {
  const n = p === null || p === '' ? NaN : Number(p);
  if (Number.isNaN(n)) return null;
  if (n === 0) return 'Gratis';
  return `${n.toLocaleString('es-ES', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })} €`;
};

const precioMinimo = (fiestas: Fiesta[]): string | null => {
  const nums = fiestas.map((f) => Number(f.price)).filter((n) => !Number.isNaN(n) && n > 0);
  return nums.length ? euros(Math.min(...nums)) : null;
};

const CSS = `
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:#111113;color:#f4f4f5;font:16px/1.5 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
a{color:inherit}
.wrap{max-width:960px;margin:0 auto;padding:20px}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0 24px}
.logo{display:flex;align-items:center;gap:10px;font-weight:800;font-size:20px;text-decoration:none}
.logo img{width:36px;height:36px;border-radius:10px}
h1{font-size:clamp(28px,6vw,44px);line-height:1.1;margin:8px 0 12px;letter-spacing:-.02em}
h1 em{font-style:normal;color:#f9d000}
.intro{color:#a1a1aa;max-width:640px;margin:0 0 20px}
.cta{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 28px}
.btn{display:inline-flex;align-items:center;gap:8px;padding:12px 18px;border-radius:999px;font-weight:700;text-decoration:none;border:1px solid #3f3f46}
.btn.p{background:#f9d000;color:#111113;border-color:#f9d000}
.tabs{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 20px}
.tabs a{padding:8px 14px;border-radius:999px;border:1px solid #3f3f46;text-decoration:none;font-weight:600;font-size:14px}
.tabs a[aria-current]{background:#f4f4f5;color:#111113;border-color:#f4f4f5}
.lista{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:14px;padding:0;margin:0;list-style:none}
.card{display:block;background:#1c1c1f;border:1px solid #27272a;border-radius:16px;overflow:hidden;text-decoration:none;height:100%}
.card:hover{border-color:#f9d000}
.cartel{aspect-ratio:4/5;background:#27272a center/cover no-repeat;display:block;width:100%;object-fit:cover}
.info{padding:12px 14px 14px}
.info h3{font-size:16px;line-height:1.25;margin:0 0 6px}
.meta{color:#a1a1aa;font-size:14px;margin:0}
.precio{display:inline-block;margin-top:8px;font-weight:700;color:#f9d000;font-size:14px}
.vacio{background:#1c1c1f;border:1px solid #27272a;border-radius:16px;padding:24px;color:#a1a1aa}
.ciudades{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:14px;list-style:none;padding:0}
.ciudades a{display:block;padding:22px;border-radius:16px;background:#1c1c1f;border:1px solid #27272a;text-decoration:none;font-size:20px;font-weight:800}
.ciudades span{display:block;font-size:14px;font-weight:500;color:#a1a1aa;margin-top:4px}
section.app{margin:40px 0 0;padding:24px;border-radius:20px;background:#f9d000;color:#111113}
section.app h2{margin:0 0 8px;font-size:24px}
section.app p{margin:0 0 16px}
section.app .btn{border-color:#111113}
section.app .btn.p{background:#111113;color:#f9d000;border-color:#111113}
footer{color:#71717a;font-size:13px;padding:32px 0 8px}
footer a{color:#a1a1aa}
`;

const botones = () => `<div class="cta">
  <a class="btn p" href="${PLAY}" rel="nofollow">Descargar en Google Play</a>
  <a class="btn" href="${APPLE}" rel="nofollow">Descargar en App Store</a>
</div>`;

const pagina = (o: { titulo: string; descripcion: string; url: string; cuerpo: string; jsonLd: unknown[]; imagen?: string }) => `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapar(o.titulo)}</title>
<meta name="description" content="${escapar(o.descripcion)}">
<link rel="canonical" href="${escapar(o.url)}">
<meta name="theme-color" content="#111113">
<link rel="icon" href="/icons/icon-48.png" type="image/png" sizes="48x48">
<link rel="icon" href="/icons/icon-96.png" type="image/png" sizes="96x96">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Fiestea">
<meta property="og:locale" content="es_ES">
<meta property="og:title" content="${escapar(o.titulo)}">
<meta property="og:description" content="${escapar(o.descripcion)}">
<meta property="og:url" content="${escapar(o.url)}">
<meta property="og:image" content="${escapar(o.imagen ?? `${WEB}/og-image.png`)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="apple-itunes-app" content="app-id=6824473615">
<style>${CSS}</style>
${o.jsonLd.map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, '\\u003c')}</script>`).join('\n')}
</head>
<body>
<div class="wrap">
<header>
  <a class="logo" href="${WEB}/"><img src="/icons/icon-96.png" alt="" width="36" height="36">Fiestea</a>
  <a class="btn p" href="${PLAY}" rel="nofollow">Bajar la app</a>
</header>
${o.cuerpo}
<section class="app">
  <h2>Todas las fiestas de España en tu móvil</h2>
  <p>Con Fiestea ves las fiestas de tu ciudad, sus precios y su cartel, marcas a las que vas y te avisamos cuando salen fiestas nuevas. Gratis.</p>
  ${botones()}
</section>
<footer>
  <p>Los datos de cada fiesta los publica su organizador; compruébalos en su web antes de ir.</p>
  <p><a href="${WEB}/">Fiestea</a> · <a href="${WEB}/legal/privacidad">Privacidad</a> · <a href="${WEB}/legal/aviso-legal">Aviso legal</a></p>
</footer>
</div>
</body>
</html>`;

const pestanas = (actual: string | null) =>
  `<nav class="tabs" aria-label="Ciudades">${Object.entries(CIUDADES)
    .map(([clave, c]) => `<a href="/nochevieja/${clave}"${clave === actual ? ' aria-current="page"' : ''}>${escapar(c.nombre)}</a>`)
    .join('')}</nav>`;

const tarjeta = (f: Fiesta) => {
  const sitio = [f.place_name, f.city && f.city !== f.place_name ? f.city : null].filter(Boolean).join(' · ');
  const precio = euros(f.price);
  const cartel = f.poster_url
    ? `<img class="cartel" src="${escapar(f.poster_url)}" alt="Cartel de ${escapar(f.name)}" loading="lazy" decoding="async">`
    : '<span class="cartel" aria-hidden="true"></span>';
  return `<li><a class="card" href="${escapar(enlaceFiesta(f))}">${cartel}<div class="info"><h3>${escapar(f.name)}</h3><p class="meta">${escapar(
    [hora(f.start_date), sitio].filter(Boolean).join(' · '),
  )}</p>${precio ? `<span class="precio">${precio === 'Gratis' ? 'Gratis' : `Desde ${precio}`}</span>` : ''}</div></a></li>`;
};

/** Los datos estructurados de cada fiesta (Google los puede enseñar en sus resultados). */
const eventoLd = (f: Fiesta) => {
  const n = Number(f.price);
  return {
    '@type': 'Event',
    name: f.name,
    startDate: f.start_date,
    ...(f.end_date ? { endDate: f.end_date } : {}),
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    url: enlaceFiesta(f),
    ...(f.poster_url ? { image: [f.poster_url] } : {}),
    location: {
      '@type': 'Place',
      name: f.place_name ?? f.city ?? '',
      address: { '@type': 'PostalAddress', addressLocality: f.city ?? '', addressCountry: 'ES' },
    },
    ...(!Number.isNaN(n) && f.price !== null
      ? { offers: { '@type': 'Offer', price: n.toFixed(2), priceCurrency: 'EUR', url: enlaceFiesta(f) } }
      : {}),
  };
};

const paginaCiudad = async (clave: string, c: Ciudad) => {
  const anio = anioNochevieja();
  const fiestas = await cargar(c.region, anio);
  const url = `${WEB}/nochevieja/${clave}`;
  const desde = precioMinimo(fiestas);
  const titulo = `Fiestas de Nochevieja ${anio} en ${c.en}: discotecas, precios y entradas · Fiestea`;
  const descripcion = fiestas.length
    ? `${fiestas.length} fiestas de Nochevieja ${anio} en ${c.en}${desde ? `, desde ${desde}` : ''}: discotecas, horarios, carteles y entradas. Compáralas todas en una sola app.`
    : `Las fiestas de Nochevieja ${anio} en ${c.en}: discotecas, horarios y entradas en cuanto se publican.`;
  const cuerpo = `<main>
<p class="meta">Nochevieja ${anio} · ${escapar(c.nombre)}</p>
<h1>Fiestas de Nochevieja en <em>${escapar(c.en)}</em></h1>
<p class="intro">${
    fiestas.length
      ? `${fiestas.length} fiestas para despedir ${anio} en ${escapar(c.en)}${desde ? `, desde ${desde}` : ''}. Toca una para ver el cartel, el horario y dónde comprar la entrada.`
      : `Todavía no hay fiestas publicadas para esta noche en ${escapar(c.en)}. Baja la app y te avisamos en cuanto salgan.`
  }</p>
${botones()}
${pestanas(clave)}
${fiestas.length ? `<ul class="lista">${fiestas.map(tarjeta).join('')}</ul>` : '<p class="vacio">Aún no hay fiestas publicadas. Vuelve pronto.</p>'}
</main>`;
  const jsonLd: unknown[] = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Fiestea', item: `${WEB}/` },
        { '@type': 'ListItem', position: 2, name: `Nochevieja ${anio}`, item: `${WEB}/nochevieja` },
        { '@type': 'ListItem', position: 3, name: c.nombre, item: url },
      ],
    },
  ];
  if (fiestas.length) {
    jsonLd.push({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: `Fiestas de Nochevieja ${anio} en ${c.en}`,
      itemListElement: fiestas.map((f, i) => ({ '@type': 'ListItem', position: i + 1, item: eventoLd(f) })),
    });
  }
  const imagen = fiestas.find((f) => f.poster_url?.startsWith('https://'))?.poster_url ?? undefined;
  return pagina({ titulo, descripcion, url, cuerpo, jsonLd, imagen });
};

const paginaIndice = async () => {
  const anio = anioNochevieja();
  const cuentas = await Promise.all(Object.values(CIUDADES).map((c) => cargar(c.region, anio).then((f) => f.length)));
  const total = cuentas.reduce((a, b) => a + b, 0);
  const url = `${WEB}/nochevieja`;
  const titulo = `Fiestas de Nochevieja ${anio} en Madrid, Barcelona, Mallorca y Alicante · Fiestea`;
  const descripcion = `${total ? `${total} fiestas` : 'Las fiestas'} de Nochevieja ${anio} en Madrid, Barcelona, Mallorca y Alicante: discotecas, horarios, precios y entradas en una sola app.`;
  const cuerpo = `<main>
<p class="meta">Nochevieja ${anio}</p>
<h1>¿Dónde salir en <em>Nochevieja</em>?</h1>
<p class="intro">${total ? `${total} fiestas` : 'Las fiestas'} de Nochevieja de las discotecas y salas de cada ciudad, con su cartel, su horario y su precio. Elige ciudad:</p>
<ul class="ciudades">${Object.entries(CIUDADES)
    .map(([clave, c], i) => `<li><a href="/nochevieja/${clave}">${escapar(c.nombre)}<span>${cuentas[i] ? `${cuentas[i]} fiestas` : 'Próximamente'}</span></a></li>`)
    .join('')}</ul>
${botones()}
</main>`;
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Fiestea', item: `${WEB}/` },
        { '@type': 'ListItem', position: 2, name: `Nochevieja ${anio}`, item: url },
      ],
    },
  ];
  return pagina({ titulo, descripcion, url, cuerpo, jsonLd });
};

export async function GET(request: Request): Promise<Response> {
  const ciudad = (new URL(request.url).searchParams.get('ciudad') ?? '').toLowerCase();
  const cabeceras = {
    'Content-Type': 'text/html; charset=utf-8',
    // Una hora en la CDN; mientras se renueva, la copia anterior.
    'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
  };
  if (!ciudad) return new Response(await paginaIndice(), { headers: cabeceras });
  const c = CIUDADES[ciudad];
  if (!c) return Response.redirect(`${WEB}/nochevieja`, 301);
  return new Response(await paginaCiudad(ciudad, c), { headers: cabeceras });
}
