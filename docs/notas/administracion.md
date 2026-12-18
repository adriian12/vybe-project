# Administración, Funout y fiestas de la plataforma

Notas de trabajo de Fiestea (antes en `CLAUDE.md`). Se leen cuando la tarea toca este tema.

- **Funout** (migraciones 082 y 083, con permiso de Funout).
  - **Qué se toma:** sólo sus datos (nombre, sala, día y hora, dirección,
    ubicación, estilo, dress code, cartel como enlace, entradas y line-up).
    Sus textos no se copian.
  - **Sincronizador:** `funout-sync` guarda los eventos en `funout_events` sin
    duplicar, por el id de Funout. Las coordenadas de cada sala, las que traiga
    Funout o las que se busquen en Photon (OpenStreetMap), quedan en
    `funout_places`.
  - **El cortafuegos de Funout rechaza un agente de navegador que llega desde
    un servidor (403).** `funout-sync` pide con `Fiestea/1.0` y así pasa.
    Nominatim sí bloquea a Supabase: por eso se usa Photon. El panel, además,
    lee Funout desde el navegador del admin (su API admite CORS) y manda la
    lista a la función (`events`), al abrir la sección si los datos tienen más
    de 30 minutos y con «Actualizar».
  - **Cron** (migración 087): `fiestea-funout` una vez al día, a las 23:00 de
    Madrid. pg_cron va en GMT, así que salta a las 21:00 y 22:00 GMT y sólo
    llama a la función cuando en Madrid son las 23. Usa `CRON_SECRET`, el
    mismo valor que `funout_cron_secret` en Vault. Fue decisión del usuario:
    cada hora no hacía falta.
  - **Panel:** administración → Eventos → FUNOUT: marcar en grupo y «Añadir a
    FIESTEA». `admin_import_funout` crea fiestas del local de la casa con
    `external_source = 'funout'`, y `funout_refresh_imported` las pone al día
    en cada pasada.
  - **Qué se actualiza** (migración 085): sólo fechas, cartel, enlace de compra
    y la ubicación si faltaba. Nombre, sala, dirección y precio son de
    administración y no se pisan.
  - **El local de la casa no tiene límites** (migración 084): `venue_plan()`
    le da Business. Antes, al añadir varios eventos, saltaba
    `PLAN_EVENT_LIMIT`.
  - **El dueño del local de la casa es `sistema@fiestea.es`,** una cuenta de
    sistema sin contraseña conocida y de tipo invitado. No puede ser el admin
    que lo crea, por dos motivos: una cuenta dueña de un local entra como
    negocio, y al borrarla caerían en cascada el local y sus fiestas.
    `admin_house_venue()` da `HOUSE_OWNER_MISSING` si falta.
  - Los eventos tienen su propia sala y dirección (`place_name`, `address`).
  - Administración edita cualquier fiesta con el lápiz (`admin_update_event`).
  - Eventos va debajo de Usuarios en el menú.
- **Enlaces de Fourvenues a nombre de un RRPP** (migración 113): Funout trae
  los de Fourvenues como `/es/alejandro-aguilo-pareja/events/…`. El bueno es
  el del micrositio de la discoteca (`fitz-mallorca`, `discoteca-amok-mallorca@amok`,
  `over-club`, `selva`, `palma-events`, `bcm-mallorca`, `enredo-club`,
  `sala-wave-club`, `boomerang`), con el mismo final. **Fourvenues enseña la
  fiesta con cualquier micrositio**, así que «no da 404» no basta: la página
  del RRPP trae `"organization":{"id":…,"slug":…}` y cada micrositio el id de
  su organización (`transfer-state-microsite-<slug>` → `channel.id`). Así se
  corrigieron 21, todas pasadas. Fourvenues está detrás de Cloudflare y el
  usuario no quiere que se use su Chrome para esto. `funout_upsert_event`
  ya no pisa un enlace de Fourvenues corregido si apunta al mismo evento.
- **Denegar un negocio lo borra** (Edge Function `admin-reject-venue`, con
  confirmación): logo, documentos y la fila de `venues` (lo que cuelga va en
  cascada) y, si la cuenta sólo era del negocio (sin perfil de fiester@ o con
  `staff_only`, y sin otros negocios), también la cuenta de acceso. Así el
  correo, el teléfono y el NIF quedan libres. Sólo con negocios sin aprobar.
- **Plan de un negocio nuevo**: al aprobarlo tiene 30 días de Pro de prueba
  (`venues_start_trial`); administración lo enseña como «Pro · prueba».
- **Activar funciones en bloque** (migración 121): en Eventos se marcan
  fiestas y «Activar funciones» enciende, apaga o deja igual (`NULL`) Entrar al
  evento, Flechazo, Recuento, % hombres y mujeres y Lista Fiestea, con
  `admin_set_events_features`. Sin «Entrar al evento» no hay Flechazo
  (`events_swipe_needs_entry`). Los sorteos no son un interruptor: los crea
  el negocio en cada fiesta.
- **Valores por defecto al crear una fiesta:** Entrar al evento y Flechazo
  encendidos; Recuento, % hombres y mujeres y Lista apagados; sellos
  encendidos y peticiones de canciones apagadas. En las de Fiestea
  (`platform_events_swipe_off`), Entrar y Flechazo sólo si tienen ubicación.
- **Un aviso a la semana** (migración 174, 18-12-2026, lo pidió el usuario):
  las fiestas de Fiestea (local de la casa: escáner, Funout, NAS y las del
  panel) entran al momento pero **no avisan**. `push_on_event_published` salta
  las de `is_platform`, `scan_auto_import` ya no manda `EVENTS_BULK` y
  `admin_announce_new_events` no hace nada. El cron `fiestea-aviso-semanal`
  (lunes 12:00 de Madrid) llama a `weekly_new_events_notice()`: cuenta las del
  local de la casa creadas desde el último aviso (`new_events_notices`) que no
  han pasado y manda un solo «N fiestas nuevas» (abre «Recién añadidas», 7
  días). Las de los negocios siguen avisando a sus seguidores al momento.
- **Escáneres con navegador en la NAS** (18-12-2026): Zar, las discotecas de
  Fourvenues de Alicante y Entradium ya no corren en el PC (tarea «Fiestea -
  escáner Zar» desactivada). Contenedor `fiestea-escaneres` (imagen de
  Playwright 1.62) en `Z:\fiestea\escaneres`, fuente en
  `D:\Webs\Fiestea\tools\nas-escaneres\` + `tools\escaner-*.mjs` (al
  cambiarlos, copiarlos a la NAS). `escaneres.mjs` los lanza cada día a las
  10:30, con el `.env` de `avisos` (token de Supabase y Telegram), y avisa por
  Telegram si alguno falla. Registro en `escaneres/logs/`.
- **Escáner rápido y un solo aviso** (migración 119):
  - `admin_list_scanned` tardaba 10,7 s (más que el tope de 8 s de
    `authenticated`: «no hay resultados»); ahora cruza claves precalculadas y
    tarda 0,1 s.
  - El panel añade por tandas de 40 (`TANDA`); con más de 3 fiestas
    (`AVISO_UNICO`), `admin_import_scanned(…, p_quiet)` fija
    `vybe.quiet_events` y `push_on_event_published` no avisa por cada una. Al
    acabar, `admin_announce_new_events(n)` manda a los seguidores de Fiestea
    un único «Fiestea ha añadido varias fiestas nuevas» (`EVENTS_BULK` en
    `send-push`, `newEvents` en `push-texts`) que abre `/map`.
  - Las ya añadidas salen al final, al 40 % de opacidad y sin poder marcarse.
  - «Recién añadidas» (`/nuevas`, `NewEventsPage`): una pestaña por ciudad con
    su número (fija bajo la cabecera); sin elegir, abre la ciudad de la fiesta
    nueva más cercana al usuario.
  - Funout (migración 161): con más de 5 fiestas en una llamada,
    `admin_import_funout` también calla y manda el aviso único con las que
    son nuevas de verdad (las que ya estaban sólo se ponen al día). Con 5 o
    menos, un aviso por fiesta.
  - **También sin el panel nuevo** (migración 120): si una sola llamada trae
    más de 3 fiestas sin `p_quiet` (un panel abierto desde antes de publicar),
    el servidor calla y manda él el aviso único. El 22-10-2026 llegaron 527
    avisos de Barcelona por añadir con la página abierta desde antes de la 119.
- **Plan de un usuario con Premium de una fiesta** (migración 117): el
  selector de Usuarios ya no se bloquea. «Sin Premium» cancela también el de la
  fiesta; mensual o vitalicio se añaden y dejan el de la fiesta. (En Aurora,
  que acaba en 2030, ese Premium caducaba en 2031 y no había forma de quitarlo.)
- **Ahora se cambia por la sala** (migración 116): la tabla
  `fourvenues_microsites` (`venue_search_key(place_name)` → slug) y el
  disparador `events_fourvenues_venue_link` reescriben el canal de cualquier
  enlace de Fourvenues al del local, al crear o editar la fiesta (también lo
  que trae Funout). Sala sin fila: el enlace se queda como venga. Para un local
  nuevo, una fila más (con sus variantes de nombre). Quedan con RRPP las
  fiestas de Sala Sunset, La Santa, Son Fusteret y «Club» (PARAO), que no
  tienen micrositio conocido.
- **Ticketclub en el escáner** (migración 155, 29-11-2026): ticketclub.es es
  la tienda de Fever del Grupo Kapital (Teatro Kapital, Fabrik, Vogue/VG
  Fuenlabrada). Es Angular: los datos van en `<script id="ng-state">`. La
  portada trae todos los planes (`paginated_plans_1_20_…`; eran 14), y la
  ficha `/es/plans/<id>` la sala con dirección y coordenadas
  (`PLAN_DETAIL_…defaultPlace`), la sesión y los días a la venta
  (`PLAN_AVAILABILITY_…`). Las fechas del listado van en UTC sin zona; las de
  la ficha, con zona. Kapital vende todas las noches en un solo plan: sale
  una fila por noche (`<id>-<día>`) de las dos próximas semanas. Las
  categorías de Fever que no son música («Bono Cultural Joven», «Seasonal»…)
  no pasan a géneros. Fabrik está en Humanes, dentro del radio de Madrid.
  El panel ordena por fecha y enseña 60 por página: las de Fabrik (a partir
  del 5-12) no salían en la primera; se encuentran buscando «fabrik».
- **Fiestas importadas sin ubicación** (30-11-2026): había 160 sin coordenadas
  (no salían en el mapa ni al buscar la ciudad). Causas: Nominatim no casa
  calles en castellano con su nombre en valenciano o catalán («Calle San
  Francisco» de Alicante es «Carrer de Sant Francesc»), RA pone a veces un
  punto redondeado (41.0, 2.0) y la importación no se repetía al encontrar la
  sala después. Se pusieron a mano las de 25 salas (Joy Eslava, Kapital, Otto
  Zutz, Mirablau, Underclub…), también en `scanned_events`; y `scan-sync`
  ahora, tras guardar, completa las fiestas importadas (`external_source =
  'scan'`) que siguen sin ubicación. Al ponerla, `platform_events_location_changed`
  enciende Entrar y Flechazo. Quedan las «TBA»/secretas y Hood Dogs, Seven,
  NIX, Quartier Pedralbes, Cohete y Casa Montjuïc (sin dirección clara).
- **Fever en el escáner** (migración 156): `feverup.com/es/<ciudad>/vida-nocturna-clubs`,
  estado de Angular en `<script id="serverapp-state">` (el lector es el mismo
  que Ticketclub). Sólo el bloque `plan_grid` (el carrusel recomienda museos),
  planes de dos noches como mucho (los de meses son rutas de bares y pases),
  sin pub crawls, bingos, shishas ni casinos, y sin los planes que ya trae
  Ticketclub (mismos ids). La ficha es `/m/<id>` (`PlanService.getPlanDetail`,
  con sala y coordenadas); la parrilla de Alicante enseña planes de Murcia o
  Valencia y se descartan por `citySlug`. Noviembre de 2026: 20 en Madrid, 6 en
  Barcelona, 0 en Alicante.
- **Escáner de Palma: Social Club Mallorca y Zar Society** (migración 159,
  05-12-2026). Sus fiestas pasan **solas** a la app (local de la casa,
  `external_id` `social:<id>` / `fourvenues:<id>`) con `scan_auto_import`
  (sólo `service_role`): una por noche, con Entrar y Flechazo si hay
  ubicación, y un único aviso `EVENTS_BULK` al final. No duplica: la misma
  web, o ese día con el mismo nombre o la misma primera palabra en la misma
  sala (`scan_name_key`: «Les Castizos - Intro» = «Les Castizos x Social
  Club» de Funout).
  - **Social Club** vende en su taquilla (tickets.socialclubmallorca.com,
    motor h.ospitality.co.uk): `scan-sync` lee su API JSON:API, pública con
    `filter[client]` del club (fuente `social`, ciudad `palma` sólo con esa
    fuente). Entrada: `tickets.socialclubmallorca.com/<id>/select-tickets`.
    Cron `fiestea-escaner-palma` (10:00 de Madrid) → `trigger_scan_sync`.
  - **Zar** vende por Fourvenues; su web incrusta el widget, cuya API
    (`cli-api-service.fourvenues.com`) pide un token de invitado: desde el
    servidor no se lee. Lo hace el PC: `tools/escaner-zar.mjs` abre
    zarsociety.es en Playwright sin ventana como un visitante, guarda en
    `scanned_events` (fuente `fourvenues`) e importa por la Management API.
    Tarea de Windows «Fiestea - escáner Zar» (10:30, o al encender el PC);
    registro en `tools/escaner-zar.log`. Enlace
    `site.fourvenues.com/es/zar-mallorca/events/<slug>-<code>`; fila
    `zar society → zar-mallorca` en `fourvenues_microsites`.
  - Para otra discoteca de Palma con taquilla propia: un lector más en
    `scan-sync`, su fuente en `CIUDADES.palma.fuentes` y en `AUTOMATICAS`.
  - **Es Molí d'es Comte** (migración 160, 08-12-2026, fuente `moli`): lee
    `molidescomte.com/entradas/`, una página de WordPress hecha a mano. Cada
    fiesta es un bloque con un título (`h2`, o `h3` si la sección tiene
    varias), el cartel, un párrafo «📅 31 de diciembre · 🕚 Desde las 23:45 h»
    y el botón «Comprar entradas» (Fourvenues o Entradium). Del script
    `var EV=[…]` salen el título bueno, el precio y la hora de cierre, si el
    enlace coincide. La cena de San Valentín y lo que no es fiesta
    (`NO_ES_FIESTA`) no entran. Sin año, toma la próxima vez que llega esa
    fecha. `source_id` = final del enlace + día. Si cambian el diseño de la
    página, el lector devuelve 0 sin error: revisar el resumen de
    `scan-sync` («moli»: n).
  - **Banana Club** (migración 163, 10-12-2026, fuente `banana`): salas de
    Alcúdia (todo el año) y Cala Ratjada (temporada). Lee el estado de Next
    (`initialEvents`) de `bananaclub.es/es/events` y `/es/cala-rajada/events`:
    las de Fourvenues traen `location` y tarifas (precio = la más barata
    disponible); las de su catálogo (Nochevieja) traen `venueKey` y el cartel
    en `/api/events-catalog/<slug>/poster`. El enlace es su web (incrusta la
    compra), nunca Fourvenues. Coordenadas fijas en `BANANA_SALAS`. Las
    fiestas llevan su localidad (`Alcúdia`, `Cala Ratjada`), no Palma: en el
    panel salen en la pestaña «Mallorca» (`MALLORCA` en `admin-scanner.tsx`)
    y `scan_auto_import` les pone la región Illes Balears. No hay sala en
    Manacor. Entra con el escaneo de Palma de cada mañana.
  - **Mallorca Live Festival** (migración 168, 15-12-2026, fuente `mlf`):
    una fiesta por día del festival (`source_id` = la fecha), tipo de lugar
    «aire_libre» (`place_type` no admite «festival»), localidad Calvià
    (pestaña «Mallorca»). Fechas, nombre, cartel
    y descripción salen del JSON-LD `MusicFestival` de la portada; el precio,
    de la línea «Entrada Viernes/Sábado» o «General • Closing Party» (el
    último día es la Closing Party si la descripción la nombra); el line-up,
    de `/artistas/` (columna «fecha», «Viernes 11»; el nombre bien escrito
    viene del `alt` de la foto, si no se capitaliza). No publican horarios:
    17:00–05:00 fijo. Recinto fijo en `MLF_RECINTO` (coordenadas de «Recinte
    Es Jardí» en OSM). Cartel fijo en `MLF_CARTEL` (lo eligió el usuario; vacío
    = el del JSON-LD). Enlace: su portada, nunca Vivaticket. Al cambiar de
    edición (2028) entran solas las fechas nuevas.
  - **BCM Mallorca** (migración 173, 18-12-2026, fuente `bcm`, localidad
    Magaluf): la agenda sale de `/api/tickets/load-more?offset=` (tandas de 9
    tarjetas en HTML, `hasMore`/`newOffset`; ~115 fiestas hasta octubre) y de
    cada ficha el JSON-LD `MusicEvent` (horas, `offers.lowPrice`, artistas).
    La compra: el enlace de Fourvenues de la ficha si lo hay; si no, la ficha.
    Títulos genéricos «VIERNES | 14/05» → «Viernes 14/05 en BCM». En la app la
    sala es **«BCM»** (como la trae Funout). `scan_name_key('BCM')` es nulo, así
    que `scan_auto_import` da por hecha una de BCM si ya hay otra ese día en
    BCM **de otra web** (Funout pone otros nombres: «Nochevieja RESET BCM»);
    entre las suyas no, porque los miércoles hay dos (sala grande y «Ben
    Hemsley · Basement»).
- **Fabrik en el escáner de Madrid** (migración 172, 18-12-2026, fuente
  `fabrik`, automática): API pública de su web,
  `fabrikmadrid.com/api/fabrik/events/index.php?published=1&upcoming=1`
  (título, fecha, hora, cartel, enlace de Ticketclub, artistas en `billing`) y
  `precios.php?id=` (precio «desde» y horas de acceso, que dan el fin). La
  mayoría ya llegaban por Ticketclub o RA y no se repiten (mismo día, nombre y
  sala «Fabrik»). Madrid no tiene cron: entra al escanear Madrid en el panel
  (o `trigger_scan_sync(ARRAY['madrid'])`).
  En la app la sala se llama **«Social Club»** (12-12-2026, lo pidió el usuario):
  Funout la llamaba así y el escáner «Social Club Mallorca», y salían dos fichas.
  Las fiestas antiguas conservan `place_slug` `social-club-mallorca` (el
  disparador no cambia enlaces ya publicados); la ficha `/sala/` agrupa por
  `place_name`, así que sale una sola.
- **Escáner de Alicante: discotecas que pasan solas** (migración 164,
  11-12-2026). Cada fiesta lleva la sala en `place_name`, así que cada una
  tiene su ficha `/sala/<nombre>` (`PlacePage`) sin crear negocio.
  - **Texaco** (Playa de San Juan, fuente `texaco`): `scan-sync` lee el
    `ItemList` JSON-LD de `texaco.grupotxc.com/programacion` y el `Event` de
    cada ficha (fecha, cartel; sin hora de cierre ni precio, gratis si la
    descripción lo dice). Enlace: su ficha. `CIUDADES.alicante.fuentes`
    lleva las de siempre más `texaco`. Cron `fiestea-escaner-alicante`
    (10:05 de Madrid).
  - **Marmarela, Copity, Upikum, Magma Club y The One** venden por
    Fourvenues: las lee el PC con `tools/escaner-alicante.mjs` (fuente
    `fourvenues`). No abre `site.fourvenues.com` (devuelve 403 a Playwright):
    sirve una página propia con el script del calendario incrustable
    (`fourvenues.com/assets/iframe/<microsite>/calendar@`, el que usa
    upikum.com) y recoge la respuesta de `cli-api-service…/api/events`.
    Microsites: `marmarela`, `copity`, `upikum-club`, `magma-club`,
    `sala-the-one1`; coordenadas fijas en `SALAS`. Upikum enlaza a
    `upikum.com/calendario/` (compra dentro de su web); las demás, a
    `site.fourvenues.com/es/<microsite>/events/<slug>-<code>`. Lo lanza
    `tools/escaner-pc.mjs` (tarea de Windows «Fiestea - escáneres PC», 10:40);
    registro en `tools/escaner-alicante.log`. Para otra sala de Fourvenues:
    una entrada más en `SALAS`.
- **Decapolis** (Camí de Jesús 8, Palma; migración 165, 12-12-2026, fuente
  `entradium`). Entradium da 403 a los servidores (Apache), no a un navegador:
  `tools/escaner-entradium.mjs` abre en Playwright la página del organizador,
  entra en cada fiesta y lee su `Event` JSON-LD (hora, cartel, precio; quita
  «- 15 EUROS» del título). «Entradas» lleva **siempre** a la página del
  organizador (`entradas` en `ORGANIZADORES`), lo pidió el usuario. Otra
  discoteca de Entradium: una entrada más en `ORGANIZADORES`. Lo lanza
  `escaner-pc.mjs`.
- **Repetidas por sala** (migración 166): `scan_auto_import` tomaba por la
  misma fiesta cualquiera con el mismo nombre ese día (la «NOCHEVIEJA 2026»
  de Decapolis se enganchó a la de Banana Alcúdia). Desde la 167 (criterio
  del usuario: casi todas las discos hacen «Nochevieja»; lo que cuenta es la
  sala) tiene que coincidir **siempre** el nombre de la sala
  (`scan_name_key`) y, con ubicación en las dos, estar a menos de ~1 km.
  Fiestas con el mismo nombre en discotecas distintas no son repetidas.
- **Escáner** (migración 114, `scan-sync`, `admin-scanner.tsx`): Eventos →
  ESCÁNER, al lado de FUNOUT. Lee Xceed (la página pública de eventos de cada
  ciudad, estado de Next en `self.__next_f`; su API pide clave) y Resident
  Advisor (GraphQL; zonas Barcelona 20, Madrid 41, Alicante 613) y guarda en
  `scanned_events`. Las salas de Xceed sin coordenadas se buscan en Photon;
  RA pone 0,0 a las salas «TBA» y se tratan como sin ubicación. El panel junta
  la misma fiesta de varias webs (`src/lib/scan-groups.ts`) y deja elegir el
  enlace de entradas; «Repetida» si ya hay una fiesta con ese nombre esa
  noche. `admin_import_scanned` crea una fiesta por grupo en el local de la
  casa (`external_source = 'scan'`). Al abrir la sección se reescanea si los
  datos tienen más de 6 h. **Fourvenues no se escanea** (bloquea robots; sólo
  con su API oficial). El script local `scraper_fiestas_v2.py` hace lo mismo
  y escribe `eventos_scrap/eventos_<ciudad>.csv` con todos los campos.
- **Administración → Eventos** se ordena en «Más cercanos» (por defecto: las
  que siguen en marcha o están por venir, de la más próxima a la más lejana, y
  después las pasadas), «Más recientes» o «Más antiguos». Carga hasta 500.
- **Fiestas de la plataforma** (migración 072).
  - **Sin QR en la puerta** (migración 100): nacen con el swipe apagado
    (`platform_events_swipe_off`) y la ficha sólo ofrece «Voy a ir». Si
    administración enciende el swipe al editarlas (los mismos interruptores
    del panel, `EventLiveSettings` en `admin-event-form.tsx`), la ficha y
    «Entradas» enseñan «Estoy aquí», que entra por ubicación
    (`enter_platform_event`).
  - Administración las crea en «Nueva fiesta» (`admin-event-form.tsx`). El
    selector de local tiene buscador, y la opción por defecto es el local de la
    casa (`venues.is_platform`, `admin_house_venue()`). En la tarjeta salen
    como «Evento creado por Fiestea».
  - `is_platform` está protegida (`protect_venue_fields` y
    `venues_protect_insert`), y ese local no sale en la lista de locales de
    administración.
  - `events.city` y `events.region` no existían y `admin_create_event` fallaba
    siempre. La app usa la localidad del evento antes que la del local.
- **Reportar error** (17-11-2026, migración 138, `bug-report-dialog.tsx`,
  `admin-bug-reports.tsx`).
  - **Dónde:** Perfil → Ajustes («Reportar error») y, en el panel del negocio,
    el menú de la cuenta. Título (3-120), descripción (10-4000) y una imagen
    opcional (JPG, PNG o WebP de hasta 5 MB; en el móvil, de la galería).
  - **Guardado:** tabla `bug_reports` sin acceso directo (`submit_bug_report`,
    como mucho 5 por hora y cuenta) y bucket privado `bug-reports` (cada uno en
    su carpeta `<uid>/`; lee administración). Se guarda también la plataforma,
    la pantalla, el idioma y el tamaño de pantalla (`context`).
  - **Administración:** Reportes tiene dos pestañas, «Personas» (las denuncias
    de siempre, tabla `reports`) y «Errores de la app»; el número de la sección
    suma las dos. «Ver captura» firma el enlace una hora.

## Ubicación de una fiesta: salas conocidas

En el buscador de ubicación (`LocationPicker`), al escribir salen las salas que ya
están en otras fiestas (`search_known_places`, migración 139: agrupa por
`venue_search_key`, así «Es gremi» y «Es Gremi» son una, y da el punto, la dirección
y la ciudad que más se repiten). Al elegir una, el pin va a su sitio y, en el
formulario de administración, se rellenan el nombre de la sala y, si falta, la
ciudad. Sólo para administración y cuentas con negocio.

## Caduca pronto sin renovación

En Usuarios y en Negocios, una etiqueta roja «Caduca en N días» para el Premium o
el plan que acaba en 7 días o menos sin renovación automática (`lib/caducidad.ts`,
con test). En negocios va en la cabecera de la tarjeta, sin tener que abrirla.

- **Borrar negocios y cuentas** (Edge Function `admin-delete`, 25-11-2026):
  botón en la ficha de Negocios y de Usuarios; se confirma escribiendo el
  nombre. Un negocio se borra solo o con la cuenta de su dueño (marcado por
  defecto). La cuenta se borra con la misma lógica que `delete-account`
  (`_shared/borrar-cuenta.ts`). No deja borrar negocios con entradas cobradas
  (`VENUE_HAS_SALES`: los pedidos son contabilidad y caerían en cascada), el
  local de la casa, administración, la propia cuenta, `sistema@` ni las de
  revisión, ni cuentas con Premium de Apple que se sigue renovando.

- **Usuarios reales** (migración 147). La sección Usuarios oculta por defecto las cuentas de prueba: administración, correos de `@seed.vybe.test`, `@vybe-test.local`, `@test.com`, `@example.com` y `@fiestea.es`, y las marcadas a mano en `admin_test_accounts` (botón «Marcar como prueba»). Los revisores de Apple entran con «Iniciar sesión con Apple» y un correo `privaterelay` nuevo en cada revisión: hay que marcarlos a mano. Etiquetas: Fiester@, Invitado y «Alta sin terminar» (fiester@ sin `profile_completed_at`, se quedó en el diálogo de completar perfil). Al invitado no se le pide nada más, así que nunca sale «sin terminar».

## Analítica de uso y descargas (migración 152)

- Admin › Métricas: arriba `admin-analytics.tsx` (descargas + uso por tipo de
  persona), debajo el embudo de siempre.
- `analytics-collect` decide el tipo con la sesión que manda el cliente
  (`observability.ts` ya envía el token de la persona, antes mandaba la clave
  anónima y `profile_id` salía siempre vacío): `fiester`, `guest`,
  `incomplete`, `explorer` (sesión anónima), `venue`, `admin`, `visitor`.
- Sesión = `sid` en memoria por apertura; nueva tras 30 min en segundo plano.
  `app_background` marca el cierre (duración y pantalla de salida).
- Plataforma, versión y origen de instalación los pone `services/native.ts`
  con `setAnalyticsContext`; `test`/`testflight`, admin y cuentas de prueba
  no cuentan en `admin_analytics_report`.
- Las rutas se agrupan en SQL con `analytics_route()`; el nombre de cada
  pantalla está en `PANTALLAS` del componente y en `admin.analytics.screens`.
- Los datos por tipo empiezan a llenarse cuando la web y las apps llevan este
  código (las filas anteriores no tienen `session_id` y no salen).
- **Registro paso a paso** (migración 162, `admin_signup_funnel`): la app
  manda `signup_step` con `props.step` (formulario visto/con errores/enviado,
  error con `code`, correo enviado y confirmado, Google/Apple pulsado, cuenta
  nueva, entrada, cancelado o error, y el diálogo de completar perfil). El
  bloque «Registro paso a paso» de Métricas cuenta sesiones por paso, los
  campos que fallan y los códigos de error. Orden de los pasos: `PASOS_REGISTRO`
  en `admin-analytics.tsx`.
- **Recordatorio a quien explora sin cuenta**: desde la segunda apertura,
  tarjeta en inicio (`lib/explorer-reminder.ts`, 5 días cerrada con la «×»);
  evento `explorer_reminder` con `action` = shown/close/create/login.
- Se borran a los 13 meses (cron `fiestea-purgar-analitica`).

## Cuentas con el correo sin confirmar (migración 154)

- El alta por correo crea el perfil antes de confirmar: un correo mal escrito
  dejaba un «usuario» que nunca podrá entrar. En Admin › Usuarios salen con la
  etiqueta roja «Correo sin confirmar» y el botón «Reenviar correo de
  confirmación» (usa `auth-email`, con la espera de 90 s de la migración 153).
- No cuentan entre los reales (`admin_user_counts.unconfirmed`, chip rojo) ni
  en las altas del informe de descargas.
