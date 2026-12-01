import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { SeriesDeleteDialog } from '@/components/events/series-delete-dialog';
import type { SeriesDeleteScope } from '@/types/venue';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  BellRing,
  Heart,
  Sparkles,
  BarChart3,
  Building2,
  Bug,
  CalendarDays,
  CopyPlus,
  CreditCard,
  Download,
  Lock,
  ExternalLink,
  FileText,
  HelpCircle,
  GraduationCap,
  Loader2,
  LogOut,
  Megaphone,
  Menu,
  MoreVertical,
  Music,
  Plus,
  QrCode,
  ShieldCheck,
  Tag,
  Trash2,
  Users,
  DoorOpen,
  Pencil,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react';
import { useAppContext } from '@/context/app-context';
import VenueQRCode from '@/components/venue/venue-qr-code';
import CreateEventForm from '@/components/venue/create-event-form';
import VenueTeam from '@/components/venue/venue-team';
import EventFunnel from '@/components/venue/event-funnel';
import VenueDoor from '@/components/venue/venue-door';
import VenuePromotions from '@/components/venue/venue-promotions';
import VenueInsights from '@/components/venue/venue-insights';
import VenuePlan from '@/components/venue/venue-plan';
import BugReportDialog from '@/components/bug-report-dialog';
import EventPicker from '@/components/venue/event-picker';
import VenueWeeklyReport from '@/components/venue/venue-weekly-report';
import VenueProfileForm from '@/components/venue/venue-profile-form';
import VenueBusinessProfile from '@/components/venue/venue-business-profile';
import PanelTabs from '@/components/venue/panel-tabs';
import EventLiveSettings from '@/components/venue/event-live-settings';
import { nightService } from '@/services/night';
import { ApiError } from '@/services/api';
import { BOOST_BUSINESS_PRICE, BOOST_PRICE, formatEuros, planHas } from '@/lib/venue-plans';
import VenueSosAlerts, { VenueSosStrip } from '@/components/venue/venue-sos-alerts';
import VenueSosAlarm from '@/components/venue/venue-sos-alarm';
import { useVenueSos } from '@/hooks/use-venue-sos';
import VenueDocuments from '@/components/venue/venue-documents';
import VenueSales from '@/components/venue/venue-sales';
import VenueRatings from '@/components/venue/venue-ratings';
import VenueBroadcast from '@/components/venue/venue-broadcast';
import LanguageSwitcher from '@/components/language-switcher';
import { VybeMark } from '@/components/brand/vybe-logo';
import { formatHourRange } from '@/components/event-bits';
import { PartyButton } from '@/components/ui-custom/party-button';
import { useToast } from '@/components/ui/use-toast';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { api } from '@/services/api';
import { isNative, openExternal, sinPagosDeNegocio } from '@/services/native';
import {
  venueService,
  EventOccupancy,
  EventSummary,
  VenuePlanStatus,
  VenueRole,
} from '@/services/venue-service';
import { cn } from '@/lib/utils';
import { COMPANY } from '@/lib/company';
import { markVenueTourSeen, venueTourSeen } from '@/lib/venue-tour';

// El tutorial del panel: pantalla grande que sólo se abre una vez.
const VenueTour = lazy(() => import('@/components/venue/venue-tour'));
import { Event as VybeEvent, VenueStats } from '@/types/venue';

/**
 * Secciones del panel.
 *
 * En el móvil son cuatro pestañas arriba (Código QR, Puerta, Eventos, Perfil) y
 * «Perfil» agrupa estadísticas, promos, equipo y plan en subpestañas; en
 * escritorio las seis van en la barra horizontal, como en los diseños de
 * escritorio de Stitch.
 */
type Section = 'qr' | 'door' | 'events' | 'stats' | 'promos' | 'sales' | 'business' | 'team' | 'settings' | 'plan';
type PestanaNegocio = 'profile' | 'socials' | 'page';
type Period = 'total' | 'year' | 'month' | 'week';
type EventFilter = 'live' | 'scheduled' | 'past';
type Drawer = null | 'menu' | 'documents' | 'broadcast';

const PERIODS: Period[] = ['total', 'year', 'month', 'week'];

/**
 * Lo que ve cada cuenta del equipo (migración 072). El propietario, todo;
 * Seguridad, la puerta (contador, listas, entradas, alertas). Camareros y RRPP
 * no tienen cuenta: entran con su enlace en `/equipo/<token>`. La base de datos
 * pone sus propios límites: esto sólo ordena el panel.
 */
const SECCIONES_POR_ROL: Record<VenueRole, Section[]> = {
  owner: ['qr', 'door', 'events', 'stats', 'promos', 'sales', 'business', 'team', 'settings', 'plan'],
  security: ['door', 'qr'],
};

const periodStart = (period: Period): Date | undefined => {
  if (period === 'total') return undefined;
  const since = new Date();
  if (period === 'year') since.setFullYear(since.getFullYear() - 1);
  else if (period === 'month') since.setMonth(since.getMonth() - 1);
  else since.setDate(since.getDate() - 7);
  return since;
};

const EMPTY_STATS: VenueStats = { scans: 0, activeUsers: 0, eventsCount: 0, avgAttendance: 0 };

/** Iniciales del local para el cuadrado amarillo de la cabecera. */
const iniciales = (nombre: string) =>
  nombre
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join('');

const VenueDashboardPage = () => {
  const { currentVenue, logout, events, refreshEvents, venueRole } = useAppContext();
  const { t } = useTranslation();
  const { toast } = useToast();
  const navigate = useNavigate();

  // La sección se recuerda en la sesión del navegador: al recargar o volver de
  // otra pestaña se sigue donde estabas. Un aviso push puede pedir una
  // (`?seccion=door` cuando alguien pide ayuda).
  const [pestanaNegocio, setPestanaNegocio] = useState<PestanaNegocio>('profile');
  const [section, setSection] = useState<Section>(() => {
    const pedida = new URLSearchParams(window.location.search).get('seccion') as Section | null;
    if (pedida && SECCIONES_POR_ROL.owner.includes(pedida)) return pedida;
    try {
      const guardada = window.sessionStorage.getItem('vybe_venue_section') as Section | null;
      return guardada ?? 'qr';
    } catch {
      return 'qr';
    }
  });
  const [eventoPanel, setEventoPanel] = useState<string | null>(null);
  const [editing, setEditing] = useState<VybeEvent | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  // Tutorial del panel: sale solo la primera vez y desde el menú de la cuenta.
  const [tourAbierto, setTourAbierto] = useState(false);
  const [bugAbierto, setBugAbierto] = useState(false);
  useEffect(() => {
    let vivo = true;
    void venueTourSeen().then((visto) => {
      if (vivo && !visto) setTourAbierto(true);
    });
    return () => {
      vivo = false;
    };
  }, []);
  const cerrarTour = () => {
    setTourAbierto(false);
    void markVenueTourSeen();
  };

  useEffect(() => {
    try {
      window.sessionStorage.setItem('vybe_venue_section', section);
    } catch {
      // Sin almacenamiento se vuelve al principio al recargar; no es grave.
    }
  }, [section]);
  const [statsPeriod, setStatsPeriod] = useState<Period>('total');
  const [stats, setStats] = useState<VenueStats>(EMPTY_STATS);
  const [summary, setSummary] = useState<EventSummary[]>([]);
  const [allSummary, setAllSummary] = useState<EventSummary[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [plan, setPlan] = useState<VenuePlanStatus | null>(null);
  const [isLoadingStats, setIsLoadingStats] = useState(true);
  const [role, setRole] = useState<VenueRole | null>(null);
  const [occupancy, setOccupancy] = useState<EventOccupancy | null>(null);
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [creating, setCreating] = useState(false);
  // Repetir una fiesta: el formulario se abre con su configuración.
  const [duplicating, setDuplicating] = useState<VybeEvent | null>(null);
  const [eventFilter, setEventFilter] = useState<EventFilter>('live');
  // Series semanales desplegadas en la lista (se ven todos sus días).
  const [seriesAbiertas, setSeriesAbiertas] = useState<Set<string>>(new Set());
  const [toDelete, setToDelete] = useState<{ id: string; name: string; seriesId?: string | null } | null>(null);
  const [toBoost, setToBoost] = useState<{ id: string; name: string } | null>(null);
  const [boosting, setBoosting] = useState(false);
  // Business lleva un destacado al mes (migración 126): cuántos le quedan.
  const [boostsIncluidos, setBoostsIncluidos] = useState(0);
  const [followers, setFollowers] = useState<{ total: number; lastWeek: number } | null>(null);

  // El papel en el local: el contexto lo sabe al entrar; `role` lo confirma la
  // base de datos. Mientras tanto, propietario (la cuenta del local).
  const papel: VenueRole = venueRole ?? role ?? 'owner';
  // Lo que no incluye el plan no sale en el menú (Ventas es de Business).
  // Mientras el plan carga se deja, para no sacar a nadie de la sección.
  const puede = useCallback(
    (s: Section) =>
      SECCIONES_POR_ROL[papel].includes(s) &&
      (s !== 'sales' || plan === null || planHas(plan.plan, 'ticketSales')) &&
      (s !== 'plan' || !sinPagosDeNegocio()),
    [papel, plan],
  );
  const esPropietario = papel === 'owner';
  const puedeDifundir = papel === 'owner';

  // Las alertas de ayuda: propietario y Seguridad.
  const sos = useVenueSos(currentVenue?.id);

  // Si la sección abierta no es de este papel, a la primera que sí lo sea.
  useEffect(() => {
    if (!puede(section)) setSection(SECCIONES_POR_ROL[papel][0]);
  }, [papel, puede, section]);

  const myEvents = useMemo(
    () => events.filter((event) => event.venueId === currentVenue?.id),
    [events, currentVenue?.id],
  );

  const liveEvent = useMemo(
    () =>
      myEvents.find(
        (event) => new Date(event.startDate) <= new Date() && new Date(event.endDate) > new Date(),
      ),
    [myEvents],
  );

  useEffect(() => {
    void venueService.getMyRole().then(setRole);
    // El plan decide qué puede hacer cada pestaña, así que se pide una vez al
    // entrar y se pasa a los componentes en lugar de que cada uno lo consulte.
    void venueService.getPlanStatus().then(setPlan);
    void nightService.getFollowersSummary().then(setFollowers);
    void nightService.getIncludedBoostsLeft().then(setBoostsIncluidos);
  }, []);

  // Vuelta de Stripe tras pagar un destacado: el webhook ya lo ha marcado (o lo
  // hará en segundos), así que se avisa y se recargan los eventos.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const boost = params.get('boost');
    if (!boost) return;
    if (boost === 'success') {
      toast({ title: t('venue.boost.paid'), description: t('venue.boost.paidBody') });
      setTimeout(() => void refreshEvents(), 3000);
    }
    params.delete('boost');
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  }, [refreshEvents, t, toast]);

  const avisarSeguidores = async (eventId: string) => {
    try {
      const enviado = await nightService.notifyFollowers(eventId);
      toast({
        title: enviado ? t('venue.followers.notified') : t('venue.followers.alreadyNotified'),
        description: enviado ? t('venue.followers.notifiedBody', { count: followers?.total ?? 0 }) : undefined,
      });
    } catch {
      toast({ title: t('common.error'), variant: 'destructive' });
    }
  };

  const destacar = async () => {
    if (!toBoost) return;
    setBoosting(true);
    try {
      if (boostsIncluidos > 0) {
        await nightService.useIncludedBoost(toBoost.id);
        setBoostsIncluidos((n) => Math.max(n - 1, 0));
        setToBoost(null);
        toast({ title: t('venue.boost.paid'), description: t('venue.boost.paidBody') });
        void refreshEvents();
        return;
      }
      // En iOS sólo se usan los destacados incluidos; pagarlos va en la web.
      if (sinPagosDeNegocio()) {
        setToBoost(null);
        return;
      }
      const url = await nightService.startBoostCheckout(toBoost.id);
      if (!url) {
        toast({ title: t('venue.plan.notConfigured'), variant: 'destructive' });
        setToBoost(null);
        return;
      }
      if (isNative()) {
        await openExternal(url, { system: true });
      } else {
        window.location.href = url;
      }
    } catch (error) {
      const description = error instanceof ApiError && error.code === 'NO_INCLUDED_BOOST' ? t(error.message) : t('venue.plan.checkoutFailed');
      if (error instanceof ApiError && error.code === 'NO_INCLUDED_BOOST') setBoostsIncluidos(0);
      toast({ title: t('common.error'), description, variant: 'destructive' });
    } finally {
      setBoosting(false);
    }
  };

  /** Las estadísticas vienen de get_venue_stats(); antes eran Math.random(). */
  const loadStats = useCallback(async () => {
    if (!currentVenue) return;

    setIsLoadingStats(true);
    try {
      const since = periodStart(statsPeriod);
      const [venueStats, rows] = await Promise.all([
        api.getVenueStats(currentVenue.id, since),
        venueService.getEventsSummary(currentVenue.id, since),
      ]);
      setStats(venueStats);
      setSummary(rows);
      setSelectedEventId((prev) => prev ?? rows[0]?.eventId ?? null);
    } catch (error) {
      console.error('Error loading venue stats:', error);
      setStats(EMPTY_STATS);
    } finally {
      setIsLoadingStats(false);
    }
  }, [currentVenue, statsPeriod]);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  // Todos los eventos con sus cifras, para la lista de eventos: de ahí salen
  // los pasados y cuánta gente dijo que iba a cada uno.
  const loadAllSummary = useCallback(async () => {
    if (!currentVenue) return;
    setAllSummary(await venueService.getEventsSummary(currentVenue.id));
  }, [currentVenue]);

  useEffect(() => {
    void loadAllSummary();
  }, [loadAllSummary]);

  // Aforo del evento en directo, para la franja de arriba.
  useEffect(() => {
    if (!liveEvent) {
      setOccupancy(null);
      return;
    }
    let vivo = true;
    const leer = () =>
      venueService.getOccupancy(liveEvent.id).then((occ) => {
        if (vivo) setOccupancy(occ);
      });
    void leer();
    const reloj = setInterval(() => void leer(), 30_000);
    return () => {
      vivo = false;
      clearInterval(reloj);
    };
  }, [liveEvent]);

  // De una fiesta semanal se elige qué borrar: ese día, los siguientes o todos.
  const handleDeleteSeries = async (id: string, scope: SeriesDeleteScope) => {
    try {
      await api.deleteEventOccurrences(id, scope);
      await Promise.all([refreshEvents(), loadAllSummary()]);
      toast({ title: t('venue.events.deleted') });
    } catch {
      toast({ title: t('common.error'), variant: 'destructive' });
    }
  };

  const handleDeleteEvent = async () => {
    if (!toDelete) return;
    const { id } = toDelete;
    setToDelete(null);
    try {
      await api.deleteEvent(id);
      await Promise.all([refreshEvents(), loadAllSummary()]);
      toast({ title: t('venue.events.deleted') });
    } catch {
      toast({ title: t('common.error'), variant: 'destructive' });
    }
  };

  // Exportar: CSV y PDF son de Business. En los demás planes el botón lleva
  // a la comparativa de planes.
  const puedeExportar = plan?.plan === 'business';
  // Business paga el destacado a mitad de precio; se enseña tachando el normal.
  const boostRebajado = plan !== null && planHas(plan.plan, 'includedBoost');
  const precioBoost = (
    <>
      {boostRebajado && <span className="mr-1 font-normal line-through opacity-60">{formatEuros(BOOST_PRICE)} €</span>}
      {formatEuros(boostRebajado ? BOOST_BUSINESS_PRICE : BOOST_PRICE)} €
    </>
  );

  const cabecerasResumen = () => ({
    eventId: 'id',
    eventName: t('venue.events.name'),
    startDate: t('venue.events.startDate'),
    endDate: t('venue.events.endDate'),
    intents: t('venue.stats.funnelIntents'),
    checkIns: t('venue.stats.funnelCheckIns'),
    swipes: t('venue.stats.funnelSwipers'),
    matches: t('venue.stats.funnelMatches'),
    bookingClicks: t('venue.stats.funnelBookings'),
  });

  const exportPdf = () => {
    if (!puedeExportar) {
      goTo('plan');
      return;
    }
    const ok = venueService.exportSummaryPdf(summary, cabecerasResumen(), {
      title: t('venue.stats.pdfTitle'),
      venueName: currentVenue?.name ?? '',
      brand: t('common.appName'),
    });
    if (!ok) toast({ title: t('venue.stats.popupBlocked'), variant: 'destructive' });
  };

  const exportCsv = () => {
    if (!puedeExportar) {
      goTo('plan');
      return;
    }
    venueService.exportSummaryCsv(summary, {
      eventId: 'id',
      eventName: t('venue.events.name'),
      startDate: t('venue.events.startDate'),
      endDate: t('venue.events.endDate'),
      intents: t('venue.stats.funnelIntents'),
      checkIns: t('venue.stats.funnelCheckIns'),
      swipes: t('venue.stats.funnelSwipers'),
      matches: t('venue.stats.funnelMatches'),
      bookingClicks: t('venue.stats.funnelBookings'),
    });
    toast({ title: t('venue.stats.exported') });
  };

  const handleLogout = async () => {
    await logout();
    navigate('/', { replace: true });
  };

  if (!currentVenue) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-party-primary" />
      </div>
    );
  }

  const goTo = (next: Section) => {
    // En iOS no se contrata nada desde el panel: lo que pide Business se dice y ya.
    if (next === 'plan' && sinPagosDeNegocio()) {
      toast({ title: t('venue.plan.businessFeature') });
      return;
    }
    setSection(next);
    setDrawer(null);
    window.scrollTo({ top: 0 });
  };

  // El evento sobre el que trabajan puerta, promociones y datos: el que está en
  // marcha, o el primero de la lista.
  const eventosAbiertos = [...myEvents]
    .filter((event) => new Date(event.endDate).getTime() > Date.now())
    .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());
  const workingEventId =
    (eventoPanel && eventosAbiertos.some((event) => event.id === eventoPanel) ? eventoPanel : null) ??
    liveEvent?.id ??
    eventosAbiertos[0]?.id ??
    selectedEventId ??
    null;
  const workingEvent = myEvents.find((event) => event.id === workingEventId) ?? null;
  const picker = <EventPicker events={eventosAbiertos} value={workingEventId} onChange={setEventoPanel} />;
  const nombrePlan = plan ? t(`venue.plan.names.${plan.plan}`) : null;

  // Todas las secciones: pestañas en escritorio y lista del desplegable en el móvil.
  const secciones = (
    [
      { section: 'qr', label: t('venue.nav.qr'), icon: QrCode },
      { section: 'door', label: t('venue.nav.door'), icon: DoorOpen },
      { section: 'events', label: t('venue.nav.events'), icon: CalendarDays },
      { section: 'stats', label: t('venue.nav.stats'), icon: BarChart3 },
      { section: 'promos', label: t('venue.nav.promos'), icon: Tag },
      { section: 'sales', label: t('venue.nav.sales'), icon: Wallet },
      { section: 'business', label: t('venue.nav.business'), icon: Building2 },
      { section: 'team', label: t('venue.tabs.team'), icon: Users },
      { section: 'settings', label: t('venue.nav.settings'), icon: SlidersHorizontal },
      { section: 'plan', label: t('venue.nav.plan'), icon: CreditCard },
    ] as { section: Section; label: string; icon: typeof QrCode }[]
  ).filter((tab) => puede(tab.section));
  const seccionActual = secciones.find((tab) => tab.section === section) ?? null;

  // Con Business ya pagado, el plan no hace falta a la vista: pasa al menú de la cuenta.
  const planEnMenu = plan?.plan === 'business' && plan.status !== 'trialing';
  const desktopTabs = secciones.filter((tab) => tab.section !== 'plan' || !planEnMenu);

  /** Lo que no es una sección: menú de la cuenta en escritorio, final del desplegable en el móvil. */
  const extrasCuenta = [
    { icon: FileText, label: t('venue.drawer.documents'), onClick: () => setDrawer('documents'), show: esPropietario },
    {
      icon: FileText,
      label: t('venue.report.title'),
      onClick: () => {
        setDrawer(null);
        setReportOpen(true);
      },
      show: puedeDifundir,
    },
    {
      icon: GraduationCap,
      label: t('venueTour.replay'),
      onClick: () => {
        setDrawer(null);
        setTourAbierto(true);
      },
      show: true,
    },
    {
      icon: Bug,
      label: t('bugReport.title'),
      onClick: () => {
        setDrawer(null);
        setBugAbierto(true);
      },
      show: true,
    },
    {
      icon: HelpCircle,
      label: t('venue.drawer.help'),
      onClick: () =>
        void openExternal(`mailto:${COMPANY.email}?subject=${encodeURIComponent(`Fiestea · ${currentVenue.name}`)}`),
      show: true,
    },
  ].filter((item) => item.show);

  // ---------------------------------------------------------------- eventos
  const ahora = Date.now();
  const intencionesDe = (id: string) => allSummary.find((row) => row.eventId === id);
  const listaEventos =
    eventFilter === 'past'
      ? allSummary
          .filter((row) => new Date(row.endDate).getTime() <= ahora)
          .sort((a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime())
          .map((row) => ({
            id: row.eventId,
            name: row.eventName,
            startDate: row.startDate,
            endDate: row.endDate,
            posterUrl: undefined as string | undefined,
            bookingUrl: undefined as string | undefined,
            featured: false,
            count: row.checkIns,
            seriesId: null as string | null | undefined,
            seriesMore: 0,
          }))
      : myEvents
          .filter((event) => {
            const start = new Date(event.startDate).getTime();
            return eventFilter === 'live' ? start <= ahora : start > ahora;
          })
          .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime())
          // Una fiesta semanal sale una vez: la más próxima, con cuántas quedan.
          .filter(
            (event, _, todas) =>
              !event.seriesId ||
              seriesAbiertas.has(event.seriesId) ||
              todas.find((o) => o.seriesId === event.seriesId) === event,
          )
          .map((event) => ({
            id: event.id,
            name: event.name,
            startDate: event.startDate,
            endDate: event.endDate,
            posterUrl: event.posterUrl,
            bookingUrl: event.bookingUrl,
            featured: Boolean(event.featuredUntil && new Date(event.featuredUntil).getTime() > ahora),
            count: intencionesDe(event.id)?.intents ?? 0,
            seriesId: event.seriesId,
            seriesMore: event.seriesId
              && !seriesAbiertas.has(event.seriesId)
              ? myEvents.filter((o) => o.seriesId === event.seriesId && o.id !== event.id && new Date(o.startDate).getTime() > ahora).length
              : 0,
          }));

  // ------------------------------------------------------------ piezas
  const franjaDirecto = (
    <div className="flex items-center justify-between gap-3 text-body-sm">
      {liveEvent ? (
        <span className="flex min-w-0 items-center gap-2">
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:animate-none" />
            <span className="relative h-2.5 w-2.5 rounded-full bg-emerald-500" />
          </span>
          <span className="truncate font-bold">{liveEvent.name}</span>
          <span className="shrink-0 text-emerald-400">· {t('venue.live')}</span>
        </span>
      ) : (
        <span className="flex items-center gap-2 text-party-gray">
          <span className="h-2.5 w-2.5 rounded-full bg-surface-highest" />
          {t('venue.noLive')}
        </span>
      )}
      {occupancy && (
        <span className="shrink-0 font-display text-title-card">
          <span className="mr-1 text-caption uppercase text-party-gray">{t('venue.capacity')}</span>
          <span className={occupancy.alert ? 'text-party-accent' : 'text-party-primary'}>
            {occupancy.headcount ?? occupancy.inside}
            {occupancy.capacity ? `/${occupancy.capacity}` : ''}
          </span>
        </span>
      )}
    </div>
  );

  const selectorEvento = summary.length > 0 && (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={selectedEventId ?? undefined} onValueChange={setSelectedEventId}>
        <SelectTrigger className="h-10 min-w-0 flex-1 lg:max-w-sm">
          <SelectValue placeholder={t('venue.stats.selectEvent')} />
        </SelectTrigger>
        <SelectContent>
          {summary.map((row) => (
            <SelectItem key={row.eventId} value={row.eventId}>
              {row.eventName}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <PartyButton variant="outline" size="sm" onClick={exportCsv} className="h-10">
        {puedeExportar ? <Download size={14} /> : <Lock size={14} />}
        {t('venue.stats.exportCsv')}
      </PartyButton>
      <PartyButton variant="outline" size="sm" onClick={exportPdf} className="h-10">
        {puedeExportar ? <FileText size={14} /> : <Lock size={14} />}
        {t('venue.stats.exportPdf')}
      </PartyButton>
      {!puedeExportar && <span className="text-caption text-party-gray">{t('venue.stats.exportBusiness')}</span>}
    </div>
  );

  return (
    <div className="min-h-screen bg-background">
      {/* ======================================================= cabecera */}
      <header className="pt-safe sticky top-0 z-30 bg-card">
        {/* ---- móvil ---- */}
        <div className="flex h-16 items-center justify-between gap-3 px-4 lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-party-primary font-display text-sm font-black text-ink">
              {iniciales(currentVenue.name)}
            </span>
            <span className="truncate font-display text-title-card">{currentVenue.name}</span>
            {nombrePlan && (
              <span className="shrink-0 rounded-full bg-party-primary px-2 py-0.5 text-[10px] font-extrabold uppercase text-ink">
                {plan?.status === 'trialing' ? t('venue.planChipTrial', { plan: nombrePlan }) : t('venue.planChip', { plan: nombrePlan })}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {puedeDifundir && (
              <button
                type="button"
                onClick={() => setDrawer('broadcast')}
                aria-label={t('venue.broadcast.title')}
                className="press flex h-9 w-9 items-center justify-center rounded-full bg-surface-high"
              >
                <Megaphone size={17} />
              </button>
            )}
          </div>
        </div>

        {/* ---- escritorio ---- */}
        <div className="hidden h-16 items-center justify-between gap-6 border-b border-white/[0.06] px-6 lg:flex">
          <div className="flex min-w-0 items-center gap-5">
            <div className="flex items-center gap-2.5">
              <VybeMark size={34} />
              <div className="leading-tight">
                <p className="flex items-center gap-2 font-display text-headline-md">
                  Fiestea
                  <span className="rounded bg-party-primary px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-ink">
                    Venue Suite
                  </span>
                </p>
                <p className="text-caption text-party-gray">{t('venue.suiteTagline')}</p>
              </div>
            </div>
            <span className="h-8 w-px bg-white/10" />
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate font-display text-title-card">
                {currentVenue.name}
                {currentVenue.city ? ` · ${currentVenue.city}` : ''}
              </span>
              {nombrePlan && (
                <span className="rounded-full bg-party-primary px-2 py-0.5 text-[10px] font-extrabold uppercase text-ink">
                  {plan?.status === 'trialing' ? t('venue.planChipTrial', { plan: nombrePlan }) : t('venue.planChip', { plan: nombrePlan })}
                </span>
              )}
            </div>
            <div className="min-w-0 rounded-full bg-surface px-3 py-1.5">{franjaDirecto}</div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            {puedeDifundir && (
              <button
                type="button"
                onClick={() => setDrawer('broadcast')}
                className="press flex h-9 items-center gap-2 rounded-full bg-surface-high px-3 text-caption"
              >
                <Megaphone size={15} className="text-party-primary" />
                {t('venue.broadcastShort')}
              </button>
            )}
            <LanguageSwitcher />
            {/* La cuenta: lo que no es una sección del panel. */}
            <DropdownMenu>
              <DropdownMenuTrigger className="press flex items-center gap-3 rounded-full py-1 pl-3 pr-1 hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="text-right leading-tight">
                  <span className="block font-display text-title-card">{currentVenue.email}</span>
                  <span className="block text-caption text-party-gray">
                    {role ? t(`venue.team.roles.${role}`) : t('venue.myVenue')}
                  </span>
                </span>
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-party-primary font-display text-sm font-black text-ink">
                  {iniciales(currentVenue.name)}
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                {planEnMenu && esPropietario && !sinPagosDeNegocio() && (
                  <DropdownMenuItem onClick={() => goTo('plan')}>
                    <CreditCard size={15} className="mr-2" />
                    {t('venue.nav.plan')}
                  </DropdownMenuItem>
                )}
                {extrasCuenta.map((item) => (
                  <DropdownMenuItem key={item.label} onClick={item.onClick}>
                    <item.icon size={15} className="mr-2" />
                    {item.label}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => void handleLogout()} className="text-destructive focus:text-destructive">
                  <LogOut size={15} className="mr-2" />
                  {t('venue.exit')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* ---- móvil: la sección en curso abre el desplegable con todas ---- */}
        <div className="px-3 pb-2 lg:hidden">
          <button
            type="button"
            onClick={() => setDrawer('menu')}
            aria-label={t('venue.menu')}
            aria-haspopup="dialog"
            className="press flex h-11 w-full items-center gap-2.5 rounded-xl bg-surface-high px-3 text-left"
          >
            {seccionActual && <seccionActual.icon size={17} className="shrink-0 text-party-primary" />}
            <span className="flex-1 truncate font-display text-title-card">{seccionActual?.label}</span>
            <Menu size={18} className="shrink-0 text-party-gray" />
          </button>
        </div>
        <nav className="no-scrollbar hidden gap-1 overflow-x-auto px-6 py-2 lg:flex">
          {desktopTabs.map((tab) => {
            const activa = section === tab.section;
            return (
              <button
                key={tab.section}
                type="button"
                onClick={() => goTo(tab.section)}
                aria-current={activa ? 'page' : undefined}
                className={cn(
                  'press flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-body-sm font-semibold',
                  activa ? 'bg-party-primary text-ink' : 'text-[#C8C6C5] hover:bg-white/[0.04]',
                )}
              >
                <tab.icon size={15} />
                {tab.label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/[0.06] px-4 py-2 lg:hidden">{franjaDirecto}</div>
      </header>

      {/* ======================================================= contenido */}
      <main className="cards-light mx-auto max-w-[1200px] space-y-4 px-4 pb-28 pt-4 lg:px-8 lg:pt-6">
        {!currentVenue.isVerified && (
          <div className="flex gap-3 rounded-2xl bg-destructive/15 p-4">
            <AlertTriangle size={20} className="mt-0.5 shrink-0 text-destructive" />
            <div>
              <p className="font-display text-title-card">{t('venue.pendingTitle')}</p>
              <p className="text-body-sm text-party-gray">{t('venue.pendingBody')}</p>
            </div>
          </div>
        )}

        {/* Las alertas se atienden en Puerta; desde cualquier otra sección, una
            franja roja lleva allí. */}
        {section !== 'door' && <VenueSosStrip sos={sos} onOpen={() => goTo('door')} />}

        {/* ------------------------------------------------------------ QR */}
        {section === 'qr' && (
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-12">{picker}</div>
            <div className="lg:col-span-7">
              <VenueQRCode eventId={workingEventId} onCodeGenerated={loadStats} />
            </div>
            <div className="space-y-4 lg:col-span-5">
              <div className="grid grid-cols-2 gap-3">
                <div className="surface-light rounded-2xl p-4">
                  <p className="text-caption uppercase tracking-wide text-party-gray">{t('venue.stats.checkIns')}</p>
                  <p className="font-display text-headline-xl tabular">{isLoadingStats ? '—' : stats.scans}</p>
                </div>
                <div className="surface-light rounded-2xl p-4">
                  <p className="text-caption uppercase tracking-wide text-party-gray">{t('venue.stats.activeUsers')}</p>
                  <p className="font-display text-headline-xl tabular">{isLoadingStats ? '—' : stats.activeUsers}</p>
                </div>
              </div>
              <ConfigCard />
            </div>
          </div>
        )}

        {/* --------------------------------------------------------- puerta */}
        {section === 'door' && picker}
        {/* Las peticiones de ayuda van dentro de la puerta, en su columna de
            resumen (a la derecha en escritorio). Sin evento, arriba. */}
        {section === 'door' && puede('door') && !workingEventId && <VenueSosAlerts sos={sos} />}
        {section === 'door' &&
          (workingEventId ? (
            <VenueDoor
              key={workingEventId}
              eventId={workingEventId}
              venueId={currentVenue.id}
              plan={plan}
              onUpgrade={() => goTo('plan')}
              startsAt={workingEvent?.startDate}
              top={puede('door') ? <VenueSosAlerts sos={sos} /> : null}
            />
          ) : (
            <Vacio icon={DoorOpen} text={t('venue.door.noEvent')} action={() => goTo('events')} actionLabel={t('venue.events.newEvent')} />
          ))}

        {/* -------------------------------------------------------- eventos */}
        {section === 'events' && (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-7">
              <div className="flex items-center justify-between gap-3">
                <h1 className="font-display text-headline-lg lg:text-headline-xl">{t('venue.events.title')}</h1>
                <PartyButton className="hidden lg:inline-flex" onClick={() => setCreating(true)}>
                  <Plus size={16} />
                  {t('venue.events.generate')}
                </PartyButton>
              </div>

              <div className="grid grid-cols-3 gap-1 rounded-xl bg-card p-1">
                {(['live', 'scheduled', 'past'] as const).map((filtro) => (
                  <button
                    key={filtro}
                    type="button"
                    onClick={() => setEventFilter(filtro)}
                    aria-pressed={eventFilter === filtro}
                    className={cn(
                      'press h-9 rounded-lg text-caption font-bold',
                      eventFilter === filtro ? 'bg-party-primary text-ink' : 'text-party-gray',
                    )}
                  >
                    {t(`venue.events.filters.${filtro}`)}
                  </button>
                ))}
              </div>

              {listaEventos.length === 0 ? (
                <Vacio icon={CalendarDays} text={t(`venue.events.empty.${eventFilter}`)} />
              ) : (
                <ul className="stagger space-y-3">
                  {listaEventos.map((event, index) => {
                    const directo =
                      new Date(event.startDate).getTime() <= ahora && new Date(event.endDate).getTime() > ahora;
                    const acabado = new Date(event.endDate).getTime() <= ahora;
                    const fecha = new Date(event.startDate).toLocaleDateString(undefined, {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'short',
                    });

                    const editable = !acabado ? myEvents.find((e) => e.id === event.id) : undefined;
                    return (
                      <li
                        key={event.id}
                        style={{ '--i': Math.min(index, 8) } as React.CSSProperties}
                        onClick={editable ? () => setEditing(editable) : undefined}
                        className={cn(
                          'flex items-center gap-3 rounded-2xl p-3',
                          acabado ? 'bg-[#C8C6C5] text-ink/70' : 'cursor-pointer bg-white text-ink hover:bg-white/90',
                        )}
                      >
                        <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#EDEBFA]">
                          {event.posterUrl ? (
                            <img src={event.posterUrl} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <Music size={20} className="text-ink/30" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                            <span className="max-w-full truncate font-display text-title-card">{event.name}</span>
                            {event.seriesId && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  // Despliega o recoge los días de la serie sin abrir la edición.
                                  e.stopPropagation();
                                  const sid = event.seriesId as string;
                                  setSeriesAbiertas((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(sid)) next.delete(sid);
                                    else next.add(sid);
                                    return next;
                                  });
                                }}
                                aria-expanded={seriesAbiertas.has(event.seriesId)}
                                className="press rounded-full bg-ink/10 px-2 py-0.5 text-caption font-bold text-ink/70"
                              >
                                {t('series.badge')}
                                {event.seriesMore > 0 && ` · +${event.seriesMore}`}
                              </button>
                            )}
                          </p>
                          <p className="truncate text-body-sm text-ink/55">
                            {fecha} · {formatHourRange(event.startDate, event.endDate)}
                          </p>
                          <p className="mt-0.5 flex items-center gap-1 text-caption text-ink/60">
                            <Users size={13} />
                            {acabado
                              ? t('venue.events.cameIn', { count: event.count })
                              : t('venue.events.going', { count: event.count })}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-2">
                          {/* Repetir: los locales hacen la misma fiesta cada
                              semana y así no vuelven a rellenarlo todo. */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const completo = myEvents.find((x) => x.id === event.id);
                              if (completo) setDuplicating(completo);
                            }}
                            className="press flex items-center gap-1 rounded-md bg-black/[0.07] px-2 py-0.5 text-[10px] font-extrabold uppercase text-ink/70"
                          >
                            <CopyPlus size={11} />
                            {t('venue.events.repeat')}
                          </button>
                          <span
                            className={cn(
                              'rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase',
                              directo ? 'bg-party-primary text-ink' : 'bg-black/[0.07] text-ink/70',
                            )}
                          >
                            {t(`venue.events.status.${directo ? 'live' : acabado ? 'past' : 'scheduled'}`)}
                          </span>
                          {!acabado && (
                            <DropdownMenu>
                              <DropdownMenuTrigger
                                onClick={(e) => e.stopPropagation()}
                                aria-label={t('venue.events.options')}
                                className="press flex h-7 w-7 items-center justify-center rounded-full text-ink/50 hover:bg-black/5"
                              >
                                <MoreVertical size={17} />
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                                {editable && (
                                  <DropdownMenuItem onClick={() => setEditing(editable)}>
                                    <Pencil size={15} className="mr-2" />
                                    {t('common.edit')}
                                  </DropdownMenuItem>
                                )}
                                {puedeDifundir && (
                                  <DropdownMenuItem onClick={() => void avisarSeguidores(event.id)}>
                                    <BellRing size={15} className="mr-2" />
                                    {t('venue.followers.notify')}
                                  </DropdownMenuItem>
                                )}
                                {puedeDifundir && !event.featured && (!sinPagosDeNegocio() || boostsIncluidos > 0) && (
                                  <DropdownMenuItem onClick={() => setToBoost({ id: event.id, name: event.name })}>
                                    <Sparkles size={15} className="mr-2" />
                                    {boostsIncluidos > 0 ? (
                                      t('venue.boost.includedLeft')
                                    ) : (
                                      <>
                                        {t('venue.boost.action')}&nbsp;({precioBoost})
                                      </>
                                    )}
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuItem onClick={() => goTo('stats')}>
                                  <BarChart3 size={15} className="mr-2" />
                                  {t('venue.tabs.stats')}
                                </DropdownMenuItem>
                                {event.bookingUrl && (
                                  <DropdownMenuItem onClick={() => void openExternal(event.bookingUrl as string)}>
                                    <ExternalLink size={15} className="mr-2" />
                                    {t('venue.events.bookings')}
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuItem
                                  onClick={() => setToDelete({ id: event.id, name: event.name, seriesId: event.seriesId })}
                                  className="text-destructive focus:text-destructive"
                                >
                                  <Trash2 size={15} className="mr-2" />
                                  {t('common.delete')}
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* En escritorio el formulario vive al lado de la lista; en el móvil
                se abre desde el botón flotante. */}
            <aside className="hidden lg:col-span-5 lg:block">
              <div className="sticky top-40">
                <CreateEventForm withSettings={esPropietario} onCreated={() => void loadAllSummary()} />
              </div>
            </aside>

            <button
              type="button"
              onClick={() => setCreating(true)}
              className="press fixed inset-x-4 bottom-4 z-20 flex h-14 items-center justify-center gap-2 rounded-2xl bg-party-primary font-display text-title-card text-ink shadow-[0_8px_24px_rgba(0,0,0,0.5)] pb-safe lg:hidden"
            >
              <Plus size={18} />
              {t('venue.events.generate')}
            </button>
          </div>
        )}

        {/* -------------------------------------------------- estadísticas */}
        {section === 'stats' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="hidden font-display text-headline-xl lg:block">{t('venue.stats.title')}</h1>
              <div className="flex items-center gap-2">
                <span className="text-body-sm text-party-gray">{t('venue.stats.period')}</span>
                {PERIODS.map((period) => (
                  <button
                    key={period}
                    type="button"
                    onClick={() => setStatsPeriod(period)}
                    aria-pressed={statsPeriod === period}
                    className={cn(
                      'press h-8 rounded-full px-3 text-caption font-bold',
                      statsPeriod === period ? 'bg-party-primary text-ink' : 'bg-card text-[#C8C6C5]',
                    )}
                  >
                    {t(`venue.stats.periods.${period}`)}
                  </button>
                ))}
              </div>
            </div>

            {isLoadingStats ? (
              <div className="flex justify-center py-10">
                <Loader2 className="h-6 w-6 animate-spin text-party-primary" />
              </div>
            ) : (
              // Como Control de puerta: en escritorio, lo de cada noche (evento,
              // curva de entrada y análisis) a la izquierda, al 70 %, y el
              // resumen del periodo a la derecha, al 30 %. En el móvil, uno
              // debajo de otro, con el resumen arriba.
              <div className="space-y-4 lg:grid lg:grid-cols-10 lg:items-start lg:gap-5 lg:space-y-0">
                <aside className="space-y-4 lg:order-last lg:col-span-3">
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { label: t('venue.stats.totalCheckIns'), value: stats.scans },
                    { label: t('venue.stats.activeUsers'), value: stats.activeUsers },
                    { label: t('venue.stats.eventsCreated'), value: stats.eventsCount },
                    { label: t('venue.stats.avgAttendance'), value: stats.avgAttendance },
                  ].map((item) => (
                    <div key={item.label} className="surface-light rounded-2xl p-4">
                      <p className="text-caption uppercase tracking-wide text-party-gray">{item.label}</p>
                      <p className="font-display text-headline-xl tabular">{item.value}</p>
                    </div>
                  ))}
                </div>

                {followers && (
                  <div className="surface-light flex items-center gap-4 rounded-2xl p-4">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-party-primary text-ink">
                      <Heart size={22} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-caption uppercase tracking-wide text-party-gray">{t('venue.followers.title')}</p>
                      <p className="font-display text-headline-lg tabular">
                        {followers.total}
                        {followers.lastWeek > 0 && (
                          <span className="ml-2 text-body-sm font-bold text-emerald-600">
                            {t('venue.followers.thisWeek', { count: followers.lastWeek })}
                          </span>
                        )}
                      </p>
                      <p className="text-caption text-party-gray">{t('venue.followers.hint')}</p>
                    </div>
                  </div>
                )}

                {/* Lo que opinan los clientes (Pro y Business). */}
                <VenueRatings plan={plan} />
                </aside>

                <div className="min-w-0 space-y-4 lg:col-span-7">
                {summary.length > 0 ? (
                  <>
                    {selectorEvento}
                    {/* Embudo por evento: un local paga por saber a qué hora se llena. */}
                    {selectedEventId && (
                      <div className="grid gap-4 lg:grid-cols-12">
                        <div className="lg:col-span-12">
                          <EventFunnel eventId={selectedEventId} />
                        </div>
                      </div>
                    )}
                    {selectedEventId && (
                      <VenueInsights
                        eventId={selectedEventId}
                        venueId={currentVenue.id}
                        plan={plan}
                        onUpgrade={() => goTo('plan')}
                      />
                    )}
                  </>
                ) : (
                  <Vacio icon={BarChart3} text={t('venue.stats.empty')} />
                )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ------------------------------------------------ promos y equipo */}
        {section === 'promos' && (
          <div className="space-y-4">
            {picker}
            {workingEvent ? (
              <VenuePromotions
                key={workingEvent.id}
                event={workingEvent}
                venueId={currentVenue.id}
                plan={plan}
                onUpgrade={() => goTo('plan')}
              />
            ) : (
              <Vacio icon={Tag} text={t('venue.door.noEvent')} />
            )}
          </div>
        )}

        {/* ------------------------------------------------------- ventas */}
        {section === 'sales' && <VenueSales events={myEvents} plan={plan} />}

        {/* Negocio: lo que el público ve en su ficha (datos, logo, ubicación,
            descripción y horario) y cuánta gente le sigue, sin nombres. */}
        {section === 'business' && (
          <div className="mx-auto max-w-3xl space-y-4">
            <PanelTabs
              tabs={[
                { id: 'profile', label: t('venue.business.tabs.profile') },
                { id: 'socials', label: t('venue.business.tabs.socials') },
                { id: 'page', label: t('venue.business.tabs.page') },
              ]}
              value={pestanaNegocio}
              onChange={(v) => setPestanaNegocio(v as PestanaNegocio)}
            />
            {pestanaNegocio === 'profile' && followers && (
              <div className="surface-light flex items-center gap-4 rounded-2xl p-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-party-primary text-ink">
                  <Heart size={22} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-caption uppercase tracking-wide text-party-gray">{t('venue.followers.title')}</p>
                  <p className="font-display text-headline-lg tabular">
                    {followers.total}
                    {followers.lastWeek > 0 && (
                      <span className="ml-2 text-body-sm font-bold text-emerald-600">
                        {t('venue.followers.thisWeek', { count: followers.lastWeek })}
                      </span>
                    )}
                  </p>
                  <p className="text-caption text-party-gray">{t('venue.followers.private')}</p>
                </div>
              </div>
            )}
            {pestanaNegocio === 'profile' && <VenueBusinessProfile venueId={currentVenue.id} part="profile" />}
            {pestanaNegocio === 'socials' && <VenueBusinessProfile venueId={currentVenue.id} part="socials" />}
            {pestanaNegocio === 'page' && <VenueProfileForm venueId={currentVenue.id} />}
          </div>
        )}

        {section === 'team' && (
          <div>
            <VenueTeam
              venueId={currentVenue.id}
              role={papel}
              events={myEvents}
              canCommission={plan !== null && planHas(plan.plan, 'commissions')}
            />
          </div>
        )}

        {/* ------------------------------------------------------ ajustes */}
        {/* Los ajustes de cada fiesta (Flechazo, recuento, % hombres y mujeres,
            lista), con las pestañas por evento de Puerta. Sólo el propietario. */}
        {section === 'settings' && puede('settings') && (
          <div className="mx-auto max-w-2xl space-y-4">
            {picker}
            {workingEventId ? (
              <EventLiveSettings key={`ajustes-${workingEventId}`} eventId={workingEventId} />
            ) : (
              <Vacio
                icon={SlidersHorizontal}
                text={t('venue.door.noEvent')}
                action={() => goTo('events')}
                actionLabel={t('venue.events.newEvent')}
              />
            )}
          </div>
        )}

        {section === 'plan' && <VenuePlan plan={plan} onUpgrade={() => goTo('plan')} />}
      </main>

      {/* ============================================ panel lateral y hojas */}
      <Sheet open={drawer === 'menu'} onOpenChange={(open) => setDrawer(open ? 'menu' : null)}>
        <SheetContent side="left" className="flex w-[280px] flex-col bg-card p-0 sm:max-w-[280px]">
          <SheetHeader className="flex-row items-center gap-3 space-y-0 border-b border-white/[0.06] p-5 text-left">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-party-primary font-display font-black text-ink">
              {iniciales(currentVenue.name)}
            </span>
            <div className="min-w-0">
              <SheetTitle className="truncate text-title-card">{currentVenue.name}</SheetTitle>
              <SheetDescription className="truncate text-caption">{currentVenue.email}</SheetDescription>
            </div>
          </SheetHeader>

          {/* Sólo en el móvil: en escritorio están las pestañas y el menú de la cuenta. */}
          <nav className="flex-1 space-y-0.5 overflow-y-auto p-3">
            {secciones.map((tab) => {
              const activa = section === tab.section;
              return (
                <button
                  key={tab.section}
                  type="button"
                  onClick={() => goTo(tab.section)}
                  aria-current={activa ? 'page' : undefined}
                  className={cn(
                    'press flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-body-md',
                    activa ? 'bg-party-primary font-semibold text-ink' : 'text-[#C8C6C5] hover:bg-surface-high hover:text-foreground',
                  )}
                >
                  <tab.icon size={18} />
                  {tab.label}
                </button>
              );
            })}
            <div className="my-2 h-px bg-white/[0.06]" />
            {extrasCuenta.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={item.onClick}
                className="press flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-body-md text-[#C8C6C5] hover:bg-surface-high hover:text-foreground"
              >
                <item.icon size={18} />
                {item.label}
              </button>
            ))}
            <div className="flex items-center justify-between rounded-xl px-3 py-2 text-body-md text-[#C8C6C5]">
              {t('common.language')}
              <LanguageSwitcher />
            </div>
          </nav>

          <div className="border-t border-white/[0.06] p-3">
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="press flex h-12 w-full items-center gap-3 rounded-xl px-3 text-body-md font-semibold text-destructive hover:bg-destructive/10"
            >
              <LogOut size={18} />
              {t('venue.exit')}
            </button>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet
        open={drawer === 'documents' || drawer === 'broadcast'}
        onOpenChange={(open) => !open && setDrawer(null)}
      >
        {/* En escritorio, a toda la altura de la pantalla y sin barra de
            desplazamiento (se sigue pudiendo bajar con la rueda o el dedo). */}
        <SheetContent side="bottom" className="cards-light no-scrollbar max-h-[88vh] overflow-y-auto lg:inset-x-auto lg:inset-y-0 lg:right-0 lg:h-full lg:max-h-none lg:w-[440px] lg:rounded-none lg:rounded-l-3xl">
          <SheetHeader className="mb-4 text-left">
            <SheetTitle>
              {drawer === 'documents' ? t('venue.drawer.documents') : t('venue.broadcast.title')}
            </SheetTitle>
          </SheetHeader>
          {drawer === 'documents' && <VenueDocuments />}
          {/* Sin evento el aviso sería global, que sólo puede enviar
              administración: se usa el evento con el que se está trabajando. */}
          {drawer === 'broadcast' &&
            (workingEventId ? (
              <VenueBroadcast
                eventId={workingEventId}
                venueId={currentVenue.id}
                audiences={{ plan, onUpgrade: () => goTo('plan') }}
              />
            ) : (
              <p className="py-6 text-center text-body-sm text-party-gray">{t('venue.door.noEvent')}</p>
            ))}
        </SheetContent>
      </Sheet>

      {puedeDifundir && <VenueWeeklyReport open={reportOpen} onOpenChange={setReportOpen} />}

      <BugReportDialog open={bugAbierto} onOpenChange={setBugAbierto} />

      {tourAbierto && (
        <Suspense fallback={null}>
          <VenueTour onClose={cerrarTour} />
        </Suspense>
      )}

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-[20px] border-0 bg-white p-0 text-ink [&>button]:hidden">
          <DialogHeader className="sr-only">
            <DialogTitle>{t('venue.events.editEvent')}</DialogTitle>
          </DialogHeader>
          {editing && (
            <CreateEventForm
              key={editing.id}
              event={editing}
              onClose={() => setEditing(null)}
              onCreated={() => {
                setEditing(null);
                void loadAllSummary();
              }}
            />
          )}
          {editing && esPropietario && (
            <div className="px-5 pb-5">
              <EventLiveSettings eventId={editing.id} className="border border-black/[0.08]" />
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="max-h-[90vh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-[20px] border-0 bg-white p-0 text-ink [&>button]:hidden">
          <DialogHeader className="sr-only">
            <DialogTitle>{t('venue.events.newEvent')}</DialogTitle>
          </DialogHeader>
          <CreateEventForm
            withSettings={esPropietario}
            onClose={() => setCreating(false)}
            onCreated={() => {
              setCreating(false);
              setEventFilter('scheduled');
              void loadAllSummary();
            }}
          />
        </DialogContent>
      </Dialog>

      {/* Repetir: el mismo formulario con los datos de otra fiesta. */}
      <Dialog open={Boolean(duplicating)} onOpenChange={(open) => !open && setDuplicating(null)}>
        <DialogContent className="max-h-[90vh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-[20px] border-0 bg-white p-0 text-ink [&>button]:hidden">
          <DialogHeader className="sr-only">
            <DialogTitle>{t('venue.events.repeat')}</DialogTitle>
          </DialogHeader>
          {duplicating && (
            <CreateEventForm
              key={`copia-${duplicating.id}`}
              template={duplicating}
              onClose={() => setDuplicating(null)}
              onCreated={() => {
                setDuplicating(null);
                setEventFilter('scheduled');
                void loadAllSummary();
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(toBoost)} onOpenChange={(open) => !open && !boosting && setToBoost(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('venue.boost.title', { name: toBoost?.name ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>
              {boostsIncluidos > 0 ? t('venue.boost.includedBody') : t('venue.boost.body')}
            </AlertDialogDescription>
            {boostsIncluidos === 0 && (
              <p className="flex items-baseline gap-2 font-display text-headline-md">
                {precioBoost}
                {boostRebajado && (
                  <span className="rounded-full bg-party-primary px-2 py-0.5 text-label-pill uppercase text-ink">
                    {t('venue.boost.businessPrice')}
                  </span>
                )}
              </p>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={boosting}>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={boosting}
              onClick={(e) => {
                e.preventDefault();
                void destacar();
              }}
            >
              {boosting
                ? t('venue.plan.opening')
                : boostsIncluidos > 0
                  ? t('venue.boost.useIncluded')
                  : t('venue.boost.pay', { price: formatEuros(boostRebajado ? BOOST_BUSINESS_PRICE : BOOST_PRICE) })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <SeriesDeleteDialog
        event={toDelete?.seriesId ? toDelete : null}
        onClose={() => setToDelete(null)}
        onConfirm={handleDeleteSeries}
      />

      <AlertDialog open={Boolean(toDelete && !toDelete.seriesId)} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('venue.events.deleteTitle', { name: toDelete?.name ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('venue.events.deleteBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDeleteEvent()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Alguien de la fiesta pide ayuda: salta en cualquier sección. */}
      <VenueSosAlarm sos={sos} onOpenDoor={() => goTo('door')} />
    </div>
  );
};

/** Estado vacío de una sección del panel. */
const Vacio: React.FC<{
  icon: typeof QrCode;
  text: string;
  action?: () => void;
  actionLabel?: string;
}> = ({ icon: Icon, text, action, actionLabel }) => (
  <div className="flex flex-col items-center rounded-2xl bg-card px-6 py-12 text-center">
    <Icon size={36} className="mb-3 text-party-primary" />
    <p className="max-w-xs text-body-md text-party-gray">{text}</p>
    {action && actionLabel && (
      <PartyButton size="sm" className="mt-4" onClick={action}>
        {actionLabel}
      </PartyButton>
    )}
  </div>
);

/** Tipo, radio, ubicación y estado del local. */
const ConfigCard = () => {
  const { t } = useTranslation();
  const { currentVenue } = useAppContext();
  if (!currentVenue) return null;

  const filas = [
    { label: t('venue.config.type'), value: t(`venueTypes.${currentVenue.type}`) },
    { label: t('venue.config.radius'), value: `${currentVenue.eventRadius} m` },
    {
      label: t('venue.config.location'),
      value: currentVenue.location ? t('venue.config.locationSet') : t('venue.config.locationUnset'),
    },
  ];

  return (
    <div className="surface-light rounded-2xl p-4">
      <h3 className="mb-3 flex items-center gap-2 font-display text-title-card uppercase">
        <ShieldCheck size={17} />
        {t('venue.config.title')}
      </h3>
      <dl className="divide-y divide-black/[0.06] text-body-sm">
        {filas.map((fila) => (
          <div key={fila.label} className="flex items-center justify-between py-2.5">
            <dt className="text-party-gray">{fila.label}</dt>
            <dd className="font-semibold">{fila.value}</dd>
          </div>
        ))}
        <div className="flex items-center justify-between py-2.5">
          <dt className="text-party-gray">{t('venue.config.status')}</dt>
          <dd
            className={cn(
              'rounded-md px-2 py-0.5 text-caption font-bold',
              currentVenue.isVerified ? 'bg-party-primary text-ink' : 'bg-destructive/15 text-destructive',
            )}
          >
            {currentVenue.isVerified ? t('venue.config.verified') : t('venue.config.pending')}
          </dd>
        </div>
      </dl>
      <p className="mt-2 text-caption text-party-gray">{t('venue.config.contactAdmin')}</p>
    </div>
  );
};

export default VenueDashboardPage;
