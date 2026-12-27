package ch.lizge.sondra;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import android.util.Base64;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * This phone's own key (1.3.13).
 *
 * The page seals everything it keeps with 32 random bytes (`lib/deviceKey.ts`); here they are wrapped with an AES key
 * that lives in the Android Keystore and never leaves the phone's secure hardware, and opened again. A copy of the
 * app's data is worth nothing on another phone — which is also why the app takes part in no backup and no transfer
 * (AndroidManifest.xml): it would arrive as noise.
 *
 * Unlike the fingerprint's key (Fingerprint.java) it asks nobody: it only binds what lies here to this phone.
 *
 * What the app itself writes beside the page — which chapters it loaded, how „Quellen“ is set, what the widgets
 * say — is sealed as well (`write`, `read`), with a key of its own that the Keystore wraps: the Keystore is slow, and
 * those lists can be long. A file from before is sealed as soon as it has been read.
 */
public final class DeviceKey {
    private static final String STORE = "AndroidKeyStore";
    private static final String KEY = "sondra-geraet";
    private static final String PREFS = "geraet";
    private static final byte[] HEAD = "SondraSafe1\n".getBytes(StandardCharsets.US_ASCII);
    private static final int IV = 12;

    private DeviceKey() {}

    private static SecretKey keystoreKey(boolean make) throws Exception {
        KeyStore store = KeyStore.getInstance(STORE);
        store.load(null);
        SecretKey known = (SecretKey) store.getKey(KEY, null);
        if (known != null || !make) return known;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
        generator.init(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return generator.generateKey();
    }

    /** One byte with the length of the nonce, the nonce, the sealed bytes. The Keystore chooses the nonce itself. */
    private static byte[] seal(SecretKey key, byte[] plain) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key);
        byte[] sealed = cipher.doFinal(plain);
        byte[] iv = cipher.getIV();
        byte[] out = new byte[1 + iv.length + sealed.length];
        out[0] = (byte) iv.length;
        System.arraycopy(iv, 0, out, 1, iv.length);
        System.arraycopy(sealed, 0, out, 1 + iv.length, sealed.length);
        return out;
    }

    private static byte[] open(SecretKey key, byte[] data) throws Exception {
        int length = data.length > 0 ? data[0] : 0;
        if (length < IV || length > 16 || data.length <= 1 + length) throw new IllegalArgumentException("kein Siegel");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, Arrays.copyOfRange(data, 1, 1 + length)));
        return cipher.doFinal(data, 1 + length, data.length - 1 - length);
    }

    /** The page's key wrapped; null when the Keystore will not. */
    public static synchronized String wrap(String keyBase64) {
        try {
            byte[] plain = Base64.decode(keyBase64, Base64.NO_WRAP);
            if (plain.length != 32) return null;
            try {
                return Base64.encodeToString(seal(keystoreKey(true), plain), Base64.NO_WRAP);
            } finally {
                Arrays.fill(plain, (byte) 0);
            }
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "Geräteschlüssel nicht abgelegt: " + e.getClass().getSimpleName());
            return null;
        }
    }

    /** The page's key opened; null when it was wrapped elsewhere or the Keystore lost its own. */
    public static synchronized String unwrap(String wrappedBase64) {
        try {
            SecretKey key = keystoreKey(false);
            if (key == null) return null;
            byte[] plain = open(key, Base64.decode(wrappedBase64, Base64.NO_WRAP));
            try {
                return plain.length == 32 ? Base64.encodeToString(plain, Base64.NO_WRAP) : null;
            } finally {
                Arrays.fill(plain, (byte) 0);
            }
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "Geräteschlüssel nicht zu öffnen: " + e.getClass().getSimpleName());
            return null;
        }
    }

    /* -- The app's own files ------------------------------------------------------------------------------------ */

    private static SecretKey fileKey;

    private static synchronized SecretKey fileKey(Context context) throws Exception {
        if (fileKey != null) return fileKey;
        SharedPreferences prefs = context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String kept = prefs.getString("dateien", null);
        byte[] plain = null;
        if (kept != null) {
            String opened = unwrap(kept);
            if (opened != null) plain = Base64.decode(opened, Base64.NO_WRAP);
        }
        if (plain == null) {
            plain = new byte[32];
            new SecureRandom().nextBytes(plain);
            String wrapped = wrap(Base64.encodeToString(plain, Base64.NO_WRAP));
            if (wrapped == null || !prefs.edit().putString("dateien", wrapped).commit()) throw new IOException("kein Schlüssel");
        }
        fileKey = new SecretKeySpec(plain, "AES");
        return fileKey;
    }

    /**
     * What could not be sealed, because the Keystore refused: kept for as long as the app runs and never written
     * readable (until 1.3.15 it was). What these files hold can be asked for again — the chapters on the phone are
     * counted anew, the widgets are told by the page.
     */
    private static final Map<String, String> unsealed = new ConcurrentHashMap<>();

    private static byte[] sealed(Context context, byte[] plain) throws Exception {
        byte[] body = seal(fileKey(context), plain);
        byte[] out = new byte[HEAD.length + body.length];
        System.arraycopy(HEAD, 0, out, 0, HEAD.length);
        System.arraycopy(body, 0, out, HEAD.length, body.length);
        return out;
    }

    /** Writes a small file of the app, sealed and whole: a crash half-way leaves the one before. Says whether it is on the disk. */
    public static boolean write(Context context, File file, String text) throws IOException {
        byte[] bytes;
        try {
            bytes = sealed(context, text.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "Nicht versiegelt, bleibt im Speicher: " + e.getClass().getSimpleName());
            unsealed.put(file.getAbsolutePath(), text);
            return false;
        }
        AtomicFile atomic = new AtomicFile(file);
        FileOutputStream out = atomic.startWrite();
        try {
            out.write(bytes);
            atomic.finishWrite(out);
        } catch (IOException e) {
            atomic.failWrite(out);
            throw e;
        }
        unsealed.remove(file.getAbsolutePath());
        return true;
    }

    /** Reads it back; a file from before 1.3.13 as it is. Throws where there is none, or none that opens here. */
    public static String read(Context context, File file) throws IOException {
        String kept = unsealed.get(file.getAbsolutePath());
        if (kept != null) return kept;
        byte[] bytes = new AtomicFile(file).readFully();
        if (bytes.length < HEAD.length || !Arrays.equals(Arrays.copyOf(bytes, HEAD.length), HEAD)) {
            String text = new String(bytes, StandardCharsets.UTF_8);
            // From before 1.3.13: sealed at once, not only when something in it changes.
            write(context, file, text);
            return text;
        }
        try {
            return new String(open(fileKey(context), Arrays.copyOfRange(bytes, HEAD.length, bytes.length)), StandardCharsets.UTF_8);
        } catch (Exception e) {
            throw new IOException("nicht zu öffnen: " + e.getClass().getSimpleName());
        }
    }
}
