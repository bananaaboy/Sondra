package ch.lizge.sondra;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Log;
import android.webkit.MimeTypeMap;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import com.yausername.youtubedl_android.YoutubeDLException;
import com.yausername.youtubedl_android.YoutubeDLRequest;
import com.yausername.youtubedl_android.YoutubeDLResponse;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

import kotlin.Unit;
import kotlin.jvm.functions.Function3;

/**
 * Downloading as the Windows app does: yt-dlp on the device.
 *
 * The Windows app runs yt-dlp on the user's own machine (desktop/downloader.mjs),
 * so every site yt-dlp knows loads in full resolution. On the phone the page
 * had only the website's resolver — YouTube at 360p, many sites not at all.
 * youtubedl-android brings yt-dlp with its own Python and FFmpeg; it is
 * unpacked on first use, not at the start of the app, and yt-dlp is brought
 * up to date from its GitHub releases once a week, as the Windows app does —
 * the sites change faster than Sondra is released.
 *
 * Until 1.3.15 the first use ended the whole app: R8 had taken the constructors
 * from the classes that unpack Python (proguard-rules.pro), which is an Error,
 * not an Exception, and nobody caught it. So the work below catches Throwable
 * and says what went wrong, and `LadeProbe` goes this way on a real Android in
 * every build (android/launch-check.sh).
 *
 * A download is written to the app's own cache, joined there by FFmpeg, then
 * handed to Downloads/Sondra and the cache cleared; what a crash left there is
 * cleared at the next start. Progress goes to the page as `ytdlp` events and to
 * a notification; `state` tells a page that missed one, or was loaded anew.
 */
final class YtDlp {
    interface Done {
        void done(JSONObject result);
    }

    /** What the page asks for. */
    static final class Order {
        String url;
        /** „video“ or „audio“. */
        String mode = "video";
        /** At most this many lines; 0 for the best. */
        int height;
        String audioFormat = "m4a";
        /** For the list and the notification. */
        String label;
        /** The file name wished for, with or without an ending; null for the title yt-dlp reads. */
        String name;
        /** Under Downloads/Sondra („Serie/Staffel 1“), or empty. */
        String folder = "";
        /** A copy stays in Downloads/Sondra. */
        boolean keep = true;
        /** The page may fetch the file once (it sends it on to Drive). */
        boolean offer;
    }

    private static final String TAG = MainActivity.TAG;
    private static final String CHANNEL_ID = "sondra_ytdlp";
    private static final String PREFS = "ytdlp";
    private static final String WORK = "ytdlp";
    private static final long UPDATE_EVERY_MS = 7L * 24 * 60 * 60 * 1000;
    private static final Set<String> AUDIO = new HashSet<>(Arrays.asList("m4a", "mp3", "opus", "flac", "wav"));

    private static final Object readyLock = new Object();
    private static boolean ready;
    private static boolean swept;
    /** The last word on every job of this process, for a page that asks. */
    private static final Map<String, JSONObject> last = Collections.synchronizedMap(new LinkedHashMap<String, JSONObject>() {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, JSONObject> eldest) {
            return size() > 60;
        }
    });

    private final MainActivity activity;
    private final Bridge bridge;
    private final NotificationManager notifications;
    private final ExecutorService pool = Executors.newFixedThreadPool(3);
    /** Looking something up does not wait behind three downloads. */
    private final ExecutorService asking = Executors.newFixedThreadPool(2);
    private final Set<String> cancelled = Collections.newSetFromMap(new ConcurrentHashMap<>());
    private final AtomicInteger notificationIds = new AtomicInteger(5000);

    YtDlp(MainActivity activity, Bridge bridge) {
        this.activity = activity;
        this.bridge = bridge;
        this.notifications = (NotificationManager) activity.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && notifications != null) {
            notifications.createNotificationChannel(new NotificationChannel(
                    CHANNEL_ID, "Herunterladen mit yt-dlp", NotificationManager.IMPORTANCE_LOW));
        }
        // Once per process: what a download left lying when the app ended in the middle of it.
        Context app = activity.getApplicationContext();
        asking.execute(() -> {
            synchronized (readyLock) {
                if (swept) return;
                swept = true;
                deleteAll(workFolder(app));
            }
        });
    }

    private static File workFolder(Context context) {
        return new File(context.getCacheDir(), WORK);
    }

    /* ---------------------------------------------------------------- */
    /* The work itself — without the page, so that LadeProbe goes the same way */
    /* ---------------------------------------------------------------- */

    /** Unpacks Python, yt-dlp and FFmpeg once, and brings yt-dlp up to date once a week. */
    static void ensureReady(Context context) throws YoutubeDLException {
        Context app = context.getApplicationContext();
        synchronized (readyLock) {
            if (!ready) {
                YoutubeDL.getInstance().init(app);
                FFmpeg.getInstance().init(app);
                ready = true;
                Log.i(TAG, "yt-dlp bereit: " + YoutubeDL.getInstance().versionName(app));
            }
            // Inside the lock: nobody starts yt-dlp while its file is being replaced.
            SharedPreferences prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            if (System.currentTimeMillis() - prefs.getLong("updatedAt", 0) <= UPDATE_EVERY_MS) return;
            try {
                YoutubeDL.getInstance().updateYoutubeDL(app, YoutubeDL.UpdateChannel._STABLE);
                prefs.edit().putLong("updatedAt", System.currentTimeMillis()).apply();
                Log.i(TAG, "yt-dlp aktualisiert: " + YoutubeDL.getInstance().versionName(app));
            } catch (Exception | LinkageError e) {
                // The bundled one still works; next time again.
                Log.w(TAG, "yt-dlp nicht aktualisiert: " + e.getClass().getSimpleName());
            }
        }
    }

    /** Only web addresses: anything else in that place would be read as an option of yt-dlp. */
    private static YoutubeDLRequest request(String url) throws IOException {
        String scheme = url == null ? null : Uri.parse(url.trim()).getScheme();
        if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) throw new IOException("Das ist keine Webadresse.");
        YoutubeDLRequest request = new YoutubeDLRequest(url.trim());
        request.addOption("--ignore-config");
        request.addOption("--no-playlist");
        request.addOption("--no-warnings");
        return request;
    }

    /** What lies behind an address: title, length, picture, and the heights it comes in. */
    static JSONObject look(Context context, String url) throws Exception {
        YoutubeDLRequest request = request(url);
        ensureReady(context);
        request.addOption("--dump-single-json");
        // A playlist as the list of its titles; without this every single one would be looked up first.
        request.addOption("--flat-playlist");
        YoutubeDLResponse response = YoutubeDL.getInstance().execute(request, null, null);
        JSONObject json = new JSONObject(response.getOut());
        JSONArray entries = json.optJSONArray("entries");
        if (entries != null) {
            JSONArray titles = new JSONArray();
            for (int i = 0; i < entries.length() && titles.length() < 1000; i++) {
                JSONObject entry = entries.optJSONObject(i);
                String address = entry == null ? "" : entry.optString("url", entry.optString("webpage_url", ""));
                if (address.startsWith("https://") || address.startsWith("http://")) titles.put(new JSONObject().put("url", address).put("title", entry.optString("title", "")));
            }
            return new JSONObject().put("ok", true).put("title", json.optString("title", "")).put("entries", titles);
        }
        TreeSet<Integer> heights = new TreeSet<>(Collections.reverseOrder());
        boolean video = false;
        JSONArray formats = json.optJSONArray("formats");
        if (formats != null) {
            for (int i = 0; i < formats.length(); i++) {
                JSONObject format = formats.optJSONObject(i);
                if (format == null) continue;
                String vcodec = format.optString("vcodec", "none");
                int height = format.optInt("height", 0);
                if (!"none".equals(vcodec) && height > 0) {
                    video = true;
                    heights.add(height);
                }
            }
        }
        if (!video && json.optInt("height", 0) > 0) {
            video = true;
            heights.add(json.optInt("height"));
        }
        JSONArray list = new JSONArray();
        for (int height : heights) list.put(height);
        return new JSONObject()
                .put("ok", true)
                .put("title", json.optString("title", ""))
                .put("uploader", json.optString("uploader", json.optString("channel", "")))
                .put("duration", json.optDouble("duration", 0))
                .put("thumbnail", json.optString("thumbnail", ""))
                .put("extractor", json.optString("extractor_key", json.optString("extractor", "")))
                .put("video", video)
                .put("heights", list);
    }

    /** Fetches what was ordered into `folder` and returns the finished file there. */
    static File fetch(Context context, Order order, File folder, String job, Function3<Float, Long, String, Unit> tell) throws Exception {
        YoutubeDLRequest request = request(order.url);
        ensureReady(context);
        if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("Zwischenablage nicht anlegbar");
        request.addOption("-o", folder.getAbsolutePath() + (order.name != null ? "/datei.%(ext)s" : "/%(title).120B.%(ext)s"));
        request.addOption("--no-mtime");
        request.addOption("--newline");
        // A stream in pieces: several at once, and one that is missing is a failure, never a silent gap in the film.
        request.addOption("-N", "5");
        request.addOption("--abort-on-unavailable-fragments");
        // Sondra's own service answers a file in ranges only: one call there lasts seconds.
        if (order.url.startsWith(MainActivity.ORIGIN + "/api/stream")) request.addOption("--http-chunk-size", "8M");
        if ("audio".equals(order.mode)) {
            request.addOption("-f", "ba/b");
            request.addOption("-x");
            request.addOption("--audio-format", AUDIO.contains(order.audioFormat) ? order.audioFormat : "m4a");
            request.addOption("--audio-quality", "0");
        } else {
            // The highest up to the chosen height, as MP4 with AAC where
            // the site has it — what every phone plays.
            request.addOption("-f", "bv*+ba/b");
            request.addOption("-S", (order.height > 0 ? "res:" + order.height + "," : "") + "ext:mp4:m4a");
            request.addOption("--merge-output-format", "mp4");
        }
        YoutubeDL.getInstance().execute(request, job, tell);
        File file = largestIn(folder);
        if (file == null) throw new IOException("yt-dlp hat keine Datei geschrieben.");
        return file;
    }

    /** The file's name in Downloads: the one wished for, with the ending the file really has. */
    private static String nameFor(Order order, File file) {
        if (order.name == null) return file.getName();
        String real = file.getName().contains(".") ? file.getName().substring(file.getName().lastIndexOf('.')) : "";
        String base = Saver.cleanName(order.name);
        int dot = base.lastIndexOf('.');
        if (dot > 0 && base.length() - dot <= 6) base = base.substring(0, dot);
        return base + real;
    }

    /* ---------------------------------------------------------------- */
    /* For the page                                                      */
    /* ---------------------------------------------------------------- */

    void info(String url, Done done) {
        asking.execute(() -> {
            try {
                reply(done, look(activity, url));
            } catch (Throwable e) {
                Log.w(TAG, "yt-dlp (Info): " + e.getClass().getSimpleName());
                reply(done, failure(e));
            }
        });
    }

    /** How every download of this process stands, or the one asked for. */
    JSONObject state(String job) throws JSONException {
        JSONArray jobs = new JSONArray();
        synchronized (last) {
            for (Map.Entry<String, JSONObject> entry : last.entrySet()) {
                if (job.isEmpty() || job.equals(entry.getKey())) jobs.put(entry.getValue());
            }
        }
        return new JSONObject().put("ok", true).put("jobs", jobs);
    }

    /**
     * Starts a download and answers at once with its id; how it goes comes as
     * `ytdlp` events: running with a percentage, then done, failed or cancelled.
     */
    void download(Order order, Done done) {
        String job = "y" + System.currentTimeMillis() + "-" + notificationIds.incrementAndGet();
        int notification = notificationIds.incrementAndGet();
        String label = order.label != null && !order.label.trim().isEmpty() ? order.label.trim() : order.url;
        progress(job, notification, label, 0, -1);
        try {
            reply(done, new JSONObject().put("ok", true).put("job", job));
        } catch (JSONException ignored) {}
        LoadService.begin(activity);
        pool.execute(() -> {
            File folder = new File(workFolder(activity), job);
            boolean handedOver = false;
            try {
                if (cancelled.contains(job)) throw new YoutubeDL.CanceledException();
                final long[] lastTell = {0};
                File file = fetch(activity, order, folder, job, (percent, eta, line) -> {
                    // Cancelled while yt-dlp was starting: there was no process to end then.
                    if (cancelled.contains(job)) stop(job);
                    long now = System.currentTimeMillis();
                    if (now - lastTell[0] > 600) {
                        lastTell[0] = now;
                        progress(job, notification, label, percent, eta);
                    }
                    return Unit.INSTANCE;
                });
                if (cancelled.contains(job)) throw new YoutubeDL.CanceledException();
                progress(job, notification, label, 100, 0);
                String name = nameFor(order, file);
                JSONObject event = new JSONObject().put("name", name).put("bytes", file.length());
                if (order.keep) {
                    Kept kept = intoDownloads(activity, file, order.folder, name);
                    event.put("name", kept.name).put("savedPath", kept.where);
                    if (order.offer && kept.uri != null) event.put("offeredUrl", bridge.offer(kept.uri, kept.mime));
                } else {
                    // Only on its way to somewhere else: the page fetches it once, then it is gone here.
                    event.put("offeredUrl", bridge.offerOnce(file, folder, mimeOf(name)));
                    handedOver = true;
                }
                finish(job, notification, "done", event);
            } catch (Throwable e) {
                if (cancelled.contains(job) || e instanceof YoutubeDL.CanceledException) {
                    finish(job, notification, "cancelled", new JSONObject());
                } else {
                    Log.w(TAG, "yt-dlp (Laden): " + e.getClass().getSimpleName());
                    JSONObject event = new JSONObject();
                    try {
                        event.put("error", reason(e));
                    } catch (JSONException ignored) {}
                    finish(job, notification, "error", event);
                }
            } finally {
                cancelled.remove(job);
                if (!handedOver) deleteAll(folder);
                LoadService.end(activity);
            }
        });
    }

    void cancel(String job) {
        // Only what runs or waits: a mark for one long finished would stay forever.
        JSONObject known = last.get(job);
        if (known == null || !"running".equals(known.optString("status"))) return;
        cancelled.add(job);
        asking.execute(() -> stop(job));
    }

    private static void stop(String job) {
        try {
            YoutubeDL.getInstance().destroyProcessById(job);
        } catch (Exception | LinkageError ignored) {
            // Not running yet, or no longer.
        }
    }

    /* ---------------------------------------------------------------- */

    private void tell(String job, JSONObject event) {
        last.put(job, event);
        bridge.tellEvent(event);
    }

    private void progress(String job, int notification, String label, float percent, long eta) {
        try {
            tell(job, new JSONObject()
                    .put("event", "ytdlp")
                    .put("job", job)
                    .put("status", "running")
                    .put("title", label)
                    .put("progress", Math.max(0, Math.min(100, percent)))
                    .put("eta", eta));
        } catch (JSONException ignored) {}
        notify(notification, label, percent, false, null);
    }

    private void finish(String job, int notification, String status, JSONObject event) {
        JSONObject before = last.get(job);
        try {
            event.put("event", "ytdlp").put("job", job).put("status", status);
            if (before != null) event.put("title", before.optString("title"));
        } catch (JSONException ignored) {}
        tell(job, event);
        if ("done".equals(status)) {
            notify(notification, event.optString("name"), 100, true, event.has("savedPath") ? "In Downloads/Sondra gespeichert" : "Geladen");
        } else if ("error".equals(status)) notify(notification, "Nicht geladen", 0, true, event.optString("error"));
        else if (notifications != null) notifications.cancel(notification);
    }

    @SuppressLint("MissingPermission")
    private void notify(int id, String title, float percent, boolean finished, String text) {
        if (notifications == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) return;
        try {
            NotificationCompat.Builder builder = new NotificationCompat.Builder(activity, CHANNEL_ID)
                    .setSmallIcon(finished ? android.R.drawable.stat_sys_download_done : android.R.drawable.stat_sys_download)
                    .setContentTitle(title)
                    .setOnlyAlertOnce(true)
                    .setOngoing(!finished)
                    .setAutoCancel(finished);
            if (finished) {
                if (text != null) builder.setContentText(text);
            } else if (percent > 0) {
                builder.setProgress(100, Math.round(percent), false).setContentText(Math.round(percent) + " %");
            } else {
                builder.setProgress(0, 0, true).setContentText("Wird vorbereitet …");
            }
            notifications.notify(id, builder.build());
        } catch (Exception ignored) {}
    }

    /** The finished file: the largest in its folder (yt-dlp leaves at most a thumbnail beside it). */
    private static File largestIn(File folder) {
        File[] files = folder.listFiles();
        if (files == null) return null;
        File best = null;
        for (File file : files) {
            if (!file.isFile() || file.getName().endsWith(".part") || file.getName().endsWith(".ytdl")) continue;
            if (best == null || file.length() > best.length()) best = file;
        }
        return best;
    }

    /** Where a file went: its name there, the way in words, and Android's address of it. */
    static final class Kept {
        final String name;
        final String where;
        final Uri uri;
        final String mime;

        Kept(String name, String where, Uri uri, String mime) {
            this.name = name;
            this.where = where;
            this.uri = uri;
            this.mime = mime;
        }
    }

    private static String mimeOf(String name) {
        String ext = name.contains(".") ? name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT) : "";
        String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return mime != null ? mime : "application/octet-stream";
    }

    /** Copies the file into Downloads/Sondra, in the folder asked for. */
    static Kept intoDownloads(Context context, File source, String folder, String name) throws IOException {
        String mime = mimeOf(name);
        String sub = Saver.cleanDir(folder);
        String shown = "Downloads/Sondra/" + (sub.isEmpty() ? "" : sub + "/");
        if (Build.VERSION.SDK_INT >= 29) {
            ContentResolver resolver = context.getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Sondra" + (sub.isEmpty() ? "" : "/" + sub));
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new IOException("Downloads nicht beschreibbar");
            try (InputStream in = new FileInputStream(source); OutputStream out = resolver.openOutputStream(uri)) {
                if (out == null) throw new IOException("Downloads nicht beschreibbar");
                copy(in, out);
            } catch (IOException | RuntimeException e) {
                resolver.delete(uri, null, null);
                throw e;
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(uri, done, null, null);
            return new Kept(name, shown + name, uri, mime);
        }
        File base = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Sondra" + (sub.isEmpty() ? "" : "/" + sub));
        if (!base.isDirectory() && !base.mkdirs()) throw new IOException("Downloads/Sondra nicht anlegbar");
        File target = Saver.free(base, name);
        try (InputStream in = new FileInputStream(source); OutputStream out = new FileOutputStream(target)) {
            copy(in, out);
        } catch (IOException e) {
            //noinspection ResultOfMethodCallIgnored
            target.delete();
            throw e;
        }
        return new Kept(target.getName(), shown + target.getName(), Uri.fromFile(target), mime);
    }

    private static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buffer = new byte[65536];
        int read;
        while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
    }

    static void deleteAll(File file) {
        if (file == null || !file.exists()) return;
        File[] children = file.listFiles();
        if (children != null) for (File child : children) deleteAll(child);
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }

    /** yt-dlp's own reason: its last „ERROR:“ line, without the prefix; for what is no answer of yt-dlp's, a sentence. */
    static String reason(Throwable e) {
        if (e instanceof LinkageError) return "yt-dlp startet auf diesem Telefon nicht (" + e.getClass().getSimpleName() + ").";
        if (e instanceof OutOfMemoryError) return "Der Arbeitsspeicher reicht dafür gerade nicht.";
        String text = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
        if (text.contains("ENOSPC") || text.contains("No space left")) return "Auf dem Telefon ist nicht genug Speicherplatz frei.";
        List<String> errors = new ArrayList<>();
        for (String line : text.split("\n")) {
            String trimmed = line.trim();
            if (trimmed.startsWith("ERROR:")) errors.add(trimmed.substring(6).trim());
        }
        String found = errors.isEmpty() ? text.trim() : errors.get(errors.size() - 1);
        return found.length() > 400 ? found.substring(0, 400) + " …" : found;
    }

    private static JSONObject failure(Throwable e) {
        try {
            return new JSONObject().put("ok", false).put("error", reason(e));
        } catch (JSONException x) {
            throw new RuntimeException(x);
        }
    }

    private void reply(Done done, JSONObject result) {
        activity.runOnUiThread(() -> done.done(result));
    }
}
