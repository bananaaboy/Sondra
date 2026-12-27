package ch.lizge.sondra;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import android.util.Log;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;

import kotlin.Unit;

/**
 * The whole way of a download on a real Android, for android/launch-check.sh, under the release build's R8: unpack
 * Python, yt-dlp and FFmpeg, look an address up, fetch it, turn it into an MP3, join a stream that comes in pieces,
 * and lay the file into Downloads/Sondra. Only the shell can send it (android.permission.DUMP):
 *   adb shell am broadcast -n ch.lizge.sondra/.LadeProbe
 *
 * Everything it loads it serves itself on 127.0.0.1, so no website decides whether the check passes, and what it
 * writes into Downloads it takes away again. Lines start with „SondraApp: Lade-Probe:“, the last one is „fertig“ or
 * „FEHLER“.
 */
public class LadeProbe extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        Context app = context.getApplicationContext();
        // Not goAsync: Android gives a broadcast seconds, unpacking takes longer. The app is open while this runs.
        new Thread(() -> {
            File folder = new File(app.getCacheDir(), "lade-probe");
            LoadService.begin(app);
            try (ServerSocket server = new ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"))) {
                Thread answering = new Thread(() -> serve(server));
                answering.setDaemon(true);
                answering.start();
                run(app, folder, "http://127.0.0.1:" + server.getLocalPort());
                say("fertig");
            } catch (Throwable e) {
                Log.e(MainActivity.TAG, "Lade-Probe: FEHLER " + e, e);
            } finally {
                YtDlp.deleteAll(folder);
                LoadService.end(app);
            }
        }).start();
    }

    private static void say(String text) {
        Log.i(MainActivity.TAG, "Lade-Probe: " + text);
    }

    private static void run(Context context, File folder, String origin) throws Exception {
        YtDlp.ensureReady(context);
        say("entpackt");

        JSONObject found = YtDlp.look(context, origin + "/ton.wav");
        if (!found.optBoolean("ok") || found.optString("title").isEmpty()) throw new IllegalStateException("nichts gefunden: " + found);
        say("gefunden: " + found.optString("title"));

        // A file, turned into an MP3: yt-dlp starts FFmpeg.
        YtDlp.Order sound = new YtDlp.Order();
        sound.url = origin + "/ton.wav";
        sound.mode = "audio";
        sound.audioFormat = "mp3";
        float[] seen = {0};
        File mp3 = YtDlp.fetch(context, sound, new File(folder, "ton"), "probe-ton", (percent, eta, line) -> {
            seen[0] = Math.max(seen[0], percent);
            return Unit.INSTANCE;
        });
        if (!mp3.getName().endsWith(".mp3") || mp3.length() < 1000) throw new IllegalStateException("kein MP3: " + mp3.getName() + ", " + mp3.length());
        if (seen[0] < 99) throw new IllegalStateException("kein Fortschritt: " + seen[0]);
        say("MP3 mit " + mp3.length() + " Bytes");

        // A stream in pieces, as AniWorld's hosters send a film, with a name of Sondra's own.
        YtDlp.Order stream = new YtDlp.Order();
        stream.url = origin + "/liste.m3u8";
        stream.name = "Probe/Folge 1.mp4";
        stream.folder = "../Probe/Staffel 1";
        File joined = YtDlp.fetch(context, stream, new File(folder, "strom"), "probe-strom", null);
        byte[] head = new byte[8];
        try (InputStream in = new FileInputStream(joined)) {
            if (in.read(head) != 8 || !"ftyp".equals(new String(head, 4, 4, StandardCharsets.US_ASCII))) throw new IllegalStateException("der Strom wurde kein MP4: " + joined.length() + " Bytes");
        }
        say("Strom mit " + joined.length() + " Bytes (" + joined.getName() + ")");

        // An option in the place of an address is no address.
        boolean refused = false;
        try {
            YtDlp.look(context, "--exec=true");
        } catch (IOException e) {
            refused = true;
        }
        if (!refused) throw new IllegalStateException("eine Option ging als Adresse durch");

        if (Build.VERSION.SDK_INT >= 29) {
            YtDlp.Kept kept = YtDlp.intoDownloads(context, mp3, stream.folder, "Sondra-Probe.mp3");
            if (!"Downloads/Sondra/Probe/Staffel 1/Sondra-Probe.mp3".equals(kept.where)) throw new IllegalStateException("falscher Ort: " + kept.where);
            long there;
            try (InputStream in = context.getContentResolver().openInputStream(kept.uri)) {
                there = in == null ? -1 : count(in);
            }
            long wanted = mp3.length();
            Uri uri = kept.uri;
            int gone = context.getContentResolver().delete(uri, null, null);
            if (there != wanted) throw new IllegalStateException("in Downloads " + there + " statt " + wanted + " Bytes");
            if (gone != 1) throw new IllegalStateException("die Probe blieb in Downloads liegen");
            say("in Downloads gelegt");
        }
        say(LoadService.isUp() ? "Dienst läuft" : "Dienst läuft nicht");
    }

    private static long count(InputStream in) throws IOException {
        byte[] buffer = new byte[8192];
        long all = 0;
        int read;
        while ((read = in.read(buffer)) != -1) all += read;
        return all;
    }

    /* ---------------------------------------------------------------- */
    /* What it loads: three seconds of a tone, whole and in three pieces */
    /* ---------------------------------------------------------------- */

    private static final int RATE = 16000;

    private static byte[] tone(int seconds) {
        ByteBuffer pcm = ByteBuffer.allocate(44 + RATE * seconds * 2).order(ByteOrder.LITTLE_ENDIAN);
        pcm.put("RIFF".getBytes(StandardCharsets.US_ASCII)).putInt(36 + RATE * seconds * 2).put("WAVEfmt ".getBytes(StandardCharsets.US_ASCII));
        pcm.putInt(16).putShort((short) 1).putShort((short) 1).putInt(RATE).putInt(RATE * 2).putShort((short) 2).putShort((short) 16);
        pcm.put("data".getBytes(StandardCharsets.US_ASCII)).putInt(RATE * seconds * 2);
        for (int i = 0; i < RATE * seconds; i++) pcm.putShort((short) (Math.sin(i * 2 * Math.PI * 440 / RATE) * 8000));
        return pcm.array();
    }

    /** One second of film, 64 by 36, as an MPEG-TS piece (made with FFmpeg's testsrc): what AniWorld's hosters send. */
    private static final String PIECE = "R0AREABC8CUAAcEAAP8B/wAB/IAUSBIBBkZGbXBlZwlTZXJ2aWNlMDF3fEPK//////////////////////////////////////////////////"
            + "//////////////////////////////////////////////////////////////////////////////////////////////////////////////"
            + "//////////////////////////////9HQAAQAACwDQABwQAAAAHwACqxBLL///////////////////////////////////////////////////"
            + "//////////////////////////////////////////////////////////////////////////////////////////////////////////////"
            + "/////////////////////////////////////////////////////////////0dQABAAArAXAAHBAADhAPAAG+EA8AAP4QHwAC9EuZv///////"
            + "//////////////////////////////////////////////////////////////////////////////////////////////////////////////"
            + "////////////////////////////////////////////////////////////////////////////////////////////R0EAMAdQAAB7DH4AAA"
            + "AB4AAAgMAKMQAJ8aERAAfYYQAAAAEJ8AAAAAFnZAAKrHYREf58BEAAAAMAQAAAAwKDxIlhGAAAAAFo6EOPLIsAAAEGBf//qNxF6b3m2Ui3lizY"
            + "INkj7u94MjY0IC0gY29yZSAxNjQgcjMxMDggMzFlMTlmOSAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBDb3B5bGVmdCAyMDAzLTIwMjMgLS"
            + "BodHRwOi8vd3dHAQARdy52aWRlb2xhbi5vcmcveDI2NC5odG1sIC0gb3B0aW9uczogY2FiYWM9MSByZWY9MTYgZGVibG9jaz0xOjA6MCBhbmFs"
            + "eXNlPTB4MzoweDEzMyBtZT11bWggc3VibWU9MTAgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MSBtZV9yYW5nZT0yNCBjaHJvbW"
            + "FfbWU9MSB0cmVsbGlzPTIgOHg4ZGN0PTEgY3FtPTAgZEcBABJlYWR6b25lPTIxLDExIGZhc3RfcHNraXA9MSBjaHJvbWFfcXBfb2Zmc2V0PS0y"
            + "IHRocmVhZHM9MSBsb29rYWhlYWRfdGhyZWFkcz0xIHNsaWNlZF90aHJlYWRzPTAgbnI9MCBkZWNpbWF0ZT0xIGludGVybGFjZWQ9MCBibHVyYX"
            + "lfY29tcGF0PTAgY29uc3RyYWluZWRfaW50cmE9MCBiZnJhbWVzPTQgYl9weXJhbWlkPTIgYl9hRwEAE2RhcHQ9MiBiX2JpYXM9MCBkaXJlY3Q9"
            + "MyB3ZWlnaHRiPTEgb3Blbl9nb3A9MCB3ZWlnaHRwPTIga2V5aW50PTUga2V5aW50X21pbj0xIHNjZW5lY3V0PTQwIGludHJhX3JlZnJlc2g9MC"
            + "ByY19sb29rYWhlYWQ9NSByYz1jcmYgbWJ0cmVlPTEgY3JmPTIzLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlHAQAU"
            + "cF9yYXRpbz0xLjQwIGFxPTE6MS4wMACAAAAAAWWIgQAn7Ur3seOK/wVaMfwoP6zIMv1OVrS3LtBfTLsY3d8UDcFns+55nC/BUTAxt2G0tOrv/5"
            + "aOzoqQb2jJtvz/2TYs9CMckEI6ytqYJ8sf1mx/M2rJR67YH0RI+RRdHweFyncV4bG4ZCn7Fm4nALCrLJSrhbVPiyxDXF0NtJOotgn8Ffh4rVBt"
            + "uVSMI41Tq3oewVhMELWtW5sBkUcBABUpJ/YqzzmRv8Rn0v2w85JpPYkR6kZtRX8DG0Uf5hZueMk3i8pcZg2ZzF+6NzYMoxfDVAnKfA+b8dfyTk"
            + "buGNgfVGQ3xGo4SACqz+WJceO0feHq4YbFY9D3d4HxXPEZd21KUnh2208RlGghdl1CXU7PG77CaZDiMCKTcb8XZo27OWg03Sq/tJ8RM050slID"
            + "ixoWVBWZPtAzzjcy2T/jMI/2z6OdRo3iFEGrO9IHyEbnlLUpu+sPaKDnRwEAFg+De3eUS4/hhysDBswDsBpV3JxBiLDretXPN5NKutnaGG0lo1"
            + "pmKBccZeMqNYy8zZGXqgHtlI+vkPWSA3SC7TvQ62v5rNQhozmSokHNgiEdiD8tUEl2Ahnf5fne0GLATQy2zZho7UrcgUDH3nzpzLFzR1ie18+W"
            + "dzDHO7roNATpoWcoGburIQqnAjKiJSPlL59n4d7mk0nhUnwbpkKOkAJjSWv6xHsJBeKHkdyEmW6Y8HWE52bftcNHAQA3qQD///////////////"
            + "//////////////////////////////////////////////////////////////////////////////////////////////////////////////"
            + "///////////////////////////////////////////////////////////////////////////////////////////////////yr3EhjDYJMU"
            + "ifSUk3gUdBADhDEAAAnjR+AP///////////////////////////////////////////////////////////////////////////////wAAAeAA"
            + "AIDACjEAC35BEQAJZQEAAAABCfAAAAABQZoIWxJ/c0A5WfzIs8GaexwcxGq/pFYk78t5eiwCoxCI4gf3QM9s+9I0SyNXhuHSdJ5D9/+jkV15TL"
            + "V3EK/Z1pIjmeXAACIwhfIQUyKXZU65ZBqFK1auR0EAOTUQAADBXH4A////////////////////////////////////////////////////////"
            + "/////wAAAeAAAIDACjEADQrhEQAJ8aEAAAABCfAAAAABQZoQl+BAyZTCbyUj/C7oLLOJcsCU/mzlgwOEscaUeinwBgHKsDV7aSoH1sHV6uh0FH"
            + "/fcUNvk1T9zt7du4SMvb+smJPmCWQ5oaBKpJFVc+bMZUM4uV51JJMBsahaYkTB/uM42uFHQQA6PRAAAOSEfgD/////////////////////////"
            + "//////////////////////////////////////////////8AAAHgAACAwAoxAA2XgREAC35BAAAAAQnwAAAAAUGaGNJ4EDyZTAiPJ15jHlu++N"
            + "X7E43mRX2SouR1UHSwGHIllJyyMFXlAdGmPlQzgWQ4bUUdgW6MIf3tLxdteNrQmSEgZ3qrUYAUJBNoVZcInkVerYTwjwWi2E9rgEdBATABQAAA"
            + "AcAAyYCABSEACeFN//FQQAOf/N4CAExhdmM2MC4zMS4xMDIAAjBADv/xUEABf/wBGCAH//FQQAF//AEYIAf/8VBAAX/8ARggB//xUEABf/wBGC"
            + "AH//FQQAF//AEYIAf/8VBAAX/8ARggB//xUEABf/wBGCAH//FQQAF//AEYIAf/8VBAAX/8ARggB//xUEABf/wBGCAH//FQQAF//AEYIAf/8VBA"
            + "AX/8ARggB//xUEABf/wBRwEBMZ4A//////////////////////////////////////////////////////////////////////////////////"
            + "//////////////////////////////////////////////////////////////////////////////////////////////////////////////"
            + "/////////////////xggB//xUEABf/wBGCAH//FQQAF//AEYIAdHQQA7GhAAAQesfgD/////////////////////////AAAB4AAAgMAKMQAPJC"
            + "ERAA0K4QAAAAEJ8AAAAAFBmiES+BA/JlMAk/9wsPCikxq9Z09HgQlxaCVY7Ng9dp54zYxdgehnqnzHvKvNVM7O/tJ3k+40HS1mQVxof65wLcik"
            + "ujV8+9qJyluEf6+YpehVcMkxDrUrVeMgLiUhA/10Is8MNUYIkqeM4aOqY99Yb1vhkEK1gZShbOMuUDhBOUdBATIwQP////////////////////"
            + "//////////////////////////////////////////AAABwACBgIAFIQAL5of/8VBAAX/8ARggB//xUEABf/wBGCAH//FQQAF//AEYIAf/8VBA"
            + "AX/8ARggB//xUEABf/wBGCAH//FQQAF//AEYIAf/8VBAAX/8ARggB//xUEABf/wBGCAH//FQQAF//AEYIAf/8VBAAX/8ARggB//xUEABf/wBGC"
            + "AH";

    private static void serve(ServerSocket server) {
        while (!server.isClosed()) {
            try (Socket socket = server.accept()) {
                StringBuilder head = new StringBuilder();
                InputStream in = socket.getInputStream();
                int read;
                while (head.indexOf("\r\n\r\n") < 0 && (read = in.read()) != -1) head.append((char) read);
                String[] first = head.toString().split("\r\n", 2)[0].split(" ");
                if (first.length < 2) continue;
                byte[] body;
                String type;
                if (first[1].startsWith("/ton.wav")) {
                    body = tone(3);
                    type = "audio/x-wav";
                } else if (first[1].startsWith("/liste.m3u8")) {
                    StringBuilder list = new StringBuilder("#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:1\n");
                    for (int i = 0; i < 3; i++) list.append("#EXTINF:1.0,\nstueck").append(i).append(".ts\n");
                    body = list.append("#EXT-X-ENDLIST\n").toString().getBytes(StandardCharsets.UTF_8);
                    type = "application/vnd.apple.mpegurl";
                } else if (first[1].startsWith("/stueck")) {
                    body = Base64.decode(PIECE, Base64.DEFAULT);
                    type = "video/mp2t";
                } else {
                    body = new byte[0];
                    type = "text/plain";
                }
                OutputStream out = socket.getOutputStream();
                out.write(("HTTP/1.1 " + (body.length > 0 ? "200 OK" : "404 Not Found") + "\r\nContent-Type: " + type + "\r\nContent-Length: " + body.length
                        + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                if (!"HEAD".equals(first[0])) out.write(body);
                out.flush();
            } catch (IOException ignored) {
                // The client went away, or the probe is through.
            }
        }
    }
}
