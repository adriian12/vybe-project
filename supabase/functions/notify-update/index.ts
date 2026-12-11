import { serve } from 'https://deno.land/std@0.193.0/http/server.ts';
import { json, preflight } from '../_shared/cors.ts';
import { adminClient } from '../_shared/supabase.ts';
import { sendFcm, isFcmConfigured } from '../_shared/fcm.ts';
import { pushTexts } from '../_shared/push-texts.ts';

/**
 * «Hay una versión nueva de Fiestea»: avisa a los teléfonos de una plataforma
 * que tienen una compilación anterior a `build` (o que no la dicen, que son las
 * versiones de antes de la 135). Lo llama `tools/aviso-revisiones.mjs` del PC
 * cuando Google o Apple publican la versión, con el secreto `x-push-secret`.
 *
 *   POST { platform: 'android' | 'ios', build: 235, dry?: true }
 *
 * Al tocarlo se abre la ficha de la tienda. En Android la URL va como
 * «//play.google.com/…»: empieza por «/», así que también la aceptan las
 * versiones viejas, que sólo abren rutas de la app; al navegar a otra web el
 * WebView la saca fuera y la abre Google Play. En iOS las versiones viejas sólo
 * abren la app; desde la 1.2.5 abren la App Store (`isStoreUrl`).
 */
const PLAY_URL = '//play.google.com/store/apps/details?id=es.fiestea.app';
const APPLE_URL = 'https://apps.apple.com/es/app/fiestea/id6824473615';

serve(async (req: Request): Promise<Response> => {
  const early = preflight(req);
  if (early) return early;
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

  const expected = Deno.env.get('PUSH_HOOK_SECRET');
  if (!expected || req.headers.get('x-push-secret') !== expected) {
    return json({ error: 'No autorizado' }, 401);
  }
  if (!isFcmConfigured()) return json({ error: 'PUSH_NOT_CONFIGURED' }, 200);

  const { platform, build, dry } = (await req.json().catch(() => ({}))) as {
    platform?: string;
    build?: number;
    dry?: boolean;
  };
  if ((platform !== 'android' && platform !== 'ios') || !Number.isInteger(build) || (build as number) <= 0) {
    return json({ error: 'platform (android|ios) y build (entero) obligatorios' }, 400);
  }

  const supabase = adminClient();
  const { data: subs, error } = await supabase
    .from('push_subscriptions')
    .select('id, native_token, profile_id, app_build')
    .eq('platform', platform)
    .not('native_token', 'is', null)
    .or(`app_build.is.null,app_build.lt.${build}`)
    .limit(20000);
  if (error) {
    console.error('notify-update: no se pudieron leer los teléfonos', error);
    return json({ error: 'Error interno del servidor' }, 500);
  }

  // Un aviso por token (un mismo teléfono no debería estar dos veces, pero por si acaso).
  const porToken = new Map<string, { id: string; profile_id: string | null }>();
  for (const s of subs ?? []) if (s.native_token && !porToken.has(s.native_token)) porToken.set(s.native_token, s);
  if (dry) return json({ platform, build, devices: porToken.size });

  const ids = [...new Set([...porToken.values()].map((s) => s.profile_id).filter(Boolean))] as string[];
  const idioma = new Map<string, string | null>();
  for (let i = 0; i < ids.length; i += 500) {
    const { data } = await supabase.from('profiles').select('id, locale').in('id', ids.slice(i, i + 500));
    for (const p of data ?? []) idioma.set(p.id, p.locale);
  }

  const store = platform === 'android' ? 'play' : 'apple';
  const url = platform === 'android' ? PLAY_URL : APPLE_URL;
  const entradas = [...porToken.entries()];
  const caducados: string[] = [];
  let sent = 0;
  for (let i = 0; i < entradas.length; i += 20) {
    await Promise.all(
      entradas.slice(i, i + 20).map(async ([token, sub]) => {
        const texto = pushTexts(sub.profile_id ? idioma.get(sub.profile_id) : null).appUpdate(store);
        try {
          const r = await sendFcm(token, { ...texto, url, tag: 'app-update' });
          if (r.ok) sent++;
          else if (r.expired) caducados.push(sub.id);
        } catch (e) {
          console.error('notify-update: fallo al enviar', e);
        }
      }),
    );
  }
  if (caducados.length) await supabase.from('push_subscriptions').delete().in('id', caducados);

  console.log(`notify-update ${platform} <${build}: ${sent}/${entradas.length} enviados, ${caducados.length} caducados`);
  return json({ platform, build, devices: entradas.length, sent, expired: caducados.length });
});
