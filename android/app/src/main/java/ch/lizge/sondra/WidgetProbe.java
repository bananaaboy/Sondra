package ch.lizge.sondra;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.util.AtomicFile;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/**
 * Both widgets drawn on a real Android, for android/launch-check.sh, under the release build's R8 and resource
 * shrinking. Only the shell can send it (android.permission.DUMP):
 *   adb shell am broadcast -n ch.lizge.sondra/.WidgetProbe
 * It draws from states of its own and touches nothing the person has.
 */
public class WidgetProbe extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        try {
            Bitmap poster = Bitmap.createBitmap(168, 252, Bitmap.Config.ARGB_8888);
            poster.eraseColor(0xFF0B4A22);
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            poster.compress(Bitmap.CompressFormat.JPEG, 80, bytes);
            JSONObject row = new JSONObject().put("title", "Probe").put("line", "Weiter: Folge 5").put("hash", "#merkliste/a-1")
                    .put("cover", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));
            JSONObject chapters = new JSONObject().put("title", "Manga").put("line", "Kapitel 12\u201314").put("hash", "#lesen/neu");
            JSONObject state = new JSONObject().put("locked", false)
                    .put("next", new JSONArray().put(row).put(row).put(row))
                    .put("fresh", new JSONObject().put("count", 3).put("rows", new JSONArray().put(chapters)));

            expect(context, Widgets.NEXT, state, 80, 1, "Probe", "Weiter: Folge 5");
            expect(context, Widgets.NEXT, state, 260, 3, "Probe", "Weiter: Folge 5");
            expect(context, Widgets.FRESH, state, 80, 1, "3 neue Kapitel", "Manga");
            expect(context, Widgets.FRESH, state, 260, 1, "Manga", "Kapitel 12\u201314");
            expect(context, Widgets.NEXT, new JSONObject().put("locked", true), 260, 1, context.getString(R.string.widgetLocked), null);
            expect(context, Widgets.FRESH, null, 260, 1, context.getString(R.string.widgetFirst), null);
            sealed(context);
            Log.i(MainActivity.TAG, "Schluessel-Probe: versiegelt und geoeffnet");
            Log.i(MainActivity.TAG, "Widget-Probe: gezeichnet");
        } catch (Exception | LinkageError e) {
            Log.e(MainActivity.TAG, "Widget-Probe: FEHLER " + e, e);
        }
    }

    /** The phone's own key (DeviceKey.java) against a real Keystore: the page's key there and back, and a file. */
    private static void sealed(Context context) throws Exception {
        String key = Base64.encodeToString(new byte[32], Base64.NO_WRAP);
        String wrapped = DeviceKey.wrap(key);
        if (wrapped == null || wrapped.contains(key) || !key.equals(DeviceKey.unwrap(wrapped))) throw new IllegalStateException("Geräteschlüssel geht nicht hin und zurück");
        if (DeviceKey.unwrap(key) != null) throw new IllegalStateException("ein fremder Schlüssel ging auf");
        File file = new File(context.getCacheDir(), "probe.json");
        String text = "{\"titel\":\"Probe ä\"}";
        DeviceKey.write(context, file, text);
        String lies = new String(new AtomicFile(file).readFully(), StandardCharsets.UTF_8);
        if (lies.contains("titel") || !text.equals(DeviceKey.read(context, file))) throw new IllegalStateException("Datei nicht versiegelt");
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        }
        if (!text.equals(DeviceKey.read(context, file))) throw new IllegalStateException("eine Datei von früher geht nicht auf");
        if (new String(new AtomicFile(file).readFully(), StandardCharsets.UTF_8).contains("titel")) throw new IllegalStateException("eine Datei von früher bleibt lesbar");
        if (!file.delete()) throw new IllegalStateException("Probe bleibt liegen");

        // What an extension keeps for its site, asked for the way extensions ask.
        android.content.SharedPreferences kept = context.getApplicationContext().getSharedPreferences("source_probe", Context.MODE_PRIVATE);
        kept.edit().putString("anmeldung", "geheim").putLong("bis", 7L).commit();
        File sealed = new File(context.getFilesDir(), "einstellungen/source_probe.json");
        String raw = new String(new AtomicFile(sealed).readFully(), StandardCharsets.UTF_8);
        if (raw.contains("geheim") || raw.contains("anmeldung")) throw new IllegalStateException("Einstellungen einer Quelle sind lesbar");
        if (new File(context.getDataDir(), "shared_prefs/source_probe.xml").exists()) throw new IllegalStateException("Android schrieb die Einstellungen selbst");
        if (!"geheim".equals(kept.getString("anmeldung", null)) || kept.getLong("bis", 0) != 7L) throw new IllegalStateException("Einstellungen nicht wieder da");
        kept.edit().clear().commit();
        if (!sealed.delete()) throw new IllegalStateException("Probe der Einstellungen bleibt liegen");

        // A page of a chapter while it is under way (Fleeting.java): not readable, and readable from anywhere for the upload.
        File page = new File(context.getCacheDir(), "probe-seite");
        byte[] plain = "eine Seite aus einem Kapitel, lang genug für mehr als einen Block".getBytes(StandardCharsets.UTF_8);
        Fleeting.write(page, plain);
        byte[] lying = new AtomicFile(page).readFully();
        if (lying.length != plain.length || Arrays.equals(lying, plain)) throw new IllegalStateException("Zwischenspeicher ist lesbar");
        if (!Arrays.equals(Fleeting.bytes(page), plain)) throw new IllegalStateException("Zwischenspeicher kommt nicht zurück");
        try (java.io.InputStream in = Fleeting.in(page, 21)) {
            byte[] part = new byte[10];
            if (in.read(part) != 10 || !Arrays.equals(part, Arrays.copyOfRange(plain, 21, 31))) throw new IllegalStateException("Zwischenspeicher ab einer Stelle falsch");
        }
        Fleeting.delete(page);
    }

    private static void expect(Context context, String kind, JSONObject state, int height, int rows, String title, String line) {
        View drawn = Widgets.views(context, kind, state, height).apply(context, new FrameLayout(context));
        ViewGroup list = drawn.findViewById(R.id.widget_rows);
        if (list.getChildCount() != rows) throw new IllegalStateException(kind + " " + height + " dp: " + list.getChildCount() + " Zeilen");
        String first = ((TextView) list.getChildAt(0).findViewById(R.id.widget_title)).getText().toString();
        String second = ((TextView) list.getChildAt(0).findViewById(R.id.widget_line)).getText().toString();
        if (!first.equals(title) || (line != null && !second.equals(line))) throw new IllegalStateException(kind + " " + height + " dp: „" + first + "“, „" + second + "“");
    }
}
