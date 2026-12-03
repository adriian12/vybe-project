import { User, Message, Report, ReportType, MatchConnection } from '@/types/user';
import { Venue, VenueType, Event, EventAccess, VenueStats, EventSeries, SeriesDeleteScope } from '@/types/venue';
import { supabase } from '@/integrations/supabase/client';
import { Json, Tables, TablesUpdate } from '@/integrations/supabase/types';
import { calculateDistance } from '@/services/geo';
import { isNative } from '@/services/native';
import { APP_URL } from '@/lib/hosts';
import { safeHttpUrl } from '@/lib/safe-url';
import { cleanLineup, parseLineup } from '@/lib/lineup';
import {
  canonicalPhotoUrl,
  signedPhotoUrl,
  signPhotosOf,
  signPhotosOfOne,
} from '@/services/storage-urls';

/**
 * Código de seis cifras con el generador criptográfico. Con `Math.random()`
 * (xorshift128+) el estado se reconstruye observando unas pocas salidas, y los
 * códigos de acceso siguientes se podían predecir. Se descarta el último tramo
 * incompleto para que el módulo no sesgue el reparto.
 */
const sixDigitCode = (): string => {
  const buf = new Uint32Array(1);
  const limite = Math.floor(0x1_0000_0000 / 900000) * 900000;
  let v = 0;
  do {
    crypto.getRandomValues(buf);
    v = buf[0];
  } while (v >= limite);
  return String(100000 + (v % 900000));
};

type ProfileRow = Tables<'profiles'>;
type EventRow = Tables<'events'>;
type VenueRow = Tables<'venues'>;
type MessageRow = Tables<'messages'>;

/** Mensajes recientes que se cargan al arrancar, entre todas las conversaciones. */
const RECENT_MESSAGES_LIMIT = 200;
/** Tamaño de página al desplazarse hacia atrás dentro de un chat. */
const CONVERSATION_PAGE_SIZE = 50;

export type StorageBucket = 'avatars' | 'event-photos' | 'event-posters' | 'documents' | 'bug-reports';

/** Un error que alguien ha reportado desde Ajustes (lo ve administración). */
export interface BugReport {
  id: string;
  title: string;
  message: string;
  imagePath: string | null;
  context: Record<string, unknown>;
  status: 'pending' | 'resolved' | 'dismissed';
  createdAt: string;
  reporterName: string | null;
  reporterEmail: string | null;
}

/** Sala de las fiestas de Fiestea que un negocio puede pedir como suya. */
export interface HousePlace {
  placeName: string;
  city: string | null;
  upcoming: number;
}

/** Una sala que ya sale en fiestas, con su punto en el mapa (migración 139). */
export interface KnownPlace {
  placeName: string;
  address: string | null;
  city: string | null;
  latitude: number;
  longitude: number;
  events: number;
}

/** Un negocio pide quedarse con las fiestas de una sala (lo valida administración). */
export interface PlaceClaim {
  id: string;
  venueId: string;
  placeName: string;
  upcoming: number;
  total: number;
}

/** Un swipe que ha acabado en match; `superCrush` si alguno de los dos lo dio. */
export interface SwipeMatch {
  superCrush: boolean;
}

/** Error de dominio con un código estable que la UI puede traducir. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Las columnas de `venues` que puede leer cualquier usuario.
 *
 * La tabla ya no deja leer `tax_id`, `documents`, `stripe_account_id`,
 * `stripe_requirements`, `platform_fee_percent` ni `email` (migración 094):
 * con un `select('*')` cualquiera se descargaba el NIF, las rutas de los
 * documentos subidos y la comisión negociada de todos los locales
 * aprobados. El dueño lee su ficha completa por `get_my_venue()` y la
 * administración por `admin_pending_venues()`.
 */
const VENUE_PUBLICO =
  'id, name, is_platform, type, event_radius, city, region, address, latitude, longitude';

/**
 * Columnas de la lista de fiestas (`getEvents`): las que leen las tarjetas, el
 * mapa y los filtros. Con `*` eran 54 columnas y unos 770 KB con 435 fiestas,
 * y en la prueba de carga de noviembre de 2026 era lo único que saturaba el
 * servidor con 100 personas abriendo la app a la vez. La descripción y el
 * line-up no van: la ficha pide su fiesta entera con `getEventById`.
 */
const EVENTO_LISTA =
  'id, name, venue_id, place_name, place_type, external_source, city, region, start_date, end_date, ' +
  'min_age, max_age, theme, dress_code, price, booking_url, poster_url, max_capacity, featured_until, ' +
  'place_slug, slug, requires_location, entry_enabled, entry_method, swipe_enabled, show_headcount, show_gender_split, ' +
  'recurrence, series_id, latitude, longitude, address';

/**
 * Columnas de otra persona que el móvil puede leer (094). Nunca `profiles(*)`:
 * con privilegios por columna, el `*` incluye el teléfono o el correo y
 * PostgREST rechaza la consulta entera. Así se quedaron vacíos los crushes.
 */
const PERFIL_PUBLICO =
  'id, user_id, name, age, bio, photos, avatar, gender, wants, is_verified, face_verified, phone_verified, ' +
  'account_type, is_invisible, languages, plan_tonight, profile_completed_at, role, status, ' +
  'notify_matches, notify_messages';

const profileToUser = (profile: ProfileRow, distance?: number): User => ({
  id: profile.id,
  name: profile.name,
  age: profile.age,
  // Privada: sólo llega en la fila propia (get_my_profile).
  birthDate: (profile as { birth_date?: string | null }).birth_date ?? undefined,
  bio: profile.bio || '',
  photos: profile.photos || [],
  avatar: profile.avatar || undefined,
  email: profile.email || undefined,
  role: profile.role === 'admin' ? 'admin' : 'user',
  staffOnly: Boolean((profile as { staff_only?: boolean }).staff_only),
  isVerified: profile.is_verified,
  isInvisible: profile.is_invisible,
  languages: profile.languages ?? [],
  planTonight: profile.plan_tonight ?? undefined,
  gender: (profile.gender as User['gender']) ?? undefined,
  wants: (profile.wants as User['wants']) ?? 'all',
  accountType: (profile.account_type as User['accountType']) ?? 'vyber',
  profileCompleted: Boolean(profile.profile_completed_at),
  status: profile.status as User['status'],
  notifyMatches: profile.notify_matches,
  notifyMessages: profile.notify_messages,
  eventReminderMinutes: (profile as { event_reminder_minutes?: number }).event_reminder_minutes ?? 120,
  notifyTickets: (profile as { notify_tickets?: boolean }).notify_tickets ?? true,
  phone: profile.phone || undefined,
  phoneVerified: profile.phone_verified,
  faceVerified: profile.face_verified,
  distance,
  location:
    profile.latitude !== null && profile.longitude !== null
      ? { latitude: profile.latitude, longitude: profile.longitude }
      : undefined,
});

const venueRowToVenue = (venue: VenueRow): Venue => ({
  id: venue.id,
  name: venue.name,
  email: venue.email,
  type: venue.type as VenueType,
  isVerified: venue.is_verified,
  verificationStatus: venue.verification_status as Venue['verificationStatus'],
  eventRadius: venue.event_radius,
  phone: venue.phone || undefined,
  taxId: venue.tax_id || undefined,
  postalAddress: venue.address || undefined,
  documents: venue.documents || [],
  createdAt: venue.created_at,
  location:
    venue.latitude !== null && venue.longitude !== null
      ? { latitude: venue.latitude, longitude: venue.longitude }
      : undefined,
});

const dbEventToEvent = (dbEvent: EventRow, venue?: Partial<VenueRow>): Event => ({
  id: dbEvent.id,
  name: dbEvent.name,
  venueId: dbEvent.venue_id,
  venueName: venue?.name,
  byPlatform: venue?.is_platform ?? false,
  placeName: dbEvent.place_name ?? undefined,
  placeType: ((dbEvent as { place_type?: string | null }).place_type ?? undefined) as Event['placeType'],
  externalSource: dbEvent.external_source ?? undefined,
  venueType: venue?.type as VenueType | undefined,
  eventRadius: venue?.event_radius,
  // Las fiestas de administración llevan su propia localidad (migración 072).
  city: dbEvent.city ?? venue?.city ?? undefined,
  region: dbEvent.region ?? venue?.region ?? undefined,
  startDate: dbEvent.start_date,
  endDate: dbEvent.end_date,
  minAge: dbEvent.min_age ?? undefined,
  maxAge: dbEvent.max_age ?? undefined,
  theme: dbEvent.theme ?? undefined,
  dressCode: dbEvent.dress_code ?? undefined,
  price: dbEvent.price !== null ? Number(dbEvent.price) : undefined,
  bookingUrl: safeHttpUrl(dbEvent.booking_url as string | null | undefined),
  posterUrl: dbEvent.poster_url ?? undefined,
  lineup: parseLineup(dbEvent.lineup),
  qrCode: dbEvent.qr_code ?? undefined,
  description: dbEvent.description ?? undefined,
  maxCapacity: dbEvent.max_capacity ?? undefined,
  featuredUntil: dbEvent.featured_until ?? undefined,
  placeSlug: dbEvent.place_slug ?? undefined,
  slug: dbEvent.slug ?? undefined,
  requiresLocation: dbEvent.requires_location ?? true,
  entryEnabled: dbEvent.entry_enabled ?? true,
  // Se entra estando allí y pulsando «Entrar», sin QR: las de Fiestea siempre y
  // las de un negocio que lo elige (150).
  entryByLocation: (venue?.is_platform ?? false) || dbEvent.entry_method === 'location',
  swipeEnabled: dbEvent.swipe_enabled ?? true,
  showHeadcount: dbEvent.show_headcount ?? false,
  showGenderSplit: dbEvent.show_gender_split ?? false,
  recurrence: (dbEvent.recurrence as Event['recurrence']) ?? 'none',
  seriesId: dbEvent.series_id ?? null,
  // La dirección, la del evento si la tiene (migración 082) y si no la del
  // local: la tarjeta de «Cómo llegar» la necesita escrita, no sólo el punto.
  location:
    dbEvent.latitude !== null && dbEvent.longitude !== null
      ? {
          latitude: dbEvent.latitude,
          longitude: dbEvent.longitude,
          address: dbEvent.address ?? venue?.address ?? undefined,
        }
      : venue?.latitude !== null && venue?.latitude !== undefined && venue?.longitude !== null
        ? {
            latitude: venue.latitude,
            longitude: venue.longitude as number,
            address: venue.address ?? undefined,
          }
        : undefined,
});

const dbMessageToMessage = (dbMessage: MessageRow): Message => ({
  id: dbMessage.id,
  senderId: dbMessage.sender_id,
  receiverId: dbMessage.receiver_id,
  content: dbMessage.content,
  read: dbMessage.read,
  createdAt: dbMessage.created_at,
});

/**
 * Pide la revisión automática de una foto de la cola. Un fallo de red cuenta
 * como «no disponible»: la foto no se publica sin revisar.
 */
const moderate = async (
  itemId: string,
  url: string,
): Promise<{ decision: 'approved' | 'rejected' | 'unavailable'; reason?: string }> => {
  try {
    const { data } = await supabase.functions.invoke('moderate-photo', { body: { itemId, url } });
    const result = data as { decision?: string; reason?: string | null } | null;
    if (result?.decision === 'approved') return { decision: 'approved' };
    if (result?.decision === 'rejected') return { decision: 'rejected', reason: result.reason ?? undefined };
  } catch (error) {
    console.error('Automatic moderation unavailable:', error);
  }
  return { decision: 'unavailable', reason: 'unavailable' };
};

/** Tipo de cuenta y cuántos cambios quedan este mes. */
export interface AccountTypeStatus {
  accountType: 'vyber' | 'guest';
  changesUsed: number;
  maxChanges: number;
  /** Cuándo podrá volver a ser vyber, si ahora no puede. */
  nextAllowedAt: string | null;
  /** Le faltan los datos que el registro de invitado no pide. */
  needsProfile: boolean;
}

/** Id de auth del usuario con sesión activa, o null. */
const authUserId = async (): Promise<string | null> => {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
};

/** Id del perfil (tabla profiles) del usuario con sesión activa. */
const currentProfileId = async (): Promise<string | null> => {
  const userId = await authUserId();
  if (!userId) return null;

  const { data } = await supabase.from('profiles').select('id').eq('user_id', userId).maybeSingle();
  return data?.id ?? null;
};

const requireProfileId = async (): Promise<string> => {
  const profileId = await currentProfileId();
  if (!profileId) throw new ApiError('PROFILE_NOT_FOUND', 'No se encontró tu perfil');
  return profileId;
};

/** Traduce los errores que lanza redeem_event_code() a mensajes para el usuario. */
const REDEEM_ERRORS: Record<string, string> = {
  PROFILE_NOT_FOUND: 'No se encontró tu perfil. Vuelve a iniciar sesión.',
  INVALID_CODE: 'El código no es válido o ya ha caducado.',
  VENUE_NOT_VERIFIED: 'El local todavía no está verificado por Fiestea.',
  NO_ACTIVE_EVENT: 'Este local no tiene ningún evento activo ahora mismo.',
  EVENT_ENDED: 'El evento ya ha terminado.',
  TOO_FAR: 'Estás demasiado lejos del evento. Acércate para poder entrar.',
  ENTRY_CLOSED: 'El local ha cerrado la entrada: ya no entra nadie más esta noche.',
  CODE_EXHAUSTED: 'Esta lista ya está completa.',
  EVENT_NOT_STARTED: 'Todavía no ha empezado: podrás entrar una hora antes.',
  LOCATION_REQUIRED: 'Activa la ubicación para entrar.',
  EVENT_WITHOUT_LOCATION: 'Esta fiesta todavía no tiene ubicación.',
  CODE_REQUIRED: 'Para entrar hace falta el código del negocio.',
  LOCATION_IMPRECISE: 'Tu ubicación no es lo bastante precisa. Sal a un sitio abierto o activa el GPS y vuelve a intentarlo.',
  LOCATION_MOCKED: 'Tu móvil está usando una ubicación simulada. Desactívala para entrar.',
  TOO_MANY_ATTEMPTS: 'Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.',
  EXPELLED: 'El negocio te ha retirado el acceso a esta fiesta.',
  ENTRY_DISABLED: 'En esta fiesta no se entra con la app: sólo puedes marcar «Voy a ir».',
};

/** Precisión y si es simulada: el servidor las comprueba al entrar (migración 101). */
export interface EntryLocation {
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  mocked?: boolean;
}

const parseRedeemError = (message: string): ApiError => {
  const code = Object.keys(REDEEM_ERRORS).find((key) => message.includes(key));
  return code
    ? new ApiError(code, REDEEM_ERRORS[code])
    : new ApiError('REDEEM_FAILED', 'No se pudo validar el código. Inténtalo de nuevo.');
};

/** El código de error (`{ error: 'X' }`) que devuelve una Edge Function. */
export const functionErrorCode = async (error: unknown): Promise<string> => {
  const context = (error as { context?: Response } | null)?.context;
  try {
    const body = (await context?.clone().json()) as { error?: string } | undefined;
    if (body?.error) return body.error;
  } catch {
    // Sin cuerpo JSON: error genérico.
  }
  return 'CHECKOUT_FAILED';
};

export const api = {
  // ==========================================================================
  // ACCESO A EVENTOS
  // ==========================================================================

  /**
   * Canjea un código de acceso.
   *
   * Toda la validación (vigencia del código, venue verificado, evento en curso
   * y geocerca) ocurre en el servidor dentro de redeem_event_code(). El cliente
   * ya no puede leer la tabla event_codes ni saltarse la comprobación.
   */
  /**
   * Evento en el que el usuario sigue estando, según el servidor.
   *
   * El check-in vive en `event_attendance`, no en el navegador, así que cerrar
   * sesión o cambiar de teléfono ya no te deja fuera de una fiesta que sigue en
   * marcha.
   */
  getActiveEvent: async (): Promise<EventAccess | null> => {
    const { data, error } = await supabase.rpc('get_my_active_event');
    if (error || !data?.[0]) return null;

    const row = data[0];
    return {
      eventId: row.event_id,
      eventName: row.event_name,
      venueId: row.venue_id,
      venueName: row.venue_name,
      venueType: row.venue_type as VenueType,
      eventRadius: row.event_radius,
      startDate: row.start_date,
      endDate: row.end_date,
      distanceMeters: null,
      photoUrl: await signedPhotoUrl(row.photo_url),
      mode: (row.mode as 'vyber' | 'guest' | null) ?? null,
    };
  },

  /** Tipo de cuenta, cambios usados y cuándo se podrá volver a cambiar. */
  getAccountTypeStatus: async (): Promise<AccountTypeStatus | null> => {
    const { data, error } = await supabase.rpc('my_account_type_status');
    const row = data?.[0];
    if (error || !row) return null;
    return {
      accountType: row.account_type === 'guest' ? 'guest' : 'vyber',
      changesUsed: Number(row.changes_used),
      maxChanges: Number(row.max_changes),
      nextAllowedAt: row.next_allowed_at,
      needsProfile: row.needs_profile,
    };
  },

  /**
   * Cambia el tipo de cuenta. A invitado siempre; a vyber, con el límite del
   * plan y con la ficha de fiester@ rellenada (el género es opcional).
   */
  /** La ficha de fiester@ (migración 075): se rellena una vez al entrar. */
  completeProfile: async (input: {
    age: number;
    /** «AAAA-MM-DD»; si viene, se guarda con `set_my_birth_date` (pone la edad). */
    birthDate?: string;
    /** Opcional (migración 136, Apple 5.1.1(v)): null es «prefiero no decirlo». */
    gender: 'man' | 'woman' | null;
    wants: 'men' | 'women' | 'all';
    planTonight?: string;
    bio?: string;
  }): Promise<void> => {
    const { error } = await supabase.rpc('complete_my_profile', {
      p_age: input.age,
      p_gender: input.gender,
      p_wants: input.wants,
      p_tonight_plan: input.planTonight ?? null,
      p_bio: input.bio ?? null,
    } as never);
    if (error) throw new ApiError('PROFILE_FAILED', 'errors.generic');
    if (input.birthDate) await api.setBirthDate(input.birthDate);
  },

  /** Tu fecha de nacimiento (migración 122): la edad sale de ella. */
  setBirthDate: async (date: string): Promise<number> => {
    const { data, error } = await supabase.rpc('set_my_birth_date' as never, { p_date: date } as never);
    if (error) {
      throw new ApiError(
        error.message.includes('UNDERAGE') ? 'UNDERAGE' : 'BIRTH_DATE_FAILED',
        error.message.includes('UNDERAGE') ? 'profile.birthDate.underage' : 'errors.generic',
      );
    }
    return Number(data);
  },

  setAccountType: async (type: 'vyber' | 'guest'): Promise<void> => {
    const { error } = await supabase.rpc('set_account_type', { p_type: type });
    if (!error) return;

    const code = ['SWITCH_LIMIT', 'PROFILE_INCOMPLETE'].find((k) => error.message.includes(k));
    throw new ApiError(code ?? 'ACCOUNT_TYPE_FAILED', 'errors.generic');
  },

  /** Rellena el género cuando falta. No se puede cambiar una vez puesto. */
  setMyGender: async (gender: 'man' | 'woman'): Promise<void> => {
    const { error } = await supabase.rpc('set_my_gender', { p_gender: gender });
    if (error) throw new ApiError('GENDER_FAILED', 'errors.generic');
  },

  /**
   * Cambia entre vyber e invitado. Al pasar a invitado se borra la foto de
   * esta noche (fichero incluido) y los likes que no llegaron a match.
   */
  setEventMode: async (
    eventId: string,
    mode: 'vyber' | 'guest',
    photoUrl?: string | null,
  ): Promise<void> => {
    const { error } = await supabase.rpc('set_event_mode', { p_event_id: eventId, p_mode: mode });
    if (error) throw new ApiError('MODE_FAILED', 'errors.generic');

    if (mode === 'guest') {
      // La interfaz maneja la URL firmada: se vuelve a la pública para sacar
      // la ruta, o el fichero se quedaría sin borrar.
      const path = api.storagePathFromUrl('event-photos', canonicalPhotoUrl(photoUrl));
      if (path) await api.deleteFile('event-photos', path);
    }
  },

  /** Guarda la foto que la persona se hace al entrar al evento. */
  /**
   * Sale del evento: deja de salir en el tablón y se borra la foto de esa
   * noche, fichero incluido. Los chats con los matches siguen.
   */
  /**
   * Deshace un vybe match: borra la conversación y la conexión, y deja un «no»
   * para que no vuelva a salir ni se rehaga el match solo.
   */
  unmatch: async (otherProfileId: string): Promise<void> => {
    const { error } = await supabase.rpc('unmatch', { p_other: otherProfileId });
    if (error) throw new ApiError('UNMATCH_FAILED', 'errors.generic');
  },

  leaveEvent: async (eventId: string, photoUrl?: string | null): Promise<void> => {
    const { error } = await supabase.rpc('leave_event', { p_event_id: eventId });
    if (error) console.error('Error leaving event:', error);

    const path = api.storagePathFromUrl('event-photos', canonicalPhotoUrl(photoUrl));
    if (path) await api.deleteFile('event-photos', path);
  },

  setEventPhoto: async (eventId: string, photoUrl: string): Promise<void> => {
    const { error } = await supabase.rpc('set_event_photo', {
      p_event_id: eventId,
      p_photo_url: photoUrl,
    });
    if (error) throw new ApiError('EVENT_PHOTO_FAILED', 'errors.generic');
  },

  redeemEventCode: async (
    code: string,
    latitude?: number,
    longitude?: number,
    extra: Pick<EntryLocation, 'accuracy' | 'mocked'> = {},
  ): Promise<EventAccess> => {
    const { data, error } = await supabase.rpc('redeem_event_code', {
      p_code: code,
      p_latitude: latitude ?? null,
      p_longitude: longitude ?? null,
      p_accuracy: extra.accuracy ?? null,
      p_mocked: extra.mocked ?? false,
    } as never);

    if (error) throw parseRedeemError(error.message);
    // Desde la 101 el error llega en `error_code` (así el intento cuenta).
    const row = (data as unknown as unknown[] | null)?.[0] as
      | {
          event_id: string;
          event_name: string;
          venue_id: string;
          venue_name: string;
          venue_type: string;
          event_radius: number;
          start_date: string;
          end_date: string;
          distance_meters: number | null;
          error_code?: string | null;
        }
      | undefined;
    if (row?.error_code) throw parseRedeemError(row.error_code);
    if (!row) throw new ApiError('INVALID_CODE', REDEEM_ERRORS.INVALID_CODE);

    return {
      eventId: row.event_id,
      eventName: row.event_name,
      venueId: row.venue_id,
      venueName: row.venue_name,
      venueType: row.venue_type as VenueType,
      eventRadius: row.event_radius,
      startDate: row.start_date,
      endDate: row.end_date,
      distanceMeters: row.distance_meters,
    };
  },

  /**
   * Fiestas de Fiestea (migración 076): se entra con la ubicación, sin código.
   * El servidor comprueba que la fiesta es de la casa y que estás en su radio.
   */
  enterPlatformEvent: async (
    eventId: string,
    latitude?: number,
    longitude?: number,
    extra: Pick<EntryLocation, 'accuracy' | 'mocked'> = {},
  ): Promise<EventAccess> => {
    const { data, error } = await supabase.rpc('enter_platform_event', {
      p_event_id: eventId,
      p_latitude: latitude ?? null,
      p_longitude: longitude ?? null,
      p_accuracy: extra.accuracy ?? null,
      p_mocked: extra.mocked ?? false,
    } as never);
    if (error) throw parseRedeemError(error.message);
    const row = (data as { event_id: string; event_name: string; venue_id: string; venue_name: string; venue_type: string; event_radius: number; start_date: string; end_date: string; distance_meters: number | null; error_code?: string | null }[] | null)?.[0];
    if (row?.error_code) throw parseRedeemError(row.error_code);
    if (!row) throw new ApiError('NO_ACTIVE_EVENT', REDEEM_ERRORS.NO_ACTIVE_EVENT);
    return {
      eventId: row.event_id,
      eventName: row.event_name,
      venueId: row.venue_id,
      venueName: row.venue_name,
      venueType: row.venue_type as VenueType,
      eventRadius: row.event_radius,
      startDate: row.start_date,
      endDate: row.end_date,
      distanceMeters: row.distance_meters ?? null,
    };
  },

  /** Refresca la asistencia para que el usuario siga contando como presente. */
  heartbeatAttendance: async (eventId: string, location: EntryLocation = {}): Promise<'ok' | 'left' | 'expelled'> => {
    const { data } = await supabase.rpc('heartbeat_event_attendance', {
      p_event_id: eventId,
      p_latitude: location.latitude ?? null,
      p_longitude: location.longitude ?? null,
      p_accuracy: location.accuracy ?? null,
      p_mocked: location.mocked ?? false,
    } as never);
    // Desde la 101: 'left' si te has alejado mucho (o la ubicación es simulada)
    // y 'expelled' si el negocio te ha expulsado tras una denuncia.
    return data === 'left' || data === 'expelled' ? data : 'ok';
  },

  /** Eventos a los que el usuario ha hecho check-in y siguen vigentes. */
  getMyActiveEventIds: async (): Promise<string[]> => {
    const profileId = await currentProfileId();
    if (!profileId) return [];

    const { data } = await supabase
      .from('event_attendance')
      .select('event_id, events!inner(end_date)')
      .eq('profile_id', profileId)
      .gt('events.end_date', new Date().toISOString());

    return (data ?? []).map((row) => row.event_id);
  },

  /** Guarda la última ubicación conocida del usuario. */
  updateLocation: async (latitude: number, longitude: number): Promise<boolean> => {
    const profileId = await currentProfileId();
    if (!profileId) return false;

    const { error } = await supabase
      .from('profiles')
      .update({ latitude, longitude })
      .eq('id', profileId);

    if (error) {
      console.error('Error updating location:', error);
      return false;
    }
    return true;
  },

  calculateDistance,

  // ==========================================================================
  // DESCUBRIMIENTO Y SWIPES
  // ==========================================================================

  getNearbyProfiles: async (
    latitude: number,
    longitude: number,
    radiusMeters = 5000,
    eventId?: string,
  ): Promise<User[]> => {
    const profileId = await currentProfileId();
    if (!profileId) return [];

    const { data, error } = await supabase.rpc('get_nearby_profiles', {
      p_user_id: profileId,
      p_latitude: latitude,
      p_longitude: longitude,
      p_radius_meters: radiusMeters,
      p_event_id: eventId ?? null,
    });

    if (error) {
      console.error('Error getting nearby profiles:', error);
      return [];
    }

    return signPhotosOf(
      (data ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        age: p.age,
        bio: p.bio || '',
        photos: p.photos || [],
        avatar: p.avatar || undefined,
        isVerified: p.is_verified,
        distance: Math.round(p.distance_meters),
      })),
    );
  },

  /** Registra un swipe. Devuelve true si ha resultado en match. */
  swipe: async (
    swipedId: string,
    swipeType: 'like' | 'dislike' | 'super_like',
    eventId?: string,
  ): Promise<SwipeMatch | null> => {
    const profileId = await requireProfileId();

    const { error: swipeError } = await supabase.from('swipes').insert({
      swiper_id: profileId,
      swiped_id: swipedId,
      swipe_type: swipeType,
      event_id: eventId ?? null,
    });

    // 23505 = swipe duplicado; no es un fallo real, el usuario ya había pasado.
    if (swipeError && swipeError.message?.includes('NO_SUPERCRUSH')) {
      throw new ApiError('NO_SUPERCRUSH', 'No te quedan supercrush');
    }
    // Sin Premium, 5 me gusta por fiesta (migración 115).
    if (swipeError && swipeError.message?.includes('LIKE_LIMIT')) {
      throw new ApiError('LIKE_LIMIT', 'Has usado tus me gusta de esta fiesta');
    }
    if (swipeError && swipeError.code !== '23505') {
      console.error('Error creating swipe:', swipeError);
      throw new ApiError('SWIPE_FAILED', 'No se pudo registrar tu decisión');
    }

    if (swipeType === 'dislike') return null;

    // El trigger check_match() crea la conexión; sólo comprobamos si existe.
    // `vybe_check` es la que lleva un supercrush de por medio, de quien sea.
    const { data: connection } = await supabase
      .from('connections')
      .select('id, connection_type')
      .or(
        `and(user_id_1.eq.${profileId},user_id_2.eq.${swipedId}),and(user_id_1.eq.${swipedId},user_id_2.eq.${profileId})`,
      )
      .maybeSingle();

    return connection ? { superCrush: connection.connection_type === 'vybe_check' } : null;
  },

  /**
   * Quien te ha dado un supercrush y aún no le has contestado (migración 124),
   * para enseñar su ficha aunque no esté en tu tablón. `null` si no.
   */
  getSupercrushSender: async (profileId: string): Promise<(User & { eventId: string | null }) | null> => {
    const { data, error } = await supabase.rpc('get_supercrush_sender' as never, { p_profile_id: profileId } as never);
    const fila = error ? undefined : ((data as Record<string, unknown>[] | null) ?? [])[0];
    if (!fila) return null;
    const persona = await signPhotosOfOne({
      id: String(fila.id),
      name: String(fila.name ?? ''),
      age: Number(fila.age ?? 0),
      bio: String(fila.bio ?? ''),
      photos: (fila.photos as string[] | null) ?? [],
      avatar: (fila.avatar as string | null) ?? undefined,
      isVerified: Boolean(fila.is_verified),
      interests: (fila.interests as string[] | null) ?? [],
    });
    return { ...persona, eventId: (fila.event_id as string | null) ?? null };
  },

  /** Los me gusta que te quedan en esa fiesta; `null` si no tienes límite. */
  getLikesLeft: async (eventId: string): Promise<number | null> => {
    const { data, error } = await supabase.rpc('my_likes_left' as never, { p_event_id: eventId } as never);
    if (error) return null;
    return typeof data === 'number' ? data : null;
  },

  getMatches: async (): Promise<MatchConnection[]> => {
    const profileId = await currentProfileId();
    if (!profileId) return [];

    const { data: connections, error } = await supabase
      .from('connections')
      .select(
        `
        id,
        user_id_1,
        user_id_2,
        event_id,
        expires_at,
        kept_by_1,
        kept_by_2,
        created_at,
        profile1:profiles!connections_user_id_1_fkey(${PERFIL_PUBLICO}),
        profile2:profiles!connections_user_id_2_fkey(${PERFIL_PUBLICO})
      `,
      )
      .or(`user_id_1.eq.${profileId},user_id_2.eq.${profileId}`)
      .order('created_at', { ascending: false });

    if (error || !connections) {
      if (error) console.error('Error getting matches:', error);
      return [];
    }

    const matches = connections
      .map((conn): MatchConnection | null => {
        const isFirst = conn.user_id_1 === profileId;
        const other = isFirst ? conn.profile2 : conn.profile1;
        if (!other) return null;

        return {
          connectionId: conn.id,
          user: profileToUser(other as ProfileRow),
          eventId: conn.event_id ?? undefined,
          expiresAt: conn.expires_at ?? undefined,
          keptByMe: isFirst ? conn.kept_by_1 : conn.kept_by_2,
          keptByOther: isFirst ? conn.kept_by_2 : conn.kept_by_1,
          createdAt: conn.created_at,
        };
      })
      .filter((c): c is MatchConnection => c !== null);

    await signPhotosOf(matches.map((m) => m.user));
    return matches;
  },

  // ==========================================================================
  // MENSAJES
  // ==========================================================================

  /**
   * Últimos mensajes de todas las conversaciones.
   *
   * Antes se traía el historial completo del usuario en cada arranque, sin
   * paginar: con muchas conversaciones activas eso es una consulta enorme.
   * Ahora se limita y el detalle se carga al abrir cada chat.
   */
  getMessages: async (limit = RECENT_MESSAGES_LIMIT): Promise<Record<string, Message[]>> => {
    const profileId = await currentProfileId();
    if (!profileId) return {};

    const { data: messages, error } = await supabase
      .from('messages')
      .select('*')
      .or(`sender_id.eq.${profileId},receiver_id.eq.${profileId}`)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error || !messages) {
      if (error) console.error('Error getting messages:', error);
      return {};
    }

    return messages.reverse().reduce<Record<string, Message[]>>((grouped, msg) => {
      const otherUserId = msg.sender_id === profileId ? msg.receiver_id : msg.sender_id;
      (grouped[otherUserId] ??= []).push(dbMessageToMessage(msg));
      return grouped;
    }, {});
  },

  /** Página de una conversación concreta, de la más reciente hacia atrás. */
  getConversation: async (
    otherProfileId: string,
    options: { before?: string; limit?: number } = {},
  ): Promise<{ messages: Message[]; hasMore: boolean }> => {
    const profileId = await currentProfileId();
    if (!profileId) return { messages: [], hasMore: false };

    const limit = options.limit ?? CONVERSATION_PAGE_SIZE;

    let query = supabase
      .from('messages')
      .select('*')
      .or(
        `and(sender_id.eq.${profileId},receiver_id.eq.${otherProfileId}),and(sender_id.eq.${otherProfileId},receiver_id.eq.${profileId})`,
      )
      .order('created_at', { ascending: false })
      .limit(limit + 1);

    if (options.before) query = query.lt('created_at', options.before);

    const { data, error } = await query;
    if (error || !data) return { messages: [], hasMore: false };

    const hasMore = data.length > limit;
    const page = hasMore ? data.slice(0, limit) : data;

    return { messages: page.reverse().map(dbMessageToMessage), hasMore };
  },

  sendMessage: async (receiverId: string, content: string): Promise<Message> => {
    const profileId = await requireProfileId();

    const { data, error } = await supabase
      .from('messages')
      .insert({ sender_id: profileId, receiver_id: receiverId, content: content.trim() })
      .select()
      .single();

    if (error || !data) {
      console.error('Error sending message:', error);
      throw new ApiError('SEND_FAILED', 'No se pudo enviar el mensaje');
    }

    return dbMessageToMessage(data);
  },

  markMessagesAsRead: async (senderId: string): Promise<boolean> => {
    const profileId = await currentProfileId();
    if (!profileId) return false;

    const { error } = await supabase
      .from('messages')
      .update({ read: true })
      .eq('sender_id', senderId)
      .eq('receiver_id', profileId)
      .eq('read', false);

    return !error;
  },

  // ==========================================================================
  // PERFIL
  // ==========================================================================

  getCurrentProfile: async (): Promise<User | null> => {
    const userId = await authUserId();
    if (!userId) return null;

    const { data, error } = await supabase.rpc('get_my_profile');
    if (error) {
      console.error('Error getting current profile:', error);
      return null;
    }
    const profile = (Array.isArray(data) ? data[0] : data) as ProfileRow | null;
    return profile ? signPhotosOfOne(profileToUser(profile)) : null;
  },

  updateProfile: async (updates: {
    name?: string;
    age?: number;
    bio?: string;
    photos?: string[];
    avatar?: string;
    isInvisible?: boolean;
    languages?: string[];
    planTonight?: string;
    locale?: string;
    /** `gender` no está aquí a propósito: la base de datos impide cambiarlo. */
    wants?: 'men' | 'women' | 'all';
    /** 0, 60, 120 o 240 (la base de datos no admite otros). */
    eventReminderMinutes?: number;
    notifyTickets?: boolean;
  }): Promise<User | null> => {
    const profileId = await requireProfileId();

    const payload: TablesUpdate<'profiles'> = {};
    if (updates.name !== undefined) payload.name = updates.name;
    if (updates.age !== undefined) payload.age = updates.age;
    if (updates.bio !== undefined) payload.bio = updates.bio;
    // La pantalla maneja URLs firmadas; lo que se guarda es la forma pública. Sin
    // esto, el disparador de `profiles` rechazaría el avatar en silencio (no
    // coincidiría con ninguna foto guardada).
    if (updates.photos !== undefined) payload.photos = updates.photos.map(canonicalPhotoUrl);
    if (updates.avatar !== undefined) payload.avatar = updates.avatar ? canonicalPhotoUrl(updates.avatar) : updates.avatar;
    if (updates.isInvisible !== undefined) payload.is_invisible = updates.isInvisible;
    if (updates.languages !== undefined) payload.languages = updates.languages;
    if (updates.wants !== undefined) payload.wants = updates.wants;
    if (updates.planTonight !== undefined) payload.plan_tonight = updates.planTonight;
    if (updates.locale !== undefined) payload.locale = updates.locale;
    if (updates.eventReminderMinutes !== undefined) {
      // Columna de la migración 129, aún no está en los tipos generados.
      (payload as Record<string, unknown>).event_reminder_minutes = updates.eventReminderMinutes;
    }
    if (updates.notifyTickets !== undefined) {
      (payload as Record<string, unknown>).notify_tickets = updates.notifyTickets;
    }

    const { error } = await supabase.from('profiles').update(payload).eq('id', profileId);

    if (error) {
      console.error('Error updating profile:', error);
      throw new ApiError('UPDATE_FAILED', 'No se pudo guardar tu perfil');
    }

    return api.getCurrentProfile();
  },

  /**
   * Un perfil queda verificado cuando tiene al menos una foto tomada en el
   * momento y ha pasado la verificación facial. Sólo los perfiles verificados
   * aparecen en el descubrimiento.
   */
  refreshVerificationStatus: async (): Promise<boolean> => {
    // La regla vive en la base de datos y la columna está protegida contra
    // escrituras del navegador: si la decidiera aquí, cualquiera podría
    // marcarse como verificado desde la consola con la anon key.
    const { data, error } = await supabase.rpc('recompute_my_verification');

    if (error) {
      console.error('Error recomputing verification:', error);
      return false;
    }

    return data === true;
  },

  // ==========================================================================
  // SUBIDA DE ARCHIVOS
  // ==========================================================================

  /** Sube un fichero y devuelve su ruta y su URL pública (o firmada si es privado). */
  uploadFile: async (
    bucket: StorageBucket,
    file: Blob,
    fileName: string,
  ): Promise<{ path: string; url: string }> => {
    const userId = await authUserId();
    if (!userId) throw new ApiError('NOT_AUTHENTICATED', 'Debes iniciar sesión');

    // La primera carpeta debe ser el uid: las policies de storage lo exigen.
    const path = `${userId}/${Date.now()}-${fileName}`;

    const { error } = await supabase.storage
      .from(bucket)
      .upload(path, file, { cacheControl: '3600', upsert: false });

    if (error) {
      console.error('Error uploading file:', error);
      throw new ApiError('UPLOAD_FAILED', 'No se pudo subir el archivo');
    }

    if (bucket === 'documents' || bucket === 'bug-reports') {
      const { data: signed } = await supabase.storage
        .from(bucket)
        .createSignedUrl(path, 60 * 60 * 24 * 7);
      return { path, url: signed?.signedUrl ?? path };
    }

    const {
      data: { publicUrl },
    } = supabase.storage.from(bucket).getPublicUrl(path);
    return { path, url: publicUrl };
  },

  /**
   * Enlace temporal para ver un documento de un local.
   *
   * El bucket `documents` es privado, así que la ruta guardada en
   * `venues.documents` no se puede abrir tal cual: hay que firmarla en el
   * momento. Se firma corto —una hora— porque el enlace lo abre administración
   * para mirarlo, no para guardarlo en ningún sitio.
   *
   * Acepta también una URL completa: las altas anteriores a este cambio
   * guardaban la URL firmada entera en lugar de la ruta.
   */
  signedDocumentUrl: async (pathOrUrl: string): Promise<string | null> => {
    if (pathOrUrl.startsWith('http')) return pathOrUrl;

    const { data, error } = await supabase.storage
      .from('documents')
      .createSignedUrl(pathOrUrl, 60 * 60);

    if (error) {
      console.error('Error signing document url:', error);
      return null;
    }

    return data?.signedUrl ?? null;
  },

  /**
   * Borra el fichero de Storage.
   *
   * Quitar la URL del array de `photos` no bastaba: el bucket es público, así
   * que la foto seguía siendo accesible para siempre con su enlace.
   */
  deleteFile: async (bucket: StorageBucket, path: string): Promise<void> => {
    const { error } = await supabase.storage.from(bucket).remove([path]);
    if (error) console.error('Error deleting file:', error);
  },

  /** Deriva la ruta dentro del bucket a partir de una URL pública. */
  storagePathFromUrl: (bucket: StorageBucket, url: string): string | null => {
    const marker = `/storage/v1/object/public/${bucket}/`;
    const index = url.indexOf(marker);
    if (index === -1) return null;
    return decodeURIComponent(url.slice(index + marker.length).split('?')[0]);
  },

  /**
   * Sube una foto de perfil y la deja en la cola de moderación.
   *
   * Nada llega al perfil sin revisión: antes cualquiera publicaba al instante
   * en un bucket público.
   */
  /**
   * Sube la foto que la persona se hace al entrar al evento.
   *
   * Es la que se ve al deslizar, y por eso no vale la del perfil: la idea es
   * reconocer a alguien por la ropa que lleva esta noche. Pasa por la misma
   * moderación que las del perfil, pero no se añade a `profiles.photos`.
   */
  submitEventPhoto: async (
    eventId: string,
    file: Blob,
  ): Promise<{ published: boolean; reason?: string }> => {
    const profileId = await requireProfileId();
    const { path, url } = await api.uploadFile('event-photos', file, `event-${eventId}.jpg`);

    const { data: item, error } = await supabase
      .from('moderation_queue')
      .insert({ profile_id: profileId, bucket: 'event-photos', path, url, kind: 'event_photo', event_id: eventId })
      .select('id')
      .single();

    if (error || !item) {
      await api.deleteFile('event-photos', path);
      throw new ApiError('MODERATION_FAILED', 'errors.generic');
    }

    // Sólo se publica lo que la revisión automática aprueba. Si no responde,
    // se rechaza en ese momento y se pide repetir: antes se publicaba igual.
    const result = await moderate(item.id, url);
    if (result.decision !== 'approved') {
      // Si la revisión no respondió, el fichero se queda para la revisión
      // manual (los admins reciben aviso); si la rechazó, se borra.
      if (result.decision === 'rejected') await api.deleteFile('event-photos', path);
      return { published: false, reason: result.reason ?? 'unavailable' };
    }

    await api.setEventPhoto(eventId, url);
    return { published: true };
  },

  /** Avatar: la misma revisión automática; si pasa, lo pone el servidor. */
  submitAvatarForReview: async (file: Blob): Promise<{ published: boolean; reason?: string }> => {
    const profileId = await requireProfileId();
    const { path, url } = await api.uploadFile('avatars', file, 'avatar.jpg');

    const { data: item, error } = await supabase
      .from('moderation_queue')
      .insert({ profile_id: profileId, bucket: 'avatars', path, url, kind: 'avatar' })
      .select('id')
      .single();

    if (error || !item) {
      await api.deleteFile('avatars', path);
      throw new ApiError('MODERATION_FAILED', 'errors.generic');
    }

    const result = await moderate(item.id, url);
    if (result.decision === 'approved') return { published: true };

    if (result.decision === 'rejected') await api.deleteFile('avatars', path);
    return { published: false, reason: result.reason ?? 'unavailable' };
  },

  submitPhotoForReview: async (
    file: Blob,
    fileName: string,
  ): Promise<{ published: boolean; reason?: string }> => {
    const profileId = await requireProfileId();
    const { path, url } = await api.uploadFile('event-photos', file, fileName);

    const { data: item, error } = await supabase
      .from('moderation_queue')
      .insert({ profile_id: profileId, bucket: 'event-photos', path, url, kind: 'photo' })
      .select('id')
      .single();

    if (error || !item) {
      await api.deleteFile('event-photos', path);
      throw new ApiError('MODERATION_FAILED', 'No se pudo enviar la foto a revisión');
    }

    // La revisión es automática y decide al momento: nadie puede revisar a
    // mano a todo el mundo en tiempo real. Si no responde, la foto no se
    // publica y se pide repetirla (antes se quedaba pendiente sin aviso).
    const result = await moderate(item.id, url);
    if (result.decision === 'approved') return { published: true };

    if (result.decision === 'rejected') await api.deleteFile('event-photos', path);
    return { published: false, reason: result.reason ?? 'unavailable' };
  },

  /** Fotos del usuario pendientes de aprobación. */
  getPendingPhotoCount: async (): Promise<number> => {
    const profileId = await currentProfileId();
    if (!profileId) return 0;

    const { count } = await supabase
      .from('moderation_queue')
      .select('id', { count: 'exact', head: true })
      .eq('profile_id', profileId)
      .eq('status', 'pending');

    return count ?? 0;
  },

  /** Quita una foto del perfil y borra también el fichero. */
  removePhoto: async (firmada: string): Promise<User | null> => {
    const profileId = await requireProfileId();
    // Lo guardado es la URL pública; la pantalla trae la firmada.
    const photoUrl = canonicalPhotoUrl(firmada);

    const { data: profile } = await supabase
      .from('profiles')
      .select('photos, avatar')
      .eq('id', profileId)
      .maybeSingle();

    if (!profile) return null;

    const photos = (profile.photos ?? []).filter((p) => p !== photoUrl);
    const avatar = profile.avatar === photoUrl ? (photos[0] ?? null) : profile.avatar;

    const { data, error } = await supabase
      .from('profiles')
      .update({ photos, avatar })
      .eq('id', profileId)
      .select('id')
      .single();

    if (error || !data) throw new ApiError('UPDATE_FAILED', 'No se pudo eliminar la foto');

    const path = api.storagePathFromUrl('event-photos', photoUrl)
      ?? api.storagePathFromUrl('avatars', photoUrl);
    if (path) {
      await api.deleteFile(photoUrl.includes('/avatars/') ? 'avatars' : 'event-photos', path);
    }

    return api.getCurrentProfile();
  },

  /** Convierte un data URL de canvas en Blob para poder subirlo. */
  dataUrlToBlob: async (dataUrl: string): Promise<Blob> => {
    const response = await fetch(dataUrl);
    return response.blob();
  },

  // ==========================================================================
  // VERIFICACIÓN
  // ==========================================================================

  /**
   * Marca la verificación facial como superada y guarda la selfie.
   *
   * La comprobación de que hay una cara real la hace el componente
   * FaceVerification en el cliente (FaceDetector API cuando está disponible).
   * Si se configura VITE_FACE_VERIFICATION_URL, la imagen se envía además a ese
   * servicio externo y su veredicto es el que manda.
   */
  /**
   * Verificación facial.
   *
   * La decisión la toma el servidor: la foto entra en la cola de moderación y
   * `moderate-photo` la manda a Sightengine, que dice cuántas caras hay. Si hay
   * exactamente una y no hay nada que rechazar, esa función —y sólo ella,
   * porque corre con la clave de servicio— marca `face_verified`.
   *
   * Antes el navegador decidía y escribía la columna. La comprobación de cara
   * que hacía era la del propio navegador, así que saltársela era una línea en
   * la consola; y aunque el servicio externo dijera que no, bastaba con
   * escribir la columna a mano.
   */
  verifyFace: async (imageDataUrl: string): Promise<boolean> => {
    const profileId = await requireProfileId();
    const blob = await api.dataUrlToBlob(imageDataUrl);

    const { path, url } = await api.uploadFile('event-photos', blob, 'face-verification.jpg');

    const { data: item, error } = await supabase
      .from('moderation_queue')
      .insert({
        profile_id: profileId,
        bucket: 'event-photos',
        path,
        url,
        kind: 'face_verification',
      })
      .select('id')
      .single();

    if (error || !item) {
      await api.deleteFile('event-photos', path);
      throw new ApiError('VERIFY_FAILED', 'No se pudo enviar la verificación');
    }

    const { data } = await supabase.functions.invoke('moderate-photo', {
      body: { itemId: item.id, url },
    });

    const result = data as { decision?: 'approved' | 'rejected'; reason?: string } | null;

    if (result?.decision !== 'approved') {
      // La foto de verificación no se guarda si no sirve: es un documento de
      // identidad de hecho, y no hay razón para conservarlo.
      await api.deleteFile('event-photos', path);
      return false;
    }

    return true;
  },

  /**
   * Pide un código por SMS. El código lo genera y almacena la Edge Function;
   * el cliente nunca lo conoce hasta que llega el mensaje.
   */
  requestPhoneVerification: async (phoneNumber: string): Promise<void> => {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) throw new ApiError('NOT_AUTHENTICATED', 'Debes iniciar sesión');

    const { data, error } = await supabase.functions.invoke('send-sms-verification', {
      body: { phoneNumber },
    });

    if (error) {
      const detail = (data as { error?: string } | null)?.error;
      throw new ApiError('SMS_FAILED', detail ?? 'No se pudo enviar el SMS de verificación');
    }
  },

  /**
   * Comprueba el código del SMS.
   *
   * La comprobación entera ocurre en el servidor. Antes el navegador leía la
   * tabla de códigos, decidía si coincidía y escribía él mismo
   * `phone_verified`: quien supiera usar la consola podía darse el teléfono por
   * verificado sin recibir ningún SMS.
   */
  verifyPhoneCode: async (code: string): Promise<boolean> => {
    const { data, error } = await supabase.rpc('confirm_phone_code', { p_code: code });

    if (error) {
      console.error('Error confirming phone code:', error);
      return false;
    }

    return data === true;
  },

  // ==========================================================================
  // EVENTOS
  // ==========================================================================

  /** Eventos vigentes de locales verificados. */
  getEvents: async (): Promise<Event[]> => {
    // Por páginas: la API devuelve como mucho 1.000 filas por petición, y con
    // fiestas de toda España (Madrid y Barcelona tienen cientos) se cortaba
    // sin avisar. Tope de 10 páginas por si algo se dispara.
    const PAGINA = 1000;
    const desde = new Date().toISOString();
    const events: unknown[] = [];
    for (let pagina = 0; pagina < 10; pagina++) {
      const { data, error } = await supabase
        .from('events')
        .select(`${EVENTO_LISTA}, venues!inner(${VENUE_PUBLICO})`)
        .gt('end_date', desde)
        .order('start_date', { ascending: true })
        .order('id', { ascending: true })
        .range(pagina * PAGINA, pagina * PAGINA + PAGINA - 1);
      if (error) {
        console.error('Error getting events:', error);
        if (pagina === 0) return [];
        break;
      }
      events.push(...(data ?? []));
      if (!data || data.length < PAGINA) break;
    }

    return events.map((row) => {
      const { venues, ...eventRow } = row as EventRow & { venues: VenueRow };
      return dbEventToEvent(eventRow as EventRow, venues);
    });
  },

  /**
   * Fiestas por nombre, en el servidor: la lista del mapa se carga al abrir la
   * app y una fiesta creada después («BIO 200») no salía en el buscador.
   */
  searchEventsByName: async (texto: string): Promise<Event[]> => {
    const q = texto.trim().replace(/[%_,()\\]/g, ' ').trim();
    if (q.length < 3) return [];
    const { data, error } = await supabase
      .from('events')
      .select(`${EVENTO_LISTA}, venues!inner(${VENUE_PUBLICO})`)
      .ilike('name', `%${q}%`)
      .gt('end_date', new Date().toISOString())
      .order('start_date', { ascending: true })
      .limit(5);
    if (error || !data) return [];
    return data.map((row) => {
      const { venues, ...eventRow } = row as unknown as EventRow & { venues: VenueRow };
      return dbEventToEvent(eventRow as EventRow, venues);
    });
  },

  getEventById: async (eventId: string): Promise<Event | null> => {
    const { data, error } = await supabase
      .from('events')
      .select(`*, venues!inner(${VENUE_PUBLICO})`)
      .eq('id', eventId)
      .maybeSingle();

    if (error || !data) return null;

    const { venues, ...eventRow } = data as EventRow & { venues: VenueRow };
    return dbEventToEvent(eventRow as EventRow, venues);
  },

  createEvent: async (eventData: Omit<Event, 'id'>): Promise<Event> => {
    const userId = await authUserId();
    if (!userId) throw new ApiError('NOT_AUTHENTICATED', 'Debes iniciar sesión');

    // Por el id del local y no por la cuenta: así también crea eventos el
    // equipo del local, que entra con su propia cuenta.
    const { data: venue } = await supabase
      .from('venues')
      .select('id, latitude, longitude')
      .eq('id', eventData.venueId)
      .maybeSingle();

    if (!venue) throw new ApiError('VENUE_NOT_FOUND', 'No se encontró tu local');

    const { data, error } = await supabase
      .from('events')
      .insert({
        venue_id: venue.id,
        name: eventData.name,
        description: eventData.description ?? null,
        start_date: eventData.startDate,
        end_date: eventData.endDate,
        latitude: eventData.location?.latitude ?? venue.latitude,
        longitude: eventData.location?.longitude ?? venue.longitude,
        theme: eventData.theme ?? null,
        dress_code: eventData.dressCode ?? null,
        min_age: eventData.minAge ?? null,
        max_age: eventData.maxAge ?? null,
        price: eventData.price ?? null,
        booking_url: safeHttpUrl(eventData.bookingUrl) ?? null,
        poster_url: eventData.posterUrl ?? null,
        max_capacity: eventData.maxCapacity ?? null,
        recurrence: eventData.recurrence ?? 'none',
        lineup: cleanLineup(eventData.lineup ?? []) as unknown as Json,
      })
      .select()
      .single();

    if (error || !data) {
      console.error('Error creating event:', error);
      throw new ApiError('CREATE_EVENT_FAILED', error?.message ?? 'No se pudo crear el evento');
    }

    return dbEventToEvent(data, venue);
  },

  deleteEvent: async (eventId: string): Promise<void> => {
    const { error } = await supabase.from('events').delete().eq('id', eventId);
    if (error) throw new ApiError('DELETE_EVENT_FAILED', 'No se pudo eliminar el evento');
  },

  /**
   * Borra de una serie semanal (157): sólo este día, este y los siguientes o
   * todos los que no han pasado. Sin serie, borra la fiesta sin más.
   */
  deleteEventOccurrences: async (eventId: string, scope: SeriesDeleteScope): Promise<void> => {
    const { error } = await supabase.rpc('delete_event_occurrences' as never, { p_event_id: eventId, p_scope: scope } as never);
    if (error) throw new ApiError('DELETE_EVENT_FAILED', 'No se pudo eliminar el evento');
  },

  /** Repite la fiesta cada semana los días marcados (1 = lunes … 7 = domingo). */
  setEventWeekly: async (eventId: string, days: number[], until: string | null): Promise<string> => {
    const { data, error } = await supabase.rpc('set_event_weekly' as never, {
      p_event_id: eventId,
      p_days: days,
      p_until: until,
    } as never);
    if (error) throw new ApiError('SERIES_FAILED', error.message);
    return String(data ?? '');
  },

  /** Alarga una serie con fecha final `weeks` semanas y crea esos días. Devuelve la nueva final. */
  renewEventSeries: async (eventId: string, weeks: number): Promise<string> => {
    const { data, error } = await supabase.rpc('renew_event_series' as never, { p_event_id: eventId, p_weeks: weeks } as never);
    if (error) throw new ApiError('SERIES_FAILED', error.message);
    return String(data ?? '');
  },

  /** Los días de una serie que empiezan después de `after` (para «este y los siguientes»). */
  getSeriesOccurrencesAfter: async (seriesId: string, after: string): Promise<{ id: string; startDate: string }[]> => {
    const { data, error } = await supabase
      .from('events')
      .select('id, start_date')
      .eq('series_id' as never, seriesId as never)
      .gt('start_date', after)
      .order('start_date');
    if (error) throw new ApiError('SERIES_FAILED', error.message);
    return (data ?? []).map((e) => ({ id: e.id, startDate: e.start_date }));
  },

  /** Días y final de una serie, para enseñar «Cada viernes y sábado». */
  getEventSeries: async (seriesId: string): Promise<EventSeries | null> => {
    const { data } = await supabase
      .from('event_series' as never)
      .select('id, days, until, active')
      .eq('id', seriesId)
      .maybeSingle();
    const fila = data as { id: string; days: number[]; until: string | null; active: boolean } | null;
    return fila ? { id: fila.id, days: fila.days, until: fila.until, active: fila.active } : null;
  },

  // ==========================================================================
  // VENUES
  // ==========================================================================

  getCurrentVenue: async (): Promise<Venue | null> => {
    const userId = await authUserId();
    if (!userId) return null;

    // Por función: la tabla ya no deja leer NIF, documentos ni datos de
    // Stripe, y el panel del dueño sí los necesita.
    const { data, error } = await supabase.rpc('get_my_venue');
    if (error) {
      console.error('Error getting current venue:', error);
      return null;
    }
    const venue = (Array.isArray(data) ? data[0] : data) as VenueRow | null;
    return venue ? venueRowToVenue(venue) : null;
  },

  /**
   * El local del que esta cuenta forma parte como equipo (propietario o
   * Seguridad), con su rol. La RLS de `venues` sólo deja leer la fila al
   * propietario, así que va por una función.
   */
  getMyVenueMembership: async (): Promise<{ role: 'owner' | 'security'; venue: Venue } | null> => {
    const { data, error } = await supabase.rpc('get_my_venue_membership');
    const row = data?.[0];
    if (error || !row?.venue) return null;
    return {
      role: row.role as 'owner' | 'security',
      venue: venueRowToVenue(row.venue as unknown as VenueRow),
    };
  },

  updateVenueLocation: async (latitude: number, longitude: number): Promise<boolean> => {
    const userId = await authUserId();
    if (!userId) return false;

    const { error } = await supabase
      .from('venues')
      .update({ latitude, longitude })
      .eq('venue_id', userId);

    return !error;
  },

  /** Genera un código de acceso para un evento concreto del local. */
  generateEventCode: async (
    venueId: string,
    eventId: string | null,
    expiresAt: Date,
  ): Promise<{ qrCode: string; manualCode: string; expiresAt: string }> => {
    const userId = await authUserId();
    if (!userId) throw new ApiError('NOT_AUTHENTICATED', 'Debes iniciar sesión');

    // Desactiva el código general anterior del mismo evento para que sólo haya
    // uno vivo. Los de relaciones públicas y listas no se tocan: antes se
    // desactivaban también y el RRPP se quedaba sin código a mitad de noche.
    const previous = supabase
      .from('event_codes')
      .update({ active: false })
      .eq('venue_id', venueId)
      .eq('kind', 'general');
    await (eventId ? previous.eq('event_id', eventId) : previous.is('event_id', null));

    // 6 dígitos, con reintento si colisiona con un código ya existente.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const manualCode = sixDigitCode();

      const { error } = await supabase.from('event_codes').insert({
        venue_id: venueId,
        event_id: eventId,
        code: manualCode,
        expires_at: expiresAt.toISOString(),
        active: true,
      });

      if (!error) {
        return {
          qrCode: manualCode,
          manualCode,
          expiresAt: expiresAt.toISOString(),
        };
      }

      if (error.code !== '23505') {
        console.error('Error generating event code:', error);
        throw new ApiError('CODE_FAILED', 'No se pudo generar el código');
      }
    }

    throw new ApiError('CODE_FAILED', 'No se pudo generar un código único');
  },

  /** Código activo del local, si lo hay, para no regenerarlo en cada visita. */
  /** El código general vigente de un evento (o del local, si no se dice evento). */
  /** Cambia un evento: horario, cartel, ubicación y el resto de datos. */
  updateEvent: async (eventId: string, eventData: Omit<Event, 'id'>): Promise<void> => {
    const { error } = await supabase
      .from('events')
      .update({
        name: eventData.name,
        description: eventData.description ?? null,
        start_date: eventData.startDate,
        end_date: eventData.endDate,
        latitude: eventData.location?.latitude ?? null,
        longitude: eventData.location?.longitude ?? null,
        theme: eventData.theme ?? null,
        dress_code: eventData.dressCode ?? null,
        min_age: eventData.minAge ?? null,
        price: eventData.price ?? null,
        booking_url: safeHttpUrl(eventData.bookingUrl) ?? null,
        poster_url: eventData.posterUrl ?? null,
        max_capacity: eventData.maxCapacity ?? null,
        lineup: cleanLineup(eventData.lineup ?? []) as unknown as Json,
      })
      .eq('id', eventId);

    if (error) {
      console.error('Error updating event:', error);
      throw new ApiError('UPDATE_EVENT_FAILED', 'errors.generic');
    }
  },

  getActiveEventCode: async (
    venueId: string,
    eventId?: string | null,
  ): Promise<{ manualCode: string; expiresAt: string; eventId: string | null } | null> => {
    let query = supabase
      .from('event_codes')
      .select('code, expires_at, event_id')
      .eq('venue_id', venueId)
      .eq('kind', 'general')
      .eq('active', true)
      .gt('expires_at', new Date().toISOString());
    if (eventId) query = query.eq('event_id', eventId);

    const { data } = await query.order('created_at', { ascending: false }).limit(1).maybeSingle();

    return data
      ? { manualCode: data.code, expiresAt: data.expires_at, eventId: data.event_id }
      : null;
  },

  getVenueStats: async (venueId: string, since?: Date): Promise<VenueStats> => {
    const { data, error } = await supabase.rpc('get_venue_stats', {
      p_venue_id: venueId,
      p_since: since?.toISOString() ?? null,
    });

    if (error || !data?.[0]) {
      if (error) console.error('Error getting venue stats:', error);
      return { scans: 0, activeUsers: 0, eventsCount: 0, avgAttendance: 0 };
    }

    const row = data[0];
    return {
      scans: Number(row.scans_count),
      activeUsers: Number(row.active_users_count),
      eventsCount: Number(row.events_count),
      avgAttendance: Number(row.avg_attendance),
    };
  },

  getEventStats: async (
    eventId: string,
  ): Promise<{ scans: number; activeUsers: number; matches: number }> => {
    const { data, error } = await supabase.rpc('get_event_stats', { p_event_id: eventId });

    if (error || !data?.[0]) return { scans: 0, activeUsers: 0, matches: 0 };

    return {
      scans: Number(data[0].scans_count),
      activeUsers: Number(data[0].active_users_count),
      matches: Number(data[0].matches_count),
    };
  },

  // ==========================================================================
  // MODERACIÓN
  // ==========================================================================

  reportUser: async (
    reportedId: string,
    reportType: ReportType,
    description?: string,
  ): Promise<boolean> => {
    const profileId = await requireProfileId();

    const { error } = await supabase.from('reports').insert({
      reporter_id: profileId,
      reported_id: reportedId,
      report_type: reportType,
      description: description ?? null,
    });

    if (error) console.error('Error reporting user:', error);
    return !error;
  },

  blockUser: async (blockedId: string): Promise<boolean> => {
    const profileId = await requireProfileId();

    const { error } = await supabase
      .from('blocks')
      .insert({ blocker_id: profileId, blocked_id: blockedId });

    if (error && error.code !== '23505') {
      console.error('Error blocking user:', error);
      return false;
    }

    // Al bloquear se elimina la conexión para que desaparezca del chat.
    await supabase
      .from('connections')
      .delete()
      .or(
        `and(user_id_1.eq.${profileId},user_id_2.eq.${blockedId}),and(user_id_1.eq.${blockedId},user_id_2.eq.${profileId})`,
      );

    return true;
  },

  unblockUser: async (blockedId: string): Promise<boolean> => {
    const profileId = await requireProfileId();
    const { error } = await supabase
      .from('blocks')
      .delete()
      .eq('blocker_id', profileId)
      .eq('blocked_id', blockedId);
    return !error;
  },

  // ==========================================================================
  // ADMINISTRACIÓN
  // ==========================================================================

  isAdmin: async (): Promise<boolean> => {
    const { data, error } = await supabase.rpc('is_admin');
    return !error && data === true;
  },

  getPendingVenues: async (): Promise<Venue[]> => {
    const { data, error } = await supabase.rpc('admin_pending_venues');

    if (error || !data) {
      if (error) console.error('Error getting pending venues:', error);
      return [];
    }

    return (data as unknown as VenueRow[]).map(venueRowToVenue);
  },

  /**
   * Salas de las fiestas de Fiestea (administración, Funout, escáner) que se
   * parecen a lo escrito: el alta de negocio las sugiere para quedarse con
   * ellas. `upcoming` sólo cuenta las que no han pasado.
   */
  searchHousePlaces: async (query: string): Promise<HousePlace[]> => {
    const { data, error } = await supabase.rpc('search_house_places', { p_query: query });
    if (error || !data) return [];
    return data.map((row) => ({ placeName: row.place_name, city: row.city, upcoming: Number(row.upcoming ?? 0) }));
  },

  /** Salas conocidas para el buscador de ubicación al crear una fiesta. */
  searchKnownPlaces: async (query: string): Promise<KnownPlace[]> => {
    const { data, error } = await supabase.rpc('search_known_places', { p_query: query });
    if (error || !data) return [];
    return data.map((row) => ({
      placeName: row.place_name,
      address: row.address,
      city: row.city,
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
      events: Number(row.events ?? 0),
    }));
  },

  /** Solicitudes de negocios pendientes de quedarse con las fiestas de una sala. */
  getPendingPlaceClaims: async (): Promise<PlaceClaim[]> => {
    const { data, error } = await supabase.rpc('admin_pending_place_claims');
    if (error || !data) return [];
    return data.map((row) => ({
      id: row.claim_id,
      venueId: row.venue_id,
      placeName: row.place_name,
      upcoming: Number(row.upcoming ?? 0),
      total: Number(row.total ?? 0),
    }));
  },

  /** Aprueba (pasa las fiestas al negocio) o rechaza. Devuelve cuántas pasaron. */
  decidePlaceClaim: async (claimId: string, approve: boolean): Promise<number> => {
    const { data, error } = await supabase.rpc('admin_decide_place_claim', {
      p_claim_id: claimId,
      p_approve: approve,
    });
    if (error) throw new ApiError(error.message, 'errors.generic');
    return Number(data ?? 0);
  },

  reviewVenue: async (venueId: string, approve: boolean): Promise<void> => {
    // Denegar borra el negocio (y su cuenta, si sólo era suya): el correo, el
    // teléfono y el NIF quedan libres para volver a darse de alta.
    if (!approve) {
      const { data, error } = await supabase.functions.invoke('admin-reject-venue', { body: { venueId } });
      if (error || (data as { error?: string } | null)?.error) {
        throw new ApiError('REVIEW_FAILED', 'No se pudo denegar el local');
      }
      return;
    }
    const { error } = await supabase
      .from('venues')
      .update({
        is_verified: approve,
        verification_status: approve ? 'approved' : 'rejected',
      })
      .eq('id', venueId);

    if (error) throw new ApiError('REVIEW_FAILED', 'No se pudo actualizar el local');
  },

  getAllEventsForAdmin: async (): Promise<Event[]> => {
    // Antes eran las 500 con el inicio más lejano: con cientos de fiestas
    // importadas para las semanas siguientes, las de hoy y mañana se quedaban
    // fuera (ni en la lista ni en el buscador, y «Más cercanos» empezaba días
    // después). Ahora, todas las que no han terminado, por páginas como en
    // `getEvents`, y las 500 pasadas más recientes para «Pasados».
    const PAGINA = 1000;
    const ahora = new Date().toISOString();
    const filas: unknown[] = [];
    for (let pagina = 0; pagina < 10; pagina++) {
      const { data, error } = await supabase
        .from('events')
        .select(`*, venues(${VENUE_PUBLICO})`)
        .gt('end_date', ahora)
        .order('start_date', { ascending: true })
        .order('id', { ascending: true })
        .range(pagina * PAGINA, pagina * PAGINA + PAGINA - 1);
      if (error) {
        if (pagina === 0) return [];
        break;
      }
      filas.push(...(data ?? []));
      if (!data || data.length < PAGINA) break;
    }

    const { data: pasadas } = await supabase
      .from('events')
      .select(`*, venues(${VENUE_PUBLICO})`)
      .lte('end_date', ahora)
      .order('start_date', { ascending: false })
      .limit(500);
    filas.push(...(pasadas ?? []));

    return filas.map((row) => {
      const { venues, ...eventRow } = row as EventRow & { venues: VenueRow | null };
      return dbEventToEvent(eventRow as EventRow, venues ?? undefined);
    });
  },

  /** Expulsa de una fiesta (administración, propietario o Seguridad). */
  expelFromEvent: async (eventId: string, profileId: string): Promise<void> => {
    const { error } = await supabase.rpc('expel_from_event', { p_event_id: eventId, p_profile_id: profileId } as never);
    if (error) throw new ApiError('EXPEL_FAILED', error.message);
  },

  getReports: async (): Promise<Report[]> => {
    const { data, error } = await supabase
      .from('reports')
      .select(
        `
        *,
        reporter:profiles!reports_reporter_id_fkey(name),
        reported:profiles!reports_reported_id_fkey(name),
        event:events!reports_event_id_fkey(name)
      `,
      )
      .order('created_at', { ascending: false })
      .limit(100);

    if (error || !data) {
      if (error) console.error('Error getting reports:', error);
      return [];
    }

    return data.map((row) => {
      const record = row as Tables<'reports'> & {
        reporter: { name: string } | null;
        reported: { name: string } | null;
        event: { name: string } | null;
      };
      return {
        id: record.id,
        eventId: (record as { event_id?: string | null }).event_id ?? undefined,
        eventName: record.event?.name,
        reporterId: record.reporter_id,
        reportedId: record.reported_id,
        reporterName: record.reporter?.name,
        reportedName: record.reported?.name,
        reportType: record.report_type as ReportType,
        description: record.description ?? undefined,
        status: record.status as Report['status'],
        createdAt: record.created_at,
      };
    });
  },

  /**
   * «Reportar error» de Ajustes: la captura (opcional) va al bucket privado
   * `bug-reports` y el resto a `submit_bug_report` (5 por hora como mucho).
   */
  submitBugReport: async (input: {
    title: string;
    message: string;
    image?: Blob | null;
    context?: Record<string, unknown>;
  }): Promise<void> => {
    let imagePath: string | null = null;
    if (input.image) {
      const ext = input.image.type === 'image/png' ? 'png' : input.image.type === 'image/webp' ? 'webp' : 'jpg';
      ({ path: imagePath } = await api.uploadFile('bug-reports', input.image, `captura.${ext}`));
    }
    const { error } = await supabase.rpc('submit_bug_report', {
      p_title: input.title,
      p_message: input.message,
      p_image_path: imagePath ?? undefined,
      p_context: (input.context ?? {}) as Json,
    });
    if (error) {
      const code = error.message.includes('TOO_MANY_REPORTS') ? 'TOO_MANY_REPORTS' : 'BUG_REPORT_FAILED';
      throw new ApiError(code, error.message);
    }
  },

  getBugReports: async (): Promise<BugReport[]> => {
    const { data, error } = await supabase.rpc('admin_list_bug_reports');
    if (error || !data) return [];
    return data.map((row) => ({
      id: row.id,
      title: row.title,
      message: row.message,
      imagePath: row.image_path,
      context: (row.context ?? {}) as Record<string, unknown>,
      status: row.status as BugReport['status'],
      createdAt: row.created_at,
      reporterName: row.reporter_name,
      reporterEmail: row.reporter_email,
    }));
  },

  setBugReportStatus: async (id: string, status: BugReport['status']): Promise<void> => {
    const { error } = await supabase.rpc('admin_set_bug_report_status', { p_id: id, p_status: status });
    if (error) throw new ApiError('RESOLVE_FAILED', error.message);
  },

  /** Enlace de una hora para ver la captura de un reporte de error. */
  signedBugCaptureUrl: async (path: string): Promise<string | null> => {
    const { data } = await supabase.storage.from('bug-reports').createSignedUrl(path, 60 * 60);
    return data?.signedUrl ?? null;
  },

  resolveReport: async (reportId: string, status: 'resolved' | 'dismissed'): Promise<void> => {
    const userId = await authUserId();
    const { error } = await supabase
      .from('reports')
      .update({ status, reviewed_at: new Date().toISOString(), reviewed_by: userId })
      .eq('id', reportId);

    if (error) throw new ApiError('RESOLVE_FAILED', 'No se pudo actualizar el reporte');
  },

  // ==========================================================================
  // PREMIUM
  // ==========================================================================

  /** Premium aquí y ahora: el del evento sólo cuenta dentro de ese evento. */
  getPremiumStatus: async (): Promise<{
    isPremium: boolean;
    subscriptionType: string | null;
    eventId: string | null;
    expiresAt: string | null;
    cancelAtPeriodEnd: boolean;
    /** `apple` o `stripe`: dónde se gestiona la suscripción. */
    store: string | null;
  } | null> => {
    const { data, error } = await supabase.rpc('my_premium_status');
    if (error) throw new ApiError('PREMIUM_STATUS_FAILED', error.message);
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return null;
    return {
      isPremium: Boolean(row.is_premium),
      subscriptionType: row.subscription_type ?? null,
      eventId: row.event_id ?? null,
      expiresAt: row.expires_at ?? null,
      cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
      store: row.store ?? null,
    };
  },

  /** Supercrush que quedan y si queda el incluido de Premium en este evento. */
  getSupercrush: async (): Promise<{ balance: number; includedAvailable: boolean }> => {
    const { data, error } = await supabase.rpc('my_supercrush');
    if (error) throw new ApiError('SUPERCRUSH_FAILED', error.message);
    const row = Array.isArray(data) ? data[0] : data;
    return { balance: row?.balance ?? 0, includedAvailable: Boolean(row?.included_available) };
  },

  /**
   * Abre la pasarela de pago y devuelve su URL.
   *
   * Nada se activa aquí: Premium y los supercrush los apunta el webhook de
   * Stripe cuando el cobro se confirma.
   */
  startCheckout: async (
    plan: 'monthly' | 'event' | 'supercrush',
    options: { eventId?: string; quantity?: number } = {},
  ): Promise<string> => {
    const { data, error } = await supabase.functions.invoke('stripe-checkout', {
      body: {
        plan,
        eventId: options.eventId ?? null,
        quantity: options.quantity ?? 1,
        // En la app instalada Stripe se abre en el navegador del sistema y
        // vuelve por `/pago.html`, que reabre la app con `vybe://`. Stripe sólo
        // acepta direcciones https, no el esquema propio.
        returnUrl: isNative() ? `${APP_URL}/pago.html` : `${window.location.origin}/profile`,
      },
    });
    const code = error ? await functionErrorCode(error) : (data as { error?: string } | null)?.error;
    const url = (data as { url?: string } | null)?.url;
    if (code || !url) {
      throw new ApiError(code ?? 'CHECKOUT_FAILED', 'No se pudo abrir la pasarela de pago');
    }
    return url;
  },

  /** Para la renovación de la mensual; Premium sigue hasta final de mes. */
  cancelSubscription: async (): Promise<void> => {
    const { data, error } = await supabase.functions.invoke('stripe-checkout', { body: { action: 'cancel' } });
    const code = error ? await functionErrorCode(error) : (data as { error?: string } | null)?.error;
    if (code) throw new ApiError(code, 'No se pudo cancelar la suscripción');
  },
};
