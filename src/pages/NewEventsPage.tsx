import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Loader2, PartyPopper } from 'lucide-react';
import Header from '@/components/header';
import Footer from '@/components/footer';
import EventCard from '@/components/event-card';
import { supabase } from '@/integrations/supabase/client';
import { isEventLive, useEventsFeed } from '@/hooks/use-events-feed';
import { agruparPorCiudad, DIAS_NUEVAS, type CiudadNueva } from '@/lib/new-events';
import { track } from '@/lib/observability';

/**
 * «Recién añadidas» (`/nuevas`): lo que abre el aviso «Fiestea ha añadido
 * varias fiestas nuevas». Las fiestas que aún no han acabado y se añadieron
 * en los últimos días, separadas por Madrid, Barcelona, Alicante y Mallorca,
 * con una pestaña por ciudad (se abre la más cercana).
 */
const NewEventsPage = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { withDistance, isLoading, activity, intents, busyIntent, toggleIntent } = useEventsFeed();
  const [nuevas, setNuevas] = useState<Set<string> | null>(null);
  const [elegida, setElegida] = useState<CiudadNueva | null>(null);

  useEffect(() => {
    let vivo = true;
    const desde = new Date(Date.now() - DIAS_NUEVAS * 86_400_000).toISOString();
    void supabase
      .from('events')
      .select('id')
      .gte('created_at', desde)
      .gt('end_date', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(300)
      .then(({ data }) => {
        if (vivo) setNuevas(new Set((data ?? []).map((fila) => fila.id as string)));
      });
    return () => {
      vivo = false;
    };
  }, []);

  const grupos = useMemo(
    () => (nuevas ? agruparPorCiudad(withDistance.filter(({ event }) => nuevas.has(event.id))) : []),
    [nuevas, withDistance],
  );
  const cargando = nuevas === null || (isLoading && grupos.length === 0);

  // Sin elegir, la ciudad con la fiesta nueva más cercana (o la primera si no hay ubicación).
  const cercana = useMemo(() => {
    let mejor: { ciudad: CiudadNueva; d: number } | null = null;
    for (const { ciudad, items } of grupos) {
      for (const { distance } of items) {
        if (distance !== null && (!mejor || distance < mejor.d)) mejor = { ciudad, d: distance };
      }
    }
    return mejor?.ciudad ?? grupos[0]?.ciudad ?? null;
  }, [grupos]);
  const activa = grupos.find((g) => g.ciudad === elegida) ?? grupos.find((g) => g.ciudad === cercana) ?? grupos[0];

  return (
    <div className="min-h-screen pb-[calc(var(--nav-h)+2rem)] pt-[var(--header-h)]">
      <Header />

      <main className="mx-auto max-w-2xl space-y-6 px-margin pt-3">
        <button
          type="button"
          onClick={() => navigate('/home')}
          aria-label={t('common.back')}
          className="press flex h-10 w-10 items-center justify-center rounded-full bg-surface-low"
        >
          <ArrowLeft size={20} />
        </button>

        <header>
          <h1 className="font-display text-headline-lg leading-tight">{t('newEvents.title')}</h1>
          <p className="text-body-sm text-party-gray">{t('newEvents.subtitle', { count: DIAS_NUEVAS })}</p>
        </header>

        {cargando ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-7 w-7 animate-spin text-party-primary" />
          </div>
        ) : grupos.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl bg-surface-low p-6 text-center">
            <PartyPopper size={28} className="text-party-primary" />
            <p className="text-body-sm text-party-gray">{t('newEvents.empty')}</p>
            <button
              type="button"
              onClick={() => navigate('/home')}
              className="press rounded-xl bg-party-primary px-4 py-2 font-display text-title-card text-ink"
            >
              {t('newEvents.seeAll')}
            </button>
          </div>
        ) : (
          <>
            {grupos.length > 1 && (
              <div
                role="tablist"
                aria-label={t('newEvents.title')}
                className="sticky top-[var(--header-h)] z-10 -mx-margin flex gap-2 overflow-x-auto bg-background/95 px-margin py-2 backdrop-blur [scrollbar-width:none]"
              >
                {grupos.map(({ ciudad, items }) => {
                  const on = ciudad === activa?.ciudad;
                  return (
                    <button
                      key={ciudad}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      onClick={() => {
                        setElegida(ciudad);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className={`press flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 font-display text-body-sm font-bold transition-colors ${
                        on ? 'bg-party-primary text-ink' : 'bg-surface-low text-party-gray'
                      }`}
                    >
                      {t(`newEvents.city.${ciudad}`)}
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-label-pill ${on ? 'bg-ink/15' : 'bg-surface-high'}`}
                      >
                        {items.length}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          {activa && [activa].map(({ ciudad, items }) => (
            <section key={ciudad} role="tabpanel" className="space-y-3">
              <h2 className="flex items-baseline justify-between gap-3 font-display text-headline-md">
                {t(`newEvents.city.${ciudad}`)}
                <span className="text-body-sm font-bold text-party-gray">
                  {t('newEvents.count', { count: items.length })}
                </span>
              </h2>
              <div className="space-y-3">
                {items.map(({ event, distance }) => (
                  <EventCard
                    key={event.id}
                    variant="row"
                    event={event}
                    distance={distance}
                    activity={activity[event.id]}
                    going={intents.includes(event.id)}
                    busy={busyIntent === event.id}
                    live={isEventLive(event)}
                    onOpen={() => {
                      track('event_viewed', { eventId: event.id });
                      navigate(`/event/${event.id}`);
                    }}
                    onToggleIntent={() => void toggleIntent(event.id)}
                  />
                ))}
              </div>
            </section>
          ))}
          </>
        )}
      </main>

      <Footer />
    </div>
  );
};

export default NewEventsPage;
