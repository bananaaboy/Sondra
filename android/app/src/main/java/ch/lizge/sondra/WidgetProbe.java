package ch.lizge.sondra;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;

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
            Log.i(MainActivity.TAG, "Widget-Probe: gezeichnet");
        } catch (Exception | LinkageError e) {
            Log.e(MainActivity.TAG, "Widget-Probe: FEHLER " + e, e);
        }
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
