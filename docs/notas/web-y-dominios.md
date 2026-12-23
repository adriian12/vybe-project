# Web, dominios, Vercel y SEO

Notas de trabajo de Fiestea (antes en `CLAUDE.md`). Se leen cuando la tarea toca este tema.

- **Vercel `fiestea`:** el «ignored build step» sólo deja compilar `main`. Antes
  esperaba la rama `fiestea` y cancelaba todos los despliegues.
- **Cada dominio sirve una parte** (`src/lib/hosts.ts`). `fiestea.es`: landing y
  legales; cualquier otra ruta se reenvía a `app.fiestea.es`. `app.fiestea.es`: sólo
  locales y administración; las pantallas de clubber muestran `MobileOnlyPage`,
  el registro es sólo de local y el acceso de admin es el formulario de usuario
  (`/auth?type=user`), sin registro. **Allí no existe interfaz de clubber**:
  `StaffOnlyWeb` cierra cualquier sesión de cuenta normal y la manda a
  `/descargar` con un motivo (`location.state.motivo`); el acceso de
  administración rechaza a quien no es admin, y confirmar el email o cambiar la
  contraseña termina también en `/descargar` («entra desde la app»). Esas dos
  rutas de los correos son las únicas que una cuenta normal puede usar en la
  web. El equipo de un local (`venue_members`) sí entra, a su panel.
  `localhost`, las previews de Vercel y la app nativa ven todo. Para probar los modos en local, crea un
  `.env.development.local` con `VITE_LANDING_URL=http://localhost:5173` y
  `VITE_APP_URL=http://127.0.0.1:5173`, y reinicia Vite.
- **Dominios en Vercel.** `www.fiestea.es` redirige a `fiestea.es` (Vercel →
  Domains), así que `vercel.json` no debe redirigir entre los dos: dos reglas
  opuestas dejan la landing en un bucle. En producción `hosts.ts` fija
  `fiestea.es` y `app.fiestea.es` sin mirar `VITE_LANDING_URL`/`VITE_APP_URL`.
  Si `VITE_CARTO_API_KEY` empieza por `eyJ`, la compilación se aborta a
  propósito: en septiembre eso tuvo parada la web días sin que se notara.
- **`/` no es lo mismo en todas partes.** En `fiestea.es` es la landing; en
  `app.fiestea.es`, el acceso de negocios; dentro de la app instalada (Capacitor o
  PWA standalone), la bienvenida (`Index`). Lo decide `RootPage` en `App.tsx`.
- **Mapas: OpenFreeMap** (estilo `dark`, desde el 04-11-2026). Gratis también
  para uso comercial, sin clave ni límite; sólo pide la atribución. Leaflet sigue
  llevando alfileres y gestos y el fondo es una capa de MapLibre
  (`lib/base-map.ts`, `@maplibre/maplibre-gl-leaflet`); la miniatura de las
  fichas es un MapLibre quieto que se carga aparte (`map-thumb.tsx`). Se dejó
  CARTO porque su plan gratuito es «Non-commercial» y el comercial cuesta
  500 $/mes. `VITE_CARTO_API_KEY` ya no se usa; la comprobación de
  `vite.config.ts` contra el token `eyJ…` del Workspace (privado) sigue ahí.
- **Publicar:** la lista completa (Vercel, DNS, Supabase, Resend, Stripe,
  tiendas, legal) está en `vybe-project/PUBLICAR.md`.
- **SEO de la web** (`fiestea.es`): `index.html` lleva título, descripción,
  Open Graph (`public/og-image.png`, 1200 × 630) y datos estructurados
  (Organization, WebSite, MobileApplication, sin valoraciones inventadas).
  Cada página pública cambia título, descripción y canonical con `setSeo()`
  (`src/lib/seo.ts`). `public/sitemap.xml` y `robots.txt` están en `public/`.
  Título: «Fiestea · Todas las fiestas en tu móvil» (`landing.meta.title`).
  Google sólo enseña el icono si hay uno de un tamaño múltiplo de 48 px: los
  PNG de 48, 96 y 144 (`public/icons/`) van antes que el SVG. Google tarda en
  volver a leerlos; en Search Console se puede pedir que indexe la portada.
  Las visitas se cuentan con la analítica propia (`page_view`,
  `page-view-tracker.tsx`), sin cookies. El botón de WhatsApp de la landing
  sólo sale con `VITE_WHATSAPP_NUMBER`.
- **La landing no inventa nada.** El diseño de Stitch traía cifras («+45.000
  clubbers»), testimonios y tecnología (balizas BLE, cifrado de extremo a
  extremo, biometría) que no existen. Se quitaron: en una web de captación eso
  es publicidad engañosa. Las cifras del panel de ejemplo van marcadas como
  «Vista de ejemplo».

## Versión nueva con la página abierta

Tras publicar, quien tenía la web abierta pide trozos (`lazy()`) que ya no existen y caía en «Algo ha ido mal». `src/lib/stale-build.ts` recarga la página sola (evento `vite:preloadError` y `ErrorBoundary`), como mucho una vez por minuto.

## Páginas de Nochevieja para Google (16-12-2026)

- `fiestea.es/nochevieja` (índice con el número de fiestas por ciudad) y
  `/nochevieja/{madrid,barcelona,mallorca,alicante}`: HTML pintado en una
  función de Vercel (`api/fiestas.ts`, reglas en `vercel.json` antes de la de
  `index.html`), porque Google apenas lee la SPA. Datos de
  `get_public_region_events` (migración 169, `anon`, por región y como mucho
  8 días de ventana, sin las de pruebas). Ventana: 31-12 15:00 → 1-1 10:00;
  el año cambia solo el 1 de enero a mediodía. Caché de una hora en la CDN.
- Cada fiesta lleva su `Event` en JSON-LD (lista `ItemList`) y enlaza a su
  ficha pública de `app.fiestea.es`. Los botones de Google Play llevan
  `referrer=utm_source=fiestea_web&utm_campaign=nochevieja` (se ve en Play
  Console → Adquisición). Están en `public/sitemap.xml` y en el pie de la
  landing («Fiestas de Nochevieja»).
- Para otra ciudad: añadirla a `CIUDADES` de `api/fiestas.ts` (con su región
  tal como la guarda `events.region`) y al sitemap. Para otras fechas (fin de
  semana, San Juan…), la misma función con otra ventana.
- Tras publicar: en Search Console, pedir que indexe `/nochevieja` y las
  cuatro ciudades.

## Fiestas, discotecas y ciudades para Google (16-12-2026)

- `app.fiestea.es` va con `noindex` (es la app), así que ninguna fiesta suelta
  podía salir en Google. Ahora `api/seo.ts` pinta en el servidor, en
  `fiestea.es`:
  - `/fiesta/<place_slug>/<slug>`: la fiesta, con su `Event` en JSON-LD
    (lugar con dirección y coordenadas, precio, line-up, cartel), botón de
    entradas (`booking_url`) y «Ver en la app». Si ya pasó, lo dice; a los dos
    días lleva `noindex`. Si no existe, 404.
  - `/discoteca/<sala>`: sus fiestas de los próximos 120 días (`NightClub` en
    JSON-LD). `<sala>` es `fiestea_slug(place_name)`, **no** `place_slug`
    (que no cambia nunca y una sala renombrada tiene los dos). Sin fiestas, 404.
  - `/fiestas` y `/fiestas/<ciudad>`: las de los próximos 7 días, por día.
  - `/sitemap-fiestas.xml`: todo lo anterior de ayer a 120 días (~1.200 URLs),
    declarado en `robots.txt` y enviado a Search Console.
- Datos: migración 171 (`get_public_event_page`, `get_public_place_page`,
  `get_public_sitemap_events`), con la misma clave `x-fiestea-seo` que las de
  Nochevieja (`fiestea_seo_ok()`). Plantilla y estilos comunes en
  `api/_pagina.ts`; las de Nochevieja ahora enlazan a `/fiesta/…`.
- Search Console: propiedad de dominio `sc-domain:fiestea.es` (TXT en el DNS
  de Vercel). La cuenta de servicio `fiestea@fiestea-509713` (la de
  `firma-google\`) es usuario completo; el MCP `google-search-console` de
  `D:\Webs\Fiestea\.mcp.json` la usa. Nunca la de Deep Rock.

## Repaso SEO (22-12-2026)

- **Estado en Search Console** (propiedad `sc-domain:fiestea.es`, conectada por MCP): a 22-12 sólo
  la portada estaba indexada; de las 938 URLs de `sitemap-fiestas.xml`, Google «no reconoce» casi
  todas. Las páginas están bien (938 con 200, sin `noindex`, canónicas correctas, títulos únicos):
  el problema era el descubrimiento.
- **Enlaces en `index.html`**: la portada es la SPA y su HTML llega vacío. Dentro de `#root` hay un
  `<nav class="boot-links">` con los enlaces a `/fiestas`, `/tardeo` y `/nochevieja` por ciudad (los
  mismos del pie de la landing) para que Google los siga sin ejecutar JS; React lo sustituye al
  arrancar. Un script lo oculta fuera de `fiestea.es` (app nativa, `app.fiestea.es`).
- **Vistas por ciudad** (`api/seo.ts`, lo más buscado según las sugerencias de Google):
  `/fiestas/<ciudad>/hoy`, `/fiestas/<ciudad>/fin-de-semana` (viernes a domingo), `/tardeo` y
  `/tardeo/<ciudad>`. Tardeo = empieza entre las 14:00 y las 22:59 (hora de Madrid) o se llama
  tardeo/afterwork/vermut/brunch. Todas en el sitemap.
- **Títulos ≤ 70 caracteres y descripciones ≤ 158** (`recortar`, `salaCorta`, `conCiudad`,
  `frases` en `api/_pagina.ts`): había 475 títulos largos (nombres de fiesta enormes y salas con la
  dirección pegada). Mallorca tiene `alias: 'Palma de Mallorca'`, porque se busca «tardeo palma».
- **Nochevieja** menciona «cotillón» y «fin de año», que es como también se busca.
- **Velocidad**: el lector de QR (`html5-qrcode`, ~110 KB) iba en la carga de la portada porque
  `LocationPage` lo importaba directamente; ahora es `lazy()`.
- **Medir**: la cuota gratis de PageSpeed sin clave se agota; el firewall de Vercel da 429 a curl y a
  Lighthouse desde el PC (los bots verificados de Google sí pasan). Mide desde el navegador.
- **No hay API para pedir indexación** de páginas normales: se hace a mano en Search Console
  (Inspección de URLs → Solicitar indexación), unas 10 al día.

## Página de descarga para Instagram (23-12-2026)

`fiestea.es/app-movil` (`api/_app-movil.ts`, la sirve `api/seo.ts?tipo=app-movil`) es adonde van el enlace de la bio y los
anuncios; `#descargar` sigue en la landing. No usa la SPA. Botón fijo a la tienda del móvil que entra, carteles reales de la
semana (sin repetir sala) y los cuatro idiomas dentro del propio fichero: los cambia el navegador, porque la página está en
caché y es la misma para todos. Parámetros: `?ciudad=madrid` abre esa ciudad, `?lang=en` fuerza el idioma y los `utm_*` pasan
a Google Play (sin ellos, `instagram/social/app-movil`). Los carteles salen de `share-image?formato=cartel` (480 × 600 JPG).
Va con `noindex`. **Sin lenguaje de ligar ni Flechazo:** Meta revisa también la página a la que lleva el anuncio.

## Firewall de Vercel contra robots (16-12-2026)

- Proyecto `fiestea` (plan Hobby). Activados por la API (`vercel api
  /v1/security/firewall/config --method PATCH`; el MCP de Vercel no tiene
  permiso de firewall): **Bot Protection = challenge** (los navegadores pasan
  sin notarlo; `curl`, Python, Scrapy o un navegador sin JavaScript reciben
  429) y **AI Bots = deny** (GPTBot y compañía, 403). Los robots verificados
  (Googlebot, Bingbot) no se frenan. **Las vistas previas de WhatsApp sí**: las
  pide el móvil de quien comparte, no un servidor de Meta, así que Vercel no
  puede verificarlo y le da 429 (visto el 23-12-2026). Lo arregla la
  regla «Vistas previas de enlaces» (bypass): sólo en `/event/`, `/fiesta/`,
  `/fiestas`, `/discoteca/`, `/tardeo`, `/nochevieja`, `/app-movil`, `/api/share-*` y
  `/og-image.png`, y sólo para agentes de vista previa. Si se añade una ruta
  pública que se comparta o un robot nuevo, hay que ponerlo también ahí. Estado: `vercel firewall status --project fiestea`.
- Si un servicio legítimo deja de funcionar (un robot de vistas previas, una
  integración), mirar `vercel firewall traffic` y añadir una regla de bypass.
- Esto protege fiestea.es y app.fiestea.es (Vercel), **no** la API de
  Supabase. `get_public_region_events` exige la cabecera `x-fiestea-seo` con
  la clave `seo_pages_key` del Vault (migración 170), que en Vercel es
  `SEO_PAGES_KEY` (sensible, sólo producción; para cambiarla, las dos a la
  vez). Pero la tabla
  `events` la sigue pudiendo leer cualquier sesión, también la anónima del modo
  explorador.
