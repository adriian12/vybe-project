import { APP_URL, SUPABASE_URL, posterVersion } from './_share.js';

/**
 * Común a las páginas para Google que se pintan en el servidor
 * (`api/fiestas.ts`: Nochevieja; `api/seo.ts`: cada fiesta, cada discoteca,
 * cada ciudad y el sitemap): la plantilla, los estilos y la consulta a
 * Supabase con la clave `x-fiestea-seo` (migraciones 170 y 171).
 */

declare const process: { env: Record<string, string | undefined> };

const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? '';
// Sin ella las consultas públicas no responden (migración 170); está en el Vault de Supabase (`seo_pages_key`).
const SEO_KEY = process.env.SEO_PAGES_KEY ?? '';
export const WEB = 'https://fiestea.es';
export const MADRID = 'Europe/Madrid';
export const APPLE = 'https://apps.apple.com/es/app/fiestea/id6824473615';
/** La ficha de Google Play guarda de dónde viene la descarga (Play Console → Adquisición). */
export const playUrl = (campana: string) =>
  `https://play.google.com/store/apps/details?id=es.fiestea.app&referrer=utm_source%3Dfiestea_web%26utm_medium%3Dseo%26utm_campaign%3D${encodeURIComponent(campana)}`;

export interface Ciudad {
  nombre: string;
  /** Tal como la guarda `events.region`. */
  region: string;
  /** Cómo se busca: «… en Madrid», «… en Mallorca». */
  en: string;
  /** Otro nombre con el que también se busca («Palma de Mallorca»), para los textos. */
  alias?: string;
}

export const CIUDADES: Record<string, Ciudad> = {
  madrid: { nombre: 'Madrid', region: 'Comunidad de Madrid', en: 'Madrid' },
  barcelona: { nombre: 'Barcelona', region: 'Cataluña', en: 'Barcelona' },
  mallorca: { nombre: 'Mallorca', region: 'Illes Balears', en: 'Mallorca', alias: 'Palma de Mallorca' },
  alicante: { nombre: 'Alicante', region: 'Comunitat Valenciana', en: 'Alicante' },
};

export const ciudadDeRegion = (region: string | null | undefined): [string, Ciudad] | null =>
  Object.entries(CIUDADES).find(([, c]) => c.region === region) ?? null;

export const escapar = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Corta un texto en la última palabra entera que quepa (Google trunca títulos a ~60-70 caracteres). */
export const recortar = (s: string, max: number) => {
  const t = s.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const corte = t.slice(0, max - 1);
  const espacio = corte.lastIndexOf(' ');
  return `${(espacio > max * 0.5 ? corte.slice(0, espacio) : corte).replace(/[\s,;:·\-–—+&(]+$/, '')}…`;
};

/** El nombre de la sala sin la dirección que algunas webs le pegan («TBA - Studio Stereo, close to pl. Catalunya, 08007…»). */
export const salaCorta = (s: string) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > 28 && t.includes(',') ? t.slice(0, t.indexOf(',')).trim() : t;
};

/** Si la ciudad ya está en el nombre («Noxe Barcelona»), no la repite. */
export const conCiudad = (nombre: string, ciudad: string | null | undefined) =>
  ciudad && !nombre.toLowerCase().includes(ciudad.toLowerCase()) ? `${nombre}, ${ciudad}` : nombre;

/** Une frases hasta llenar la descripción (Google enseña ~155 caracteres). */
export const frases = (partes: string[], max = 158) => {
  let out = '';
  for (const p of partes.filter(Boolean)) {
    const siguiente = out ? `${out} ${p}` : p;
    if (siguiente.length > max) {
      if (!out) out = recortar(p, max);
      break;
    }
    out = siguiente;
  }
  return out;
};

/** Llama a una consulta pública de Supabase; si algo falla, `null`. */
export const rpc = async <T>(nombre: string, cuerpo: Record<string, unknown>): Promise<T | null> => {
  if (!SUPABASE_URL || !ANON_KEY || !SEO_KEY) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${nombre}`, {
      method: 'POST',
      headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}`, 'Content-Type': 'application/json', 'x-fiestea-seo': SEO_KEY },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
};

/** Lo mínimo de una fiesta para su tarjeta y su `Event`. */
export interface FiestaBase {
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
  address?: string | null;
}

/** Su página en fiestea.es (si no tiene slug, su ficha en la app). */
export const enlaceFiesta = (f: Pick<FiestaBase, 'id' | 'place_slug' | 'slug'>) =>
  f.place_slug && f.slug ? `${WEB}/fiesta/${f.place_slug}/${f.slug}` : `${APP_URL}/event/${f.id}`;

export const enlaceApp = (f: Pick<FiestaBase, 'id' | 'place_slug' | 'slug'>) =>
  f.place_slug && f.slug ? `${APP_URL}/event/${f.place_slug}/${f.slug}` : `${APP_URL}/event/${f.id}`;

export const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: MADRID });

export const dia = (iso: string) =>
  new Date(iso).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: MADRID });

export const diaCorto = (iso: string) =>
  new Date(iso).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', timeZone: MADRID });

export const euros = (p: FiestaBase['price']): string | null => {
  const n = p === null || p === '' ? NaN : Number(p);
  if (Number.isNaN(n)) return null;
  if (n === 0) return 'Gratis';
  return `${n.toLocaleString('es-ES', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })} €`;
};

export const precioMinimo = (fiestas: FiestaBase[]): string | null => {
  const nums = fiestas.map((f) => Number(f.price)).filter((n) => !Number.isNaN(n) && n > 0);
  return nums.length ? euros(Math.min(...nums)) : null;
};

export const CSS = `
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:#111113;color:#f4f4f5;font:16px/1.5 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
a{color:inherit}
.wrap{max-width:960px;margin:0 auto;padding:20px}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0 24px}
.logo{display:flex;align-items:center;gap:10px;font-weight:800;font-size:20px;text-decoration:none}
.logo img{width:36px;height:36px;border-radius:10px}
h1{font-size:clamp(28px,6vw,44px);line-height:1.1;margin:8px 0 12px;letter-spacing:-.02em}
h1 em{font-style:normal;color:#f9d000}
h2{font-size:22px;margin:32px 0 12px}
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
.ficha{display:grid;grid-template-columns:minmax(0,340px) minmax(0,1fr);gap:28px;align-items:start}
.ficha .cartel{border-radius:18px}
@media (max-width:720px){.ficha{grid-template-columns:1fr}}
.datos{list-style:none;padding:0;margin:0 0 24px;display:grid;gap:10px}
.datos li{background:#1c1c1f;border:1px solid #27272a;border-radius:14px;padding:12px 14px}
.datos b{display:block;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#a1a1aa;margin-bottom:2px}
.texto{color:#d4d4d8;white-space:pre-line;margin:0 0 24px}
.aviso{background:#3f3f46;border-radius:14px;padding:14px;margin:0 0 20px}
nav.migas{font-size:14px;color:#a1a1aa;margin:0 0 8px}
nav.migas a{text-decoration:none}
section.app{margin:40px 0 0;padding:24px;border-radius:20px;background:#f9d000;color:#111113}
section.app h2{margin:0 0 8px;font-size:24px}
section.app p{margin:0 0 16px}
section.app .btn{border-color:#111113}
section.app .btn.p{background:#111113;color:#f9d000;border-color:#111113}
footer{color:#71717a;font-size:13px;padding:32px 0 8px}
footer a{color:#a1a1aa}
`;

export const botones = (campana: string) => `<div class="cta">
  <a class="btn p" href="${playUrl(campana)}" rel="nofollow">Descargar en Google Play</a>
  <a class="btn" href="${APPLE}" rel="nofollow">Descargar en App Store</a>
</div>`;

/**
 * El cartel de la primera fiesta que tenga, para la vista previa al compartir:
 * pasa por `share-image` porque WhatsApp no enseña los AVIF ni los muy pesados.
 */
export const imagenCompartir = (fiestas: Pick<FiestaBase, 'id' | 'poster_url'>[]): string | undefined => {
  const f = fiestas.find((x) => x.poster_url?.startsWith('https://'));
  return f?.poster_url ? `${WEB}/api/share-image?id=${f.id}&v=${posterVersion(f.poster_url)}` : undefined;
};

export const pagina = (o: {
  titulo: string;
  descripcion: string;
  url: string;
  cuerpo: string;
  jsonLd: unknown[];
  imagen?: string;
  campana: string;
  /** Para lo que ya pasó o no existe: que Google no lo guarde. */
  noindex?: boolean;
}) => `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapar(o.titulo)}</title>
<meta name="description" content="${escapar(o.descripcion)}">
${o.noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${escapar(o.url)}">`}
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
  <a class="btn p" href="${playUrl(o.campana)}" rel="nofollow">Bajar la app</a>
</header>
${o.cuerpo}
<section class="app">
  <h2>Todas las fiestas de España en tu móvil</h2>
  <p>Con Fiestea ves las fiestas de tu ciudad, sus precios y su cartel, marcas a las que vas y te avisamos cuando salen fiestas nuevas. Gratis.</p>
  ${botones(o.campana)}
</section>
<footer>
  <p>Los datos de cada fiesta los publica su organizador; compruébalos en su web antes de ir.</p>
  <p><a href="${WEB}/">Fiestea</a> · <a href="${WEB}/fiestas">Fiestas por ciudad</a> · <a href="${WEB}/tardeo">Tardeos</a> · <a href="${WEB}/nochevieja">Nochevieja</a> · <a href="${WEB}/legal/privacidad">Privacidad</a> · <a href="${WEB}/legal/aviso-legal">Aviso legal</a></p>
</footer>
</div>
</body>
</html>`;

export const tarjeta = (f: FiestaBase, conDia = false) => {
  const sitio = [f.place_name, f.city && f.city !== f.place_name ? f.city : null].filter(Boolean).join(' · ');
  const precio = euros(f.price);
  const cartel = f.poster_url
    ? `<img class="cartel" src="${escapar(f.poster_url)}" alt="Cartel de ${escapar(f.name)}" loading="lazy" decoding="async">`
    : '<span class="cartel" aria-hidden="true"></span>';
  const cuando = conDia ? `${diaCorto(f.start_date)} · ${hora(f.start_date)}` : hora(f.start_date);
  return `<li><a class="card" href="${escapar(enlaceFiesta(f))}">${cartel}<div class="info"><h3>${escapar(f.name)}</h3><p class="meta">${escapar(
    [cuando, sitio].filter(Boolean).join(' · '),
  )}</p>${precio ? `<span class="precio">${precio === 'Gratis' ? 'Gratis' : `Desde ${precio}`}</span>` : ''}</div></a></li>`;
};

/** Los datos estructurados de una fiesta (Google los puede enseñar en sus resultados). */
export const eventoLd = (
  f: FiestaBase & {
    description?: string | null;
    region?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    booking_url?: string | null;
    lineup?: { name?: string }[] | null;
    min_age?: number | null;
  },
) => {
  const n = Number(f.price);
  const url = enlaceFiesta(f);
  const artistas = (f.lineup ?? []).map((a) => a?.name?.trim()).filter((a): a is string => !!a);
  return {
    '@type': 'Event',
    name: f.name,
    startDate: f.start_date,
    ...(f.end_date ? { endDate: f.end_date } : {}),
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    url,
    ...(f.poster_url ? { image: [f.poster_url] } : {}),
    // Google la recomienda: si el organizador no puso texto, una frase con lo básico.
    description: f.description
      ? f.description.slice(0, 500)
      : `${f.name}${f.place_name ? ` en ${f.place_name}` : ''}${f.city && f.city !== f.place_name ? `, ${f.city}` : ''}.${artistas.length ? ` Con ${artistas.slice(0, 5).join(', ')}.` : ''} Cartel, horario y entradas en Fiestea.`,
    location: {
      '@type': 'Place',
      name: f.place_name ?? f.city ?? '',
      address: {
        '@type': 'PostalAddress',
        ...(f.address ? { streetAddress: f.address } : {}),
        addressLocality: f.city ?? '',
        ...(f.region ? { addressRegion: f.region } : {}),
        addressCountry: 'ES',
      },
      ...(f.latitude != null && f.longitude != null ? { geo: { '@type': 'GeoCoordinates', latitude: f.latitude, longitude: f.longitude } } : {}),
    },
    ...(f.place_name ? { organizer: { '@type': 'Organization', name: f.place_name } } : {}),
    ...(artistas.length ? { performer: artistas.map((a) => ({ '@type': 'PerformingGroup', name: a })) } : {}),
    ...(f.min_age && f.min_age >= 18 ? { typicalAgeRange: `${f.min_age}-` } : {}),
    ...(!Number.isNaN(n) && f.price !== null
      ? {
          offers: {
            '@type': 'Offer',
            price: n.toFixed(2),
            priceCurrency: 'EUR',
            url: f.booking_url || url,
            availability: 'https://schema.org/InStock',
          },
        }
      : {}),
  };
};

export const cabecerasHtml = {
  'Content-Type': 'text/html; charset=utf-8',
  // Una hora en la CDN; mientras se renueva, la copia anterior.
  'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
};
