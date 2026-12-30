package app.blazinblackjack;

import android.annotation.SuppressLint;
import android.annotation.TargetApi;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.graphics.Insets;
import android.graphics.Rect;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import android.view.DisplayCutout;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * One full-screen window showing the shared game (assets/index.html), plus the few things only
 * Android can do for it: Bluetooth, permissions, screen edges, the back button and staying awake.
 */
public final class MainActivity extends Activity implements BleRadio.Out {
    private static final String TAG = "BlazinBlackjack";
    private static final String PAGE = "file:///android_asset/index.html";
    private static final int ASK_PERMISSION = 21;
    private static final int ASK_BLUETOOTH = 22;
    private static final int ASK_PICTURE = 23;
    private static final int LEATHER = 0xFF2C1115;

    private final Handler main = new Handler(Looper.getMainLooper());
    private FrameLayout root;
    private WebView web;
    private BleRadio radio;
    private String preparing;
    private ValueCallback<Uri[]> picking; // the page, waiting for a picture
    private int keyboard;
    private int[] edges = {0, 0, 0, 0};

    private final BroadcastReceiver bluetoothSwitch = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            int state = intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, BluetoothAdapter.ERROR);
            if (state == BluetoothAdapter.STATE_ON) radio.switched(true);
            else if (state == BluetoothAdapter.STATE_TURNING_OFF || state == BluetoothAdapter.STATE_OFF) radio.switched(false);
        }
    };

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        setVolumeControlStream(AudioManager.STREAM_MUSIC); // the volume buttons are for the game while it is open
        radio = new BleRadio(getApplicationContext(), main, this);
        root = new FrameLayout(this);
        root.setBackgroundColor(LEATHER);
        try {
            web = createWeb();
        } catch (RuntimeException e) {
            // The system's web component is missing or being updated.
            Log.e(TAG, "no WebView", e);
            TextView t = new TextView(this);
            t.setText(R.string.no_webview);
            t.setTextColor(0xFFFAF7EE);
            t.setTextSize(18);
            t.setGravity(Gravity.CENTER);
            root.addView(t);
            setContentView(root);
            return;
        }
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        useWholeScreen();
        watchEdges();
        IntentFilter filter = new IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(bluetoothSwitch, filter, Context.RECEIVER_EXPORTED); // sent by the system
        else registerReceiver(bluetoothSwitch, filter);
        web.loadUrl(PAGE);
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private WebView createWeb() {
        WebView w = new WebView(this);
        w.setBackgroundColor(LEATHER);
        w.setOverScrollMode(View.OVER_SCROLL_NEVER);
        w.setVerticalScrollBarEnabled(false);
        w.setHorizontalScrollBarEnabled(false);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setTextZoom(100); // the table is laid out to fit; the system font size would break it
        s.setSupportZoom(false);
        s.setAllowFileAccess(false); // the page in assets/ is still allowed
        s.setAllowContentAccess(true); // the picture someone picks for their icon arrives this way
        s.setMediaPlaybackRequiresUserGesture(false); // so sound can come back by itself after a look at another app
        w.addJavascriptInterface(new Bridge(), "BlackjackNative");
        w.setWebViewClient(new Client());
        w.setWebChromeClient(new Picker());
        return w;
    }

    private final class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return true; // the game never leaves its own page
        }

        @TargetApi(26)
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // The page's process was killed, usually for memory. Start over instead of closing the app.
            Log.w(TAG, "page process gone, crashed=" + detail.didCrash());
            main.post(new Runnable() {
                @Override
                public void run() {
                    if (!isFinishing() && !isDestroyed()) recreate();
                }
            });
            return true;
        }
    }

    /**
     * The page wants a picture for the player's icon. Android shows its own picker, and hands over the
     * one picture that was chosen, so the app needs no permission to look at any others.
     */
    private final class Picker extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> page, FileChooserParams params) {
            gotPicture(null); // an earlier question that never got its answer
            Intent pick = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
            try {
                startActivityForResult(pick, ASK_PICTURE);
            } catch (ActivityNotFoundException e) {
                Log.w(TAG, "nothing here to pick a picture with", e);
                return false;
            }
            picking = page;
            return true;
        }
    }

    /** The page has to hear about every question it asked, or it can't ask again. */
    private void gotPicture(Uri[] chosen) {
        ValueCallback<Uri[]> page = picking;
        picking = null;
        if (page != null) page.onReceiveValue(chosen);
    }

    /** The only door between the page and the app. The page calls it on a background thread. */
    private final class Bridge {
        @JavascriptInterface
        public void post(final String json) {
            main.post(new Runnable() {
                @Override
                public void run() {
                    handle(json);
                }
            });
        }
    }

    // ------------------------------------------------------------ messages

    private void handle(String json) {
        if (isDestroyed()) return;
        try {
            JSONObject c = new JSONObject(json);
            if (radio.command(c)) return;
            switch (c.getString("c")) {
                case "hello":
                    sendEdges();
                    break;
                case "prepare":
                    prepare(c.getString("role"), c.optBoolean("ask", true));
                    break;
                case "awake":
                    if (c.getBoolean("on")) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    break;
                case "settings":
                    openSettings(c.getString("page"));
                    break;
                case "quit":
                    moveTaskToBack(true);
                    break;
                default:
                    Log.w(TAG, "unknown command " + json);
            }
        } catch (JSONException e) {
            Log.e(TAG, "bad command " + json, e);
        }
    }

    @Override
    public void event(JSONObject event) {
        if (web == null || isDestroyed()) return;
        // These two characters are fine in JSON but end a line in older JavaScript.
        String text = JSONObject.quote(event.toString()).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
        web.evaluateJavascript("window.__fromNative&&window.__fromNative(" + text + ")", null);
    }

    private void tell(String name) {
        try {
            event(new JSONObject().put("e", name));
        } catch (JSONException e) {
            Log.e(TAG, name, e);
        }
    }

    // ------------------------------------------------------------ getting Bluetooth ready

    /** Permission first, then the Bluetooth switch, then whatever else this phone needs. */
    private void prepare(String role, boolean ask) {
        String state = radio.state(role);
        if (ask && state.equals("denied")) {
            preparing = role;
            requestPermissions(BleRadio.permissions(role), ASK_PERMISSION);
            return;
        }
        if (ask && state.equals("off")) {
            preparing = role;
            try {
                startActivityForResult(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), ASK_BLUETOOTH);
                return;
            } catch (ActivityNotFoundException | SecurityException e) {
                Log.w(TAG, "cannot ask to turn on Bluetooth", e);
            }
        }
        if (state.equals("denied") && refusedForGood(role)) state = "blocked";
        radio.report(role, state);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != ASK_PERMISSION || preparing == null) return;
        String role = preparing;
        preparing = null;
        if (radio.allowed(role)) {
            prepare(role, true);
            return;
        }
        getPreferences(MODE_PRIVATE).edit().putBoolean("asked", true).apply();
        radio.report(role, refusedForGood(role) ? "blocked" : "denied");
    }

    /** After two refusals Android stops showing the question, and only the settings screen can help. */
    private boolean refusedForGood(String role) {
        SharedPreferences memory = getPreferences(MODE_PRIVATE);
        if (!memory.getBoolean("asked", false)) return false;
        for (String p : BleRadio.permissions(role)) {
            if (checkSelfPermission(p) != android.content.pm.PackageManager.PERMISSION_GRANTED && !shouldShowRequestPermissionRationale(p)) return true;
        }
        return false;
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == ASK_PICTURE) {
            gotPicture(WebChromeClient.FileChooserParams.parseResult(result, data));
            return;
        }
        if (code != ASK_BLUETOOTH || preparing == null) return;
        String role = preparing;
        preparing = null;
        prepare(role, false);
    }

    private void openSettings(String page) {
        Intent i = page.equals("location")
                ? new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)
                : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null));
        try {
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            Log.w(TAG, "no settings screen", e);
        }
    }

    // ------------------------------------------------------------ the window

    @SuppressWarnings("deprecation")
    private void useWholeScreen() {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams p = w.getAttributes();
            p.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            w.setAttributes(p);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            w.setDecorFitsSystemWindows(false);
            WindowInsetsController c = w.getDecorView().getWindowInsetsController();
            if (c != null) {
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                c.hide(WindowInsets.Type.systemBars());
            }
        } else {
            w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION);
        }
    }

    /** Tells the page where notches are, and keeps it above the on-screen keyboard. */
    @SuppressWarnings("deprecation")
    private void watchEdges() {
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                int[] e = {0, 0, 0, 0};
                if (Build.VERSION.SDK_INT >= 30) {
                    Insets cut = insets.getInsets(WindowInsets.Type.displayCutout());
                    e = new int[] {cut.top, cut.right, cut.bottom, cut.left};
                    liftAbove(insets.getInsets(WindowInsets.Type.ime()).bottom);
                } else if (Build.VERSION.SDK_INT >= 28) {
                    DisplayCutout cut = insets.getDisplayCutout();
                    if (cut != null) e = new int[] {cut.getSafeInsetTop(), cut.getSafeInsetRight(), cut.getSafeInsetBottom(), cut.getSafeInsetLeft()};
                }
                edges = e;
                sendEdges();
                return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : insets.consumeSystemWindowInsets();
            }
        });
        if (Build.VERSION.SDK_INT >= 30) return;
        // Before Android 11 a full-screen window isn't told about the keyboard, so measure what it covers.
        root.getViewTreeObserver().addOnGlobalLayoutListener(new ViewTreeObserver.OnGlobalLayoutListener() {
            @Override
            public void onGlobalLayout() {
                Rect visible = new Rect();
                root.getWindowVisibleDisplayFrame(visible);
                int whole = root.getRootView().getHeight();
                int covered = whole - visible.bottom;
                liftAbove(covered > whole / 5 ? covered : 0);
            }
        });
    }

    private void liftAbove(int height) {
        if (height == keyboard) return;
        keyboard = height;
        root.setPadding(0, 0, 0, height);
    }

    private void sendEdges() {
        float d = getResources().getDisplayMetrics().density;
        try {
            event(new JSONObject().put("e", "insets").put("t", edges[0] / d).put("r", edges[1] / d)
                    .put("b", keyboard > 0 ? 0 : edges[2] / d).put("l", edges[3] / d));
        } catch (JSONException e) {
            Log.e(TAG, "edges", e);
        }
    }

    // ------------------------------------------------------------ coming and going

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused && web != null) useWholeScreen();
    }

    @Override
    protected void onStart() {
        super.onStart();
        tell("show");
    }

    @Override
    protected void onStop() {
        tell("hide");
        super.onStop();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (web == null) super.onBackPressed();
        else tell("back");
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            unregisterReceiver(bluetoothSwitch);
            gotPicture(null);
            root.removeView(web);
            web.destroy();
            web = null;
        }
        radio.shutdown();
        super.onDestroy();
    }
}
