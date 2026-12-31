package ch.lizge.sondra;

import android.annotation.SuppressLint;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.util.Log;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import ch.lizge.sondra.quellen.QuellenBridge;

import androidx.browser.customtabs.CustomTabsIntent;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * What the page asks of the app, and what the app hands the page.
 *
 * The page sees one object, `SondraNative` (androidx.webkit's
 * WebMessageListener), and only on https://sondra.lizge.ch — no other
 * address that might end up in the WebView gets it. A message is a JSON
 * object with an `id` and a `type`; the answer comes back with the same `id`.
 */
final class Bridge {
    private static final String OPENED_PATH = "/__app/opened/";
    /** Where `google-drive.html` sends the browser back after the Google sign-in. */
    static final String RETURN_SCHEME = "ch.lizge.sondra";
    static final String RETURN_HOST = "angemeldet";
    /** Back in Sondra without an answer by then: the browser was closed. */
    private static final long GAVE_UP_AFTER = 1500;

    private final MainActivity activity;
    private final Saver saver;
    private final Downloader downloader;
    private final YtDlp ytdlp;
    private final Fingerprint fingerprint;
    private Updater updater;
    private final Handler main = new Handler(Looper.getMainLooper());
    /** The sign-in is open in the browser. */
    private boolean signingIn;
    /** Google's answer, as the query of the address it came back with, until the page takes it. */
    private String signInAnswer;
    private JavaScriptReplyProxy page;
    private final List<JSONObject> waiting = new ArrayList<>();
    private final Map<String, Uri> served = Collections.synchronizedMap(new HashMap<>());
    private final Map<String, String> servedTypes = Collections.synchronizedMap(new HashMap<>());
    /** Files in the app's cache that are only passing through: token to the folder that goes once the page has read it. */
    private final Map<String, File> passing = Collections.synchronizedMap(new HashMap<>());
    /**
     * „Geräte“: while two devices look for each other, Android has to let
     * multicast in — WebRTC hides local addresses behind „….local“ names
     * that are resolved over mDNS, and without the lock most phones drop
     * those packets. Held only while a connection is being made.
     */
    private WifiManager.MulticastLock multicast;
    private final Runnable releaseMulticast = this::releaseMulticast;

    Bridge(MainActivity activity) {
        this.activity = activity;
        this.saver = new Saver(activity);
        this.downloader = new Downloader(activity, this);
        this.ytdlp = new YtDlp(activity, this);
        this.fingerprint = new Fingerprint(activity);
        // „Quellen“: extensions written for Mihon (Kotlin, ch.lizge.sondra.quellen).
        QuellenBridge.start(activity, this::tellEvent);
        // What the app's own sign-in kept before it went the website's way.
        activity.deleteSharedPreferences("drive");
    }

    void setUpdater(Updater updater) {
        this.updater = updater;
    }

    // The listener, and with it every reply proxy, exists only where the feature does.
    @SuppressLint("RequiresFeature")
    void attach(WebView webView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            Log.w(MainActivity.TAG, "WebView ohne WebMessageListener: Sondra läuft ohne die Teile der App");
            return;
        }
        WebViewCompat.addWebMessageListener(webView, "SondraNative", Collections.singleton(MainActivity.ORIGIN),
                (view, message, origin, isMainFrame, reply) -> {
                    if (!isMainFrame || !MainActivity.isOwn(origin)) return;
                    if (page == null) Log.i(MainActivity.TAG, "Seite verbunden");
                    page = reply;
                    String data = message.getType() == WebMessageCompat.TYPE_STRING ? message.getData() : null;
                    if (data == null) return;
                    try {
                        handle(new JSONObject(data), reply);
                    } catch (JSONException e) {
                        Log.w(MainActivity.TAG, "Unlesbare Nachricht der Seite");
                    }
                });
    }

    private void handle(JSONObject message, JavaScriptReplyProxy reply) throws JSONException {
        String id = message.optString("id");
        switch (message.optString("type")) {
            case "hello":
                answer(reply, id, new JSONObject().put("version", activity.version()));
                break;
            case "sign-in":
                answer(reply, id, openSignIn(message.optString("url")));
                break;
            case "sign-in-result": {
                String taken = signInAnswer;
                signInAnswer = null;
                answer(reply, id, taken != null ? taken : JSONObject.NULL);
                break;
            }
            case "opened":
                answer(reply, id, takeOpened());
                break;
            case "save-begin":
                saver.begin(message.optString("name"), message.optString("mime"), message.optString("dir"), result -> answer(reply, id, result));
                break;
            case "save-chunk":
                saver.chunk(message.optInt("handle"), message.optString("data"), result -> answer(reply, id, result));
                break;
            case "save-end":
                saver.end(message.optInt("handle"), result -> answer(reply, id, result));
                break;
            case "save-abort":
                saver.abort(message.optInt("handle"));
                break;
            case "direct-download":
                activity.askNotificationsOnce();
                // Before Android 10 the folder needs the storage permission.
                activity.withStorage(
                        () -> downloader.downloadDirect(
                                message.optString("url"),
                                message.optString("filename"),
                                message.optString("mime"),
                                message.optString("subFolder"),
                                message.optString("job"),
                                result -> answer(reply, id, result)),
                        () -> denied(reply, id));
                break;
            case "direct-download-abort":
                downloader.abort(message.optString("job"));
                answer(reply, id, new JSONObject().put("ok", true));
                break;
            case "theme":
                activity.setPageDark(message.optBoolean("dark"));
                break;

            // --- A short buzz where a finger did something that counts (1.2.23); no answer ---
            case "haptic":
                activity.haptic(message.optString("kind"), message.optDouble("power", 0));
                break;

            // --- „Quellen“: extensions written for Mihon, chapters into Download/Sondra/Lesen ---
            case "quellen":
                if ("download".equals(message.optString("action"))) {
                    activity.askNotificationsOnce();
                    // Before Android 10 the folder needs the storage permission.
                    activity.withStorage(
                            () -> QuellenBridge.handle(message, result -> answer(reply, id, result)),
                            () -> denied(reply, id));
                } else {
                    QuellenBridge.handle(message, result -> answer(reply, id, result));
                }
                break;

            // --- yt-dlp on the device, as in the Windows app ---
            case "ytdlp-info":
                ytdlp.info(message.optString("url"), result -> answer(reply, id, result));
                break;
            case "ytdlp-download": {
                YtDlp.Order order = new YtDlp.Order();
                order.url = message.optString("url");
                order.mode = message.optString("mode", "video");
                order.height = message.optInt("height", 0);
                order.audioFormat = message.optString("audioFormat", "m4a");
                order.label = message.optString("title");
                order.name = message.optString("name").trim().isEmpty() ? null : message.optString("name");
                order.folder = message.optString("subFolder");
                order.keep = message.optBoolean("keep", true);
                order.offer = message.optBoolean("offer", false);
                activity.askNotificationsOnce();
                activity.withStorage(() -> ytdlp.download(order, result -> answer(reply, id, result)), () -> denied(reply, id));
                break;
            }
            case "ytdlp-state":
                answer(reply, id, ytdlp.state(message.optString("job")));
                break;
            case "ytdlp-cancel":
                ytdlp.cancel(message.optString("job"));
                answer(reply, id, new JSONObject().put("ok", true));
                break;

            // --- Auto-Updater ---
            case "update-state":
                answer(reply, id, updater != null ? updater.getState() : new JSONObject().put("status", "off"));
                break;
            case "update-check":
                if (updater != null) {
                    updater.checkForUpdates(true, result -> answer(reply, id, result));
                } else {
                    answer(reply, id, new JSONObject().put("status", "off"));
                }
                break;
            case "update-download":
                if (updater != null) {
                    updater.startDownload(result -> answer(reply, id, result));
                } else {
                    answer(reply, id, new JSONObject().put("status", "off"));
                }
                break;
            case "update-install":
                boolean started = updater != null && updater.installUpdate();
                answer(reply, id, new JSONObject().put("ok", started));
                break;

            case "multicast":
                answer(reply, id, new JSONObject().put("ok", setMulticast(message.optBoolean("on", false))));
                break;

            // --- Screen Wake Lock / Power Save Blocker ---
            case "wake-lock":
            case "power-save-blocker":
                activity.setKeepScreenOn(message.optBoolean("active", false));
                answer(reply, id, new JSONObject().put("ok", true));
                break;

            // --- With locking after a while set, what was on the screen is covered until the page has drawn (1.3.9) ---
            case "privacy":
                if (message.optBoolean("painted", false)) activity.uncover();
                else activity.setArmed(message.optBoolean("armed", false));
                break;

            // --- The widgets on the home screen (1.3.10): what the page says they show, and putting one there ---
            case "widgets": {
                JSONObject state = message.optJSONObject("state");
                if (state != null) Widgets.keep(activity, state);
                answer(reply, id, new JSONObject().put("ok", state != null).put("pin", Widgets.canPin(activity)));
                break;
            }
            case "widget-pin":
                answer(reply, id, new JSONObject().put("ok", Widgets.pin(activity, message.optString("kind"))));
                break;

            // --- Reading: the system bars away while the reader is open (1.2.21) ---
            case "immersive":
                activity.setReading(message.optBoolean("on", false));
                answer(reply, id, new JSONObject().put("ok", true));
                break;

            // --- Where the page must leave room: cutout, rounded corners, gesture edges (1.2.22) ---
            case "insets":
                answer(reply, id, activity.edges());
                break;

            // --- The page's own key, wrapped by this phone's Keystore (1.3.13, DeviceKey.java) ---
            case "device-key": {
                String value = message.optString("value");
                String done = "wrap".equals(message.optString("action")) ? DeviceKey.wrap(value) : DeviceKey.unwrap(value);
                answer(reply, id, done != null ? new JSONObject().put("ok", true).put("value", done) : new JSONObject().put("ok", false).put("error", "keystore"));
                break;
            }

            // --- The PIN's data key, opened by a fingerprint (1.2.22, Fingerprint.java) ---
            case "fingerprint": {
                String action = message.optString("action");
                Fingerprint.Done done = new Fingerprint.Done() {
                    @Override
                    public void ok(String value) {
                        try {
                            answer(reply, id, new JSONObject().put("ok", true).put("value", value));
                        } catch (JSONException ignored) {
                            // Nothing to say then.
                        }
                    }

                    @Override
                    public void failed(String code) {
                        try {
                            answer(reply, id, new JSONObject().put("ok", false).put("error", code));
                        } catch (JSONException ignored) {
                            // Nothing to say then.
                        }
                    }
                };
                if ("state".equals(action)) answer(reply, id, new JSONObject()
                        .put("ok", true)
                        .put("state", fingerprint.state())
                        .put("finger", fingerprint.hasFinger())
                        .put("face", fingerprint.hasFace()));
                else if ("enroll".equals(action)) fingerprint.enroll(message.optString("key"), done);
                else if ("open".equals(action)) fingerprint.open(message.optString("wrapped"), done);
                else if ("forget".equals(action)) {
                    fingerprint.forget();
                    answer(reply, id, new JSONObject().put("ok", true));
                } else answer(reply, id, new JSONObject().put("ok", false).put("error", "rejected"));
                break;
            }

            // --- Fullscreen Screen Orientation ---
            case "fullscreen-orientation": {
                String mode = message.optString("orientation");
                activity.runOnUiThread(() -> {
                    if ("portrait".equals(mode)) {
                        activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT);
                    } else if ("landscape".equals(mode)) {
                        activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                    } else {
                        activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                    }
                });
                answer(reply, id, new JSONObject().put("ok", true));
                break;
            }

            default:
                answer(reply, id, new JSONObject().put("ok", false).put("error", "rejected"));
        }
    }

    /** Android 9 and older: without the storage permission nothing goes into Downloads. */
    private void denied(JavaScriptReplyProxy reply, String id) {
        try {
            answer(reply, id, new JSONObject().put("ok", false).put("error", "permission"));
        } catch (JSONException ignored) {
            // Nothing to say then.
        }
    }

    /** An event the page listens for, posted on the main thread. */
    @SuppressLint("RequiresFeature")
    void tellEvent(JSONObject event) {
        activity.runOnUiThread(() -> {
            if (page == null) return;
            try {
                page.postMessage(event.toString());
            } catch (IllegalStateException ignored) {
                // The page went away meanwhile.
            }
        });
    }

    /** Lets multicast in for a while (at most two minutes per request), or no longer. */
    private boolean setMulticast(boolean on) {
        main.removeCallbacks(releaseMulticast);
        if (!on) {
            releaseMulticast();
            return true;
        }
        try {
            if (multicast == null) {
                WifiManager wifi = (WifiManager) activity.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wifi == null) return false;
                multicast = wifi.createMulticastLock("sondra-geraete");
                multicast.setReferenceCounted(false);
            }
            if (!multicast.isHeld()) multicast.acquire();
            main.postDelayed(releaseMulticast, 120_000);
            return true;
        } catch (RuntimeException e) {
            Log.w(MainActivity.TAG, "Multicast nicht freigegeben: " + e.getMessage());
            return false;
        }
    }

    private void releaseMulticast() {
        if (multicast != null && multicast.isHeld()) multicast.release();
    }

    /** Emits an update state change event to the web page. */
    @SuppressLint("RequiresFeature")
    void tellUpdate(JSONObject state) {
        if (page == null) return;
        try {
            page.postMessage(new JSONObject().put("event", "update").put("state", state).toString());
        } catch (JSONException | IllegalStateException ignored) {}
    }

    /* ---------------------------------------------------------------- */
    /* The Google sign-in                                                */
    /* ---------------------------------------------------------------- */

    private JSONObject openSignIn(String address) throws JSONException {
        Uri url = Uri.parse(address);
        // Only Google's sign-in; the page has no reason to open anything else this way.
        if (!"https".equals(url.getScheme()) || !"accounts.google.com".equals(url.getHost())) {
            return new JSONObject().put("ok", false).put("error", "rejected");
        }
        try {
            new CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(activity, url);
        } catch (ActivityNotFoundException e) {
            return new JSONObject().put("ok", false).put("error", "Kein Browser für die Anmeldung bei Google gefunden.");
        }
        signingIn = true;
        signInAnswer = null;
        Log.i(MainActivity.TAG, "Anmeldung bei Google im Browser geöffnet");
        return new JSONObject().put("ok", true);
    }

    static boolean isSignInReturn(Uri data) {
        if (data == null) return false;
        if (RETURN_SCHEME.equals(data.getScheme())) return RETURN_HOST.equals(data.getHost());
        // As an App Link (once Android trusts the app for the site), the
        // browser may hand Google's return to the page straight to the app.
        return "https".equals(data.getScheme()) && MainActivity.isOwn(data)
                && "/google-drive.html".equals(data.getPath())
                && (data.getEncodedQuery() != null || data.getEncodedFragment() != null);
    }

    /** Google's answer is back: kept for the page, and the page is told. */
    void signInReturned(Uri data) {
        StringBuilder query = new StringBuilder();
        if (data.getEncodedQuery() != null) query.append(data.getEncodedQuery());
        if (!RETURN_SCHEME.equals(data.getScheme()) && data.getEncodedFragment() != null) {
            if (query.length() > 0) query.append('&');
            query.append(data.getEncodedFragment());
        }
        signingIn = false;
        signInAnswer = query.toString();
        Log.i(MainActivity.TAG, "Zurück von der Anmeldung bei Google");
        tell("sign-in");
    }

    /** Sondra is in front again, after the browser, a picker or another app. */
    void resumed() {
        if (!signingIn) return;
        main.postDelayed(() -> {
            if (signingIn && signInAnswer == null) {
                signingIn = false;
                tell("sign-in-closed");
            }
        }, GAVE_UP_AFTER);
    }

    /** An event for the page, if it listens already; otherwise it asks when it is ready. */
    @SuppressLint("RequiresFeature")
    private void tell(String event) {
        if (page == null) return;
        try {
            page.postMessage(new JSONObject().put("event", event).toString());
        } catch (JSONException | IllegalStateException e) {
            // The page asks itself when it is ready.
        }
    }

    /** Answers on the main thread, as the reply proxy wants. */
    @SuppressLint("RequiresFeature")
    private void answer(JavaScriptReplyProxy reply, String id, Object result) {
        activity.runOnUiThread(() -> {
            try {
                reply.postMessage(new JSONObject().put("id", id).put("answer", result).toString());
            } catch (JSONException | IllegalStateException e) {
                // The page went away meanwhile; nobody waits for the answer.
            }
        });
    }

    /* ---------------------------------------------------------------- */
    /* Files shared with Sondra or opened with it                        */
    /* ---------------------------------------------------------------- */

    /** Takes the files an intent brings; the page collects them, now or when it asks. */
    @SuppressLint("RequiresFeature")
    void received(Intent intent) {
        if (intent == null) return;
        List<Uri> uris = new ArrayList<>();
        String action = intent.getAction();
        if (Intent.ACTION_SEND.equals(action)) {
            Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (uri != null) uris.add(uri);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (list != null) uris.addAll(list);
        } else if (Intent.ACTION_VIEW.equals(action) && intent.getData() != null
                && "content".equals(intent.getData().getScheme())) {
            uris.add(intent.getData());
        }
        if (uris.isEmpty()) {
            ClipData clip = intent.getClipData();
            if (clip != null && (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action))) {
                for (int i = 0; i < clip.getItemCount(); i++) {
                    if (clip.getItemAt(i).getUri() != null) uris.add(clip.getItemAt(i).getUri());
                }
            }
        }
        if (uris.isEmpty() && Intent.ACTION_SEND.equals(action) && "text/plain".equals(intent.getType())) {
            // A link shared from the browser (1.2.20): the page opens it in „Quellen“. Only the first web address counts.
            CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            java.util.regex.Matcher found = text == null ? null : java.util.regex.Pattern.compile("https?://[^\\s<>\"']+").matcher(text);
            intent.setAction(Intent.ACTION_MAIN);
            if (found == null || !found.find()) return;
            try {
                waiting.add(new JSONObject().put("link", found.group()));
            } catch (JSONException e) {
                return;
            }
            Log.i(MainActivity.TAG, "Link geteilt");
            tell("opened");
            return;
        }
        uris.removeIf((uri) -> !fromElsewhere(uri));
        if (uris.isEmpty()) return;
        // Taken now, so a second share does not repeat the first one.
        intent.setAction(Intent.ACTION_MAIN);
        for (Uri uri : uris) {
            JSONObject entry = describe(uri);
            if (entry != null) waiting.add(entry);
        }
        Log.i(MainActivity.TAG, "Geteilt oder geöffnet: " + waiting.size() + " Datei(en)");
        tell("opened");
    }

    private JSONObject describe(Uri uri) {
        String name = null;
        long size = -1;
        try (Cursor cursor = activity.getContentResolver().query(uri,
                new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                name = cursor.getString(0);
                if (!cursor.isNull(1)) size = cursor.getLong(1);
            }
        } catch (RuntimeException e) {
            // Without a name the file still comes, called after its address.
        }
        if (name == null) name = uri.getLastPathSegment() != null ? uri.getLastPathSegment() : "geteilt";
        String type;
        try {
            type = activity.getContentResolver().getType(uri);
        } catch (RuntimeException e) {
            type = null;
        }
        String token = UUID.randomUUID().toString();
        served.put(token, uri);
        servedTypes.put(token, type != null ? type : "application/octet-stream");
        try {
            return new JSONObject()
                    .put("url", MainActivity.ORIGIN + OPENED_PATH + token)
                    .put("name", name)
                    .put("type", type != null ? type : "")
                    .put("size", size);
        } catch (JSONException e) {
            return null;
        }
    }

    /** An address under which the page may fetch this file once (a download on its way to Drive). */
    String offer(Uri uri, String type) {
        String token = UUID.randomUUID().toString();
        served.put(token, uri);
        servedTypes.put(token, type);
        return MainActivity.ORIGIN + OPENED_PATH + token;
    }

    /** The same for a file of the app's own cache: `folder` goes as soon as the page has read it. */
    String offerOnce(File file, File folder, String type) {
        String address = offer(Uri.fromFile(file), type);
        passing.put(address.substring(address.lastIndexOf('/') + 1), folder);
        return address;
    }

    private JSONArray takeOpened() {
        JSONArray out = new JSONArray();
        for (JSONObject entry : waiting) out.put(entry);
        waiting.clear();
        return out;
    }

    /**
     * The page fetching a shared file: streamed from Android, once. Any other
     * address goes to the network as usual (null).
     */
    WebResourceResponse intercept(WebResourceRequest request) {
        Uri url = request.getUrl();
        if (url == null || !MainActivity.isOwn(url) || url.getPath() == null) return null;
        // Read by the page, never shown as one: what comes from elsewhere would act as Sondra.
        if (request.isForMainFrame() && isInner(url)) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", QuellenBridge.guarded(), new ByteArrayInputStream(new byte[0]));
        }
        if (QuellenBridge.PAGE_PATH.equals(url.getPath())) return QuellenBridge.page(url);
        if (url.getPath().startsWith("/__app/quellen/")) return QuellenBridge.picture(url);
        if (url.getPath().startsWith(QuellenBridge.KEPT_PATH)) {
            String range = null;
            Map<String, String> asked = request.getRequestHeaders();
            if (asked != null) {
                for (Map.Entry<String, String> header : asked.entrySet()) {
                    if ("range".equalsIgnoreCase(header.getKey())) range = header.getValue();
                }
            }
            return QuellenBridge.kept(url, range);
        }
        if (!url.getPath().startsWith(OPENED_PATH)) return null;
        String token = url.getPath().substring(OPENED_PATH.length());
        Uri uri = served.remove(token);
        String type = servedTypes.remove(token);
        Map<String, String> headers = QuellenBridge.guarded();
        headers.put("Cache-Control", "no-store");
        if (uri == null) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", headers, null);
        }
        try {
            InputStream in = activity.getContentResolver().openInputStream(uri);
            File folder = passing.remove(token);
            if (folder != null && in != null) {
                in = new FilterInputStream(in) {
                    @Override
                    public void close() throws IOException {
                        super.close();
                        YtDlp.deleteAll(folder);
                    }
                };
            }
            return new WebResourceResponse(type, null, 200, "OK", headers, in);
        } catch (FileNotFoundException | SecurityException e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", headers, null);
        }
    }

    /** Whether an address is one the app answers itself. */
    static boolean isInner(Uri url) {
        return url.getPath() != null && url.getPath().startsWith("/__app/");
    }

    /** Only files another app hands over: an address into Sondra's own folder is none of its business. */
    private static boolean fromElsewhere(Uri uri) {
        String owner = uri.getAuthority();
        return "content".equals(uri.getScheme()) && owner != null && !owner.contains("ch.lizge.sondra");
    }

    static String quote(String text) {
        return JSONObject.quote(text);
    }
}
