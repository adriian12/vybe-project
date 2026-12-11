/**
 * Nombre automático: el que pone la base de datos (`handle_new_user`) cuando la
 * cuenta llega sin nombre, que es el principio del correo. Con Apple y el
 * correo oculto sale algo como `fvgnyc5mzn` (de `fvgnyc5mzn@privaterelay.appleid.com`).
 */
export const tieneNombreAutomatico = (u: { name?: string | null; email?: string | null }): boolean => {
  const local = (u.email ?? '').split('@')[0]?.trim().toLowerCase();
  const nombre = (u.name ?? '').trim().toLowerCase();
  return Boolean(local) && (nombre === '' || nombre === local);
};
