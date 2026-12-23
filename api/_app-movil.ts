import { posterVersion } from './_share.js';
import { APPLE, CIUDADES, MADRID, WEB, cabecerasHtml, escapar, euros, salaCorta } from './_pagina.js';
import type { FiestaBase } from './_pagina.js';

/**
 * fiestea.es/app-movil: adonde llega la gente desde Instagram (enlace de la bio
 * y anuncios) para bajarse la app. Va suelta, sin la SPA, para que abra al
 * momento en el navegador de Instagram: un botón grande a la tienda de su
 * móvil, los carteles de verdad de esta semana y poco más. Los textos van en
 * los cuatro idiomas y los elige el navegador (la página está en caché y es la
 * misma para todos). `?ciudad=madrid` abre esa ciudad; los `utm_*` pasan a
 * Google Play. Sin lenguaje de ligar: Meta revisa también la página del anuncio.
 */

const PLAY = 'https://play.google.com/store/apps/details?id=es.fiestea.app';
const POR_CIUDAD = 8;

const TEXTOS = {
  es: {
    titulo: 'Descarga Fiestea: todas las fiestas en tu móvil',
    h1: '¿Dónde <i>salimos?</i>',
    sub: '<b>{n} fiestas</b> esta semana, con su cartel, su hora y su precio.',
    subVacio: 'Las fiestas de tu ciudad, con su cartel, su hora y su precio.',
    bajar: 'Descargar gratis',
    otraAndroid: '¿Tienes Android? Google Play',
    otraIphone: '¿Tienes iPhone? App Store',
    semana: 'Lo que hay <i>esta semana</i>',
    verTodas: 'Y {n} más en la app',
    gratis: 'Gratis',
    desde: 'Desde {p}',
    mapaT: 'Las que tienes <i>cerca</i>',
    mapaP: 'Abre el mapa y mira qué hay alrededor, hoy o el día que quieras.',
    entradaT: 'La entrada, <i>desde la ficha</i>',
    entradaP: 'Horario, precio, música y cómo llegar. Y el botón para comprarla.',
    entradaE: 'Tu entrada',
    irT: 'Marca <i>«Voy a ir»</i>',
    irP: 'Te avisamos antes de que abra para que no se te pase.',
    irB: 'Voy a ir',
    irOk: 'Vas a ir',
    finT: 'Nos vemos <i>dentro</i>',
    finP: 'Gratis en iPhone y Android.',
    privacidad: 'Privacidad',
    aviso: 'Aviso legal',
  },
  en: {
    titulo: 'Get Fiestea: every party on your phone',
    h1: 'Where are we <i>going out?</i>',
    sub: '<b>{n} parties</b> this week, with their poster, time and price.',
    subVacio: 'The parties in your city, with their poster, time and price.',
    bajar: 'Download free',
    otraAndroid: 'On Android? Google Play',
    otraIphone: 'On iPhone? App Store',
    semana: 'What’s on <i>this week</i>',
    verTodas: 'And {n} more in the app',
    gratis: 'Free',
    desde: 'From {p}',
    mapaT: 'The ones <i>near you</i>',
    mapaP: 'Open the map and see what’s around, today or any day you like.',
    entradaT: 'Tickets, <i>right there</i>',
    entradaP: 'Times, price, music and how to get there. And the button to buy.',
    entradaE: 'Your ticket',
    irT: 'Tap <i>“I’m going”</i>',
    irP: 'We’ll remind you before doors open so you don’t miss it.',
    irB: 'I’m going',
    irOk: 'You’re going',
    finT: 'See you <i>inside</i>',
    finP: 'Free on iPhone and Android.',
    privacidad: 'Privacy',
    aviso: 'Legal notice',
  },
  de: {
    titulo: 'Hol dir Fiestea: alle Partys auf deinem Handy',
    h1: 'Wo gehen wir <i>feiern?</i>',
    sub: '<b>{n} Partys</b> diese Woche, mit Plakat, Uhrzeit und Preis.',
    subVacio: 'Die Partys in deiner Stadt, mit Plakat, Uhrzeit und Preis.',
    bajar: 'Gratis laden',
    otraAndroid: 'Du hast Android? Google Play',
    otraIphone: 'Du hast ein iPhone? App Store',
    semana: 'Was <i>diese Woche</i> läuft',
    verTodas: 'Und {n} weitere in der App',
    gratis: 'Gratis',
    desde: 'Ab {p}',
    mapaT: 'Partys <i>in deiner Nähe</i>',
    mapaP: 'Öffne die Karte und sieh, was in der Nähe läuft, heute oder an jedem anderen Tag.',
    entradaT: 'Tickets <i>direkt dort</i>',
    entradaP: 'Uhrzeit, Preis, Musik und Anfahrt. Und der Button zum Kaufen.',
    entradaE: 'Dein Ticket',
    irT: 'Tippe auf <i>„Ich gehe hin“</i>',
    irP: 'Wir erinnern dich vor dem Einlass, damit du nichts verpasst.',
    irB: 'Ich gehe hin',
    irOk: 'Du gehst hin',
    finT: 'Wir sehen uns <i>drinnen</i>',
    finP: 'Gratis für iPhone und Android.',
    privacidad: 'Datenschutz',
    aviso: 'Impressum',
  },
  ca: {
    titulo: 'Descarrega Fiestea: totes les festes al mòbil',
    h1: 'On <i>sortim?</i>',
    sub: '<b>{n} festes</b> aquesta setmana, amb el cartell, l’hora i el preu.',
    subVacio: 'Les festes de la teva ciutat, amb el cartell, l’hora i el preu.',
    bajar: 'Descarregar gratis',
    otraAndroid: 'Tens Android? Google Play',
    otraIphone: 'Tens iPhone? App Store',
    semana: 'El que hi ha <i>aquesta setmana</i>',
    verTodas: 'I {n} més a l’app',
    gratis: 'Gratis',
    desde: 'Des de {p}',
    mapaT: 'Les que tens <i>a prop</i>',
    mapaP: 'Obre el mapa i mira què hi ha al voltant, avui o el dia que vulguis.',
    entradaT: 'L’entrada, <i>des de la fitxa</i>',
    entradaP: 'Horari, preu, música i com arribar-hi. I el botó per comprar-la.',
    entradaE: 'La teva entrada',
    irT: 'Marca <i>«Hi aniré»</i>',
    irP: 'T’avisem abans que obri perquè no se’t passi.',
    irB: 'Hi aniré',
    irOk: 'Hi vas',
    finT: 'Ens veiem <i>dins</i>',
    finP: 'Gratis a iPhone i Android.',
    privacidad: 'Privacitat',
    aviso: 'Avís legal',
  },
} as const;

const ES = TEXTOS.es;
type Clave = keyof typeof ES;

/** Un texto en español que el navegador puede cambiar de idioma. */
const t = (etiqueta: string, clave: Clave, vars: Record<string, string> = {}, extra = '') => {
  const html = Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, escapar(v)), ES[clave] as string);
  const datos = Object.keys(vars).length ? ` data-v="${escapar(JSON.stringify(vars))}"` : '';
  return `<${etiqueta} data-t="${clave}"${datos}${extra}>${html}</${etiqueta}>`;
};

const cartel = (f: FiestaBase) => `${WEB}/api/share-image?id=${f.id}&v=${posterVersion(f.poster_url ?? '')}&formato=cartel`;

/** Las primeras de cada sala, para que no salga ocho veces la misma. */
const variadas = (fiestas: FiestaBase[], cuantas: number) => {
  const salas = new Set<string>();
  const carteles = new Set<string>();
  return fiestas
    .filter((f) => {
      const sala = (f.place_name ?? f.id).toLowerCase();
      if (!f.poster_url?.startsWith('https://') || salas.has(sala) || carteles.has(f.poster_url)) return false;
      salas.add(sala);
      carteles.add(f.poster_url);
      return true;
    })
    .slice(0, cuantas);
};

const MANZANA =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.37 12.62c-.03-2.7 2.2-4 2.3-4.07-1.26-1.84-3.21-2.09-3.9-2.12-1.66-.17-3.24.98-4.08.98-.85 0-2.14-.96-3.52-.93-1.81.03-3.48 1.05-4.41 2.67-1.88 3.26-.48 8.08 1.35 10.73.9 1.29 1.96 2.74 3.35 2.69 1.35-.05 1.86-.87 3.49-.87 1.62 0 2.08.87 3.5.84 1.45-.03 2.37-1.31 3.25-2.61 1.03-1.5 1.45-2.95 1.47-3.03-.03-.01-2.82-1.08-2.85-4.28zM13.7 4.7c.74-.9 1.24-2.14 1.1-3.38-1.07.04-2.36.71-3.13 1.61-.68.79-1.28 2.06-1.12 3.27 1.19.09 2.41-.61 3.15-1.5z"/></svg>';
const TRIANGULO =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4.6 2.3c-.4.3-.6.7-.6 1.300v16.800c0 .600.200 1 .600 1.300L14.100 12 4.600 2.300zM15.300 13.200l2.700 2.700-10.900 6.200 8.200-8.900zM15.300 10.800 7.100 1.900 18 8.100l-2.700 2.700zM16.500 12l2.900-3 2.600 1.500c1.100.700 1.100 2.300 0 3L19.400 15l-2.900-3z"/></svg>';

const CSS = `
@font-face{font-family:Outfit;src:url(/fonts/outfit.woff2) format('woff2');font-weight:100 900;font-display:swap}
@font-face{font-family:Instrument;src:url(/fonts/instrument-serif-italic.woff2) format('woff2');font-style:italic;font-display:swap}
:root{color-scheme:dark;--n:#0b0a0d;--y:#f8d21c;--g:#b4b0bc;--m:max(20px,env(safe-area-inset-left))}
*{box-sizing:border-box;margin:0;min-width:0}
html{-webkit-text-size-adjust:100%;background:var(--n)}
body{background:var(--n);color:#fff;font:400 17px/1.45 Outfit,system-ui,sans-serif;overflow-x:clip;padding-bottom:calc(108px + env(safe-area-inset-bottom))}
a{color:inherit;text-decoration:none}img{display:block;max-width:100%;height:auto}
h1,h2{font-weight:800;letter-spacing:-.04em;line-height:.98;text-wrap:balance}
i{font-family:Instrument,Georgia,serif;font-weight:400;font-style:italic;letter-spacing:-.03em;font-size:1.16em;line-height:.9}
h1 i,.oscuro h2 i{color:var(--y)}
:focus-visible{outline:3px solid #fff;outline-offset:3px;border-radius:14px}
.hero{position:relative;height:min(100svh,900px);min-height:560px;overflow:hidden;display:flex;flex-direction:column;justify-content:flex-end;padding:0 var(--m) 118px}
.muro{position:absolute;left:50%;top:-14%;width:max(125vw,560px);height:100%;margin-left:calc(max(125vw,560px)/-2);display:grid;grid-template-columns:repeat(3,1fr);gap:12px;transform:rotate(-9deg)}
.muro div{display:grid;gap:12px;align-content:start;animation:sube 46s linear infinite;will-change:transform}
.muro div:nth-child(2){animation-direction:reverse;animation-duration:58s}
.muro div:nth-child(3){animation-duration:52s}
.muro img,.muro span{width:100%;aspect-ratio:4/5;object-fit:cover;border-radius:16px;background:#1c1a21}
@keyframes sube{to{transform:translateY(calc(-50% - 6px))}}
.hero:before{content:"";position:absolute;inset:0;z-index:1;background:linear-gradient(180deg,rgba(11,10,13,.66) 0,rgba(11,10,13,.05) 20%,rgba(11,10,13,0) 42%,rgba(11,10,13,.86) 70%,var(--n) 82%)}
.logo{position:absolute;z-index:2;left:var(--m);top:max(18px,env(safe-area-inset-top));display:flex;align-items:center;gap:10px;font-weight:800;font-size:22px;letter-spacing:-.03em}
.logo img{width:38px;height:38px;border-radius:11px}
.hero h1{position:relative;z-index:2;font-size:clamp(52px,16.5vw,92px)}
.hero p{position:relative;z-index:2;margin-top:14px;font-size:18px;line-height:1.35;color:#dcd9e2;max-width:30ch}
.hero p b{color:#fff;font-weight:700}
.barra{position:fixed;z-index:20;left:0;right:0;bottom:0;padding:26px var(--m) calc(12px + env(safe-area-inset-bottom));background:linear-gradient(180deg,transparent,rgba(11,10,13,.94) 34%);display:grid;justify-items:center;gap:8px}
.bajar{display:flex;align-items:center;justify-content:center;gap:12px;width:100%;max-width:440px;height:62px;border-radius:20px;background:var(--y);color:#131108;font-weight:800;font-size:21px;letter-spacing:-.02em;box-shadow:0 10px 40px rgba(248,210,28,.28);position:relative;overflow:hidden;transition:transform .12s}
.bajar:active{transform:scale(.97)}
.bajar svg{width:27px;height:27px;flex:none}
.bajar:after{content:"";position:absolute;inset:0;background:linear-gradient(110deg,transparent 40%,rgba(255,255,255,.6) 50%,transparent 60%);transform:translateX(-100%);animation:luz 5s 1.2s infinite}
@keyframes luz{18%,to{transform:translateX(100%)}}
.otra{font-size:14px;color:var(--g);min-height:24px;padding:2px 12px}
section{padding:64px 0}
section>h2,section>p{padding:0 var(--m)}
h2{font-size:clamp(38px,11vw,64px)}
section>p{margin-top:12px;color:var(--g);max-width:34ch;box-sizing:content-box}
.tabs{display:flex;gap:8px;overflow-x:auto;padding:22px var(--m) 18px;scrollbar-width:none}
.tabs::-webkit-scrollbar,.fila::-webkit-scrollbar{display:none}
.tabs button{flex:none;height:44px;padding:0 18px;border-radius:22px;border:0;background:#1f1d25;color:#d5d2dc;font:600 16px Outfit,system-ui,sans-serif}
.tabs button[aria-pressed=true]{background:#fff;color:#111}
.fila{display:flex;gap:14px;overflow-x:auto;scroll-snap-type:x mandatory;scroll-padding-left:var(--m);padding:0 var(--m) 6px;scrollbar-width:none}
.fila[hidden]{display:none}
.fila>*{flex:none;width:min(64vw,250px);scroll-snap-align:start}
.fila img{width:100%;aspect-ratio:4/5;object-fit:cover;border-radius:22px;background:#1c1a21}
.fila b{display:block;margin-top:12px;font-weight:700;font-size:18px;line-height:1.2;letter-spacing:-.02em;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.fila small{display:block;margin-top:4px;font-size:15px;color:var(--g)}
.fila small em{font-style:normal;color:var(--y);font-weight:600}
.mas{aspect-ratio:4/5;align-self:flex-start;border-radius:22px;background:var(--y);color:#131108;display:flex;align-items:flex-end;padding:22px;font-weight:800;font-size:32px;line-height:1.02;letter-spacing:-.035em}
.mapa{padding-bottom:0;overflow:hidden}
.movil{margin:34px auto 0;width:min(74vw,320px);height:min(104vw,450px);border-radius:46px 46px 0 0;border:9px solid #26232d;border-bottom:0;overflow:hidden;background:#111}
.movil img{width:100%}
.entradas{background:var(--y);color:#131108}
.entradas>p{color:#4a3f06}
.boleto{margin:38px auto 4px;width:min(86vw,380px);rotate:-5deg;background:#131108;color:#fff;border-radius:26px;padding:24px 24px 22px;display:grid;grid-template-columns:1fr 92px;gap:20px;align-items:center;-webkit-mask:radial-gradient(circle 13px at calc(100% - 126px) 0,#0000 97%,#000) top/100% 51% no-repeat,radial-gradient(circle 13px at calc(100% - 126px) 100%,#0000 97%,#000) bottom/100% 51% no-repeat;mask:radial-gradient(circle 13px at calc(100% - 126px) 0,#0000 97%,#000) top/100% 51% no-repeat,radial-gradient(circle 13px at calc(100% - 126px) 100%,#0000 97%,#000) bottom/100% 51% no-repeat}
.boleto span{font-size:14px;color:var(--y);font-weight:600}
.boleto b{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;font-size:25px;line-height:1.04;letter-spacing:-.03em;margin:6px 0 10px}
.boleto small{font-size:14px;color:#cfcbd6;display:block}
.boleto svg{width:92px;height:92px;color:var(--y)}
.ir button{display:flex;align-items:center;justify-content:center;gap:10px;margin:30px var(--m) 0;width:calc(100% - 2*var(--m));max-width:400px;height:76px;border-radius:24px;border:2px solid #45404f;background:transparent;color:#fff;font:700 24px Outfit,system-ui,sans-serif;letter-spacing:-.02em;transition:background .2s,color .2s,border-color .2s}
.ir button[aria-pressed=true]{background:var(--y);border-color:var(--y);color:#131108;animation:pop .35s}
@keyframes pop{40%{transform:scale(1.05)}}
.fin{padding:30px var(--m) 40px;text-align:center}
.fin h2{font-size:clamp(56px,17vw,110px);padding:0}
.fin p{padding:0;margin:16px auto 0}
.tiendas{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:26px}
.tiendas a{display:flex;align-items:center;gap:10px;height:54px;padding:0 20px;border-radius:17px;background:#fff;color:#111;font-weight:700}
.tiendas svg{width:23px;height:23px}
footer{display:flex;justify-content:center;gap:22px;padding:8px var(--m) 26px;color:#8e8998;font-size:14px}
footer a{padding:10px 0}
@media(min-width:860px){
 :root{--m:max(40px,calc(50vw - 560px))}
 .hero{padding-bottom:150px}.muro{width:112vw;margin-left:-56vw;top:-30%;grid-template-columns:repeat(6,1fr)}.muro div:nth-child(n+4){animation-duration:60s}
 .hero:before{background:linear-gradient(90deg,rgba(11,10,13,.93) 10%,rgba(11,10,13,.35) 70%),linear-gradient(180deg,transparent 60%,var(--n))}
 .hero p{font-size:21px}
}
@media(max-width:859px){.muro div:nth-child(n+4){display:none}}
@media(max-height:640px){.hero h1{font-size:46px}.hero p{font-size:16px}}
@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition:none!important}}
`;

const QR =
  '<svg viewBox="0 0 9 9" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M0 0h3v1H0zM0 1h1v1H0zM2 1h1v1H2zM0 2h3v1H0zM6 0h3v1H6zM6 1h1v1H6zM8 1h1v1H8zM6 2h3v1H6zM0 6h3v1H0zM0 7h1v1H0zM2 7h1v1H2zM0 8h3v1H0zM4 0h1v2H4zM4 3h2v1H4zM0 4h2v1H0zM3 4h1v2H3zM5 5h2v1H5zM7 4h2v1H7zM4 7h1v2H4zM6 7h1v1H6zM8 6h1v2H8zM6 8h2v1H6z"/></svg>';

// Se ejecuta en el móvil de quien entra: idioma, tienda, ciudad y campaña.
const GUION = `{
const T=__TEXTOS__,q=new URLSearchParams(location.search),d=document,$$=s=>[...d.querySelectorAll(s)];
const l=(q.get('lang')||navigator.language||'es').slice(0,2).toLowerCase(),L=T[l]?l:/^(eu|gl)$/.test(l)?'es':'en',X=T[L];
const esc=s=>String(s).replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const pon=e=>{let h=X[e.dataset.t];for(const[k,v]of Object.entries(JSON.parse(e.dataset.v||'{}')))h=h.replace('{'+k+'}',()=>esc(v));e.innerHTML=h};
if(L!=='es'){d.documentElement.lang=L;d.title=X.titulo;$$('[data-t]').forEach(pon);
 $$('time').forEach(e=>{e.textContent=new Date(e.dateTime).toLocaleString(L==='en'?'en-GB':L,{weekday:'short',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Madrid'})})}
const c=k=>(q.get(k)||'').replace(/[^\\w.-]/g,'').slice(0,60);
const ref='utm_source='+(c('utm_source')||'instagram')+'&utm_medium='+(c('utm_medium')||'social')+'&utm_campaign='+(c('utm_campaign')||'app-movil');
$$('a[data-play]').forEach(a=>a.href='${PLAY}&referrer='+encodeURIComponent(ref));
const ua=navigator.userAgent,android=/Android/i.test(ua),b=d.getElementById('bajar'),o=d.getElementById('otra');
if(android){const p=d.querySelector('a[data-play]').href,i=b.href;b.href=p;b.querySelector('svg').outerHTML=d.querySelector('a[data-play] svg').outerHTML;o.href=i;o.dataset.t='otraIphone';pon(o)}else o.href=d.querySelector('a[data-play]').href;
const tabs=$$('.tabs button'),ver=k=>{tabs.forEach(x=>x.setAttribute('aria-pressed',x.dataset.c===k));$$('.fila').forEach(f=>{f.hidden=f.dataset.c!==k;f.scrollLeft=0})};
tabs.forEach(x=>x.onclick=()=>ver(x.dataset.c));const k=c('ciudad').toLowerCase();if(tabs.some(x=>x.dataset.c===k))ver(k);
const ir=d.getElementById('ir');ir.onclick=()=>{const s=ir.getAttribute('aria-pressed')!=='true';ir.setAttribute('aria-pressed',s);ir.firstElementChild.dataset.t=s?'irOk':'irB';pon(ir.firstElementChild)};
$$('img[data-p]').forEach(i=>{const f=()=>{i.remove()};i.onerror=f;if(i.complete&&!i.naturalWidth)f()});
}`;

export const paginaAppMovil = async (cargar: (region: string) => Promise<FiestaBase[]>): Promise<Response> => {
  const claves = ['mallorca', 'madrid', 'barcelona', 'alicante'];
  const ciudades = (
    await Promise.all(claves.map(async (clave) => ({ clave, c: CIUDADES[clave], todas: await cargar(CIUDADES[clave].region) })))
  )
    .map((x) => ({ ...x, lista: variadas(x.todas, POR_CIUDAD) }))
    .filter((x) => x.lista.length >= 3);
  const total = ciudades.reduce((n, x) => n + x.todas.length, 0);

  // El muro: carteles de todas las ciudades mezclados, cada columna repetida para que la vuelta no se note.
  const mezcla = Array.from({ length: POR_CIUDAD }, (_, i) => ciudades.map((x) => x.lista[i])).flat().filter(Boolean).slice(0, 24);
  const columnas = [0, 1, 2, 3, 4, 5].map((c) => mezcla.filter((_, i) => i % 6 === c));
  const muro = columnas
    .map((col) => {
      const imgs = col
        .map((f) => `<img data-p src="${escapar(cartel(f))}" alt="" width="240" height="300" decoding="async">`)
        .join('');
      return `<div>${imgs ? imgs + imgs : '<span></span>'.repeat(6)}</div>`;
    })
    .join('');

  const cuando = (iso: string) =>
    new Date(iso).toLocaleString('es-ES', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: MADRID });
  const precio = (f: FiestaBase) => {
    const p = euros(f.price);
    return p ? ` · ${p === 'Gratis' ? t('em', 'gratis') : t('em', 'desde', { p })}` : '';
  };
  const enlace = (f: FiestaBase) => (f.place_slug && f.slug ? `/fiesta/${f.place_slug}/${f.slug}` : null);
  const filas = ciudades
    .map(({ clave, todas, lista }, i) => {
      const cartas = lista
        .map((f) => {
          const dentro = `<img data-p src="${escapar(cartel(f))}" alt="" width="240" height="300" loading="lazy" decoding="async"><b>${escapar(f.name)}</b><small>${escapar(salaCorta(f.place_name ?? ''))}</small><small><time datetime="${escapar(f.start_date)}">${escapar(cuando(f.start_date))}</time>${precio(f)}</small>`;
          const url = enlace(f);
          return url ? `<a href="${escapar(url)}">${dentro}</a>` : `<div>${dentro}</div>`;
        })
        .join('');
      const resto = todas.length - lista.length;
      return `<div class="fila" data-c="${clave}"${i ? ' hidden' : ''}>${cartas}${resto > 0 ? t('div', 'verTodas', { n: String(resto) }, ' class="mas"') : ''}</div>`;
    })
    .join('');
  const ejemplo = ciudades[0]?.lista[1] ?? ciudades[0]?.lista[0];

  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${ES.titulo}</title>
<meta name="description" content="Las fiestas de tu ciudad, con su cartel, su hora y su precio. Gratis en iPhone y Android.">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#0b0a0d">
<link rel="icon" href="/icons/icon-96.png" type="image/png" sizes="96x96">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<link rel="preload" href="/fonts/outfit.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/instrument-serif-italic.woff2" as="font" type="font/woff2" crossorigin>
<meta property="og:type" content="website">
<meta property="og:site_name" content="Fiestea">
<meta property="og:title" content="${ES.titulo}">
<meta property="og:description" content="Las fiestas de tu ciudad, con su cartel, su hora y su precio.">
<meta property="og:url" content="${WEB}/app-movil">
<meta property="og:image" content="${WEB}/og-image.png">
<meta name="twitter:card" content="summary_large_image">
<style>${CSS}</style>
</head>
<body>
<main>
<div class="hero">
  <div class="muro" aria-hidden="true">${muro}</div>
  <a class="logo" href="/"><img src="/icons/icon-96.png" alt="" width="38" height="38">Fiestea</a>
  ${t('h1', 'h1')}
  ${total ? t('p', 'sub', { n: String(total) }) : t('p', 'subVacio')}
</div>
${
  ciudades.length
    ? `<section class="oscuro">
  ${t('h2', 'semana')}
  <div class="tabs">${ciudades.map((x, i) => `<button type="button" data-c="${x.clave}" aria-pressed="${i === 0}">${escapar(x.c.nombre)}</button>`).join('')}</div>
  ${filas}
</section>`
    : ''
}
<section class="oscuro mapa">
  ${t('h2', 'mapaT')}
  ${t('p', 'mapaP')}
  <div class="movil"><img src="/landing/app-mapa.webp" alt="" width="640" height="1184" loading="lazy" decoding="async"></div>
</section>
<section class="entradas">
  ${t('h2', 'entradaT')}
  ${t('p', 'entradaP')}
  <div class="boleto" aria-hidden="true"><div>${t('span', 'entradaE')}<b>${escapar(ejemplo?.name ?? 'Fiestea')}</b>${
    ejemplo ? `<small>${escapar(salaCorta(ejemplo.place_name ?? ''))}</small><small><time datetime="${escapar(ejemplo.start_date)}">${escapar(cuando(ejemplo.start_date))}</time></small>` : ''
  }</div>${QR}</div>
</section>
<section class="oscuro ir">
  ${t('h2', 'irT')}
  ${t('p', 'irP')}
  <button type="button" id="ir" aria-pressed="false">${t('span', 'irB')}</button>
</section>
<section class="oscuro fin">
  ${t('h2', 'finT')}
  ${t('p', 'finP')}
  <div class="tiendas"><a href="${APPLE}" rel="nofollow">${MANZANA}App Store</a><a data-play href="${PLAY}" rel="nofollow">${TRIANGULO}Google Play</a></div>
</section>
</main>
<footer><a href="/legal/privacidad" data-t="privacidad">${ES.privacidad}</a><a href="/legal/aviso-legal" data-t="aviso">${ES.aviso}</a></footer>
<div class="barra"><a class="bajar" id="bajar" href="${APPLE}" rel="nofollow">${MANZANA}${t('span', 'bajar')}</a><a class="otra" id="otra" href="${PLAY}" rel="nofollow" data-t="otraAndroid">${ES.otraAndroid}</a></div>
<script>${GUION.replace('__TEXTOS__', () => JSON.stringify(TEXTOS).replace(/</g, '\\u003c'))}</script>
</body>
</html>`;
  return new Response(html, { headers: cabecerasHtml });
};
