import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Loader2, PartyPopper } from 'lucide-react';
import Header from '@/components/header';
import Footer from '@/components/footer';
import EventCard from '@/components/event-card';
import { supabase } from '@/integrations/supabase/client';
import { isEventLive, useEventsFeed } from '@/hooks/use-events-feed';
import { agruparPorCiudad, DIAS_NUEVAS } from '@/lib/new-events';
import { track } from '@/lib/observability';

/**
 * «Recién añadidas» (`/nuevas`): lo que abre el aviso «Fiestea ha añadido
 * varias fiestas nuevas». Las fiestas que aún no han acabado y se añadieron
 * en los últimos días, separadas por Madrid, Barcelona, Alicante y Mallorca.
 */
const NewEventsPage = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { withDistance, isLoading, activity, intents, busyIntent, toggleIntent } = useEventsFeed();
  const [nuevas, setNuevas] = useState<Set<string> | null>(null);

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
          grupos.map(({ ciudad, items }) => (
            <section key={ciudad} className="space-y-3">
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
          ))
        )}
      </main>

      <Footer />
    </div>
  );
};

export default NewEventsPage;
