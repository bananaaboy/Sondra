package ch.lizge.sondra;

import android.content.pm.PackageManager;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Log;

import androidx.annotation.RequiresApi;

import java.security.KeyStore;
import java.util.Arrays;
import java.util.concurrent.Executor;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Unlocking the PIN's data key with a fingerprint (1.2.22, `lib/vault.ts`).
 *
 * The page's data key — the one the PIN wraps — is wrapped a second time here, with an AES key that lives in the
 * Android Keystore and can only be used right after a strong biometric check (no time window, invalidated when a new
 * fingerprint is enrolled). The wrapped copy goes back to the page, which keeps it beside the PIN's; it is worth
 * nothing without this phone's Keystore and a finger on it. Nothing here ever sees the PIN, and nothing is kept on
 * disk by the app besides the Keystore key itself.
 *
 * Android 11 and later only: before it, a key cannot be bound to strong biometrics alone.
 */
final class Fingerprint {
    private static final String KEY = "sondra-sperre";
    private static final String STORE = "AndroidKeyStore";

    interface Done {
        void ok(String value);

        void failed(String code);
    }

    private final MainActivity activity;
    private CancellationSignal running;

    Fingerprint(MainActivity activity) {
        this.activity = activity;
    }

    /** "ok", "none" (nothing enrolled), "no-hardware", "old" (before Android 11). */
    String state() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return "old";
        BiometricManager manager = activity.getSystemService(BiometricManager.class);
        if (manager == null) return "no-hardware";
        int answer = manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG);
        if (answer == BiometricManager.BIOMETRIC_SUCCESS) return "ok";
        if (answer == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED) return "none";
        return "no-hardware";
    }

    /** What the phone has a sensor for (1.3.9). Whether a face counts as strong enough for a key, the phone decides. */
    boolean hasFinger() {
        return activity.getPackageManager().hasSystemFeature(PackageManager.FEATURE_FINGERPRINT);
    }

    boolean hasFace() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && activity.getPackageManager().hasSystemFeature(PackageManager.FEATURE_FACE);
    }

    private String sense() {
        if (hasFace()) return hasFinger() ? "Fingerabdruck oder Gesicht" : "Gesicht";
        return "Fingerabdruck";
    }

    /** Wraps the page's data key behind a fresh Keystore key; answers base64(iv ‖ sealed). */
    void enroll(String keyBase64, Done done) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            done.failed("old");
            return;
        }
        if (!"ok".equals(state())) {
            done.failed(state());
            return;
        }
        byte[] plain;
        try {
            plain = Base64.decode(keyBase64, Base64.NO_WRAP);
        } catch (IllegalArgumentException e) {
            done.failed("bad-key");
            return;
        }
        if (plain.length != 32) {
            done.failed("bad-key");
            return;
        }
        Cipher cipher;
        try {
            cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, freshKey());
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "Fingerabdruck: Schlüssel nicht angelegt: " + e.getClass().getSimpleName());
            Arrays.fill(plain, (byte) 0);
            done.failed("keystore");
            return;
        }
        final byte[] key = plain;
        ask(cipher, sense() + " für Sondra", "Danach entsperren Sie Sondra auch so — PIN, Muster oder Passwort gelten weiter.", new Done() {
            @Override
            public void ok(String ignored) {
                try {
                    byte[] sealed = cipher.doFinal(key);
                    byte[] iv = cipher.getIV();
                    byte[] out = new byte[1 + iv.length + sealed.length];
                    out[0] = (byte) iv.length;
                    System.arraycopy(iv, 0, out, 1, iv.length);
                    System.arraycopy(sealed, 0, out, 1 + iv.length, sealed.length);
                    done.ok(Base64.encodeToString(out, Base64.NO_WRAP));
                } catch (Exception e) {
                    done.failed("keystore");
                } finally {
                    Arrays.fill(key, (byte) 0);
                }
            }

            @Override
            public void failed(String code) {
                Arrays.fill(key, (byte) 0);
                done.failed(code);
            }
        });
    }

    /** Opens a copy made by enroll(): asks for the finger, answers the data key in base64. */
    void open(String wrappedBase64, Done done) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            done.failed("old");
            return;
        }
        if (!"ok".equals(state())) {
            done.failed(state());
            return;
        }
        byte[] wrapped;
        try {
            wrapped = Base64.decode(wrappedBase64, Base64.NO_WRAP);
        } catch (IllegalArgumentException e) {
            done.failed("bad-key");
            return;
        }
        int ivLength = wrapped.length > 0 ? wrapped[0] & 0xff : 0;
        if (ivLength < 12 || wrapped.length < 1 + ivLength + 16) {
            done.failed("bad-key");
            return;
        }
        byte[] iv = Arrays.copyOfRange(wrapped, 1, 1 + ivLength);
        byte[] sealed = Arrays.copyOfRange(wrapped, 1 + ivLength, wrapped.length);
        Cipher cipher;
        try {
            KeyStore store = KeyStore.getInstance(STORE);
            store.load(null);
            SecretKey key = (SecretKey) store.getKey(KEY, null);
            if (key == null) {
                done.failed("invalidated");
                return;
            }
            cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
        } catch (KeyPermanentlyInvalidatedException e) {
            // A fingerprint was added or all were removed: this copy is gone for good, the PIN still opens.
            forget();
            done.failed("invalidated");
            return;
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "Fingerabdruck: Schlüssel nicht lesbar: " + e.getClass().getSimpleName());
            done.failed("keystore");
            return;
        }
        ask(cipher, "Sondra entsperren", null, new Done() {
            @Override
            public void ok(String ignored) {
                try {
                    byte[] plain = cipher.doFinal(sealed);
                    String out = Base64.encodeToString(plain, Base64.NO_WRAP);
                    Arrays.fill(plain, (byte) 0);
                    done.ok(out);
                } catch (Exception e) {
                    done.failed("keystore");
                }
            }

            @Override
            public void failed(String code) {
                done.failed(code);
            }
        });
    }

    /** The Keystore key away: every wrapped copy of the data key is worthless afterwards. */
    void forget() {
        try {
            KeyStore store = KeyStore.getInstance(STORE);
            store.load(null);
            if (store.containsAlias(KEY)) store.deleteEntry(KEY);
        } catch (Exception e) {
            Log.w(MainActivity.TAG, "Fingerabdruck: Schlüssel nicht entfernt: " + e.getClass().getSimpleName());
        }
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private SecretKey freshKey() throws Exception {
        forget();
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
        KeyGenParameterSpec.Builder spec = new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setUserAuthenticationRequired(true)
                .setInvalidatedByBiometricEnrollment(true);
        // Every use needs a finger right then — no window after one.
        spec.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG);
        generator.init(spec.build());
        return generator.generateKey();
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private void ask(Cipher cipher, String title, String subtitle, Done done) {
        activity.runOnUiThread(() -> {
            if (running != null) running.cancel();
            CancellationSignal signal = new CancellationSignal();
            running = signal;
            Executor main = activity.getMainExecutor();
            BiometricPrompt.Builder builder = new BiometricPrompt.Builder(activity)
                    .setTitle(title)
                    .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                    .setNegativeButton("Anders entsperren", main, (dialog, which) -> {
                        // The platform prompt calls this instead of an error.
                        if (running == signal) running = null;
                        done.failed("cancelled");
                    });
            if (subtitle != null) builder.setDescription(subtitle);
            BiometricPrompt prompt = builder.build();
            prompt.authenticate(new BiometricPrompt.CryptoObject(cipher), signal, main, new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    if (running == signal) running = null;
                    done.ok("");
                }

                @Override
                public void onAuthenticationError(int code, CharSequence text) {
                    if (running == signal) running = null;
                    boolean cancelled = code == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED
                            || code == BiometricPrompt.BIOMETRIC_ERROR_CANCELED;
                    boolean locked = code == BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT || code == BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT_PERMANENT;
                    done.failed(cancelled ? "cancelled" : locked ? "locked" : "error");
                }
                // A finger not recognised: the prompt says so itself and lets one try again.
            });
        });
    }
}
