import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { cn } from '@/lib/utils';
import type { SeriesDeleteScope } from '@/types/venue';

interface Props {
  /** La fiesta de la serie que se quiere borrar; `null` cierra el diálogo. */
  event: { id: string; name: string } | null;
  onClose: () => void;
  onConfirm: (eventId: string, scope: SeriesDeleteScope) => void | Promise<void>;
}

const OPCIONES: SeriesDeleteScope[] = ['one', 'following', 'all'];

/**
 * Borrar una fiesta que se repite cada semana: sólo ese día, ese y los
 * siguientes, o todos los que quedan. Los días ya pasados nunca se borran.
 */
export function SeriesDeleteDialog({ event, onClose, onConfirm }: Props) {
  const { t } = useTranslation();
  const [scope, setScope] = useState<SeriesDeleteScope>('one');

  return (
    <AlertDialog
      open={Boolean(event)}
      onOpenChange={(open) => {
        if (!open) {
          setScope('one');
          onClose();
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('series.deleteTitle', { name: event?.name ?? '' })}</AlertDialogTitle>
          <AlertDialogDescription>{t('series.deleteBody')}</AlertDialogDescription>
        </AlertDialogHeader>
        <div role="radiogroup" aria-label={t('series.deleteTitle', { name: event?.name ?? '' })} className="space-y-2">
          {OPCIONES.map((opcion) => (
            <button
              key={opcion}
              type="button"
              role="radio"
              aria-checked={scope === opcion}
              onClick={() => setScope(opcion)}
              className={cn(
                'press flex w-full flex-col items-start rounded-xl border px-3.5 py-2.5 text-left',
                scope === opcion ? 'border-ink bg-ink/5' : 'border-ink/15',
              )}
            >
              <span className="text-body font-bold">{t(`series.scope.${opcion}`)}</span>
              <span className="text-caption text-ink/60">{t(`series.scopeHelp.${opcion}`)}</span>
            </button>
          ))}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
          <button
            type="button"
            onClick={() => {
              if (!event) return;
              const elegido = scope;
              setScope('one');
              onClose();
              void onConfirm(event.id, elegido);
            }}
            className="press inline-flex h-10 items-center justify-center rounded-md bg-destructive px-4 text-sm font-bold text-destructive-foreground"
          >
            {t('common.delete')}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
