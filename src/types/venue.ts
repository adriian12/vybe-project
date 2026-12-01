export interface Venue {
  id: string;
  name: string;
  email: string;
  type: VenueType;
  isVerified: boolean;
  verificationStatus?: 'pending' | 'approved' | 'rejected';
  location?: {
    latitude: number;
    longitude: number;
    address?: string;
  };
  eventRadius: number;
  city?: string;
  region?: string;
  qrCode?: string;
  phone?: string;
  phoneVerified?: boolean;
  /** CIF/NIF del titular: lo que administración contrasta antes de aprobar. */
  taxId?: string;
  /** Dirección del establecimiento, tal y como la escribió el local. */
  postalAddress?: string;
  documents?: string[];
  createdAt?: string;
}

/** Dónde es la fiesta (migración 123): para el filtro del mapa. */
export type PlaceType = 'discoteca' | 'terraza' | 'aire_libre';

export type VenueType =
  | 'discoteca'
  | 'bar'
  | 'festival'
  | 'fiesta_privada'
  | 'evento_empresarial'
  | 'local';

/** Radio de visibilidad en metros según el tipo de local. */
export const VENUE_RADIUS: Record<VenueType, number> = {
  discoteca: 100,
  bar: 50,
  local: 50,
  fiesta_privada: 50,
  evento_empresarial: 250,
  festival: 500,
};

import type { LineupArtist } from '@/lib/lineup';

export interface Event {
  id: string;
  name: string;
  venueId: string;
  venueName?: string;
  /** Creada por administración sin local: «Evento creado por Fiestea». */
  byPlatform?: boolean;
  /**
   * Sala donde se celebra, si no es la del local (fiestas de Fiestea y las
   * traídas de Funout): «Amok Mallorca».
   */
  placeName?: string;
  /** Discoteca, terraza o al aire libre (migración 123). */
  placeType?: PlaceType;
  /** De dónde viene, si se importó (`funout`). */
  externalSource?: string;
  venueType?: VenueType;
  /** Localidad y comunidad del local, para filtrar la lista de eventos. */
  city?: string;
  region?: string;
  startDate: string;
  endDate: string;
  location?: {
    latitude: number;
    longitude: number;
    address?: string;
  };
  eventRadius?: number;
  minAge?: number;
  maxAge?: number;
  theme?: string;
  dressCode?: string;
  price?: number;
  bookingUrl?: string;
  /**
   * Cartel del evento.
   *
   * La columna `poster_url` existía en la base de datos desde el principio y
   * no la leía ni la escribía nadie, así que todas las tarjetas salían sin
   * imagen. Es lo primero que mira quien decide a qué fiesta va.
   */
  posterUrl?: string;
  /** Quién actúa: nombre, hora e Instagram (migración 105). */
  lineup?: LineupArtist[];
  qrCode?: string;
  description?: string;
  maxCapacity?: number;
  /** Destacado de pago hasta esta hora: sale primero en inicio y en el mapa. */
  featuredUntil?: string;
  /** La URL legible, `/event/<placeSlug>/<slug>` (migración 133). */
  placeSlug?: string;
  slug?: string;
  /** `false`: se entra sin comprobar la ubicación (la sala de pruebas). */
  requiresLocation?: boolean;
  /** Si se puede entrar (QR, código o ubicación); apagado, sólo «Voy a ir» (111). */
  entryEnabled?: boolean;
  /** Se entra por ubicación pulsando «Entrar», sin QR ni código (150). */
  entryByLocation?: boolean;
  /** El negocio deja conocer gente dentro (tablón y swipe). Por defecto, sí. */
  swipeEnabled?: boolean;
  /** El público ve cuánta gente hay dentro, en directo. */
  showHeadcount?: boolean;
  /** El público ve el % de hombres y mujeres, en directo. */
  showGenderSplit?: boolean;
  /**
   * Repetición. Con `weekly` o `biweekly` la base de datos crea la siguiente
   * edición sola (`generate_recurring_events()`).
   */
  recurrence?: 'none' | 'weekly' | 'biweekly';
  /** Serie semanal a la que pertenece (157): cada día es una fiesta propia. */
  seriesId?: string | null;
}

export interface EventCode {
  id: string;
  venueId: string;
  eventId?: string;
  code: string;
  createdAt: string;
  expiresAt: string;
  active: boolean;
}

/** Resultado del canjeo de un código de acceso, validado en servidor. */
export interface EventAccess {
  eventId: string;
  eventName: string;
  venueId: string;
  venueName: string;
  venueType: VenueType;
  eventRadius: number;
  startDate: string;
  endDate: string;
  distanceMeters: number | null;
  /** Foto que la persona se hizo al entrar. Sin ella no sale en el tablón. */
  photoUrl?: string | null;
  /**
   * Cómo entró: `vyber` (tablón) o `guest` (sólo ofertas y avisos).
   * `null` mientras no lo ha elegido.
   */
  mode?: 'vyber' | 'guest' | null;
}

export interface VenueStats {
  scans: number;
  activeUsers: number;
  eventsCount: number;
  avgAttendance: number;
}

/** Serie semanal (157). `days`: 1 = lunes … 7 = domingo. */
export interface EventSeries {
  id: string;
  days: number[];
  until: string | null;
  active: boolean;
}

/** Qué se borra de una serie: sólo ese día, ese y los siguientes, o todos. */
export type SeriesDeleteScope = 'one' | 'following' | 'all';
