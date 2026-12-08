import { describe, expect, it } from 'vitest';
import { agruparPorCiudad, ciudadDe } from '@/lib/new-events';
import type { Event } from '@/types/venue';

const fiesta = (id: string, extra: Partial<Event>): Event =>
  ({ id, name: id, venueId: 'v', startDate: '2026-12-12T23:00:00Z', endDate: '2026-12-13T05:00:00Z', ...extra }) as Event;

describe('ciudadDe', () => {
  it('reparte por ubicación', () => {
    expect(ciudadDe({ location: { latitude: 39.5645, longitude: 2.6272 } })).toBe('mallorca');
    expect(ciudadDe({ location: { latitude: 40.4168, longitude: -3.7038 } })).toBe('madrid');
    expect(ciudadDe({ location: { latitude: 41.3874, longitude: 2.1686 } })).toBe('barcelona');
    expect(ciudadDe({ location: { latitude: 38.3452, longitude: -0.481 } })).toBe('alicante');
  });

  it('sin ubicación, por ciudad o comunidad; si no, otras', () => {
    expect(ciudadDe({ region: 'Illes Balears' })).toBe('mallorca');
    expect(ciudadDe({ city: 'Madrid' })).toBe('madrid');
    expect(ciudadDe({ city: 'Sevilla', location: { latitude: 37.39, longitude: -5.98 } })).toBe('otras');
  });
});

describe('agruparPorCiudad', () => {
  it('ordena las ciudades fijas y cada grupo por fecha', () => {
    const grupos = agruparPorCiudad([
      { event: fiesta('b', { city: 'Palma', startDate: '2026-12-14T23:00:00Z' }) },
      { event: fiesta('a', { city: 'Palma', startDate: '2026-12-12T23:00:00Z' }) },
      { event: fiesta('m', { city: 'Madrid' }) },
    ]);
    expect(grupos.map((g) => g.ciudad)).toEqual(['madrid', 'mallorca']);
    expect(grupos[1].items.map((i) => i.event.id)).toEqual(['a', 'b']);
  });
});
