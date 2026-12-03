import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { useToast } from '@/components/ui/use-toast';

/** Lo que elige quien crea la fiesta: días (1 = lunes … 7 = domingo) y final. */
export interface WeeklyRepeatValue {
  enabled: boolean;
  days: number[];
  until: string;
}

export const WEEKLY_OFF: WeeklyRepeatValue = { enabled: false, days: [], until: '' };

/** Día ISO (1 = lunes … 7 = domingo) de una fecha `YYYY-MM-DD`. */
export function isoWeekday(date: string): number {
  const d = new Date(`${date}T12:00:00`);
  return Number.isNaN(d.getTime()) ? 5 : ((d.getDay() + 6) % 7) + 1;
}

interface Props {
  value: WeeklyRepeatValue;
  onChange: (value: WeeklyRepeatValue) => void;
  /** Fecha de la primera fiesta: marca su día al encender y es el mínimo del final. */
  firstDate?: string;
  idPrefix?: string;
}

/**
 * «Se repite cada semana»: interruptor, días de la semana y fecha final. Cada
 * día que toca se crea como una fiesta propia (migración 157).
 */
export function WeeklyRepeat({ value, onChange, firstDate, idPrefix = 'wr' }: Props) {
  const { t } = useTranslation();
  const encender = () => {
    if (value.enabled) return onChange({ ...value, enabled: false });
    const dia = firstDate ? isoWeekday(firstDate) : 5;
    onChange({ ...value, enabled: true, days: value.days.length ? value.days : [dia] });
  };
  const alternar = (dia: number) => {
    const days = value.days.includes(dia) ? value.days.filter((d) => d !== dia) : [...value.days, dia].sort();
    onChange({ ...value, days });
  };

  return (
    <div className="space-y-3 rounded-xl bg-[#F5F5F7] p-3.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={`${idPrefix}-switch`} className="font-display text-title-card text-ink">
          {t('series.toggle')}
        </label>
        {/* Interruptor propio: el de la aplicación es amarillo encendido y
            sobre este panel desaparecería. */}
        <button
          id={`${idPrefix}-switch`}
          type="button"
          role="switch"
          aria-checked={value.enabled}
          onClick={encender}
          className={cn(
            'press relative h-6 w-11 shrink-0 rounded-full transition-colors',
            value.enabled ? 'bg-ink' : 'bg-ink/20',
          )}
        >
          <span
            className={cn(
              'absolute left-0 top-0.5 h-5 w-5 rounded-full transition-transform duration-200 [transition-timing-function:var(--ease-out)]',
              value.enabled ? 'translate-x-[22px] bg-party-primary' : 'translate-x-0.5 bg-white',
            )}
          />
        </button>
      </div>

      {value.enabled && (
        <>
          <div role="group" aria-label={t('series.days')} className="grid grid-cols-7 gap-1">
            {[1, 2, 3, 4, 5, 6, 7].map((dia) => {
              const activo = value.days.includes(dia);
              return (
                <button
                  key={dia}
                  type="button"
                  onClick={() => alternar(dia)}
                  aria-pressed={activo}
                  aria-label={t(`series.dayLong.${dia}`)}
                  className={cn(
                    'press h-9 rounded-md text-caption font-bold',
                    activo ? 'bg-ink text-party-primary' : 'bg-ink/5 text-ink/60',
                  )}
                >
                  {t(`series.dayShort.${dia}`)}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor={`${idPrefix}-until`} className="text-caption font-bold text-ink/70">
              {t('series.until')}
            </label>
            <input
              id={`${idPrefix}-until`}
              type="date"
              min={firstDate}
              value={value.until}
              onChange={(e) => onChange({ ...value, until: e.target.value })}
              className="h-9 rounded-md border border-ink/10 bg-white px-2 text-caption text-ink"
            />
          </div>
          {value.days.length === 0 && <p className="text-caption text-destructive">{t('series.noDays')}</p>}
        </>
      )}
      <p className="text-caption text-ink/60">{t('series.help')}</p>
    </div>
  );
}

/** «Cada viernes y sábado» a partir de los días de una serie. */
export function seriesLabel(t: (k: string, o?: Record<string, unknown>) => string, days: number[]): string {
  const nombres = [...days].sort().map((d) => t(`series.dayLong.${d}`));
  const lista = nombres.length > 1 ? `${nombres.slice(0, -1).join(', ')} ${t('series.and')} ${nombres.at(-1)}` : nombres[0] ?? '';
  return t('series.every', { days: lista });
}

/** Al editar un día de una serie: guardar sólo ese día o también los siguientes. */
export function SeriesEditScope({
  value,
  onChange,
}: {
  value: 'one' | 'following';
  onChange: (value: 'one' | 'following') => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1.5">
      <p className="text-caption font-bold text-ink/70">{t('series.editScopeTitle')}</p>
      <div role="radiogroup" className="grid grid-cols-2 gap-1 rounded-lg bg-ink/5 p-1">
        {(['one', 'following'] as const).map((opcion) => (
          <button
            key={opcion}
            type="button"
            role="radio"
            aria-checked={value === opcion}
            onClick={() => onChange(opcion)}
            className={cn(
              'press h-9 rounded-md text-caption font-bold',
              value === opcion ? 'bg-ink text-party-primary' : 'text-ink/60',
            )}
          >
            {t(`series.scope.${opcion}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Junta la fecha `YYYY-MM-DD` de un ISO (hora local) con unas horas nuevas; el fin, si es antes, al día siguiente. */
export function sameDayWithTimes(iso: string, start: string, end: string): { start: Date; end: Date } {
  const d = new Date(iso);
  const dia = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const inicio = new Date(`${dia}T${start}`);
  const fin = new Date(`${dia}T${end}`);
  if (fin <= inicio) fin.setDate(fin.getDate() + 1);
  return { start: inicio, end: fin };
}

/**
 * Renovar una serie con fecha final (158): «+1 semana» o las semanas que se
 * pongan. Se crean al momento esos días y la final avanza.
 */
export function SeriesRenew({
  eventId,
  until,
  onRenewed,
  idPrefix = 'sr',
}: {
  eventId: string;
  until: string;
  onRenewed: (until: string) => void;
  idPrefix?: string;
}) {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const [semanas, setSemanas] = useState(4);
  const [enviando, setEnviando] = useState(false);
  const fecha = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString(i18n.language, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  const renovar = async (n: number) => {
    if (!Number.isInteger(n) || n < 1 || n > 52) return;
    setEnviando(true);
    try {
      const nueva = await api.renewEventSeries(eventId, n);
      onRenewed(nueva);
      toast({ title: t('series.renew.done', { date: fecha(nueva) }) });
    } catch (e) {
      const tope = e instanceof Error && e.message.includes('TOO_FAR');
      toast({ title: t(tope ? 'series.renew.tooFar' : 'series.renew.failed'), variant: 'destructive' });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="space-y-2.5 rounded-xl bg-[#F5F5F7] p-3.5">
      <p className="font-display text-title-card text-ink">{t('series.renew.title')}</p>
      <p className="text-caption text-ink/70">{t('series.renew.until', { date: fecha(until) })}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={enviando}
          onClick={() => void renovar(1)}
          className="press h-9 rounded-md bg-ink px-3 text-caption font-bold text-party-primary disabled:opacity-50"
        >
          {t('series.renew.oneWeek')}
        </button>
        <div className="flex items-center gap-1.5">
          <label htmlFor={`${idPrefix}-weeks`} className="sr-only">
            {t('series.renew.weeksLabel')}
          </label>
          <input
            id={`${idPrefix}-weeks`}
            type="number"
            inputMode="numeric"
            min={1}
            max={52}
            value={semanas}
            onChange={(e) => setSemanas(Number(e.target.value))}
            className="h-9 w-16 rounded-md border border-ink/10 bg-white px-2 text-center text-caption text-ink"
          />
          <button
            type="button"
            disabled={enviando || !Number.isInteger(semanas) || semanas < 1 || semanas > 52}
            onClick={() => void renovar(semanas)}
            className="press flex h-9 items-center gap-1.5 rounded-md bg-ink/10 px-3 text-caption font-bold text-ink disabled:opacity-50"
          >
            {enviando && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t('series.renew.weeks', { count: semanas })}
          </button>
        </div>
      </div>
      <p className="text-caption text-ink/60">{t('series.renew.help')}</p>
    </div>
  );
}
