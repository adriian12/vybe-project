package com.vybe.app;

import android.content.Intent;
import android.os.Bundle;
import android.util.Log;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginHandle;
import ee.forgr.capacitor.social.login.GoogleProvider;
import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;
import ee.forgr.capacitor.social.login.SocialLoginPlugin;

/**
 * Iniciar sesión con Google (`@capgo/capacitor-social-login`): la hoja de
 * Google devuelve su resultado a la actividad y de aquí pasa al plugin. Sin
 * esta interfaz el plugin se niega a abrir el inicio de sesión.
 */
public class MainActivity extends BridgeActivity implements ModifiedMainActivityForSocialLoginPlugin {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugin propio: ubicación con aviso de «simulada» (migración 101).
        registerPlugin(FiesteaLocationPlugin.class);
        // Plugin propio: «Al calendario» sin pasar por el navegador.
        registerPlugin(FiesteaCalendarPlugin.class);
        // Plugin propio: de dónde viene la instalación (migración 149).
        registerPlugin(FiesteaInstallPlugin.class);
        super.onCreate(savedInstanceState);
        // Tamaño de letra del sistema: Xiaomi, Realme y otros vienen con la
        // letra grande y el WebView la aplica a todo el texto (etiquetas que
        // se parten, «EN DIRECTO» en dos líneas). Se respeta, pero con tope.
        android.webkit.WebSettings ajustes = getBridge().getWebView().getSettings();
        if (ajustes.getTextZoom() > 112) {
            ajustes.setTextZoom(112);
        }
    }

    @Override
    public void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode >= GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MIN && requestCode < GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MAX) {
            PluginHandle pluginHandle = getBridge().getPlugin("SocialLogin");
            if (pluginHandle == null) {
                Log.i("Google Activity Result", "SocialLogin login handle is null");
                return;
            }
            Plugin plugin = pluginHandle.getInstance();
            if (!(plugin instanceof SocialLoginPlugin)) {
                Log.i("Google Activity Result", "SocialLogin plugin instance is not SocialLoginPlugin");
                return;
            }
            ((SocialLoginPlugin) plugin).handleGoogleLoginIntent(requestCode, data);
        }
    }

    // El plugin sólo comprueba que la actividad implementa la interfaz.
    @Override
    public void IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin() {}
}
