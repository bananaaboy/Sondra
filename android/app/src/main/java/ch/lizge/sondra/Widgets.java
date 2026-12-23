package ch.lizge.sondra;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Shader;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.AtomicFile;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/**
 * The two widgets on the home screen (1.3.10): „Weiter: Folge 5“ and „Neue Kapitel“.
 *
 * The page says what stands in them (message `widgets`, src/lib/widgets.ts); kept here in a file of its own, outside
 * every backup, and drawn from it, so they stand there while Sondra is closed. Where a lock covers Merkliste and
 * „Lesen“ the page sends no title, and the file holds none.
 */
final class Widgets {
    static final String NEXT = "next";
    static final String FRESH = "new";
    /** Below this height (dp) there is room for one row and no heading. */
    private static final int LOW = 110;
    private static final int ROW = 58;
    private static final int MOST_ROWS = 4;

    private Widgets() {
    }

    private static AtomicFile file(Context context) {
        return new AtomicFile(new File(context.getNoBackupFilesDir(), "widgets.json"));
    }

    /** Keeps what the page said and draws every widget anew. */
    static void keep(Context context, JSONObject state) {
        AtomicFile file = file(context);
        FileOutputStream out = null;
        try {
            out = file.startWrite();
            out.write(state.toString().getBytes(StandardCharsets.UTF_8));
            file.finishWrite(out);
        } catch (IOException e) {
            if (out != null) file.failWrite(out);
            Log.w(MainActivity.TAG, "Widgets: nicht gespeichert");
        }
        redraw(context, NEXT, null);
        redraw(context, FRESH, null);
    }

    private static JSONObject kept(Context context) {
        try {
            return new JSONObject(new String(file(context).readFully(), StandardCharsets.UTF_8));
        } catch (IOException | JSONException e) {
            return null;
        }
    }

    private static ComponentName provider(Context context, String kind) {
        return new ComponentName(context, FRESH.equals(kind) ? WidgetNew.class : WidgetNext.class);
    }

    /** Draws the widgets of a kind; all of them without ids. */
    static void redraw(Context context, String kind, int[] ids) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (manager == null) return;
        int[] all = ids != null ? ids : manager.getAppWidgetIds(provider(context, kind));
        if (all.length == 0) return;
        JSONObject state = kept(context);
        for (int id : all) {
            Bundle options = manager.getAppWidgetOptions(id);
            manager.updateAppWidget(id, views(context, kind, state, options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0)));
        }
    }

    static boolean canPin(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        return manager != null && manager.isRequestPinAppWidgetSupported();
    }

    /** Android asks the person whether the widget may go on the home screen. */
    static boolean pin(Context context, String kind) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || !canPin(context)) return false;
        return AppWidgetManager.getInstance(context).requestPinAppWidget(provider(context, kind), null, null);
    }

    /** One widget: `height` in dp as the launcher gives it, 0 when it does not say. */
    static RemoteViews views(Context context, String kind, JSONObject state, int height) {
        boolean fresh = FRESH.equals(kind);
        String home = fresh ? "#lesen/neu" : "#merkliste";
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget);
        views.removeAllViews(R.id.widget_rows);
        views.setOnClickPendingIntent(R.id.widget_root, open(context, home));
        views.setViewVisibility(R.id.widget_head, View.GONE);

        if (state == null) {
            views.addView(R.id.widget_rows, row(context, R.string.widgetFirst, R.string.widgetFirstLine, home));
            return views;
        }
        if (state.optBoolean("locked", false)) {
            views.addView(R.id.widget_rows, row(context, R.string.widgetLocked, R.string.widgetLockedLine, home));
            return views;
        }
        JSONObject part = fresh ? state.optJSONObject("fresh") : null;
        JSONArray rows = fresh ? (part == null ? null : part.optJSONArray("rows")) : state.optJSONArray("next");
        int count = fresh && part != null ? part.optInt("count", 0) : 0;
        if (rows == null || rows.length() == 0) {
            views.addView(R.id.widget_rows, fresh
                    ? row(context, R.string.widgetNoneNew, R.string.widgetNoneNewLine, home)
                    : row(context, R.string.widgetNoneNext, R.string.widgetNoneNextLine, home));
            return views;
        }

        boolean low = height < LOW;
        String heading = context.getResources().getQuantityString(R.plurals.widgetNew, Math.max(1, count), Math.max(1, count));
        if (fresh && low) {
            // One row only: how many, and of what.
            StringBuilder names = new StringBuilder();
            for (int i = 0; i < rows.length(); i++) {
                JSONObject one = rows.optJSONObject(i);
                if (one != null) names.append(names.length() > 0 ? ", " : "").append(one.optString("title"));
            }
            views.addView(R.id.widget_rows, row(context, heading, names.toString(), null, home));
            return views;
        }
        if (fresh) {
            views.setViewVisibility(R.id.widget_head, View.VISIBLE);
            views.setTextViewText(R.id.widget_head, heading);
        }
        int room = Math.max(1, Math.min(MOST_ROWS, (height - (fresh ? 52 : 24)) / ROW));
        for (int i = 0; i < rows.length() && i < room; i++) {
            JSONObject one = rows.optJSONObject(i);
            if (one == null) continue;
            views.addView(R.id.widget_rows, row(context, one.optString("title"), one.optString("line"), one.optString("cover"), one.optString("hash", home)));
        }
        return views;
    }

    private static RemoteViews row(Context context, int title, int line, String hash) {
        return row(context, context.getString(title), context.getString(line), null, hash);
    }

    private static RemoteViews row(Context context, String title, String line, String cover, String hash) {
        RemoteViews row = new RemoteViews(context.getPackageName(), R.layout.widget_row);
        row.setTextViewText(R.id.widget_title, title);
        row.setTextViewText(R.id.widget_line, line);
        Bitmap picture = picture(context, cover);
        row.setViewVisibility(R.id.widget_cover, picture == null ? View.GONE : View.VISIBLE);
        if (picture != null) row.setImageViewBitmap(R.id.widget_cover, picture);
        row.setOnClickPendingIntent(R.id.widget_row, open(context, hash));
        return row;
    }

    /** The poster with rounded corners; null for none, or for something that is no picture. */
    private static Bitmap picture(Context context, String base64) {
        if (base64 == null || base64.isEmpty()) return null;
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            Bitmap plain = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            if (plain == null || plain.getWidth() > 400 || plain.getHeight() > 600) return null;
            Bitmap round = Bitmap.createBitmap(plain.getWidth(), plain.getHeight(), Bitmap.Config.ARGB_8888);
            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            paint.setShader(new BitmapShader(plain, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
            // 8 dp on a poster shown 34 dp wide.
            float radius = plain.getWidth() * 8f / 34f;
            new Canvas(round).drawRoundRect(0, 0, plain.getWidth(), plain.getHeight(), radius, radius, paint);
            return round;
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    /** Opens Sondra at a part of it: a running one keeps its page and only changes the address. */
    private static PendingIntent open(Context context, String hash) {
        String part = hash != null && hash.matches("#[a-z-]+(/[A-Za-z0-9%._~!'()*-]+)?") ? hash : "";
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(context.getString(R.string.launchUrl) + part), context, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** What both widgets do: draw themselves when Android asks, and again when they are made larger or smaller. */
    abstract static class Provider extends AppWidgetProvider {
        abstract String kind();

        @Override
        public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
            redraw(context, kind(), ids);
        }

        @Override
        public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
            redraw(context, kind(), new int[] {id});
        }
    }
}
