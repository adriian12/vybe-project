/**
 * Enlaces a las fichas de las tiendas que pueden llegar en un aviso
 * (`notify-update`): «//play.google.com/…» (así también lo abren las
 * versiones viejas de Android, que sólo aceptan rutas que empiezan por «/»)
 * o «https://apps.apple.com/…». No son rutas de la app: se abren fuera.
 */
const TIENDA = /^(?:https:)?\/\/(?:play\.google\.com\/store\/apps\/details\?|apps\.apple\.com\/)/;

export const isStoreUrl = (url: string): boolean => TIENDA.test(url);

/** La misma dirección, siempre con «https:». */
export const storeHttpsUrl = (url: string): string => (url.startsWith('//') ? `https:${url}` : url);
