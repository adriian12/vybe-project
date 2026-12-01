import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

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
