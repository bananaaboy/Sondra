package ch.lizge.sondra;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigInteger;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import javax.crypto.Cipher;
import javax.crypto.CipherOutputStream;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Files that only stand in the cache while something is under way (1.3.16): the pages of a chapter until it is packed,
 * the chapter until Google Drive has it. They are written under a key that exists only in this process's memory — what a
 * crash leaves behind can be read by nobody, not even by Sondra, and the next start sweeps it away.
 *
 * AES in counter mode: a file keeps its length, and reading can begin anywhere, as an upload in pieces needs. Nothing
 * here guards against changes; the folder is the app's own, and nothing read from it outlives the process.
 */
public final class Fleeting {
    private static final int BLOCK = 16;
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final SecretKeySpec KEY = new SecretKeySpec(random(32), "AES");
    /** Where the counter of each file began — as short-lived as the key. */
    private static final Map<String, byte[]> STARTS = new ConcurrentHashMap<>();

    private Fleeting() {}

    private static byte[] random(int length) {
        byte[] bytes = new byte[length];
        RANDOM.nextBytes(bytes);
        return bytes;
    }

    private static Cipher cipher(int mode, byte[] counter) throws IOException {
        try {
            Cipher cipher = Cipher.getInstance("AES/CTR/NoPadding");
            cipher.init(mode, KEY, new IvParameterSpec(counter));
            return cipher;
        } catch (GeneralSecurityException e) {
            throw new IOException("Zwischenspeicher: " + e.getClass().getSimpleName());
        }
    }

    /** The counter `blocks` further on, as one 128-bit number (it wraps around like the cipher's own). */
    static byte[] advance(byte[] start, long blocks) {
        byte[] sum = new BigInteger(1, start).add(BigInteger.valueOf(blocks)).toByteArray();
        byte[] out = new byte[BLOCK];
        int length = Math.min(sum.length, BLOCK);
        System.arraycopy(sum, sum.length - length, out, BLOCK - length, length);
        return out;
    }

    public static OutputStream out(File file) throws IOException {
        byte[] start = random(BLOCK);
        Cipher cipher = cipher(Cipher.ENCRYPT_MODE, start);
        OutputStream out = new CipherOutputStream(new FileOutputStream(file), cipher);
        STARTS.put(file.getAbsolutePath(), start);
        return out;
    }

    public static void write(File file, byte[] bytes) throws IOException {
        try (OutputStream out = out(file)) {
            out.write(bytes);
        }
    }

    /** The file from byte `from` on. */
    public static InputStream in(File file, long from) throws IOException {
        byte[] start = STARTS.get(file.getAbsolutePath());
        if (start == null) throw new IOException("Zwischenspeicher von einem früheren Start");
        Cipher cipher = cipher(Cipher.DECRYPT_MODE, advance(start, from / BLOCK));
        int into = (int) (from % BLOCK);
        if (into > 0) cipher.update(new byte[into]);
        FileInputStream in = new FileInputStream(file);
        try {
            in.getChannel().position(from);
        } catch (IOException e) {
            in.close();
            throw e;
        }
        return new FilterInputStream(in) {
            private final byte[] one = new byte[1];

            @Override
            public int read() throws IOException {
                return read(one, 0, 1) < 0 ? -1 : one[0] & 0xff;
            }

            @Override
            public int read(byte[] target, int offset, int length) throws IOException {
                if (length == 0) return 0;
                byte[] sealed = new byte[Math.min(length, 64 * 1024)];
                int got = super.in.read(sealed, 0, sealed.length);
                if (got <= 0) return got;
                byte[] plain = cipher.update(sealed, 0, got);
                // Counter mode gives as many bytes as it takes; anything else would shift the file.
                if (plain == null || plain.length != got) throw new IOException("Zwischenspeicher nicht lesbar");
                System.arraycopy(plain, 0, target, offset, got);
                return got;
            }

            @Override
            public long skip(long count) {
                return 0;
            }

            @Override
            public boolean markSupported() {
                return false;
            }
        };
    }

    public static byte[] bytes(File file) throws IOException {
        byte[] all = new byte[(int) file.length()];
        int at = 0;
        try (InputStream in = in(file, 0)) {
            while (at < all.length) {
                int got = in.read(all, at, all.length - at);
                if (got < 0) break;
                at += got;
            }
        }
        return at == all.length ? all : Arrays.copyOf(all, at);
    }

    public static void delete(File file) {
        STARTS.remove(file.getAbsolutePath());
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }

    /** A folder of such files and everything in it. */
    public static void deleteAll(File folder) {
        File[] inside = folder.listFiles();
        if (inside != null) for (File file : inside) deleteAll(file);
        delete(folder);
    }
}
