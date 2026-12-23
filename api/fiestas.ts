import { CIUDADES, MADRID, WEB, botones, cabecerasHtml, eventoLd, escapar, imagenCompartir, pagina, precioMinimo, rpc, tarjeta } from './_pagina.js';
import type { Ciudad, FiestaBase } from './_pagina.js';

/**
 * `fiestea.es/nochevieja` y `fiestea.es/nochevieja/<ciudad>` (las reglas están
 * en `vercel.json`): páginas para Google con las fiestas de Nochevieja de cada
 * ciudad, en HTML ya pintado (la app es una SPA y Google apenas la lee). Los
 * datos salen de `get_public_region_events` (migraciones 169 y 170, con la
 * clave `x-fiestea-seo`). Cada fiesta enlaza a su página de fiestea.es
 * (`api/seo.ts`) y la página empuja a bajar la app. Vercel la guarda una hora
 * en caché. La plantilla es la de `_pagina.ts`.
 */

const CAMPANA = 'nochevieja';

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

const cargar = async (region: string, anio: number): Promise<FiestaBase[]> => {
  const { desde, hasta } = ventana(anio);
  const filas = await rpc<FiestaBase[]>('get_public_region_events', { p_region: region, p_from: desde, p_to: hasta });
  return Array.isArray(filas) ? filas : [];
};

const pestanas = (actual: string | null) =>
  `<nav class="tabs" aria-label="Ciudades">${Object.entries(CIUDADES)
    .map(([clave, c]) => `<a href="/nochevieja/${clave}"${clave === actual ? ' aria-current="page"' : ''}>${escapar(c.nombre)}</a>`)
    .join('')}</nav>`;

const paginaCiudad = async (clave: string, c: Ciudad) => {
  const anio = anioNochevieja();
  const fiestas = await cargar(c.region, anio);
  const url = `${WEB}/nochevieja/${clave}`;
  const desde = precioMinimo(fiestas);
  const titulo = `Fiestas de Nochevieja ${anio} en ${c.en}: precios y entradas · Fiestea`;
  const descripcion = fiestas.length
    ? `${fiestas.length} fiestas y cotillones de Nochevieja ${anio} en ${c.en}${desde ? `, desde ${desde}` : ''}: discotecas, horarios y entradas para fin de año, en una sola app.`
    : `Las fiestas de Nochevieja ${anio} en ${c.en}: discotecas, horarios y entradas en cuanto se publican.`;
  const cuerpo = `<main>
<p class="meta">Nochevieja ${anio} · ${escapar(c.nombre)}</p>
<h1>Fiestas de Nochevieja en <em>${escapar(c.en)}</em></h1>
<p class="intro">${
    fiestas.length
      ? `${fiestas.length} fiestas y cotillones para despedir ${anio} en ${escapar(c.alias ?? c.en)}${desde ? `, desde ${desde}` : ''}: discotecas, cenas con fiesta y fiestas de fin de año. Toca una para ver el cartel, el horario y dónde comprar la entrada.`
      : `Todavía no hay fiestas publicadas para esta noche en ${escapar(c.en)}. Baja la app y te avisamos en cuanto salgan.`
  }</p>
${botones(CAMPANA)}
${pestanas(clave)}
${fiestas.length ? `<ul class="lista">${fiestas.map((f) => tarjeta(f)).join('')}</ul>` : '<p class="vacio">Aún no hay fiestas publicadas. Vuelve pronto.</p>'}
<p class="meta" style="margin-top:20px"><a href="/fiestas/${clave}">Todas las fiestas de esta semana en ${escapar(c.en)}</a></p>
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
  const imagen = imagenCompartir(fiestas);
  return pagina({ titulo, descripcion, url, cuerpo, jsonLd, imagen, campana: CAMPANA });
};

const paginaIndice = async () => {
  const anio = anioNochevieja();
  const cuentas = await Promise.all(Object.values(CIUDADES).map((c) => cargar(c.region, anio).then((f) => f.length)));
  const total = cuentas.reduce((a, b) => a + b, 0);
  const url = `${WEB}/nochevieja`;
  const titulo = `Fiestas de Nochevieja ${anio}: Madrid, Barcelona, Mallorca y Alicante`;
  const descripcion = `${total ? `${total} fiestas` : 'Las fiestas'} de Nochevieja ${anio} en Madrid, Barcelona, Mallorca y Alicante: discotecas, horarios, precios y entradas en una sola app.`;
  const cuerpo = `<main>
<p class="meta">Nochevieja ${anio}</p>
<h1>¿Dónde salir en <em>Nochevieja</em>?</h1>
<p class="intro">${total ? `${total} fiestas` : 'Las fiestas'} de Nochevieja de las discotecas y salas de cada ciudad, con su cartel, su horario y su precio. Elige ciudad:</p>
<ul class="ciudades">${Object.entries(CIUDADES)
    .map(([clave, c], i) => `<li><a href="/nochevieja/${clave}">${escapar(c.nombre)}<span>${cuentas[i] ? `${cuentas[i]} fiestas` : 'Próximamente'}</span></a></li>`)
    .join('')}</ul>
${botones(CAMPANA)}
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
  return pagina({ titulo, descripcion, url, cuerpo, jsonLd, campana: CAMPANA });
};

export async function GET(request: Request): Promise<Response> {
  const ciudad = (new URL(request.url).searchParams.get('ciudad') ?? '').toLowerCase();
  if (!ciudad) return new Response(await paginaIndice(), { headers: cabecerasHtml });
  const c = CIUDADES[ciudad];
  if (!c) return Response.redirect(`${WEB}/nochevieja`, 301);
  return new Response(await paginaCiudad(ciudad, c), { headers: cabecerasHtml });
}
