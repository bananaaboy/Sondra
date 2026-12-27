package ch.lizge.sondra;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.WeakHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * SharedPreferences that lie sealed on the disk (1.3.16).
 *
 * Android writes preferences as readable XML. Which stores „Quellen“ trusts, and what an extension keeps for its site —
 * an address, a token, perhaps a sign-in — is nobody's business; the extensions ask for the interface, so they get it,
 * with a file sealed by this phone's own key (`DeviceKey`) underneath. What was readable before moves over once.
 */
final class SealedPreferences implements SharedPreferences {
    private static final ExecutorService WRITER = Executors.newSingleThreadExecutor(run -> {
        Thread thread = new Thread(run, "sondra-einstellungen");
        thread.setDaemon(true);
        return thread;
    });

    private final Context context;
    private final File file;
    private final Map<String, Object> values = new HashMap<>();
    /** Held weakly, as Android does. */
    private final WeakHashMap<OnSharedPreferenceChangeListener, Boolean> listeners = new WeakHashMap<>();
    private final Object writing = new Object();

    /** `before` is Android's own file of that name; it goes once its values are sealed here. */
    SealedPreferences(Context context, String name, SharedPreferences before, Runnable dropBefore) {
        this.context = context;
        File folder = new File(context.getFilesDir(), "einstellungen");
        //noinspection ResultOfMethodCallIgnored
        folder.mkdirs();
        // An extension chooses the name; only letters, digits, dots and lines of it reach the disk.
        this.file = new File(folder, name.replaceAll("[^A-Za-z0-9._-]", "_") + ".json");
        if (file.exists()) {
            try {
                read(new JSONObject(DeviceKey.read(context, file)), values);
            } catch (IOException | JSONException e) {
                Log.w(MainActivity.TAG, "Einstellungen nicht lesbar: " + e.getClass().getSimpleName());
            }
        }
        Map<String, ?> old = before.getAll();
        if (old.isEmpty()) return;
        for (Map.Entry<String, ?> entry : old.entrySet()) {
            if (!values.containsKey(entry.getKey()) && entry.getValue() != null) values.put(entry.getKey(), entry.getValue());
        }
        if (save()) dropBefore.run();
    }

    /* Each value with its kind in front: JSON alone would turn a long into an int and a float into a double. */

    private static void read(JSONObject from, Map<String, Object> into) throws JSONException {
        for (Iterator<String> keys = from.keys(); keys.hasNext(); ) {
            String key = keys.next();
            JSONArray pair = from.getJSONArray(key);
            switch (pair.getString(0)) {
                case "i": into.put(key, Integer.parseInt(pair.getString(1))); break;
                case "l": into.put(key, Long.parseLong(pair.getString(1))); break;
                case "f": into.put(key, Float.parseFloat(pair.getString(1))); break;
                case "b": into.put(key, Boolean.parseBoolean(pair.getString(1))); break;
                case "a":
                    JSONArray list = pair.getJSONArray(1);
                    Set<String> set = new HashSet<>();
                    for (int i = 0; i < list.length(); i++) set.add(list.getString(i));
                    into.put(key, set);
                    break;
                default: into.put(key, pair.getString(1));
            }
        }
    }

    private String text() {
        JSONObject out = new JSONObject();
        synchronized (values) {
            for (Map.Entry<String, Object> entry : values.entrySet()) {
                Object value = entry.getValue();
                JSONArray pair = new JSONArray();
                if (value instanceof Set) {
                    pair.put("a").put(new JSONArray((Set<?>) value));
                } else {
                    String kind = value instanceof Integer ? "i" : value instanceof Long ? "l" : value instanceof Float ? "f" : value instanceof Boolean ? "b" : "s";
                    pair.put(kind).put(String.valueOf(value));
                }
                try {
                    out.put(entry.getKey(), pair);
                } catch (JSONException ignored) {
                    // Only a null key throws, and none is ever kept.
                }
            }
        }
        return out.toString();
    }

    private boolean save() {
        synchronized (writing) {
            try {
                return DeviceKey.write(context, file, text());
            } catch (IOException e) {
                Log.w(MainActivity.TAG, "Einstellungen nicht abgelegt: " + e.getClass().getSimpleName());
                return false;
            }
        }
    }

    @SuppressWarnings("unchecked")
    private <T> T value(String key, T otherwise, Class<?> kind) {
        synchronized (values) {
            Object value = values.get(key);
            if (value == null) return otherwise;
            // Like Android's own: asked for as something else than it was kept as, it throws.
            if (!kind.isInstance(value)) throw new ClassCastException(value.getClass().getName() + " cannot be cast to " + kind.getName());
            return (T) value;
        }
    }

    @Override
    public Map<String, ?> getAll() {
        synchronized (values) {
            return new HashMap<>(values);
        }
    }

    @Override
    public String getString(String key, String otherwise) {
        return value(key, otherwise, String.class);
    }

    @Override
    public Set<String> getStringSet(String key, Set<String> otherwise) {
        Set<String> kept = value(key, null, Set.class);
        return kept == null ? otherwise : new HashSet<>(kept);
    }

    @Override
    public int getInt(String key, int otherwise) {
        return value(key, otherwise, Integer.class);
    }

    @Override
    public long getLong(String key, long otherwise) {
        return value(key, otherwise, Long.class);
    }

    @Override
    public float getFloat(String key, float otherwise) {
        return value(key, otherwise, Float.class);
    }

    @Override
    public boolean getBoolean(String key, boolean otherwise) {
        return value(key, otherwise, Boolean.class);
    }

    @Override
    public boolean contains(String key) {
        synchronized (values) {
            return values.containsKey(key);
        }
    }

    @Override
    public Editor edit() {
        return new Changes();
    }

    @Override
    public void registerOnSharedPreferenceChangeListener(OnSharedPreferenceChangeListener listener) {
        synchronized (listeners) {
            listeners.put(listener, true);
        }
    }

    @Override
    public void unregisterOnSharedPreferenceChangeListener(OnSharedPreferenceChangeListener listener) {
        synchronized (listeners) {
            listeners.remove(listener);
        }
    }

    private final class Changes implements Editor {
        private final Map<String, Object> next = new HashMap<>();
        private boolean clear;

        private Editor put(String key, Object value) {
            synchronized (next) {
                next.put(key, value);
            }
            return this;
        }

        @Override
        public Editor putString(String key, String value) {
            return put(key, value);
        }

        @Override
        public Editor putStringSet(String key, Set<String> value) {
            return put(key, value == null ? null : new HashSet<>(value));
        }

        @Override
        public Editor putInt(String key, int value) {
            return put(key, value);
        }

        @Override
        public Editor putLong(String key, long value) {
            return put(key, value);
        }

        @Override
        public Editor putFloat(String key, float value) {
            return put(key, value);
        }

        @Override
        public Editor putBoolean(String key, boolean value) {
            return put(key, value);
        }

        @Override
        public Editor remove(String key) {
            return put(key, null);
        }

        @Override
        public Editor clear() {
            synchronized (next) {
                clear = true;
            }
            return this;
        }

        /** In memory at once, so the next `get` sees it; says whether anything differs. */
        private boolean take() {
            List<String> changed = new ArrayList<>();
            boolean different = false;
            synchronized (values) {
                synchronized (next) {
                    if (clear) {
                        different = !values.isEmpty();
                        values.clear();
                        clear = false;
                    }
                    for (Map.Entry<String, Object> entry : next.entrySet()) {
                        String key = entry.getKey();
                        if (key == null) continue;
                        Object value = entry.getValue();
                        Object had = value == null ? values.remove(key) : values.put(key, value);
                        if (value == null ? had != null : !value.equals(had)) changed.add(key);
                    }
                    next.clear();
                }
            }
            if (!changed.isEmpty()) {
                List<OnSharedPreferenceChangeListener> told;
                synchronized (listeners) {
                    told = new ArrayList<>(listeners.keySet());
                }
                for (OnSharedPreferenceChangeListener listener : told) {
                    if (listener == null) continue;
                    for (String key : changed) listener.onSharedPreferenceChanged(SealedPreferences.this, key);
                }
            }
            return different || !changed.isEmpty();
        }

        @Override
        public boolean commit() {
            return !take() || save();
        }

        @Override
        public void apply() {
            if (take()) WRITER.execute(SealedPreferences.this::save);
        }
    }
}
