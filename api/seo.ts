import { APP_URL } from './_share.js';
import {
  CIUDADES,
  MADRID,
  WEB,
  botones,
  cabecerasHtml,
  ciudadDeRegion,
  dia,
  enlaceApp,
  escapar,
  euros,
  eventoLd,
  hora,
  pagina,
  precioMinimo,
  rpc,
  tarjeta,
} from './_pagina.js';
import type { FiestaBase } from './_pagina.js';

/**
 * Las páginas de fiestea.es para que las fiestas salgan en Google (reglas en
 * `vercel.json`), en HTML ya pintado: la app es una SPA y vive en
 * app.fiestea.es, que va con `noindex`.
 *
 *   /fiesta/<place_slug>/<slug>  una fiesta, con su `Event` en JSON-LD
 *   /discoteca/<sala>            las próximas fiestas de una sala
 *   /fiestas, /fiestas/<ciudad>  las de los próximos 7 días por ciudad
 *   /sitemap-fiestas.xml         todo lo anterior, de ayer a 120 días
 *
 * Datos: migración 171 (y `get_public_region_events`, 170), con la clave
 * `x-fiestea-seo`. Una hora en la caché de Vercel.
 */

const CAMPANA = 'fiestas';

interface FiestaPagina extends FiestaBase {
  description: string | null;
  sala_slug: string | null;
  region: string | null;
  latitude: number | null;
  longitude: number | null;
  min_age: number | null;
  booking_url: string | null;
  lineup: { name?: string }[] | null;
  dress_code: string | null;
  updated_at: string | null;
}

interface FiestaSala extends FiestaBase {
  region: string | null;
  latitude: number | null;
  longitude: number | null;
}

interface FilaSitemap {
  place_slug: string;
  slug: string;
  sala_slug: string | null;
  region: string | null;
  start_date: string;
  updated_at: string | null;
}

const SLUG = /^[a-z0-9-]{1,120}$/;
const HORAS = 3_600_000;

const noEncontrada = (url: string, mensaje: string) =>
  new Response(
    pagina({
      titulo: 'Fiesta no encontrada · Fiestea',
      descripcion: 'Las fiestas de España en una sola app.',
      url,
      noindex: true,
      campana: CAMPANA,
      jsonLd: [],
      cuerpo: `<main><h1>${escapar(mensaje)}</h1><p class="intro">Mira las <a href="/fiestas">fiestas de esta semana</a> o baja la app para ver todas.</p></main>`,
    }),
    { status: 404, headers: { ...cabecerasHtml, 'Cache-Control': 'public, max-age=0, s-maxage=600' } },
  );

const migas = (items: [string, string][]) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })),
});

const migasHtml = (items: [string, string][]) =>
  `<nav class="migas" aria-label="Estás en">${items
    .map(([n, u], i) => (i === items.length - 1 ? escapar(n) : `<a href="${escapar(u)}">${escapar(n)}</a>`))
    .join(' › ')}</nav>`;

// ------------------------------------------------------------------ fiesta
const paginaFiesta = async (placeSlug: string, slug: string): Promise<Response> => {
  const url = `${WEB}/fiesta/${placeSlug}/${slug}`;
  const filas = await rpc<FiestaPagina[]>('get_public_event_page', { p_place_slug: placeSlug, p_slug: slug });
  const f = Array.isArray(filas) ? filas[0] : undefined;
  if (!f) return noEncontrada(url, 'Esta fiesta ya no está en Fiestea');

  const fin = new Date(f.end_date ?? new Date(new Date(f.start_date).getTime() + 6 * HORAS)).getTime();
  const pasada = fin < Date.now();
  const sala = f.place_name ?? f.city ?? 'la sala';
  const ciudad = ciudadDeRegion(f.region);
  const precio = euros(f.price);
  const cuando = `${dia(f.start_date)}, ${hora(f.start_date)}${f.end_date ? ` – ${hora(f.end_date)}` : ''}`;
  const artistas = (f.lineup ?? []).map((a) => a?.name?.trim()).filter((a): a is string => !!a);
  const lugar = [f.place_name, f.city && f.city !== f.place_name ? f.city : null].filter(Boolean).join(', ');

  const titulo = `${f.name} · ${sala}${f.city && f.city !== sala ? `, ${f.city}` : ''} · ${new Date(f.start_date).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: MADRID })} · Fiestea`;
  const descripcion = [
    `${f.name} en ${lugar || sala}, el ${cuando}.`,
    precio ? (precio === 'Gratis' ? 'Entrada gratis.' : `Entradas desde ${precio}.`) : '',
    artistas.length ? `Con ${artistas.slice(0, 4).join(', ')}.` : '',
    'Cartel, horario y entradas en Fiestea.',
  ]
    .filter(Boolean)
    .join(' ')
    .slice(0, 300);

  const items: [string, string][] = [['Fiestea', `${WEB}/`]];
  if (ciudad) items.push([`Fiestas en ${ciudad[1].en}`, `${WEB}/fiestas/${ciudad[0]}`]);
  if (f.sala_slug && f.place_name) items.push([f.place_name, `${WEB}/discoteca/${f.sala_slug}`]);
  items.push([f.name, url]);

  const mapa =
    f.latitude != null && f.longitude != null
      ? `https://www.google.com/maps/search/?api=1&query=${f.latitude},${f.longitude}`
      : f.address
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(f.address)}`
        : null;

  const datos = [
    ['Cuándo', cuando],
    ['Dónde', [f.place_name, f.address].filter(Boolean).join(' · ') || lugar],
    precio ? ['Precio', precio === 'Gratis' ? 'Gratis' : `Desde ${precio}`] : null,
    f.min_age && f.min_age >= 16 ? ['Edad', `+${f.min_age}`] : null,
    f.dress_code ? ['Dress code', f.dress_code] : null,
    artistas.length ? ['Line-up', artistas.join(', ')] : null,
  ].filter((d): d is string[] => !!d);

  const cartel = f.poster_url
    ? `<img class="cartel" src="${escapar(f.poster_url)}" alt="Cartel de ${escapar(f.name)}" width="340" height="425">`
    : '<span class="cartel" aria-hidden="true"></span>';

  const entradas = f.booking_url
    ? `<a class="btn p" href="${escapar(f.booking_url)}" rel="nofollow noopener" target="_blank">${precio === 'Gratis' ? 'Apuntarse' : 'Comprar entradas'}</a>`
    : '';

  const cuerpo = `<main>
${migasHtml(items)}
<div class="ficha">
<div>${cartel}</div>
<div>
<h1>${escapar(f.name)}</h1>
${pasada ? `<p class="aviso">Esta fiesta ya pasó. Mira las <a href="${f.sala_slug ? `/discoteca/${escapar(f.sala_slug)}` : '/fiestas'}">próximas fiestas${f.place_name ? ` de ${escapar(f.place_name)}` : ''}</a>.</p>` : ''}
<ul class="datos">${datos.map(([k, v]) => `<li><b>${escapar(k)}</b>${escapar(v)}</li>`).join('')}</ul>
<div class="cta">${entradas}<a class="btn${entradas ? '' : ' p'}" href="${escapar(enlaceApp(f))}">Ver en la app</a>${mapa ? `<a class="btn" href="${escapar(mapa)}" rel="nofollow noopener" target="_blank">Cómo llegar</a>` : ''}</div>
${f.description ? `<p class="texto">${escapar(f.description.slice(0, 2500))}</p>` : ''}
${f.sala_slug && f.place_name ? `<p class="meta"><a href="/discoteca/${escapar(f.sala_slug)}">Más fiestas en ${escapar(f.place_name)}</a>${ciudad ? ` · <a href="/fiestas/${ciudad[0]}">Fiestas en ${escapar(ciudad[1].en)} esta semana</a>` : ''}</p>` : ''}
</div>
</div>
</main>`;

  const jsonLd: unknown[] = [migas(items), { '@context': 'https://schema.org', ...eventoLd(f) }];
  const imagen = f.poster_url?.startsWith('https://') ? f.poster_url : undefined;
  // Las que pasaron hace más de dos días ya no tienen que salir en Google.
  const noindex = fin < Date.now() - 48 * HORAS;
  return new Response(pagina({ titulo, descripcion, url, cuerpo, jsonLd, imagen, campana: CAMPANA, noindex }), {
    headers: cabecerasHtml,
  });
};

// ---------------------------------------------------------------- discoteca
const paginaSala = async (sala: string): Promise<Response> => {
  const url = `${WEB}/discoteca/${sala}`;
  const filas = await rpc<FiestaSala[]>('get_public_place_page', { p_sala_slug: sala });
  const fiestas = Array.isArray(filas) ? filas : [];
  if (!fiestas.length) return noEncontrada(url, 'Esta sala no tiene fiestas próximas en Fiestea');

  const f0 = fiestas[0];
  const nombre = f0.place_name ?? sala;
  const ciudad = ciudadDeRegion(f0.region);
  const donde = f0.city ?? ciudad?.[1].en ?? '';
  const desde = precioMinimo(fiestas);
  const titulo = `${nombre}${donde && donde !== nombre ? ` (${donde})` : ''}: próximas fiestas, horarios y entradas · Fiestea`;
  const descripcion = `${fiestas.length} ${fiestas.length === 1 ? 'fiesta próxima' : 'próximas fiestas'} en ${nombre}${donde && donde !== nombre ? `, ${donde}` : ''}${desde ? `, desde ${desde}` : ''}: carteles, horarios, precios y entradas.`;
  const items: [string, string][] = [['Fiestea', `${WEB}/`]];
  if (ciudad) items.push([`Fiestas en ${ciudad[1].en}`, `${WEB}/fiestas/${ciudad[0]}`]);
  items.push([nombre, url]);

  const cuerpo = `<main>
${migasHtml(items)}
<h1>Fiestas en <em>${escapar(nombre)}</em></h1>
<p class="intro">${f0.address ? `${escapar(f0.address)}. ` : ''}${fiestas.length} ${fiestas.length === 1 ? 'fiesta próxima' : 'próximas fiestas'}${desde ? `, desde ${desde}` : ''}. Toca una para ver el cartel, el horario y las entradas.</p>
${botones(CAMPANA)}
<ul class="lista">${fiestas.map((f) => tarjeta(f, true)).join('')}</ul>
</main>`;
  const lugar = {
    '@context': 'https://schema.org',
    '@type': 'NightClub',
    name: nombre,
    url,
    ...(f0.address || f0.city
      ? {
          address: {
            '@type': 'PostalAddress',
            ...(f0.address ? { streetAddress: f0.address } : {}),
            addressLocality: f0.city ?? '',
            ...(f0.region ? { addressRegion: f0.region } : {}),
            addressCountry: 'ES',
          },
        }
      : {}),
    ...(f0.latitude != null && f0.longitude != null ? { geo: { '@type': 'GeoCoordinates', latitude: f0.latitude, longitude: f0.longitude } } : {}),
    event: fiestas.slice(0, 30).map((f) => eventoLd(f)),
  };
  const imagen = fiestas.find((f) => f.poster_url?.startsWith('https://'))?.poster_url ?? undefined;
  return new Response(pagina({ titulo, descripcion, url, cuerpo, jsonLd: [migas(items), lugar], imagen, campana: CAMPANA }), {
    headers: cabecerasHtml,
  });
};

// ------------------------------------------------------------------ ciudad
const SEMANA = 7 * 24 * HORAS;

const cargarCiudad = async (region: string): Promise<FiestaBase[]> => {
  const ahora = Date.now();
  const filas = await rpc<FiestaBase[]>('get_public_region_events', {
    p_region: region,
    p_from: new Date(ahora - 6 * HORAS).toISOString(),
    p_to: new Date(ahora + SEMANA).toISOString(),
  });
  return (Array.isArray(filas) ? filas : []).filter(
    (f) => new Date(f.end_date ?? new Date(f.start_date).getTime() + 6 * HORAS).getTime() > ahora,
  );
};

const pestanas = (actual: string | null) =>
  `<nav class="tabs" aria-label="Ciudades">${Object.entries(CIUDADES)
    .map(([clave, c]) => `<a href="/fiestas/${clave}"${clave === actual ? ' aria-current="page"' : ''}>${escapar(c.nombre)}</a>`)
    .join('')}</nav>`;

const paginaCiudad = async (clave: string): Promise<Response> => {
  const c = CIUDADES[clave];
  if (!c) return Response.redirect(`${WEB}/fiestas`, 301);
  const fiestas = await cargarCiudad(c.region);
  const url = `${WEB}/fiestas/${clave}`;
  const desde = precioMinimo(fiestas);
  const titulo = `Fiestas en ${c.en} esta semana: discotecas, tardeos y entradas · Fiestea`;
  const descripcion = fiestas.length
    ? `${fiestas.length} fiestas en ${c.en} los próximos 7 días${desde ? `, desde ${desde}` : ''}: discotecas, tardeos, horarios, carteles y entradas en una sola app.`
    : `Las fiestas de ${c.en}: discotecas, tardeos, horarios y entradas en cuanto se publican.`;
  // Agrupadas por día.
  const porDia = new Map<string, FiestaBase[]>();
  for (const f of fiestas) {
    const d = dia(f.start_date);
    porDia.set(d, [...(porDia.get(d) ?? []), f]);
  }
  const items: [string, string][] = [
    ['Fiestea', `${WEB}/`],
    ['Fiestas', `${WEB}/fiestas`],
    [c.nombre, url],
  ];
  const cuerpo = `<main>
${migasHtml(items)}
<h1>Fiestas en <em>${escapar(c.en)}</em> esta semana</h1>
<p class="intro">${
    fiestas.length
      ? `${fiestas.length} fiestas en ${escapar(c.en)} los próximos 7 días${desde ? `, desde ${desde}` : ''}. Toca una para ver el cartel, el horario y dónde comprar la entrada.`
      : `Todavía no hay fiestas publicadas esta semana en ${escapar(c.en)}. Baja la app y te avisamos en cuanto salgan.`
  }</p>
${botones(CAMPANA)}
${pestanas(clave)}
${
    fiestas.length
      ? [...porDia.entries()]
          .map(([d, lista]) => `<h2>${escapar(d.charAt(0).toUpperCase() + d.slice(1))}</h2><ul class="lista">${lista.map((f) => tarjeta(f)).join('')}</ul>`)
          .join('\n')
      : '<p class="vacio">Aún no hay fiestas publicadas. Vuelve pronto.</p>'
  }
</main>`;
  const jsonLd: unknown[] = [migas(items)];
  if (fiestas.length) {
    jsonLd.push({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: `Fiestas en ${c.en} esta semana`,
      itemListElement: fiestas.slice(0, 100).map((f, i) => ({ '@type': 'ListItem', position: i + 1, url: tarjetaUrl(f) })),
    });
  }
  const imagen = fiestas.find((f) => f.poster_url?.startsWith('https://'))?.poster_url ?? undefined;
  return new Response(pagina({ titulo, descripcion, url, cuerpo, jsonLd, imagen, campana: CAMPANA }), { headers: cabecerasHtml });
};

const tarjetaUrl = (f: FiestaBase) => (f.place_slug && f.slug ? `${WEB}/fiesta/${f.place_slug}/${f.slug}` : `${APP_URL}/event/${f.id}`);

const paginaIndice = async (): Promise<Response> => {
  const cuentas = await Promise.all(Object.values(CIUDADES).map((c) => cargarCiudad(c.region).then((f) => f.length)));
  const url = `${WEB}/fiestas`;
  const total = cuentas.reduce((a, b) => a + b, 0);
  const titulo = 'Fiestas esta semana en Madrid, Barcelona, Mallorca y Alicante · Fiestea';
  const descripcion = `${total ? `${total} fiestas` : 'Las fiestas'} de los próximos 7 días en Madrid, Barcelona, Mallorca y Alicante: discotecas, tardeos, horarios, precios y entradas.`;
  const items: [string, string][] = [
    ['Fiestea', `${WEB}/`],
    ['Fiestas', url],
  ];
  const cuerpo = `<main>
${migasHtml(items)}
<h1>¿Dónde salir <em>esta semana</em>?</h1>
<p class="intro">Las fiestas de las discotecas y salas de cada ciudad, con su cartel, su horario y su precio. Elige ciudad:</p>
<ul class="ciudades">${Object.entries(CIUDADES)
    .map(([clave, c], i) => `<li><a href="/fiestas/${clave}">${escapar(c.nombre)}<span>${cuentas[i] ? `${cuentas[i]} fiestas` : 'Próximamente'}</span></a></li>`)
    .join('')}</ul>
<p class="meta"><a href="/nochevieja">Fiestas de Nochevieja</a></p>
${botones(CAMPANA)}
</main>`;
  return new Response(pagina({ titulo, descripcion, url, cuerpo, jsonLd: [migas(items)], campana: CAMPANA }), { headers: cabecerasHtml });
};

// ----------------------------------------------------------------- sitemap
const sitemap = async (): Promise<Response> => {
  const filas = (await rpc<FilaSitemap[]>('get_public_sitemap_events', {})) ?? [];
  const hoy = new Date().toISOString().slice(0, 10);
  const urls: { loc: string; lastmod: string }[] = [
    { loc: `${WEB}/fiestas`, lastmod: hoy },
    ...Object.keys(CIUDADES).map((c) => ({ loc: `${WEB}/fiestas/${c}`, lastmod: hoy })),
  ];
  const salas = new Map<string, string>();
  for (const f of filas) {
    const mod = (f.updated_at ?? f.start_date).slice(0, 10);
    urls.push({ loc: `${WEB}/fiesta/${f.place_slug}/${f.slug}`, lastmod: mod });
    if (f.sala_slug && SLUG.test(f.sala_slug) && (!salas.has(f.sala_slug) || salas.get(f.sala_slug)! < mod)) salas.set(f.sala_slug, mod);
  }
  for (const [s, mod] of salas) urls.push({ loc: `${WEB}/discoteca/${s}`, lastmod: mod });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${escapar(u.loc)}</loc><lastmod>${u.lastmod}</lastmod></url>`).join('\n')}
</urlset>
`;
  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400' },
  });
};

export async function GET(request: Request): Promise<Response> {
  const q = new URL(request.url).searchParams;
  const tipo = q.get('tipo') ?? '';
  const limpio = (k: string) => (q.get(k) ?? '').toLowerCase();
  if (tipo === 'sitemap') return sitemap();
  if (tipo === 'fiesta') {
    const place = limpio('place');
    const slug = limpio('slug');
    if (!SLUG.test(place) || !SLUG.test(slug)) return noEncontrada(`${WEB}/fiestas`, 'Esta fiesta no existe');
    return paginaFiesta(place, slug);
  }
  if (tipo === 'discoteca') {
    const sala = limpio('sala');
    if (!SLUG.test(sala)) return noEncontrada(`${WEB}/fiestas`, 'Esta sala no existe');
    return paginaSala(sala);
  }
  const ciudad = limpio('ciudad');
  return ciudad ? paginaCiudad(ciudad) : paginaIndice();
}
