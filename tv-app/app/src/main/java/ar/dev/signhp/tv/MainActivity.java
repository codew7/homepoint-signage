package ar.dev.signhp.tv;

import android.annotation.SuppressLint;
import android.annotation.TargetApi;
import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.IOException;
import java.io.InputStream;

/**
 * Cartelera a pantalla completa en un WebView.
 *
 * La pagina (assets/www, armada por build.js desde ../index.html) se sirve
 * bajo el origen real del sitio: localStorage, IndexedDB y Firebase se
 * comportan igual que en el navegador, y una restriccion de dominio en la
 * API key de Firebase sigue aceptando las llamadas. Lo que no esta en el
 * APK (fuentes, imagenes de Storage) va a la red.
 */
public class MainActivity extends Activity {

    static final String ORIGIN = "https://codew7.github.io/homepoint-signage/";
    static final String START_URL = ORIGIN + "index.html";

    private WebView web;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_FULLSCREEN);
        // chrome://inspect desde una PC por USB/red: unica forma de ver la
        // consola en un televisor
        WebView.setWebContentsDebuggingEnabled(true);
        createWebView();
        hideSystemUi();
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void createWebView() {
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        // Algunos televisores vienen con letra del sistema agrandada: el
        // diseño ya escala con la pantalla
        s.setTextZoom(100);
        s.setAllowFileAccess(false);

        web.setWebViewClient(new AssetClient());
        web.setWebChromeClient(new WebChromeClient());
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);

        setContentView(web);
        web.requestFocus();
        web.loadUrl(START_URL);
    }

    private void hideSystemUi() {
        web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemUi();
    }

    // Menu del control remoto: abre/cierra el menu de pantallas de la pagina
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() == KeyEvent.KEYCODE_MENU) {
            if (event.getAction() == KeyEvent.ACTION_UP) {
                web.evaluateJavascript("window.hpTv && hpTv.menu()", null);
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    // Atras cierra el menu o el selector de sucursal; nunca sale (kiosco).
    // Para salir esta el boton Inicio del control.
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.hpTv && hpTv.back()", null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        web.resumeTimers();
        hideSystemUi();
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }

    private class AssetClient extends WebViewClient {

        // La sobrecarga vieja (String) la llama tambien la nueva por defecto:
        // con esta alcanza para Android 4.4 en adelante
        @SuppressWarnings("deprecation")
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
            if (!url.startsWith(ORIGIN)) return null;
            // Ruta dentro de www/: sin la subcarpeta del sitio, ?s= ni #
            String path = Uri.parse(url.substring(ORIGIN.length())).getPath();
            if (path == null || path.isEmpty()) path = "index.html";
            try {
                InputStream in = getAssets().open("www/" + path);
                return new WebResourceResponse(mimeType(path), "UTF-8", in);
            } catch (IOException e) {
                return null;
            }
        }

        // Recargas y cambios de ?s= quedan dentro de la app
        @SuppressWarnings("deprecation")
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return false;
        }

        // Si el motor del WebView se cae (poca memoria en TVs viejos), se
        // arma uno nuevo en vez de cerrar la app
        @TargetApi(Build.VERSION_CODES.O)
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            ViewGroup parent = (ViewGroup) view.getParent();
            if (parent != null) parent.removeView(view);
            view.destroy();
            createWebView();
            return true;
        }
    }

    private static String mimeType(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "application/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }
}
