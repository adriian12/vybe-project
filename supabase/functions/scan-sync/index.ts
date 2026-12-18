import { serve } from 'https://deno.land/std@0.193.0/http/server.ts';
import { json, preflight } from '../_shared/cors.ts';
import { adminClient, getUser } from '../_shared/supabase.ts';

/**
 * Escáner de fiestas de Barcelona, Madrid y Alicante (migración 114).
 *
 * Lee dos webs y guarda cada fiesta en `scanned_events`, sin duplicar, por
 * su web y su id en ella:
 *
 *   · **Xceed**: la página pública de eventos de la ciudad trae los datos en
 *     el estado de Next (nombre, fechas, cartel, sala, line-up y géneros). Su
 *     API pide clave, así que no se usa. No trae dirección ni coordenadas: se
 *     buscan por el nombre de la sala en Photon (OpenStreetMap).
 *   · **Resident Advisor**: su GraphQL público, con la zona de cada ciudad
 *     (Barcelona 20, Madrid 41, Alicante 613), con line-up, géneros, precio,
 *     edad mínima, dirección y coordenadas.
 *   · **Ticketclub**: la tienda del Grupo Kapital (Teatro Kapital, Fabrik,
 *     Vogue…), de Fever. Estado de Angular de la portada y de cada ficha, con
 *     la sala geolocalizada; Kapital sale una vez por noche (dos semanas).
 *   · **Fever** (feverup.com): su categoría de vida nocturna, sólo fiestas de
 *     una o dos noches (sin rutas de bares ni pases) y sin las de Ticketclub.
 *
 *   · **Social Club Mallorca** (Palma, migración 159): su taquilla propia.
 *     Sus fiestas, y las de Zar Society que manda el PC, pasan solas a la app
 *     (`scan_auto_import`); el cron `fiestea-escaner-palma` escanea Palma cada
 *     mañana.
 *   · **Es Molí d'es Comte** (Palma, migración 160): su página de entradas
 *     (WordPress), con un bloque por fiesta y la compra en Fourvenues o
 *     Entradium. También pasan solas a la app.
 *   · **Banana Club** (Alcúdia y Cala Ratjada, migración 163): el estado de
 *     Next de su web. Entra con el escaneo de Palma y pasa sola a la app.
 *   · **Mallorca Live Festival** (Calvià, migración 168): una fiesta por día
 *     del festival, con su line-up. Entra con el escaneo de Palma.
 *   · **Fabrik** (Humanes de Madrid, migración 171): la API pública de su
 *     web. Entra con el escaneo de Madrid y pasa sola a la app.
 *   · **BCM Mallorca** (Magaluf, migración 173): su agenda y el JSON-LD de
 *     cada ficha. Entra con el escaneo de Palma y pasa sola a la app.
 *
 * Fourvenues no se lee: su web y su API están protegidas contra robots
 * (Cloudflare, límite de peticiones y API con clave).
 *
 * La llama el panel de administración (sólo admin) o un programador con
 * `x-cron-secret` = `CRON_SECRET`. Cuerpo opcional: `{ cities: ['madrid'] }`.
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const PHOTON = 'https://photon.komoot.io/api/';

type Fuente = 'xceed' | 'ra' | 'ticketclub' | 'fever' | 'social' | 'moli' | 'banana' | 'texaco' | 'mlf' | 'fabrik' | 'bcm';

const CIUDADES: Record<string, { nombre: string; ra: number; bbox: string; alias: string[]; fuentes?: Fuente[] }> = {
  barcelona: { nombre: 'Barcelona', ra: 20, bbox: '1.90,41.25,2.35,41.55', alias: ['barcelona'] },
  madrid: { nombre: 'Madrid', ra: 41, bbox: '-3.90,40.25,-3.50,40.60', alias: ['madrid'], fuentes: ['xceed', 'ra', 'ticketclub', 'fever', 'fabrik'] },
  // Alicante (migración 164): las de siempre y Texaco, que vende en su web. Las
  // discotecas de Fourvenues (Marmarela, Copity, Upikum, Magma, The One) las lee
  // el PC: `tools/escaner-alicante.mjs`.
  alicante: {
    nombre: 'Alicante', ra: 613, bbox: '-0.75,38.20,-0.30,38.60', alias: ['alicante', 'alacant'],
    fuentes: ['xceed', 'ra', 'ticketclub', 'fever', 'texaco'],
  },
  // Palma (migración 159): sólo las discotecas que venden en su propia web.
  // Zar Society (Fourvenues) la lee el PC: `tools/escaner-zar.mjs`.
  palma: { nombre: 'Palma', ra: 0, bbox: '2.45,39.45,2.85,39.70', alias: ['palma', 'mallorca'], fuentes: ['social', 'moli', 'banana', 'mlf', 'bcm'] },
};

/** Fuentes cuyas fiestas pasan solas a la app, sin elegirlas en el panel. */
const AUTOMATICAS = ['social', 'fourvenues', 'moli', 'banana', 'texaco', 'mlf', 'fabrik', 'bcm'];

interface Fila {
  source: Fuente;
  source_id: string;
  city: string;
  title: string;
  start_at: string;
  end_at: string | null;
  place_name: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  image_url: string | null;
  ticket_url: string;
  genres: string[];
  lineup: string[];
  price: number | null;
  min_age: number | null;
  synced_at: string;
  description?: string | null;
}

const ahora = () => new Date().toISOString();
const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const nombres = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => texto((x as { name?: unknown })?.name)).filter((x): x is string => Boolean(x)) : [];

/** «2026-10-21T23:59:00.000» (hora de Madrid, sin zona) → ISO con zona. */
const deMadrid = (local: string | null): string | null => {
  if (!local) return null;
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(local)) return new Date(local).toISOString();
  const base = new Date(`${local.slice(0, 19)}Z`);
  if (Number.isNaN(base.getTime())) return null;
  // La diferencia de Madrid con UTC ese día (1 h en invierno, 2 h en verano).
  const enMadrid = new Date(base.toLocaleString('en-US', { timeZone: 'Europe/Madrid' }));
  const enUtc = new Date(base.toLocaleString('en-US', { timeZone: 'UTC' }));
  return new Date(base.getTime() - (enMadrid.getTime() - enUtc.getTime())).toISOString();
};

/** El menor precio de «0€, 15€» o «5». */
const precio = (v: unknown): number | null => {
  if (typeof v !== 'string') return null;
  const nums = [...v.matchAll(/(\d+(?:[.,]\d+)?)/g)].map((m) => Number(m[1].replace(',', '.'))).filter((n) => n >= 0 && n < 1000);
  return nums.length ? Math.min(...nums) : null;
};

// ------------------------------------------------------------------- Xceed
/** Los objetos JSON completos que empiezan en `inicio` (equilibrando llaves). */
const objetoEn = (s: string, inicio: number): string | null => {
  let nivel = 0;
  let enTexto = false;
  for (let i = inicio; i < s.length; i++) {
    const c = s[i];
    if (enTexto) {
      if (c === '\\') i++;
      else if (c === '"') enTexto = false;
      continue;
    }
    if (c === '"') enTexto = true;
    else if (c === '{') nivel++;
    else if (c === '}') {
      nivel--;
      if (nivel === 0) return s.slice(inicio, i + 1);
    }
  }
  return null;
};

const xceed = async (ciudad: string): Promise<Fila[]> => {
  const r = await fetch(`https://xceed.me/es/${ciudad}/events`, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'es-ES,es;q=0.9' },
  });
  if (!r.ok) throw new Error(`XCEED_${r.status}`);
  const html = await r.text();
  const trozos = [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)].map((m) => {
    try {
      return JSON.parse(m[1]) as string;
    } catch {
      return '';
    }
  });
  const datos = trozos.join('');
  const vistos = new Set<string>();
  const filas: Fila[] = [];
  for (const m of datos.matchAll(/\{"id":"[0-9a-f-]{36}","legacyId":\d+/g)) {
    const bruto = objetoEn(datos, m.index ?? 0);
    if (!bruto) continue;
    let e: Record<string, unknown>;
    try {
      e = JSON.parse(bruto);
    } catch {
      continue;
    }
    const legacy = String(e.legacyId ?? '');
    const slug = texto(e.slug);
    const nombre = texto(e.name);
    const inicio = Number(e.startingTime);
    if (!legacy || !slug || !nombre || !inicio || vistos.has(legacy)) continue;
    vistos.add(legacy);
    const venue = (e.venue ?? {}) as { name?: string; city?: { slug?: string } };
    if (venue.city?.slug && venue.city.slug !== ciudad) continue;
    const fin = Number(e.endingTime);
    filas.push({
      source: 'xceed',
      source_id: legacy,
      city: CIUDADES[ciudad].nombre,
      title: nombre,
      start_at: new Date(inicio * 1000).toISOString(),
      end_at: fin ? new Date(fin * 1000).toISOString() : null,
      place_name: texto(venue.name),
      address: null,
      latitude: null,
      longitude: null,
      image_url: texto(e.coverUrl),
      ticket_url: `https://xceed.me/es/${ciudad}/event/${slug}/${legacy}`,
      genres: nombres(e.musicGenres),
      lineup: nombres(e.lineup),
      price: null,
      min_age: null,
      synced_at: ahora(),
    });
  }
  return filas;
};

// -------------------------------------------------------- Resident Advisor
const QUERY = `query($f: FilterInputDtoInput, $page: Int) {
  eventListings(filters: $f, pageSize: 100, page: $page) {
    totalResults
    data { event { id title startTime endTime contentUrl flyerFront cost minimumAge
      artists { name } genres { name } images { filename }
      venue { name address location { latitude longitude } } } }
  }
}`;

const residentAdvisor = async (ciudad: string): Promise<Fila[]> => {
  const filas: Fila[] = [];
  const hoy = new Date().toISOString().slice(0, 10);
  for (let page = 1; page <= 5; page++) {
    const r = await fetch('https://ra.co/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Fiestea/1.0', Referer: `https://ra.co/events/es/${ciudad}` },
      body: JSON.stringify({ query: QUERY, variables: { f: { areas: { eq: CIUDADES[ciudad].ra }, listingDate: { gte: hoy } }, page } }),
    });
    if (!r.ok) throw new Error(`RA_${r.status}`);
    const body = (await r.json()) as { data?: { eventListings?: { totalResults?: number; data?: { event?: Record<string, unknown> }[] } } };
    const lista = body.data?.eventListings?.data ?? [];
    for (const { event: e } of lista) {
      if (!e) continue;
      const inicio = deMadrid(texto(e.startTime));
      const titulo = texto(e.title);
      if (!inicio || !titulo) continue;
      const venue = (e.venue ?? {}) as { name?: string; address?: string; location?: { latitude?: number; longitude?: number } };
      // Sala sin anunciar («TBA»): RA pone 0,0. Y a algunas salas les pone el
      // centro de Madrid aunque estén en Alicante («Sonido Alicante»): lo que
      // cae lejos de la ciudad se descarta y se busca por el nombre o la calle.
      const lat = venue.location?.latitude;
      const lng = venue.location?.longitude;
      // A muchas salas RA les pone grados enteros o dos decimales, (41, 2) o
      // (40, -4): caen a decenas de kilómetros, en el mar o en Toledo, y «Cómo
      // llegar» llevaba a callejones. Sin precisión de calle, se busca.
      const conPunto =
        typeof lat === 'number' &&
        typeof lng === 'number' &&
        !(lat === 0 && lng === 0) &&
        preciso(lat) &&
        preciso(lng) &&
        cercaDe(ciudad, lat, lng);
      const imagenes = Array.isArray(e.images) ? (e.images as { filename?: string }[]) : [];
      const url = texto(e.contentUrl);
      filas.push({
        source: 'ra',
        source_id: String(e.id),
        city: CIUDADES[ciudad].nombre,
        title: titulo,
        start_at: inicio,
        end_at: deMadrid(texto(e.endTime)),
        place_name: texto(venue.name),
        address: texto(venue.address),
        latitude: conPunto ? (lat as number) : null,
        longitude: conPunto ? (lng as number) : null,
        image_url: texto(e.flyerFront) ?? texto(imagenes[0]?.filename),
        ticket_url: url?.startsWith('/') ? `https://ra.co${url}` : (url ?? `https://ra.co/events/${e.id}`),
        genres: nombres(e.genres),
        lineup: nombres(e.artists),
        price: precio(e.cost),
        min_age: typeof e.minimumAge === 'number' ? e.minimumAge : null,
        synced_at: ahora(),
      });
    }
    const total = body.data?.eventListings?.totalResults ?? 0;
    if (lista.length < 100 || page * 100 >= total) break;
  }
  return filas;
};

// --------------------------------------------------------------- Ticketclub
/**
 * Ticketclub (ticketclub.es) es la tienda de Fever con la marca del Grupo
 * Kapital: Teatro Kapital, Fabrik, Vogue… Es una web de Angular que trae los
 * datos en `<script id="ng-state">`: la portada, todos los planes (son pocos);
 * la ficha de cada plan, la sala con dirección y coordenadas, las sesiones y,
 * en los planes de todas las noches (Kapital), los días a la venta.
 */
const TICKETCLUB = 'https://www.ticketclub.es/es';
/** Código de ciudad de Fever → ciudad del escáner. */
const CIUDAD_FEVER: Record<string, string> = { MAD: 'madrid', BCN: 'barcelona', ALC: 'alicante' };
/** Categorías de Fever que no son géneros de música. */
const NO_GENERO = /party|event|nightlife|concert|genre|social|seasonal|category|bono|cultural/i;
/** Un plan de todas las noches sale una vez por noche, sólo las dos próximas semanas. */
const DIAS_RECURRENTE = 14;

type PlanTc = { id: number; name: string; image?: string; start_date?: string; last_available_date?: string; price?: { amount?: number }; venues?: { city_code?: string; name?: string }[] };

const estadoAngular = async (url: string): Promise<Record<string, unknown>> => {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'es-ES,es;q=0.9' } });
  if (!r.ok) throw new Error(`TICKETCLUB_${r.status}`);
  // Ticketclub lo llama `ng-state`; feverup.com, `serverapp-state`.
  const m = (await r.text()).match(/<script id="(?:ng-state|serverapp-state)"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error('TICKETCLUB_SIN_DATOS');
  return JSON.parse(m[1]) as Record<string, unknown>;
};
const clave = <T,>(s: Record<string, unknown>, prefijo: string): T | undefined =>
  Object.entries(s).find(([k]) => k.startsWith(prefijo))?.[1] as T | undefined;

/** Fever da las fechas del listado en UTC sin zona («2026-11-29T22:00:00»). */
const utc = (v: string | undefined): string | null => (v ? new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(v) ? v : `${v}Z`).toISOString() : null);

/**
 * La portada se lee una vez por escaneo, aunque se pida ciudad a ciudad (se
 * vacía al empezar cada uno). `paginated_plans_1_20_…` = `[{ city, plans }]`;
 * en noviembre de 2026 eran 14 planes, todos en esa primera página.
 */
let planesTc: Promise<PlanTc[]> | null = null;
const listaTicketclub = (): Promise<PlanTc[]> =>
  (planesTc ??= estadoAngular(TICKETCLUB).then((s) => {
    const grupos = Object.entries(s)
      .filter(([k]) => k.startsWith('paginated_plans'))
      .flatMap(([, v]) => (Array.isArray(v) ? v : [v])) as { plans?: PlanTc[] }[];
    const planes = grupos.flatMap((g) => g?.plans ?? []);
    return [...new Map(planes.filter((p) => p?.id && p.name).map((p) => [p.id, p])).values()];
  }));

const ticketclub = async (ciudad: string): Promise<Fila[]> => {
  const planes = (await listaTicketclub()).filter((p) => p.venues?.some((v) => CIUDAD_FEVER[v.city_code ?? ''] === ciudad));
  const filas: Fila[] = [];
  for (const p of planes) {
    await new Promise((r) => setTimeout(r, 300));
    const url = `${TICKETCLUB}/plans/${p.id}`;
    let s: Record<string, unknown> = {};
    try {
      s = await estadoAngular(url);
    } catch {
      // Sin ficha: sólo lo del listado (sin dirección ni horas exactas).
    }
    const d = clave<{
      defaultPlace?: { name?: string; address?: string; latitude?: number; longitude?: number };
      categories?: string[];
      firstActiveSessionDate?: string;
      multipleSessions?: boolean;
      defaultSession?: { startsAtIso?: string; endsAtIso?: string };
    }>(s, 'PLAN_DETAIL_') ?? {};
    const lugar = d.defaultPlace ?? {};
    const artistas = clave<{ artists?: unknown }>(s, 'plan-artists:')?.artists;
    const base: Omit<Fila, 'source_id' | 'start_at' | 'end_at' | 'price'> = {
      source: 'ticketclub',
      city: CIUDADES[ciudad].nombre,
      title: p.name.trim(),
      place_name: texto(lugar.name) ?? texto(p.venues?.[0]?.name),
      address: texto(lugar.address),
      latitude: typeof lugar.latitude === 'number' ? lugar.latitude : null,
      longitude: typeof lugar.longitude === 'number' ? lugar.longitude : null,
      image_url: texto(p.image),
      ticket_url: url,
      genres: (d.categories ?? []).filter((c) => !NO_GENERO.test(c)),
      lineup: nombres(artistas),
      min_age: null,
      synced_at: ahora(),
    };
    const ini = d.defaultSession?.startsAtIso ?? d.firstActiveSessionDate;
    const fin = d.defaultSession?.endsAtIso;
    const dias = Object.entries(clave<{ dates?: Record<string, { minTicketPrice?: number }> }>(s, 'PLAN_AVAILABILITY_')?.dates ?? {});
    // Kapital vende cada noche en el mismo plan: una fila por noche.
    if (d.multipleSessions && dias.length > 3 && ini) {
      const hora = new Date(ini).getTime() - new Date(`${ini.slice(0, 10)}T00:00:00${ini.slice(19)}`).getTime();
      const dura = fin ? new Date(fin).getTime() - new Date(ini).getTime() : null;
      const limite = Date.now() + DIAS_RECURRENTE * 86_400_000;
      for (const [dia, info] of dias.sort(([a], [b]) => a.localeCompare(b))) {
        const inicio = new Date(new Date(`${dia}T00:00:00${ini.slice(19)}`).getTime() + hora);
        if (inicio.getTime() < Date.now() - 6 * 3_600_000 || inicio.getTime() > limite) continue;
        filas.push({
          ...base,
          source_id: `${p.id}-${dia}`,
          start_at: inicio.toISOString(),
          end_at: dura ? new Date(inicio.getTime() + dura).toISOString() : null,
          price: info?.minTicketPrice ?? p.price?.amount ?? null,
        });
      }
      continue;
    }
    const inicio = (ini ? new Date(ini).toISOString() : null) ?? utc(p.start_date);
    if (!inicio) continue;
    filas.push({
      ...base,
      source_id: String(p.id),
      start_at: inicio,
      end_at: (fin ? new Date(fin).toISOString() : null) ?? utc(p.last_available_date),
      price: p.price?.amount ?? null,
    });
  }
  return filas;
};

// -------------------------------------------------------------------- Fever
/**
 * feverup.com: la categoría «Vida nocturna y clubs» de cada ciudad
 * (`/es/<ciudad>/vida-nocturna-clubs`), con el mismo estado de Angular que
 * Ticketclub. Mezcla fiestas con rutas de bares, bingos, shishas o pases de
 * meses, y el carrusel de abajo recomienda museos: sólo se toma la parrilla,
 * sólo planes de una o dos noches y sin los que ya trae Ticketclub (son los
 * mismos planes de Fever con otra tienda).
 */
const FEVER = 'https://feverup.com';
const NO_FIESTA = /pub ?crawl|bar ?crawl|bares|bingo|shisha|casino|tour|tarjeta regalo|gift|night ?pass|nightcard/i;
/** Un plan que dura más que esto es un pase o una ruta, no una fiesta. */
const MAX_DURACION_MS = 2 * 86_400_000;

type PlanFever = {
  id: number;
  name: string;
  cover_image?: string;
  price_info?: { amount?: number };
  first_active_session_date?: string;
  last_active_session_date?: string;
  location?: { name?: string };
};

const fever = async (ciudad: string): Promise<Fila[]> => {
  const s = await estadoAngular(`${FEVER}/es/${ciudad}/vida-nocturna-clubs`);
  const esqueleto = clave<{ skeleton?: { type?: string; content?: { plans?: PlanFever[] } }[] }>(s, 'WhatPlanFilterService.getWPFSkeleton');
  const deTicketclub = new Set((await listaTicketclub().catch(() => [])).map((p) => p.id));
  const planes = [
    ...new Map(
      (esqueleto?.skeleton ?? [])
        .filter((b) => b.type === 'plan_grid')
        .flatMap((b) => b.content?.plans ?? [])
        .map((p) => [p.id, p]),
    ).values(),
  ].filter((p) => {
    const ini = Date.parse(p.first_active_session_date ?? '');
    const fin = Date.parse(p.last_active_session_date ?? '');
    return (
      p.id && p.name && !deTicketclub.has(p.id) && !NO_FIESTA.test(p.name) &&
      Number.isFinite(ini) && Number.isFinite(fin) && fin - ini <= MAX_DURACION_MS && fin > Date.now() - 6 * 3_600_000
    );
  });

  const filas: Fila[] = [];
  for (const p of planes) {
    await new Promise((r) => setTimeout(r, 300));
    const url = `${FEVER}/m/${p.id}`;
    let f: Record<string, unknown> = {};
    try {
      f = await estadoAngular(url);
    } catch {
      continue;
    }
    const d = clave<{
      citySlug?: string;
      defaultPlace?: { name?: string; address?: string; latitude?: number; longitude?: number };
      defaultSession?: { startsAtIso?: string; endsAtIso?: string };
      firstActiveSessionDate?: string;
    }>(f, 'PlanService.getPlanDetail') ?? {};
    // La parrilla de Alicante enseña también planes de Murcia o Valencia.
    if (d.citySlug && d.citySlug !== ciudad) continue;
    const lugar = d.defaultPlace ?? {};
    const ini = d.defaultSession?.startsAtIso ?? d.firstActiveSessionDate ?? p.first_active_session_date;
    if (!ini) continue;
    const fin = d.defaultSession?.endsAtIso;
    filas.push({
      source: 'fever',
      source_id: String(p.id),
      city: CIUDADES[ciudad].nombre,
      title: p.name.trim(),
      start_at: new Date(ini).toISOString(),
      end_at: fin ? new Date(fin).toISOString() : null,
      place_name: texto(lugar.name) ?? texto(p.location?.name),
      address: texto(lugar.address),
      latitude: typeof lugar.latitude === 'number' ? lugar.latitude : null,
      longitude: typeof lugar.longitude === 'number' ? lugar.longitude : null,
      image_url: texto(p.cover_image),
      ticket_url: url,
      genres: [],
      lineup: nombres(clave<{ artists?: unknown }>(f, 'plan-artists:')?.artists),
      price: p.price_info?.amount ?? null,
      min_age: null,
      synced_at: ahora(),
    });
  }
  return filas;
};

// ------------------------------------------------------ Social Club Mallorca
/**
 * Social Club Mallorca (Paseo Marítimo, Palma) vende en su propia taquilla,
 * tickets.socialclubmallorca.com, hecha con h.ospitality.co.uk. Su API JSON:API
 * de eventos es pública con el id de cliente del club (el mismo que pide la
 * página). La entrada de cada noche está en `/<id>/select-tickets`.
 */
const SOCIAL_API = 'https://h.ospitality.co.uk/hospitality/resources/events';
const SOCIAL_CLIENTE = '10d9dc25-5838-44fe-8ae5-e80856badd42';
const SOCIAL_SALA = {
  place_name: 'Social Club', // el mismo local que «Social Club» de Funout: un solo nombre
  address: 'Avinguda de Gabriel Roca, 30, 07014 Palma, Illes Balears',
  latitude: 39.5634621,
  longitude: 2.6270754,
};
const GENERO_SOCIAL: Record<string, string> = { HOUSE: 'House', COMMERCIAL: 'Hits', TECHNO: 'Techno', LATIN: 'Latin', REGGAETON: 'Reggaeton' };

type EventoSocial = {
  id: string;
  attributes: {
    name?: string; status?: string; date?: string; startTime?: string; endTime?: string;
    description?: Record<string, string>; musicType?: string; iconUrl?: string;
    carousel?: { imageUrl?: string }[];
  };
};

const social = async (ciudad: string): Promise<Fila[]> => {
  if (ciudad !== 'palma') return [];
  const filas: Fila[] = [];
  for (let pagina = 0; pagina < 6; pagina++) {
    const url = `${SOCIAL_API}?filter[type]=CLUB_NIGHT,SHOW&page[number]=${pagina}&page[size]=50&filter[client]=${SOCIAL_CLIENTE}`;
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/vnd.api+json' } });
    if (!r.ok) throw new Error(`SOCIAL_${r.status}`);
    const lista = ((await r.json()) as { data?: EventoSocial[] }).data ?? [];
    for (const e of lista) {
      const a = e.attributes;
      const nombre = texto(a.name);
      if (!nombre || !a.date || !a.startTime || (a.status && a.status !== 'ON_SALE')) continue;
      const inicio = deMadrid(`${a.date}T${a.startTime}:00`);
      let fin = a.endTime ? deMadrid(`${a.date}T${a.endTime}:00`) : null;
      if (!inicio) continue;
      if (fin && fin <= inicio) fin = new Date(new Date(fin).getTime() + 86400000).toISOString();
      filas.push({
        source: 'social',
        source_id: e.id,
        city: CIUDADES[ciudad].nombre,
        title: nombre,
        start_at: inicio,
        end_at: fin,
        ...SOCIAL_SALA,
        image_url: texto(a.carousel?.[0]?.imageUrl) ?? texto(a.iconUrl),
        ticket_url: `https://tickets.socialclubmallorca.com/${e.id}/select-tickets`,
        genres: a.musicType && GENERO_SOCIAL[a.musicType] ? [GENERO_SOCIAL[a.musicType]] : [],
        lineup: [],
        price: null,
        min_age: null,
        synced_at: ahora(),
        description: (texto(a.description?.es) ?? texto(a.description?.en))?.slice(0, 4000) ?? null,
      });
    }
    if (lista.length < 50) break;
  }
  return filas;
};

// ------------------------------------------------------- Es Molí d'es Comte
/**
 * Es Molí d'es Comte (finca de eventos de Palma) pone sus fiestas en una página
 * de WordPress hecha a mano: cada una es un bloque con su título (`h2` de la
 * sección o `h3` si la sección tiene varias), el cartel, un párrafo «📅 31 de
 * diciembre · 🕚 Desde las 23:45 h» y el botón «Comprar entradas», que lleva a
 * Fourvenues o Entradium. Además, un script de la página (`var EV=[…]`) trae el
 * precio y la hora de cierre de algunas: se usan si el enlace coincide.
 * La cena espectáculo de San Valentín y lo que no es fiesta se dejan fuera.
 */
const MOLI_URL = 'https://www.molidescomte.com/entradas/';
const MOLI_SALA = {
  place_name: "Es Molí d'es Comte",
  address: 'Carrer del Molí del Comte, 44, 07010 Palma, Illes Balears',
  latitude: 39.6181,
  longitude: 2.6238,
};
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const NO_ES_FIESTA = /\bcena\b|men[uú]\b|comuni[oó]n|bautizo|boda/i;

/** Texto plano de un trozo de HTML. */
const textoPlano = (html: string) =>
  html
    .replace(/<br\s*\/?>/gi, ' · ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#8217;|&#039;|&rsquo;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#8211;/g, '–')
    .replace(/\s+/g, ' ')
    .trim();

/** Quita emojis y marcas de edad: «🥂 EUFORIA · 20 Aniversario · +18» → «EUFORIA · 20 Aniversario». */
const tituloMoli = (t: string) => {
  const limpio = t
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s*·\s*\+\d{2}\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Todo en mayúsculas («TARDE NUEVA 2027») → «Tarde Nueva 2027».
  return limpio === limpio.toUpperCase()
    ? limpio.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
    : limpio;
};

/** Los días de «Sábado 13 y domingo 14 de febrero de 2027» o «31 de diciembre», como AAAA-MM-DD. */
const diasMoli = (texto: string): string[] => {
  const m = texto.match(/(\d{1,2})(?:\s+y\s+(?:[a-záéíóú]+\s+)?(\d{1,2}))?\s+de\s+([a-záéíóú]+)(?:\s+de\s+(\d{4}))?/i);
  if (!m) return [];
  const mes = MESES.indexOf(m[3].toLowerCase()) + 1;
  if (!mes) return [];
  const hoy = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Madrid' }));
  const dias = [Number(m[1]), ...(m[2] ? [Number(m[2])] : [])];
  let anio = m[4] ? Number(m[4]) : hoy.getFullYear();
  // Sin año: la próxima vez que llega esa fecha (en diciembre, «1 de enero» es del año que viene).
  if (!m[4] && new Date(anio, mes - 1, dias[dias.length - 1], 23, 59) < hoy) anio++;
  return dias.map((d) => `${anio}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
};

const moli = async (ciudad: string): Promise<Fila[]> => {
  if (ciudad !== 'palma') return [];
  const r = await fetch(MOLI_URL, { headers: { 'User-Agent': UA, 'Accept-Language': 'es-ES' } });
  if (!r.ok) throw new Error(`MOLI_${r.status}`);
  const html = await r.text();

  // Precio y hora de cierre del script de la página, por enlace de compra.
  const extra = new Map<string, { titulo: string | null; precio: number | null; hasta: string | null }>();
  for (const e of html.matchAll(/\{id:'[^']*'[\s\S]*?url:'([^']+)'[^}]*?\}/g)) {
    const bloque = e[0];
    extra.set(e[1], {
      titulo: bloque.match(/titulo:'([^']+)'/)?.[1] ?? null,
      precio: precio(textoPlano(bloque.match(/precio:'([^']*)'/)?.[1] ?? '')),
      hasta: bloque.match(/hasta:'([^']+)'/)?.[1] ?? null,
    });
  }

  const inicioContenido = html.indexOf('entry-content');
  const finContenido = html.indexOf('</article>', inicioContenido);
  const contenido = html.slice(inicioContenido, finContenido > 0 ? finContenido : undefined);

  const filas: Fila[] = [];
  let seccion = '';
  let actual: { titulo: string | null; imagen: string | null; parrafos: string[] } = { titulo: null, imagen: null, parrafos: [] };
  const piezas =
    /<h2[^>]*>([\s\S]*?)<\/h2>|<h3[^>]*>([\s\S]*?)<\/h3>|<img[^>]*?\ssrc="([^"]+)"|<p(?:\s[^>]*)?>([\s\S]*?)<\/p>|<a[^>]*class="[^"]*wp-block-button__link[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  for (const p of contenido.matchAll(piezas)) {
    if (p[1] !== undefined) {
      seccion = textoPlano(p[1]);
      actual = { titulo: null, imagen: null, parrafos: [] };
    } else if (p[2] !== undefined) {
      const t = textoPlano(p[2]);
      if (!NO_ES_FIESTA.test(t)) actual = { titulo: t, imagen: null, parrafos: [] };
    } else if (p[3] !== undefined) {
      actual.imagen ??= p[3].replace(/&amp;|&#0?38;/g, '&');
    } else if (p[4] !== undefined) {
      const t = textoPlano(p[4]);
      if (t) actual.parrafos.push(t);
    } else if (p[5] !== undefined && /comprar/i.test(textoPlano(p[6] ?? ''))) {
      const enlace = p[5].replace(/&amp;|&#0?38;/g, '&');
      const bloque = actual;
      actual = { titulo: null, imagen: null, parrafos: [] };
      const masDatos = extra.get(enlace);
      // El título: el del script («Nochevieja Euforia · 20 aniversario»); si no está, el de
      // la fiesta (h3) o, si la sección es de una sola, la parte antes de « · ».
      const titulo = tituloMoli(masDatos?.titulo ?? bloque.titulo ?? seccion.split(' · ')[0]);
      if (!titulo || NO_ES_FIESTA.test(`${seccion} ${bloque.titulo ?? ''}`)) continue;
      const lineaFecha = bloque.parrafos.find((x) => x.includes('📅')) ?? seccion;
      const dias = diasMoli(lineaFecha);
      if (!dias.length) continue;
      const horas = [...lineaFecha.matchAll(/(\d{1,2}):(\d{2})/g)].map((h) => `${h[1].padStart(2, '0')}:${h[2]}`);
      const todo =`${seccion} ${bloque.titulo ?? ''} ${bloque.parrafos.join(' ')}`;
      const edad = todo.match(/\+(\d{2})\b|mayores de (\d{2})|a partir de (\d{2}) años/i);
      const descripcion = bloque.parrafos.filter((x) => x !== lineaFecha).join('\n\n');
      const idBase = enlace.replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop() ?? enlace;
      for (const dia of dias) {
        const inicio = deMadrid(`${dia}T${horas[0] ?? '22:00'}:00`);
        if (!inicio) continue;
        let fin = horas[1] ? deMadrid(`${dia}T${horas[1]}:00`) : null;
        if (fin && fin <= inicio) fin = new Date(new Date(fin).getTime() + 86400000).toISOString();
        // La hora de cierre del script sólo vale si es de esa misma noche.
        if (!fin && masDatos?.hasta && dias.length === 1) fin = deMadrid(masDatos.hasta);
        filas.push({
          source: 'moli',
          source_id: `${idBase}-${dia}`,
          city: CIUDADES[ciudad].nombre,
          title: titulo,
          start_at: inicio,
          end_at: fin && fin > inicio ? fin : null,
          ...MOLI_SALA,
          image_url: bloque.imagen,
          ticket_url: enlace,
          genres: [],
          lineup: [],
          price: masDatos?.precio ?? precio(todo.match(/(\d+(?:,\d+)?)\s*€/)?.[1]),
          min_age: edad ? Number(edad[1] ?? edad[2] ?? edad[3]) : null,
          synced_at: ahora(),
          description: descripcion.slice(0, 4000) || null,
        });
      }
    }
  }
  return filas;
};

// ------------------------------------------------------------- Banana Club
/**
 * Banana Club (migración 163): discoteca con dos salas en el norte de
 * Mallorca, Alcúdia (todo el año) y Cala Ratjada (temporada). Su web es de
 * Next y cada página de eventos trae la lista en el estado (`initialEvents`):
 * las que vende por Fourvenues (con `location`, coordenadas y tarifas) y las
 * de su propio catálogo (con `venueKey`, como Nochevieja). El enlace es el de
 * su web, que ya incrusta la compra; no se toca Fourvenues.
 */
const BANANA = 'https://www.bananaclub.es';
const BANANA_SALAS: Record<string, { city: string; place_name: string; address: string; latitude: number; longitude: number }> = {
  alcudia: {
    city: 'Alcúdia',
    place_name: 'Banana Club Alcúdia',
    address: 'Av. Tucà, 1, 07400 Alcúdia, Illes Balears',
    latitude: 39.8394726,
    longitude: 3.1203411,
  },
  'cala-rajada': {
    city: 'Cala Ratjada',
    place_name: 'Banana Club Cala Ratjada',
    address: 'Carrer des Coconar, 21, 07590 Cala Ratjada, Illes Balears',
    latitude: 39.7096085,
    longitude: 3.4598089,
  },
};

interface EventoBanana {
  _id?: string;
  id?: string;
  name?: string;
  slug?: string;
  start_date?: string;
  end_date?: string;
  image_url?: string;
  age?: number;
  minimumAge?: number;
  music_genres?: string[];
  genres?: string[];
  description?: string;
  venueKey?: string;
  location?: { city?: string; name?: string } | null;
  ticket_rates?: { available?: boolean; current_price?: { price?: number } | null }[];
}

/** La sala de una fiesta: por `venueKey` o por la ciudad de Fourvenues. */
const salaBanana = (e: EventoBanana, pagina: string) => {
  if (e.venueKey && BANANA_SALAS[e.venueKey]) return [e.venueKey, BANANA_SALAS[e.venueKey]] as const;
  const ciudad = (e.location?.city ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (ciudad.includes('alcudia')) return ['alcudia', BANANA_SALAS.alcudia] as const;
  if (ciudad.includes('rajada') || ciudad.includes('ratjada') || ciudad.includes('capdepera')) {
    return ['cala-rajada', BANANA_SALAS['cala-rajada']] as const;
  }
  return [pagina, BANANA_SALAS[pagina]] as const;
};

const banana = async (ciudad: string): Promise<Fila[]> => {
  if (ciudad !== 'palma') return [];
  const filas: Fila[] = [];
  const paginas: [string, string][] = [
    ['alcudia', `${BANANA}/es/events`],
    ['cala-rajada', `${BANANA}/es/cala-rajada/events`],
  ];
  for (const [pagina, url] of paginas) {
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'es-ES,es;q=0.9' } });
    if (!r.ok) throw new Error(`BANANA_${r.status}`);
    const html = await r.text();
    const datos = [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)]
      .map((m) => {
        try {
          return JSON.parse(m[1]) as string;
        } catch {
          return '';
        }
      })
      .join('');
    const i = datos.indexOf('"initialEvents":[');
    if (i < 0) continue;
    // La lista son objetos seguidos dentro de un array: se leen uno a uno.
    let pos = i + '"initialEvents":['.length;
    while (datos[pos] === '{') {
      const bruto = objetoEn(datos, pos);
      if (!bruto) break;
      pos += bruto.length;
      if (datos[pos] === ',') pos++;
      let e: EventoBanana;
      try {
        e = JSON.parse(bruto) as EventoBanana;
      } catch {
        continue;
      }
      const nombre = texto(e.name);
      const inicio = e.start_date ? deMadrid(e.start_date) : null;
      if (!nombre || !inicio || !e.slug) continue;
      const [clave, sala] = salaBanana(e, pagina);
      if (!sala) continue;
      let fin = e.end_date ? deMadrid(e.end_date) : null;
      if (fin && fin <= inicio) fin = null;
      const precios = (e.ticket_rates ?? [])
        .filter((t) => t.available !== false)
        .map((t) => t.current_price?.price)
        .filter((p): p is number => typeof p === 'number' && p >= 0);
      const imagen = texto(e.image_url);
      filas.push({
        source: 'banana',
        source_id: e.slug,
        city: sala.city,
        title: nombre.replace(/\s+/g, ' '),
        start_at: inicio,
        end_at: fin,
        place_name: sala.place_name,
        address: sala.address,
        latitude: sala.latitude,
        longitude: sala.longitude,
        image_url: imagen ? (imagen.startsWith('/') ? `${BANANA}${imagen}` : imagen) : null,
        // Las de su catálogo viven en /events/<sala>/<slug>; las de Fourvenues, en /events/<slug>.
        ticket_url: e.venueKey ? `${BANANA}/es/events/${clave}/${e.slug}` : `${BANANA}/es/events/${e.slug}`,
        genres: (e.music_genres ?? e.genres ?? []).slice(0, 5),
        lineup: [],
        price: precios.length ? Math.min(...precios) : null,
        min_age: e.age ?? e.minimumAge ?? null,
        synced_at: ahora(),
        description: texto(e.description)?.slice(0, 4000) ?? null,
      });
    }
  }
  return filas;
};

// ------------------------------------------------------------- Texaco
// Texaco (Playa de San Juan, Alicante) vende en su web (Next). La programación
// trae un `ItemList` en JSON-LD con el enlace de cada fiesta, y la ficha de
// cada una un `Event` con fecha, cartel y sala. No dan hora de cierre ni precio
// (sólo «ENTRADA GRATUITA» en la descripción, cuando lo es).
const TEXACO = 'https://texaco.grupotxc.com';
const TEXACO_SALA = {
  place_name: 'Texaco',
  address: 'Avenida de la Costa Blanca, 128, 03540 Alicante',
  latitude: 38.3662867,
  longitude: -0.4116083,
};

const jsonLd = (html: string): Record<string, unknown>[] =>
  [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].flatMap((m) => {
    try {
      const j = JSON.parse(m[1]);
      return Array.isArray(j) ? j : [j];
    } catch {
      return [];
    }
  });

const texaco = async (ciudad: string): Promise<Fila[]> => {
  if (ciudad !== 'alicante') return [];
  const cab = { 'User-Agent': UA, 'Accept-Language': 'es-ES,es;q=0.9' };
  const r = await fetch(`${TEXACO}/programacion`, { headers: cab });
  if (!r.ok) throw new Error(`TEXACO_${r.status}`);
  const lista = jsonLd(await r.text()).find((j) => j['@type'] === 'ItemList');
  const urls = [...new Set(((lista?.itemListElement ?? []) as { url?: string }[])
    .map((i) => texto(i.url))
    .filter((u): u is string => !!u && u.startsWith(`${TEXACO}/programacion/`)))].slice(0, 40);
  const filas: Fila[] = [];
  // De cinco en cinco para no cargar su web.
  for (let i = 0; i < urls.length; i += 5) {
    const fichas = await Promise.all(urls.slice(i, i + 5).map(async (url) => {
      try {
        const f = await fetch(url, { headers: cab });
        return f.ok ? { url, html: await f.text() } : null;
      } catch {
        return null;
      }
    }));
    for (const ficha of fichas) {
      if (!ficha) continue;
      const e = jsonLd(ficha.html).find((j) => j['@type'] === 'Event');
      const nombre = texto(e?.name);
      const inicio = texto(e?.startDate);
      if (!e || !nombre || !inicio || Number.isNaN(Date.parse(inicio))) continue;
      if (String(e.eventStatus ?? '').includes('Cancelled')) continue;
      const fin = texto(e.endDate);
      const imagen = Array.isArray(e.image) ? texto(e.image[0]) : texto(e.image);
      const descripcion = texto(e.description);
      filas.push({
        source: 'texaco',
        source_id: ficha.url.split('/').pop() ?? ficha.url,
        city: CIUDADES[ciudad].nombre,
        title: nombre.replace(/\s+/g, ' '),
        start_at: new Date(inicio).toISOString(),
        end_at: fin && Date.parse(fin) > Date.parse(inicio) ? new Date(fin).toISOString() : null,
        ...TEXACO_SALA,
        image_url: imagen,
        ticket_url: ficha.url,
        genres: [],
        lineup: [],
        price: descripcion && /gratu[ií]t|gratis|free/i.test(descripcion) ? 0 : null,
        min_age: null,
        synced_at: ahora(),
        description: descripcion?.slice(0, 4000) ?? null,
      });
    }
  }
  return filas;
};

// ------------------------------------------------------ Mallorca Live Festival
/**
 * **Mallorca Live Festival** (Calvià, migración 168): una fiesta por día del
 * festival. De la portada (WordPress) salen las fechas y el cartel (JSON-LD
 * `MusicFestival`) y el precio de la entrada de cada día; de `/artistas/`, el
 * line-up de cada día («Viernes 11»). Los horarios no los publican hasta poco
 * antes: se ponen de 17:00 a 05:00. El enlace es su web, que lleva a la compra.
 */
const MLF = 'https://mallorcalivefestival.com';
const MLF_RECINTO = {
  city: 'Calvià',
  place_name: 'Mallorca Live Festival',
  address: 'Es Bosq (antiguo Aquapark), 07181 Calvià, Illes Balears',
  latitude: 39.5044724,
  longitude: 2.5209801,
};
const MLF_CARTEL: string | null =
  'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcS0cbOmxvu0Fu7p7shOYzVQDPIg_GdlhKmASCK7Zx3YaQ&s=10';
const MLF_DIAS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const entidades = (s: string) =>
  s.replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;|&#8217;/g, '’').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ');
/** «LA OREJA DE VAN GOGH» → «La Oreja De Van Gogh» (sólo si no hay otro nombre mejor). */
const capitalizar = (s: string) => s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());

const mallorcaLive = async (ciudad: string): Promise<Fila[]> => {
  if (ciudad !== 'palma') return [];
  const pedir = async (url: string) => {
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'es-ES,es;q=0.9' } });
    if (!r.ok) throw new Error(`MLF_${r.status}`);
    return r.text();
  };
  const [portada, artistas] = await Promise.all([pedir(`${MLF}/`), pedir(`${MLF}/artistas/`)]);

  let festival: { name?: string; startDate?: string; endDate?: string; description?: string; image?: string | string[] } | null = null;
  for (const m of portada.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      const lista = Array.isArray(j) ? j : Array.isArray(j?.['@graph']) ? j['@graph'] : [j];
      festival = lista.find((x: { '@type'?: string }) => x?.['@type'] === 'MusicFestival') ?? festival;
    } catch {
      // Otro bloque que no es JSON válido: se ignora.
    }
  }
  const inicio = festival?.startDate?.slice(0, 10);
  const fin = festival?.endDate?.slice(0, 10) ?? inicio;
  if (!festival?.name || !inicio || !fin) return [];
  const nombre = entidades(festival.name).replace(/\s+/g, ' ').trim();
  // El cartel lo eligió el usuario (15-12-2026); el de su JSON-LD es apaisado.
  const imagen = MLF_CARTEL ?? texto(Array.isArray(festival.image) ? festival.image[0] : festival.image);

  // El texto de la portada, línea a línea, para los precios por día.
  const lineas = entidades(portada.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ''))
    .replace(/<[^>]+>/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const precioDe = (etiqueta: RegExp) => {
    const i = lineas.findIndex((l) => etiqueta.test(sinAcentos(l)));
    if (i < 0) return null;
    for (const l of lineas.slice(i + 1, i + 5)) {
      const m = l.match(/^(\d+(?:[.,]\d+)?)\s*€$/);
      if (m) return Number(m[1].replace(',', '.'));
    }
    return null;
  };

  // El line-up: «<p class="titulo">KYGO</p><p class="fecha"> Sábado 12</p>»,
  // con el nombre bien escrito en el `alt` de la foto cuando lo hay.
  const porDia = new Map<number, string[]>();
  const re = /alt="([^"]*)"><\/div><div class="item-info"><p class="titulo">([^<]*)<\/p><p class="fecha">([^<]*)<\/p>/g;
  for (const m of artistas.matchAll(re)) {
    const dia = Number(m[3].match(/(\d{1,2})/)?.[1]);
    if (!dia) continue;
    const titulo = entidades(m[2]).trim();
    const alt = entidades(m[1]).split(/ en Mallorca Live|,/)[0].trim();
    const artista = alt && sinAcentos(alt) === sinAcentos(titulo) ? alt : capitalizar(titulo);
    if (!porDia.has(dia)) porDia.set(dia, []);
    porDia.get(dia)!.push(artista);
  }

  const filas: Fila[] = [];
  const ultimo = new Date(`${fin}T12:00:00Z`);
  for (let d = new Date(`${inicio}T12:00:00Z`); d <= ultimo; d.setUTCDate(d.getUTCDate() + 1)) {
    const fecha = d.toISOString().slice(0, 10);
    const diaSemana = MLF_DIAS[d.getUTCDay()];
    const cierre = fecha === fin && /closing party/i.test(festival.description ?? '');
    const sig = new Date(d.getTime() + 86_400_000).toISOString().slice(0, 10);
    const empieza = deMadrid(`${fecha}T17:00:00`);
    if (!empieza) continue;
    const etiqueta = diaSemana === 'sabado' ? 'Sábado' : diaSemana[0].toUpperCase() + diaSemana.slice(1);
    filas.push({
      source: 'mlf',
      source_id: fecha,
      city: MLF_RECINTO.city,
      title: `${nombre} · ${cierre ? 'Closing Party' : etiqueta}`,
      start_at: empieza,
      end_at: deMadrid(`${sig}T05:00:00`),
      place_name: MLF_RECINTO.place_name,
      address: MLF_RECINTO.address,
      latitude: MLF_RECINTO.latitude,
      longitude: MLF_RECINTO.longitude,
      image_url: imagen,
      ticket_url: `${MLF}/`,
      genres: [],
      lineup: porDia.get(d.getUTCDate()) ?? [],
      price: cierre ? precioDe(/^general\s*.\s*closing party$/) : precioDe(new RegExp(`^entrada ${diaSemana}$`)),
      min_age: null,
      synced_at: ahora(),
      description: texto(festival.description ? entidades(festival.description) : null),
    });
  }
  return filas;
};

// ------------------------------------------------------------------ Fabrik
/**
 * **Fabrik** (Humanes de Madrid, migración 171): la API pública de su web
 * (`/api/fabrik/events/index.php?published=1&upcoming=1`), con título,
 * fecha, hora, cartel, enlace de Ticketclub y artistas (`billing`); el
 * precio «desde» y las horas de acceso salen de `precios.php?id=`. Muchas ya
 * llegan por Ticketclub o RA: `scan_auto_import` no las repite (mismo día,
 * mismo nombre y misma sala).
 */
const FABRIK = 'https://fabrikmadrid.com/api/fabrik/events';
const FABRIK_SALA = {
  city: 'Madrid',
  place_name: 'Fabrik',
  address: 'Avenida de la Industria, 82, Humanes de Madrid, 28970',
  latitude: 40.2654556,
  longitude: -3.8404861,
};

interface EventoFabrik {
  id: number;
  date: string;
  time: string | null;
  title: string;
  slug: string;
  ticket_link: string | null;
  image: string | null;
  description: string | null;
  billing: string | null;
  is_published?: boolean;
}

/** «domingo 20/12 a las 06:00» → fecha y hora de Madrid, con el año del evento. */
const accesoFabrik = (txt: unknown, base: string): string | null => {
  const m = typeof txt === 'string' ? txt.match(/(\d{1,2})\/(\d{1,2})\D+(\d{1,2}):(\d{2})/) : null;
  if (!m) return null;
  let anio = Number(base.slice(0, 4));
  if (Number(m[2]) < Number(base.slice(5, 7))) anio++; // 31/12 → 01/01
  const p = (n: string) => n.padStart(2, '0');
  return deMadrid(`${anio}-${p(m[2])}-${p(m[1])}T${p(m[3])}:${m[4]}:00`);
};

const fabrik = async (ciudad: string): Promise<Fila[]> => {
  if (ciudad !== 'madrid') return [];
  const pedir = async (url: string) => {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (!r.ok) throw new Error(`FABRIK_${r.status}`);
    return r.json();
  };
  const lista = (await pedir(`${FABRIK}/index.php?published=1&upcoming=1&limit=100`)) as { data?: EventoFabrik[] };
  const eventos = (lista.data ?? []).filter((e) => e.is_published !== false && /^\d{4}-\d{2}-\d{2}$/.test(e.date ?? ''));
  const precios = await Promise.all(
    eventos.map((e) =>
      pedir(`${FABRIK}/precios.php?id=${e.id}`)
        .then((j) => (j as { data?: { precio_desde?: number; entradas?: { acceso_desde?: string; acceso_hasta?: string }[] } }).data ?? null)
        .catch(() => null),
    ),
  );

  const filas: Fila[] = [];
  eventos.forEach((e, i) => {
    const p = precios[i];
    const hm = (e.time ?? '').match(/(\d{1,2}):(\d{2})/);
    // Sin hora, de 23:00; las de madrugada («00:30» del 31) son de esa noche.
    let fecha = e.date;
    const hora = hm ? `${hm[1].padStart(2, '0')}:${hm[2]}` : '23:00';
    if (Number(hora.slice(0, 2)) < 6) fecha = new Date(new Date(`${e.date}T12:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);
    const empieza = accesoFabrik(p?.entradas?.[0]?.acceso_desde, e.date) ?? deMadrid(`${fecha}T${hora}:00`);
    if (!empieza) return;
    const finAcceso = accesoFabrik(p?.entradas?.[0]?.acceso_hasta, e.date);
    const fin = finAcceso && finAcceso > empieza ? finAcceso : new Date(new Date(empieza).getTime() + 8 * 3_600_000).toISOString();
    const artistas = (e.billing ?? '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && l !== '--' && l.length <= 80)
      .slice(0, 60);
    filas.push({
      source: 'fabrik',
      source_id: String(e.id),
      city: FABRIK_SALA.city,
      title: entidades(e.title).replace(/\s+/g, ' ').trim(),
      start_at: empieza,
      end_at: fin,
      place_name: FABRIK_SALA.place_name,
      address: FABRIK_SALA.address,
      latitude: FABRIK_SALA.latitude,
      longitude: FABRIK_SALA.longitude,
      image_url: texto(e.image),
      ticket_url: texto(e.ticket_link) && e.ticket_link !== '--' ? e.ticket_link! : `https://fabrikmadrid.com/eventos/${e.slug}`,
      genres: [],
      lineup: artistas,
      price: typeof p?.precio_desde === 'number' ? p.precio_desde : null,
      min_age: 18,
      synced_at: ahora(),
      description: texto(e.description),
    });
  });
  return filas;
};

// --------------------------------------------------------------------- BCM
/**
 * **BCM Mallorca** (Magaluf, migración 173): la agenda de su web
 * (`/api/tickets/load-more?offset=`, tandas de 9 tarjetas en HTML) y, de
 * cada ficha, el JSON-LD `MusicEvent` (hora de inicio y fin, precio «desde»,
 * enlace de Fourvenues y artistas). Las que ya trajo Funout con otro nombre
 * no se repiten: `scan_auto_import` da por hecha una de BCM ese día.
 */
const BCM = 'https://bcmmallorca.com';
const BCM_SALA = {
  city: 'Magaluf',
  place_name: 'BCM',
  address: "Avinguda de l'Olivera, 12, 07181 Magaluf, Calvià, Mallorca",
  latitude: 39.5138835,
  longitude: 2.5331762,
};
const BCM_DIA = /^(lunes|martes|mi[ée]rcoles|jueves|viernes|s[áa]bado|domingo)\s*\|\s*(\d{1,2}\/\d{1,2})$/i;

const bcm = async (ciudad: string): Promise<Fila[]> => {
  if (ciudad !== 'palma') return [];
  const pedir = async (url: string) => {
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'es-ES,es;q=0.9' } });
    if (!r.ok) throw new Error(`BCM_${r.status}`);
    return r;
  };

  // 1 · La agenda: enlace, fecha y título de cada tarjeta.
  const tarjetas: { slug: string; fecha: string; titulo: string; img: string | null }[] = [];
  for (let offset = 0, vueltas = 0; vueltas < 40; vueltas++) {
    const j = (await (await pedir(`${BCM}/api/tickets/load-more?offset=${offset}&is_titos=false&lang=es`)).json()) as {
      html?: string;
      hasMore?: boolean;
      newOffset?: number;
    };
    const re = /href="https:\/\/bcmmallorca\.com\/es\/tickets\/([^"]+)"[^>]*data-ticket-card[\s\S]*?data-date="([\d-]+)"[\s\S]*?<img alt="([^"]*)"[^>]*src="([^"]*)"[\s\S]*?<h2[^>]*>([\s\S]*?)<\/h2>/g;
    for (const m of (j.html ?? '').matchAll(re)) {
      tarjetas.push({ slug: m[1], fecha: m[2], titulo: entidades(m[5]).replace(/\s+/g, ' ').trim() || entidades(m[3]), img: texto(m[4]) });
    }
    if (!j.hasMore || typeof j.newOffset !== 'number' || j.newOffset <= offset) break;
    offset = j.newOffset;
  }
  const hoy = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const proximas = [...new Map(tarjetas.filter((t) => t.fecha >= hoy).map((t) => [t.slug, t])).values()];

  // 2 · La ficha de cada una, de 6 en 6.
  const filas: Fila[] = [];
  const ficha = async (t: (typeof proximas)[number]) => {
    const html = await (await pedir(`${BCM}/es/tickets/${t.slug}`)).text();
    let ev: {
      name?: string; startDate?: string; endDate?: string;
      offers?: { lowPrice?: string | number; url?: string } | { lowPrice?: string | number; url?: string }[];
      performer?: { name?: string } | { name?: string }[];
    } | null = null;
    for (const m of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
      try {
        const j = JSON.parse(m[1]);
        const lista = Array.isArray(j) ? j : Array.isArray(j?.['@graph']) ? j['@graph'] : [j];
        ev = lista.find((x: { '@type'?: string }) => x?.['@type'] === 'MusicEvent') ?? ev;
      } catch {
        // Bloque que no es JSON válido.
      }
    }
    const empieza = ev?.startDate ? new Date(ev.startDate).toISOString() : deMadrid(`${t.fecha}T23:00:00`);
    if (!empieza) return;
    const oferta = Array.isArray(ev?.offers) ? ev?.offers[0] : ev?.offers;
    const fourvenues = html.match(/https:\/\/(?:site|www)\.fourvenues\.com\/es\/bcm-mallorca\/events\/[^"'\s<]+/)?.[0] ?? null;
    const lineas = entidades(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ''))
      .replace(/<[^>]+>/g, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const iFecha = lineas.findIndex((l) => /^[A-ZÁÉÍÓÚ]+, \d{1,2} DE [A-ZÁÉÍÓÚ]+ \d{4}$/.test(l));
    const iVip = lineas.lastIndexOf('Mesas vips', iFecha);
    const descripcion = iFecha > 0 && iVip >= 0 ? lineas.slice(iVip + 1, iFecha).join('\n') : null;
    const iEdad = lineas.indexOf('+18', iFecha);
    const estilo = iEdad > 0 ? lineas[iEdad + 3] : null;
    const generos = estilo && !/privacidad/i.test(estilo) ? estilo.split(/\s*·\s*|\s+-\s+/).map((g) => g.trim()).filter((g) => g && g.length < 30) : [];
    const artistas = (Array.isArray(ev?.performer) ? ev.performer : ev?.performer ? [ev.performer] : [])
      .map((p) => texto(p?.name))
      .filter((n): n is string => Boolean(n) && !/resident/i.test(n!));
    const dia = t.titulo.match(BCM_DIA);
    const titulo = dia ? `${dia[1][0].toUpperCase()}${dia[1].slice(1).toLowerCase()} ${dia[2]} en BCM` : t.titulo;
    const og = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1] ?? null;
    filas.push({
      source: 'bcm',
      source_id: t.slug,
      city: BCM_SALA.city,
      title: titulo,
      start_at: empieza,
      end_at: ev?.endDate ? new Date(ev.endDate).toISOString() : null,
      place_name: BCM_SALA.place_name,
      address: BCM_SALA.address,
      latitude: BCM_SALA.latitude,
      longitude: BCM_SALA.longitude,
      image_url: texto(og) ?? t.img,
      ticket_url: fourvenues ?? `${BCM}/es/tickets/${t.slug}`,
      genres: generos,
      lineup: artistas,
      price: oferta?.lowPrice !== undefined && Number.isFinite(Number(oferta.lowPrice)) ? Number(oferta.lowPrice) : null,
      min_age: 18,
      synced_at: ahora(),
      description: texto(descripcion),
    });
  };
  for (let i = 0; i < proximas.length; i += 6) {
    await Promise.all(proximas.slice(i, i + 6).map((t) => ficha(t).catch((e) => console.error('bcm', t.slug, String(e)))));
  }
  return filas;
};

// ------------------------------------------------------------- ubicaciones
/** A qué distancia de la ciudad se acepta una sala: RA cuenta la provincia. */
const RADIO_CIUDAD_KM = 120;

/** Si un punto cae a menos de `RADIO_CIUDAD_KM` del centro de la ciudad. */
const cercaDe = (ciudad: string, lat: number, lng: number): boolean => {
  const [o, s, e, n] = CIUDADES[ciudad].bbox.split(',').map(Number);
  const cLat = (s + n) / 2;
  const cLng = (o + e) / 2;
  const rad = Math.PI / 180;
  const h =
    Math.sin(((lat - cLat) * rad) / 2) ** 2 +
    Math.cos(cLat * rad) * Math.cos(lat * rad) * Math.sin(((lng - cLng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h)) <= RADIO_CIUDAD_KM;
};

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';

/**
 * Una dirección con número, en Nominatim (OpenStreetMap): acierta el portal
 * mejor que Photon («Avinguda Diagonal 547» es la sala Bikini). Sólo dentro de
 * la ciudad y sólo si el número coincide; si no, `null` y se prueba Photon.
 * Nominatim pide como mucho una petición por segundo.
 */
const buscarPortal = async (texto: string, ciudad: string): Promise<Lugar | null> => {
  const numero = texto.match(/\b(\d{1,4})[a-z]?\b(?!\d)/i)?.[1];
  if (!numero || claves(texto).length === 0) return null;
  await new Promise((r) => setTimeout(r, 1100));
  try {
    const [o, s, e, n] = CIUDADES[ciudad].bbox.split(',');
    const url = `${NOMINATIM}?format=jsonv2&limit=3&addressdetails=1&countrycodes=es&bounded=1&viewbox=${o},${n},${e},${s}&q=${encodeURIComponent(`${texto}, ${CIUDADES[ciudad].nombre}`)}`;
    const r = await fetch(url, { headers: { 'User-Agent': 'Fiestea/1.0 (fiesttea@gmail.com)' } });
    if (!r.ok) return null;
    const lista = (await r.json()) as { lat: string; lon: string; address?: Record<string, string> }[];
    const f = lista.find((x) => x.address?.house_number?.split(/[^0-9]/).includes(numero));
    if (!f) return null;
    const a = f.address ?? {};
    const address = [[a.road, a.house_number].filter(Boolean).join(', ') || null, [a.postcode, a.city ?? a.town].filter(Boolean).join(' ') || null]
      .filter(Boolean)
      .join(', ');
    return { lat: Number(f.lat), lng: Number(f.lon), address: address || null };
  } catch {
    return null;
  }
};

/** Más de dos decimales: precisión de calle (dos decimales son ~1 km). */
const preciso = (n: number): boolean => Math.abs(n * 100 - Math.round(n * 100)) > 1e-6;

/** Minúsculas y sin tildes, para comparar nombres. */
const plano = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Palabras que no distinguen nada: tipos de local, vías y la propia ciudad. */
const VACIAS = new Set([
  'club', 'sala', 'bar', 'pub', 'disco', 'discoteca', 'hotel', 'the', 'and', 'los', 'las', 'del', 'de', 'la', 'el',
  'calle', 'carrer', 'avenida', 'avinguda', 'avda', 'plaza', 'placa', 'paseo', 'passeig', 'camino', 'cami',
  'barcelona', 'madrid', 'alicante', 'alacant', 'spain', 'espana', 'espanya',
]);

/** Las palabras que identifican un nombre o una calle («Sonido», «Gamonal»…). */
const claves = (s: string): string[] =>
  plano(s)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !VACIAS.has(w) && !/^\d+$/.test(w));

type Lugar = { lat: number; lng: number; address: string | null };

/**
 * Coordenadas y dirección de una sala, por su nombre o por su calle, dentro de
 * la ciudad. Antes se tomaba el primer resultado de Photon tal cual: para
 * «Sonido Alicante» era el aeropuerto, porque sólo coincidía «Alicante». Ahora
 * el resultado tiene que compartir alguna palabra propia con lo buscado (su
 * nombre o su calle), y por calle se prefiere el que tiene número.
 */
const buscarSala = async (texto: string, ciudad: string, porCalle = false): Promise<Lugar | null> => {
  const buscadas = claves(texto);
  if (buscadas.length === 0) return null;
  // Photon corta si se le pregunta muy seguido y devolvía vacío a media lista.
  await new Promise((r) => setTimeout(r, 350));
  try {
    const r = await fetch(`${PHOTON}?limit=8&bbox=${CIUDADES[ciudad].bbox}&q=${encodeURIComponent(`${texto} ${CIUDADES[ciudad].nombre}`)}`, {
      headers: { 'User-Agent': 'Fiestea/1.0 (fiesttea@gmail.com)' },
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { features?: { geometry?: { coordinates?: [number, number] }; properties?: Record<string, string> }[] };
    const ciudades = CIUDADES[ciudad].alias;
    const buscado = plano(texto);
    const casa = (j.features ?? []).filter((f) => {
      const p = f.properties ?? {};
      const encontrado = plano([p.name, p.street].filter(Boolean).join(' '));
      // En la ciudad, o en el pueblo que nombra la propia dirección: mejor sin
      // punto que en la calle del mismo nombre de otro municipio.
      const lugar = plano(`${p.city ?? ''} ${p.county ?? ''}`);
      const pueblo = plano(p.city ?? '');
      const sitioBueno = ciudades.some((n) => lugar.includes(n)) || (pueblo.length >= 3 && buscado.includes(pueblo));
      return f.geometry?.coordinates && sitioBueno && buscadas.some((w) => encontrado.includes(w));
    });
    // Entre los que coinciden: mejor en la propia ciudad («Calle Mayor 16» de
    // Alicante, no la de Elche) y, por calle, con el mismo número de portal.
    const numero = porCalle ? (texto.match(/\b(\d{1,4})[a-z]?\b/i)?.[1] ?? null) : null;
    const puntos = (x: (typeof casa)[number]) => {
      const p = x.properties ?? {};
      const enCiudad = ciudades.some((n) => plano(`${p.city ?? ''} ${p.county ?? ''}`).includes(n));
      return (enCiudad ? 4 : 0) + (numero && p.housenumber?.replace(/\D/g, '') === numero ? 2 : 0) + (porCalle && p.housenumber ? 1 : 0);
    };
    // Con número y sin ese portal, la calle sola puede quedar a un kilómetro
    // («Rosellón 217» salía en el 390): mejor probar por el nombre de la sala.
    const conPortal = casa.filter((x) => !numero || x.properties?.housenumber?.replace(/\D/g, '') === numero);
    if (porCalle && numero && conPortal.length === 0) return null;
    const f = conPortal.reduce<(typeof casa)[number] | undefined>((mejor, x) => (!mejor || puntos(x) > puntos(mejor) ? x : mejor), undefined);
    const c = f?.geometry?.coordinates;
    if (!f || !c || !cercaDe(ciudad, c[1], c[0])) return null;
    const p = f.properties ?? {};
    const calle = [p.street, p.housenumber].filter(Boolean).join(', ');
    const address = [calle || null, [p.postcode, p.city].filter(Boolean).join(' ') || null].filter(Boolean).join(', ') || null;
    return { lat: c[1], lng: c[0], address };
  } catch {
    return null;
  }
};

serve(async (req: Request): Promise<Response> => {
  const early = preflight(req);
  if (early) return early;
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

  const supabase = adminClient();
  const secreto = Deno.env.get('CRON_SECRET');
  const porCron = Boolean(secreto) && req.headers.get('x-cron-secret') === secreto;
  if (!porCron) {
    const user = await getUser(req, supabase);
    if (!user) return json({ error: 'NOT_AUTHENTICATED' }, 401);
    const { data: perfil } = await supabase.from('profiles').select('role').eq('user_id', user.id).maybeSingle();
    if (perfil?.role !== 'admin') return json({ error: 'NOT_AUTHORIZED' }, 403);
  }

  const body = (await req.json().catch(() => ({}))) as { cities?: string[] };
  const ciudades = (body.cities ?? Object.keys(CIUDADES)).filter((c) => c in CIUDADES);
  const resumen: Record<string, Record<string, number | string>> = {};
  let guardadas = 0;
  planesTc = null;

  for (const ciudad of ciudades) {
    resumen[ciudad] = {};
    const filas: Fila[] = [];
    const lectores = [['xceed', xceed], ['ra', residentAdvisor], ['ticketclub', ticketclub], ['fever', fever], ['social', social], ['moli', moli], ['banana', banana], ['texaco', texaco], ['mlf', mallorcaLive], ['fabrik', fabrik], ['bcm', bcm]] as const;
    const fuentes = CIUDADES[ciudad].fuentes ?? ['xceed', 'ra', 'ticketclub', 'fever'];
    for (const [fuente, leer] of lectores) {
      if (!fuentes.includes(fuente)) continue;
      try {
        const lista = await leer(ciudad);
        filas.push(...lista);
        resumen[ciudad][fuente] = lista.length;
      } catch (error) {
        resumen[ciudad][fuente] = String(error instanceof Error ? error.message : error);
      }
    }

    // Las salas sin ubicación (las de Xceed y las de RA mal puestas):
    // primero, la que ya se conozca por el mismo nombre; si no, Photon (una
    // vez por sala), por la dirección (lo más preciso) y, si no, por el nombre.
    const conocidas = new Map<string, { lat: number; lng: number; address: string | null }>();
    // Las salas ya localizadas en escaneos anteriores: así sólo se buscan en
    // Photon las nuevas. Buscar todas cada vez (una a una) era lo que agotaba
    // el tiempo de la función.
    const { data: previas } = await supabase
      .from('scanned_events')
      .select('place_name, latitude, longitude, address')
      .eq('city', CIUDADES[ciudad].nombre)
      .not('latitude', 'is', null)
      .not('place_name', 'is', null)
      .order('synced_at', { ascending: false })
      .limit(2000);
    for (const p of (previas ?? []) as { place_name: string; latitude: number; longitude: number; address: string | null }[]) {
      const clave = p.place_name.toLowerCase();
      if (!conocidas.has(clave)) conocidas.set(clave, { lat: p.latitude, lng: p.longitude, address: p.address });
    }
    for (const f of filas) {
      if (f.place_name && f.latitude !== null && f.longitude !== null) {
        conocidas.set(f.place_name.toLowerCase(), { lat: f.latitude, lng: f.longitude, address: f.address });
      }
    }
    for (const f of filas) {
      if (f.latitude !== null || !f.place_name) continue;
      const clave = f.place_name.toLowerCase();
      if (!conocidas.has(clave)) {
        const sala =
          (f.address ? await buscarPortal(f.address, ciudad) : null) ??
          (f.address ? await buscarSala(f.address, ciudad, true) : null) ??
          (await buscarSala(f.place_name.replace(/^TBA\s*-\s*/i, ''), ciudad));
        if (sala) conocidas.set(clave, sala);
        else conocidas.set(clave, { lat: NaN, lng: NaN, address: null });
      }
      const sala = conocidas.get(clave);
      if (sala && Number.isFinite(sala.lat)) {
        f.latitude = sala.lat;
        f.longitude = sala.lng;
        f.address = f.address ?? sala.address;
      }
    }

    // RA repite la misma fiesta en varios listados: una sola vez cada una.
    const unicas = [...new Map(filas.map((f) => [`${f.source}:${f.source_id}`, f])).values()];
    for (let i = 0; i < unicas.length; i += 200) {
      const { error } = await supabase
        .from('scanned_events')
        .upsert(unicas.slice(i, i + 200), { onConflict: 'source,source_id' });
      if (error) {
        console.error('scan-sync upsert:', error.message);
        resumen[ciudad].error = error.message;
        break;
      }
      guardadas += Math.min(200, unicas.length - i);
    }

    // Las fiestas ya importadas sin ubicación (la sala no se encontró al
    // importarla) la toman en cuanto un escaneo la encuentra: antes se
    // quedaban fuera del mapa para siempre (29-11-2026: 160 en Madrid,
    // Barcelona y Alicante).
    const porPunto = new Map<string, { lat: number; lng: number; ids: string[] }>();
    for (const f of unicas) {
      if (f.latitude === null || f.longitude === null) continue;
      const k = `${f.latitude},${f.longitude}`;
      const g = porPunto.get(k) ?? { lat: f.latitude, lng: f.longitude, ids: [] };
      g.ids.push(`${f.source}:${f.source_id}`);
      porPunto.set(k, g);
    }
    for (const g of porPunto.values()) {
      for (let i = 0; i < g.ids.length; i += 100) {
        const { error } = await supabase
          .from('events')
          .update({ latitude: g.lat, longitude: g.lng, requires_location: true })
          .eq('external_source', 'scan')
          .in('external_id', g.ids.slice(i, i + 100))
          .is('latitude', null);
        if (error) console.error('scan-sync ubicaciones:', error.message);
      }
    }

    // Las de las discotecas que se siguen enteras pasan solas a la app.
    if (unicas.some((f) => AUTOMATICAS.includes(f.source))) {
      const { data: n, error } = await supabase.rpc('scan_auto_import', { p_sources: AUTOMATICAS });
      if (error) console.error('scan-sync importar:', error.message);
      else resumen[ciudad].importadas = n ?? 0;
    }
  }

  return json({ saved: guardadas, cities: resumen });
});
