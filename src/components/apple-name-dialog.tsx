import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PartyButton } from '@/components/ui-custom/party-button';
import { useToast } from '@/components/ui/use-toast';
import { useAppContext } from '@/context/app-context';
import { supabase } from '@/integrations/supabase/client';
import { api } from '@/services/api';
import { tieneNombreAutomatico } from '@/lib/apple-name';
import { track } from '@/lib/observability';

const clave = (id: string) => `fiestea_apple_name_asked:${id}`;

/**
 * Cuentas de Apple que se quedaron con el nombre automático (el principio del
 * correo, p. ej. `fvgnyc5mzn` del correo oculto): Apple sólo da el nombre la
 * primera vez y hasta la versión 1.2.2 la app no lo guardaba. Se pregunta una
 * vez cómo se llama; «Ahora no» no vuelve a preguntar en este móvil, y el
 * nombre se puede cambiar siempre desde el perfil.
 */
const AppleNameDialog = () => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { currentUser, userType, refreshProfile } = useAppContext();
  const [abierto, setAbierto] = useState(false);
  const [nombre, setNombre] = useState('');
  const [guardando, setGuardando] = useState(false);

  const candidato =
    userType === 'user' &&
    Boolean(currentUser) &&
    currentUser?.role !== 'admin' &&
    !currentUser?.staffOnly &&
    // Mientras está el diálogo de completar el perfil, no se pisan.
    !(currentUser?.accountType === 'vyber' && currentUser?.profileCompleted === false) &&
    tieneNombreAutomatico({ name: currentUser?.name, email: currentUser?.email });
  const userId = currentUser?.id ?? null;

  useEffect(() => {
    if (!candidato || !userId) {
      setAbierto(false);
      return;
    }
    try {
      if (localStorage.getItem(clave(userId))) return;
    } catch {
      /* sin almacenamiento: se pregunta igual */
    }
    let vivo = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (vivo && data.user?.app_metadata?.provider === 'apple') {
        setAbierto(true);
        track('signup_step', { step: 'apple_name_shown' });
      }
    });
    return () => {
      vivo = false;
    };
  }, [candidato, userId]);

  const cerrar = () => {
    try {
      if (userId) localStorage.setItem(clave(userId), '1');
    } catch {
      /* nada */
    }
    setAbierto(false);
  };

  const limpio = nombre.trim().replace(/\s+/g, ' ');
  const valido = limpio.length >= 2 && limpio.length <= 40;

  const guardar = async () => {
    if (!valido) return;
    setGuardando(true);
    try {
      await api.updateProfile({ name: limpio });
      await supabase.auth.updateUser({ data: { full_name: limpio } }).catch(() => undefined);
      track('signup_step', { step: 'apple_name_saved' });
      cerrar();
      await refreshProfile();
      toast({ title: t('appleName.done', { name: limpio }) });
    } catch {
      toast({ title: t('common.error'), description: t('errors.generic'), variant: 'destructive' });
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Dialog open={abierto} onOpenChange={(o) => !o && cerrar()}>
      <DialogContent className="gap-0 p-0 sm:max-w-md">
        <div className="bg-party-primary p-5 text-ink">
          <DialogTitle className="font-display text-headline-md">{t('appleName.title')}</DialogTitle>
          <DialogDescription className="mt-1 text-body-sm text-ink/75">
            {t('appleName.body', { name: currentUser?.name ?? '' })}
          </DialogDescription>
        </div>
        <form
          className="space-y-3 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            void guardar();
          }}
        >
          <Input
            value={nombre}
            maxLength={40}
            autoComplete="given-name"
            autoCapitalize="words"
            onChange={(e) => setNombre(e.target.value)}
            placeholder={t('appleName.placeholder')}
            aria-label={t('appleName.placeholder')}
            className="h-11"
          />
          <PartyButton type="submit" size="lg" className="w-full" disabled={!valido || guardando}>
            {guardando && <Loader2 size={16} className="animate-spin" />}
            {t('appleName.save')}
          </PartyButton>
          <button type="button" onClick={cerrar} className="press w-full py-2 text-body-sm font-bold text-party-gray">
            {t('appleName.later')}
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default AppleNameDialog;
