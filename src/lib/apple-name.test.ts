import { describe, expect, it } from 'vitest';
import { tieneNombreAutomatico } from './apple-name';

describe('tieneNombreAutomatico', () => {
  it('detecta el principio del correo oculto de Apple', () => {
    expect(tieneNombreAutomatico({ name: 'fvgnyc5mzn', email: 'fvgnyc5mzn@privaterelay.appleid.com' })).toBe(true);
    expect(tieneNombreAutomatico({ name: 'FVGNYC5MZN ', email: 'fvgnyc5mzn@privaterelay.appleid.com' })).toBe(true);
    expect(tieneNombreAutomatico({ name: '', email: 'x@privaterelay.appleid.com' })).toBe(true);
  });
  it('respeta un nombre puesto por la persona', () => {
    expect(tieneNombreAutomatico({ name: 'Laura', email: 'fvgnyc5mzn@privaterelay.appleid.com' })).toBe(false);
  });
  it('sin correo no decide nada', () => {
    expect(tieneNombreAutomatico({ name: 'abc', email: null })).toBe(false);
  });
});
