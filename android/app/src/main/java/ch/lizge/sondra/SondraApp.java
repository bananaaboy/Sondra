package ch.lizge.sondra;

import android.app.Application;
import android.content.SharedPreferences;

import java.util.HashMap;
import java.util.Map;

/**
 * The app itself, for one thing (1.3.16): the preferences of „Quellen“ and of its extensions are sealed. Extensions ask
 * the application for theirs by name (`source_…`), and nothing they can be given keeps them from it — so the answer is
 * changed here. Every other name stays Android's.
 */
public final class SondraApp extends Application {
    private final Map<String, SharedPreferences> sealed = new HashMap<>();

    @Override
    public SharedPreferences getSharedPreferences(String name, int mode) {
        if (name == null || !(name.equals("quellen") || name.startsWith("source_"))) return super.getSharedPreferences(name, mode);
        synchronized (sealed) {
            SharedPreferences known = sealed.get(name);
            if (known == null) {
                SharedPreferences before = super.getSharedPreferences(name, MODE_PRIVATE);
                known = new SealedPreferences(this, name, before, () -> deleteSharedPreferences(name));
                sealed.put(name, known);
            }
            return known;
        }
    }
}
