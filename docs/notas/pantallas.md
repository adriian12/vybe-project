# Pantallas de la app, compartir y textos legales

Notas de trabajo de Fiestea (antes en `CLAUDE.md`). Se leen cuando la tarea toca este tema.

- **Textos legales** en `src/lib/legal-docs.ts` (la página es `LegalPage.tsx`),
  pendientes de revisión por un abogado. Hay un índice en `/legal` y ocho
  documentos: privacidad, términos, cookies, aviso legal, condiciones de compra,
  condiciones para locales, eliminar la cuenta y soporte. Cada uno tiene un
  nombre en inglés (`privacy`, `terms`…, los que usan los enlaces antiguos y el
  consentimiento) y alias en español (`privacidad`, `terminos`,
  `aviso-legal`…). Las URL públicas son `https://fiestea.es/legal/<alias>`.
  **Si cambia lo que hace la app con los datos, cambia el texto.**
- **Compartir** (`src/components/share-sheet.tsx`, `src/lib/share.ts`):
  WhatsApp, Instagram (copia el enlace y abre los mensajes de Instagram),
  copiar y la hoja del sistema (`@capacitor/share` en la app). El enlace
  sale siempre de `app.fiestea.es` (`APP_URL`); `VITE_SITE_URL` ya no existe
  (en el APK seguía apuntando al dominio antiguo).
- **URL legible de una fiesta** (migración 133): `/event/<sala>/<fiesta>`
  («/event/amok-mallorca/el-tardeo-reggaeton-viejo»). `events.place_slug` sale de
  `place_name` o del local; `events.slug`, del nombre, y si la sala ya tiene uno
  igual (las que se repiten cada semana) se le añade el día («-9-noviembre»).
  Se fijan al crear la fiesta y **no cambian** al renombrarla, para no romper
  enlaces compartidos. Lo hace el disparador `events_set_slug`, que también
  impide cambiarlos desde la app. La ruta `/event/:placeSlug/:eventSlug`
  resuelve el id con `get_event_id_by_slug` (`useEventIdParam`); `/event/:id`
  sigue funcionando. `eventPath()` (`src/lib/share.ts`) da la ruta para
  compartir y vuelve al id si aún no hay slug. «access» y «live» nunca son slug.
  Hay una segunda regla de `vercel.json` para la vista previa de estas URL
  (`?place=…&slug=…`).
- **«Al calendario»** sólo está en el aviso de «Voy a ir», no en la ficha. En
  Android abre la pantalla «Nuevo evento» del calendario ya rellena
  (`FiesteaCalendarPlugin.java`, un intent sin permisos); en iOS, en la web o si
  falta el plugin (una APK vieja), el `.ics` de `event-calendar`. Para que llegue
  a los móviles hace falta una APK nueva.
- **Vista previa del enlace de una fiesta** (migración 108, `api/`).
  - **Para quién:** los robots de WhatsApp, Telegram, iMessage, X, Slack,
    Discord… no ejecutan JavaScript. Una regla de `vercel.json` (cabecera
    `user-agent`) les manda `/event/:id` a `api/share-event.ts`. Las
    personas siguen yendo a la app.
  - **Qué devuelve:** una página con las etiquetas Open Graph: nombre,
    «jue, 15 oct · 23:59 · Fitz, Palma» y la imagen.
  - **La imagen:** `api/share-image.ts` da un JPG de 1200 × 630 con el cartel
    entero sobre su versión desenfocada.
    - Los AVIF de Funout (AV1 de perfil 1 a 10 bits) no los abre el libaom de
      `sharp`: van por dav1d (`@jsquash/avif`, WebAssembly). El `.wasm` se
      incluye a mano (`functions.includeFiles`).
    - Sólo se descargan carteles de los sitios de `HOSTS` (nuestro Storage,
      Funout y las webs de los escáneres). Si no hay cartel, el sitio no está
      o falla, sale `og-image.png`. **Escáner nuevo → añade el dominio de sus
      carteles**; los que faltan salen en los logs («sitio no permitido»).
  - **Los datos:** salen de `get_event_share`, que puede llamar `anon`, con
    la clave anónima (`VITE_SUPABASE_*` del proyecto de Vercel).
  - **Robot nuevo:** si un robot no sale en la lista de `vercel.json`, se
    añade allí.
- **Enlaces que abren la app:** `public/.well-known/assetlinks.json` (huella
  SHA-256 del certificado del APK actual; al publicar en Play hay que añadir
  la de *Play App Signing*) y `apple-app-site-association` (equipo
  `XQ5WB5Y646`).
- **Mapa:** al abrirlo sólo se ve el mapa. Tocar un alfiler enseña su tarjeta
  y tocar la tarjeta abre el evento; la lista sale con «Ver lista». Los
  destacados llevan una llama sobre el alfiler (`.vybe-pin-fire`).
  - **Encuadre:** con ubicación, tu localidad (`ZOOM_LOCALIDAD = 12`); sin ella,
    todas las fiestas. Sólo una vez: si ya has arrastrado el mapa no se mueve.
    La posición se pide primero rápida (`FAST_POSITION`, vale la de la red) y,
    si falla, con GPS: con GPS fino solo, dentro de casa se quedaba sin ella.
  - **Botón de ubicación** siempre a la vista (`relocate()` de
    `useEventsFeed` si aún no hay posición); vuelve a tu zona y quita la ciudad.
  - **Ciudades en el buscador** (`lib/places.ts`, `city-search-results.tsx`):
    Photon (komoot) con `bbox` de España y Canarias, capas city/locality/
    district, desde 3 letras. Al elegir una, el mapa va a su término
    (`extent`) y sólo salen las fiestas dentro (`enZona`, con 0,04° de margen;
    sin término, 15 km). El chip de la ciudad la quita. Photon se nombra en los
    textos legales.
  - **Las fiestas se leen por páginas** (`getEvents`, 1.000 por petición, hasta
    10): con toda España se cortaba sin avisar en la primera página.
  - Una ciudad sin fiestas es una ciudad sin fiestas en Fiestea: las de Madrid y
    Barcelona del Escáner no salen hasta que se añaden desde administración.
  - **La ciudad se recuerda** (`fiestea_map_zona` en `localStorage`): al volver,
    el mapa se abre en ella y no en tu ubicación. El calendario del filtro de
    fecha sólo enseña las noches con fiesta en esa ciudad (`deLaZona`).
  - Photon corrige de más («amok» → «A Moa»): sólo se sugieren las ciudades
    cuyo nombre contiene lo escrito.
  - **Sólo sitios con fiesta** (19-11-2026, `zonaConFiestas`): con «bio» salían
    Biota y Biosca. Se sugiere una ciudad si alguna fiesta por venir cae en su
    término; un sitio sin término (urbanización, barrio), si hay una a menos de
    2,5 km. `sinContenidas` quita lo que cae dentro de otra sugerencia más
    grande (Alicante sí, Bahía Alicante no). Las islas (`ISLAS`: Mallorca,
    Ibiza, Menorca, Tenerife, Gran Canaria) van a mano: Photon no las da.
  - **Fiestas por nombre también en el servidor** (`searchEventsByName`): la
    lista se carga al abrir la app y una fiesta creada después no salía.
  - La tarjeta de la lista del mapa enseña la sala (`placeName`) y no el
    organizador («Fiestea»), como la de inicio.
  - Mientras se escribe, los resultados van en `z-[650]`, por encima de la
    hoja de abajo (`z-[600]`), con scroll propio.
- **Música en cinco categorías** (`lib/music.ts`, con tests): Comercial,
  Reggaeton, Electrónica, Techno y Otras (lo demás y sin género). `musicaDe()`
  reparte el género que trae la fiesta por expresiones en orden (Techno antes
  que Electrónica, Electrónica antes que Reggaeton: «Latin House» es
  Electrónica; Hip-Hop, Rap y R&B, Comercial). El filtro de inicio y el del mapa guardan la categoría, no el
  género. Antes salían más de sesenta etiquetas.
- **Hoja de filtros del mapa** en columna: la lista se desplaza y el pie
  («Quitar filtros», «Ver N fiestas») queda abajo; con el pie `sticky` y la
  atribución detrás, el pie se quedaba a media hoja.
- **Última ubicación** (`fiestea_last_position`, 30 días): inicio y mapa la
  usan al abrir mientras llega la de ahora; antes, hasta tenerla, se veían
  fiestas de toda España.
- **«Próxima semana»** (antes «Esta semana»): de lunes a domingo de la semana
  que viene (`nightsOf`, con test).
- **Inicio, sólo tu zona**: con ubicación, las fiestas a menos de 80 km
  (`RADIO_ZONA_M`): Mallorca entera desde Palma, sin Ibiza ni la península;
  Madrid con sus alrededores. Destacadas y calendario, igual. Sin ubicación o
  sin nada tan cerca, todas.
- **Tipo de sitio** (migración 123): `events.place_type` (discoteca, terraza o
  al aire libre), deducido por `guess_place_type` del nombre de la sala (y de
  la fiesta, sólo «festival» u «open air») al crearla. Es lo que filtra el mapa;
  antes filtraba por el tipo del negocio y casi todas son de Fiestea («local»).
- **Mapa**: la hoja de abajo se abre deslizando hacia arriba y, con la lista
  al principio, se cierra deslizando hacia abajo. Los filtros, a pantalla
  completa; En directo, Gratis y Flechazo en una fila sin título.
- **Fechas**: sin «Mañana» (está en el calendario) y «Próximos 7 días» se llama
  «Esta semana».
- **Entradas**: ya no sale la fiesta en la que estás (está en inicio), sólo sus
  vales; el botón de Wallet sin el nombre del titular; el tipo de entrada a lo
  ancho.
- **Perfil**: el menú de idioma sólo lo abre «Español ›» y al soltar el dedo
  (Radix lo abría al posarlo, y la fila entera era el botón).
- **Salas sin negocio** (`/sala/<nombre>`, `PlacePage.tsx`): el buscador del
  mapa enseña «Salas» con los `place_name` de las fiestas (Funout, escáner) que
  contienen lo escrito (`clave()`, sin espacios ni tildes). La ficha es la de un
  negocio sin «Seguir» (no hay a quién seguir): sitio, en directo y próximas
  fiestas en lista o calendario; varias la misma noche salen debajo. Sale de
  las fiestas ya cargadas, sin RPC. El texto del buscador también filtra el
  mapa por `placeName`.
- **La cabecera superior está oculta** (`MOSTRAR_CABECERA` en `header.tsx`, y
  `--header-h` reducida a la zona segura).
- **Calendario del filtro de fecha** (inicio y mapa): a pantalla completa
  (`closeClassName` de `SheetContent` baja la X bajo la barra de estado) y con
  los atajos en una fila, para ver el mes entero sin desplazar. Es el de la ficha del
  negocio (`venue-calendar.tsx`) con todas las fiestas: el cartel en cada
  noche y «×N» si hay varias. Agrupa por noche (`nightOf`, lo de madrugada a
  la anterior), no por día, para cuadrar con el filtro.
- **Tablón:** detrás de la tarjeta asoman dos tarjetas lisas, sin la foto de
  las siguientes (girada y transparente se veía difuminada detrás).
- **Filtros de fiestas** (`party-filters.tsx`, lógica en `lib/party-filters.ts`):
  «Música» agrupa los géneros; Tardeo (empieza 17:00-22:59), Nocheo
  (23:00-04:59) y After (05:00-13:59). Están en inicio y en el mapa.
- **Los idiomas se descargan aparte.** Sólo el español viaja en el fichero
  principal; inglés, alemán y catalán son fragmentos que se piden al vuelo. Para
  cambiar de idioma hay que usar `changeLanguage()` de `@/i18n`, no
  `i18n.changeLanguage()` directamente, o se cambia sin haber descargado el
  diccionario. `main.tsx` espera a `i18nReady` antes de pintar.
- **Las pantallas pesadas van con `lazy()`** (panel de local, administración,
  swiping, acceso al evento, legal). Si añades una pantalla grande, hazlo igual:
  el fichero principal ya estaba en 860 KB.
- **Un solo código para web y móvil.** `src/services/native.ts` decide de dónde
  salen la cámara, la ubicación y los avisos: del sistema operativo dentro de la
  aplicación instalada, del navegador fuera. Ninguna pantalla tiene dos
  versiones, y en el navegador las funciones nativas no hacen nada.
- **Ficha del evento** (rediseño del 14-10-2026, tomado de la «web de venta»
  de Fourvenues y adaptado al móvil y a los colores de Fiestea).
  - **Arriba:** la línea «SÁB 17 OCT 2026 | 23:30 – 06:00», el título y el
    local.
  - **Etiquetas:** los géneros salen de `theme`, separados por comas: tres a la
    vista y «+N».
  - **Descripción:** con «Ver más» y, debajo, el **line-up**.
  - **Desplegables amarillos** (`Desplegable`):
    - **Entradas:** tipos `entry` y `vip`, más el enlace externo.
    - **Listas:** `GuestListJoin`.
    - **Reservados VIP:** tipos `table`.

    El contenido queda montado aunque esté cerrado, y cada uno se oculta si
    no tiene nada. Al marcar «voy a ir» se abre Listas.
  - **Distancia:** está en la tarjeta de «Cómo llegar» («a 1,2 km»). Sin
    ubicación, el enlace «¿A qué distancia está?» la pide.
- **Line-up** (migración 105, `src/lib/lineup.ts`).
  - Se guarda en `events.lineup` (JSON), validado por `valid_lineup`.
  - Cada artista lleva nombre, hora opcional («01:30 – 03:00») e Instagram
    opcional. Se guarda sólo el usuario: «@x» o el enlace se limpian.
  - Lo escribe el negocio en el formulario del evento (`LineupEditor`) y
    administración en el suyo (`p_lineup` de `admin_create_event` y
    `admin_update_event`, que ya no tienen versiones viejas).
  - **Funout** trae sólo nombres: `funout_upsert_event` los pone al importar
    y al refrescar sólo si el line-up sigue vacío. Antes iban como texto en la
    descripción («Line-up: …»); la migración los movió y limpió esas
    descripciones.
  - Todo el recuadro de «Cómo llegar» abre la ruta, y el cartel se abre a
    pantalla completa al tocarlo.
- **Etiquetas de tarjeta y ficha.**
  - **Tardeo, nocheo o after** salen solos según la hora de inicio
    (`franjaDe()`), igual que el filtro.
  - **El precio va siempre como «Desde 15 €»** (`home.fromPrice`), porque casi
    siempre hay varios.
  - Las importadas (Funout) sin precio no dicen «Gratis»: no llevan etiqueta
    de precio.
- **Capas:** las hojas (`Sheet`) van en `z-[900]` para quedar por encima de
  Leaflet. Por eso los diálogos van en `z-[1000]`, los menús flotantes en
  `z-[1100]` y los avisos en `z-[1200]`; si no, lo que se abre desde una hoja
  queda debajo. «Avisar a quien está dentro» se llama ahora «Enviar un aviso».
- En la interfaz la persona que sale de fiesta es **«fiester@»**. En el código
  se llama `vyber`, `clubber()` o `userType 'user'`, nombres internos que no
  salen en pantalla.
- **Inicio:** ya no tiene el selector de zona ni «cerca de mí» (para eso está
  el mapa), ni la etiqueta naranja de destacado en las tarjetas: los
  destacados tienen su carrusel.
- **Tutorial de bienvenida** (`components/welcome-tour/`, textos en `tour.*`):
  ocho pantallas (la séptima, «Vuelve a casa» con Uber y Cabify) a página completa (estilo de la intro de Appark con los
  colores de Fiestea; ilustraciones propias, sin fotos). Sale una vez por
  persona: sin cuenta, sobre la bienvenida de la app instalada
  (`fiestea_welcome_tour_seen` en el móvil); con cuenta, al primer inicio o
  registro, cuando ya completó el perfil (`user_metadata.welcome_tour_seen_at`,
  viaja entre móviles). Si el móvil lo vio hace menos de un día, la cuenta que
  entra lo hereda sin enseñarlo. No sale en `/auth`, `/legal`, enlaces del
  equipo ni en la compra. Se vuelve a ver desde Perfil → «Ver la introducción».
  Si cambia algo que cuenta (Flechazo, entradas, Premium), cambia su paso.

- **Señales y etiquetas de las fiestas** (migración 146, 25-11-2026): con
  menos de 10 «voy a ir» (`GOING_MIN`, `src/lib/event-signals.ts`) no se
  enseña la cifra; sale el dato real más fuerte (visitas a la ficha en 7 días,
  gente que miró entradas en 24 h, seguidores del local) o «Recién añadida» /
  «Sé de los primeros en apuntarte». Nunca se inventan cifras. Etiquetas:
  «Últimas entradas» (<15 % de las que vende la app), «Se suele llenar» y
  «Popular en …» (salas de `popular_places`: se aplican solas a las fiestas
  nuevas; para añadir una sala, una fila con su expresión regular) y
  «Destacada». Todo sale de `get_events_signals` (también sin sesión).
