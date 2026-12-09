import { beforeEach, describe, expect, it } from 'vitest';
import { _reiniciarParaPruebas, cerrarRecordatorio, DIAS_CERRADA, registrarVisita } from '@/lib/explorer-reminder';

describe('recordatorio de crear cuenta', () => {
  beforeEach(() => {
    localStorage.clear();
    _reiniciarParaPruebas();
  });

  it('no sale la primera vez y sí desde la segunda apertura', () => {
    expect(registrarVisita()).toBe(false);
    // Volver a inicio en la misma apertura no cuenta.
    expect(registrarVisita()).toBe(false);
    _reiniciarParaPruebas();
    expect(registrarVisita()).toBe(true);
  });

  it('cerrada, no vuelve a salir hasta pasados los días', () => {
    registrarVisita();
    _reiniciarParaPruebas();
    const ahora = Date.now();
    expect(registrarVisita(ahora)).toBe(true);
    cerrarRecordatorio(ahora);
    _reiniciarParaPruebas();
    expect(registrarVisita(ahora + 86_400_000)).toBe(false);
    _reiniciarParaPruebas();
    expect(registrarVisita(ahora + (DIAS_CERRADA + 1) * 86_400_000)).toBe(true);
  });
});
