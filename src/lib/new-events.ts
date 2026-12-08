import { Event } from '@/types/venue';

/**
 * «Recién añadidas» (`/nuevas`): las fiestas que se han añadido estos días,
 * separadas por ciudad para que se vea cuáles son de cada una.
 */
export type CiudadNueva = 'madrid' | 'barcelona' | 'alicante' | 'mallorca' | 'otras';

export const CIUDADES_NUEVAS: CiudadNueva[] = ['madrid', 'barcelona', 'alicante', 'mallorca', 'otras'];

/** Cuántos días cuenta una fiesta como «recién añadida». */
export const DIAS_NUEVAS = 7;

// [sur, oeste, norte, este] de cada zona: la comunidad o la provincia entera,
// para que las salas de las afueras también cuenten.
const CAJAS: [Exclude<CiudadNueva, 'otras'>, number, number, number, number][] = [
  ['mallorca', 39.2, 2.2, 40.0, 3.5],
  ['madrid', 39.85, -4.6, 41.2, -3.0],
  ['barcelona', 41.15, 1.3, 42.35, 2.8],
  ['alicante', 37.8, -1.2, 38.95, 0.3],
];

const REGIONES: Record<string, Exclude<CiudadNueva, 'otras'>> = {
  'illes balears': 'mallorca',
  'islas baleares': 'mallorca',
  'comunidad de madrid': 'madrid',
  madrid: 'madrid',
  cataluña: 'barcelona',
  catalunya: 'barcelona',
  barcelona: 'barcelona',
  'comunitat valenciana': 'alicante',
  alicante: 'alicante',
  palma: 'mallorca',
  mallorca: 'mallorca',
};

/** La ciudad de una fiesta: primero por su ubicación, si no por su ciudad o comunidad. */
export const ciudadDe = (event: Pick<Event, 'location' | 'city' | 'region'>): CiudadNueva => {
  const punto = event.location;
  if (punto) {
    const caja = CAJAS.find(
      ([, s, o, n, e]) => punto.latitude >= s && punto.latitude <= n && punto.longitude >= o && punto.longitude <= e,
    );
    if (caja) return caja[0];
  }
  for (const texto of [event.city, event.region]) {
    const ciudad = texto ? REGIONES[texto.trim().toLowerCase()] : undefined;
    if (ciudad) return ciudad;
  }
  return 'otras';
};

/** Las fiestas por ciudad, en el orden de `CIUDADES_NUEVAS` y cada una por fecha. */
export const agruparPorCiudad = <T extends { event: Event }>(lista: T[]): { ciudad: CiudadNueva; items: T[] }[] =>
  CIUDADES_NUEVAS.map((ciudad) => ({
    ciudad,
    items: lista
      .filter((item) => ciudadDe(item.event) === ciudad)
      .sort((a, b) => new Date(a.event.startDate).getTime() - new Date(b.event.startDate).getTime()),
  })).filter((grupo) => grupo.items.length > 0);
