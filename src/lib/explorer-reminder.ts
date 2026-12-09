/**
 * El recordatorio de crear cuenta a quien vuelve sin cuenta: a partir de la
 * segunda vez que abre la app, una tarjeta en inicio. Si la cierra, no vuelve
 * a salir en `DIAS_CERRADA` días (mientras tanto queda la franja discreta).
 */

const CLAVE = 'fiestea.explorer-reminder';
/** Desde qué apertura de la app sale la tarjeta. */
export const VISITA_MINIMA = 2;
export const DIAS_CERRADA = 5;

interface Estado {
  visitas: number;
  cerradaHasta: number | null;
}

const leer = (): Estado => {
  try {
    const crudo = localStorage.getItem(CLAVE);
    const valor = crudo ? (JSON.parse(crudo) as Partial<Estado>) : {};
    return {
      visitas: Number.isFinite(valor.visitas) ? Number(valor.visitas) : 0,
      cerradaHasta: Number.isFinite(valor.cerradaHasta) ? Number(valor.cerradaHasta) : null,
    };
  } catch {
    return { visitas: 0, cerradaHasta: null };
  }
};

const guardar = (estado: Estado): void => {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(estado));
  } catch {
    // Sin almacenamiento, la tarjeta no sale: mejor eso que salir siempre.
  }
};

// Una visita por apertura de la app, no por cada vez que se vuelve a inicio.
let contada = false;

/** Cuenta esta apertura (una vez) y dice si hay que enseñar la tarjeta. */
export const registrarVisita = (ahora = Date.now()): boolean => {
  const estado = leer();
  if (!contada) {
    contada = true;
    estado.visitas += 1;
    guardar(estado);
  }
  return debeMostrarse(estado, ahora);
};

export const debeMostrarse = (estado: Estado, ahora = Date.now()): boolean =>
  estado.visitas >= VISITA_MINIMA && (estado.cerradaHasta === null || ahora >= estado.cerradaHasta);

/** «×»: no vuelve a salir en `DIAS_CERRADA` días. */
export const cerrarRecordatorio = (ahora = Date.now()): void => {
  guardar({ ...leer(), cerradaHasta: ahora + DIAS_CERRADA * 86_400_000 });
};

/** Sólo para las pruebas. */
export const _reiniciarParaPruebas = (): void => {
  contada = false;
};
