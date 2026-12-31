#!/usr/bin/env bash
# Sondra for Android on a real Android: installed, started from its icon, a
# shortcut, a link, a share and the way back from the Google sign-in — none
# of it may crash, each must reach the right address. A missing manifest entry once crashed every start, and
# neither lint nor the build noticed.
#
# The Android workflow runs it on an emulator, with the internet the page
# needs; by hand, with an emulator or a phone attached:
#   bash android/launch-check.sh <folder with the APK> [<folder for pictures>]
set -euo pipefail

pkg=ch.lizge.sondra
# The APK built for the device's processor (the workflow makes one per
# processor and a universal one); without one, the universal APK.
abi="$(adb shell getprop ro.product.cpu.abi | tr -d '\r')"
apk="$(ls "$1"/Sondra-Android-*-"$abi".apk 2>/dev/null | head -1 || true)"
[ -n "$apk" ] || apk="$(ls "$1"/Sondra-Android-*.apk 2>/dev/null | grep -Ev -- '-(arm64-v8a|armeabi-v7a|x86_64)\.apk$' | head -1 || true)"
[ -n "$apk" ] || apk="$1/app-release.apk"
echo "Installiere $apk ($abi)"
shots="${2:-}"
adb install -r "$apk" > /dev/null

fail() {
  echo "::error::$1"
  adb logcat -d > /tmp/sondra-logcat.txt || true
  grep -E "FATAL EXCEPTION|AndroidRuntime|SondraApp|chromium" /tmp/sondra-logcat.txt | tail -40 || true
  exit 1
}

# Starts with a clean log and waits until the app logs <expect> (MainActivity
# and Bridge write „SondraApp: …“), then ten seconds more; a crash at any
# point fails the check.
check() {
  local name="$1" expect="$2"
  shift 2
  adb logcat -c
  adb shell am start "$@" > /dev/null
  local seen="" settled=0 log
  for _ in $(seq 1 120); do
    # Read once, then search: "adb logcat | grep -q" under pipefail fails
    # when grep stops early, and a crash would go unseen.
    log="$(adb logcat -d)"
    grep -q "Process: $pkg, PID" <<< "$log" && fail "$name: Sondra ist abgestürzt"
    if [ -z "$seen" ]; then
      seen="$(grep -oF "SondraApp: $expect" <<< "$log" | head -1 || true)"
    elif [ "$settled" -ge 10 ]; then
      break
    else
      settled=$((settled + 1))
    fi
    sleep 1
  done
  [ -n "$seen" ] || fail "$name: nicht erreicht ($expect)"
  echo "$name: $seen"
}

main=(-n "$pkg/.MainActivity")

check "Symbol" "Seite geladen: https://sondra.lizge.ch/" \
  -a android.intent.action.MAIN -c android.intent.category.LAUNCHER "${main[@]}"
# The page found the app's bridge (it reports its theme on load).
log="$(adb logcat -d)"
grep -q "SondraApp: Seite verbunden" <<< "$log" || fail "Symbol: die Seite spricht nicht mit der App"
echo "Symbol: die Seite spricht mit der App"
if [ -n "$shots" ]; then
  mkdir -p "$shots"
  adb exec-out screencap -p > "$shots/start.png"
fi

# Android starts a static shortcut with NEW_TASK | CLEAR_TASK; Sondra stays
# open and only switches the tool.
check "Kurzbefehl Ordner" "Adresse: https://sondra.lizge.ch/#ordner" \
  -a android.intent.action.VIEW -f 0x10008000 -d "https://sondra.lizge.ch/#ordner" -n "$pkg/.ShortcutActivity"
if [ -n "$shots" ]; then
  sleep 5
  adb exec-out screencap -p > "$shots/ordner.png"
fi

check "Link auf die Seite" "Adresse: https://sondra.lizge.ch/#abspielen" \
  -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "https://sondra.lizge.ch/#abspielen" "${main[@]}"

# What the app answers itself is data for the page (1.3.18): a link from outside never opens it as one.
check "Innere Adresse von aussen" "Von aussen nicht geöffnet" \
  -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "https://sondra.lizge.ch/__app/quellen/bild?q=1" "${main[@]}"
log="$(adb logcat -d)"
if grep -q "Seite geladen: https://sondra.lizge.ch/__app/" <<< "$log"; then fail "Innere Adresse: sie wurde als Seite geladen"; fi

# A share of a file the app cannot read: taken without a crash, the page gets told.
check "Teilen" "Geteilt oder geöffnet: 1 Datei(en)" \
  -a android.intent.action.SEND -t video/mp4 --eu android.intent.extra.STREAM "content://media/external/video/media/999999" "${main[@]}"

# The browser's way back after the Google sign-in: Sondra comes to the front, nothing else.
check "Zurück von Google" "Zurück von der Anmeldung bei Google" \
  -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "ch.lizge.sondra://angemeldet?state=app.probe\&code=probe"

# A tap on a widget (1.3.10): the same address with the part it leads to; and both widgets, known to Android and drawn.
check "Widget angetippt" "Adresse: https://sondra.lizge.ch/#lesen/neu" \
  -a android.intent.action.VIEW -d "https://sondra.lizge.ch/#lesen/neu" "${main[@]}"
widgets="$(adb shell dumpsys appwidget)"
for one in WidgetNext WidgetNew; do
  grep -q "$pkg/.*$one" <<< "$widgets" || fail "Widgets: Android kennt $one nicht"
done
adb logcat -c
adb shell am broadcast -n "$pkg/.WidgetProbe" > /dev/null
probe=""
for _ in $(seq 1 20); do
  probe="$(adb logcat -d | grep -o "SondraApp: Widget-Probe: .*" || true)"
  [ -n "$probe" ] && break
  sleep 1
done
echo "$probe"
grep -q "Widget-Probe: gezeichnet" <<< "$probe" || fail "Widgets: sie lassen sich nicht zeichnen"
# The phone's own key (DeviceKey.java) against this Android's real Keystore, in the same probe.
adb logcat -d | grep -q "Schluessel-Probe: versiegelt und geoeffnet" || fail "Geräteschlüssel: der Keystore versiegelt nicht"

# Cold again, with the page's state gone: the start must still hold.
adb shell am force-stop "$pkg"
check "Neustart" "Seite geladen: https://sondra.lizge.ch/" \
  -a android.intent.action.MAIN -c android.intent.category.LAUNCHER "${main[@]}"
echo "Sondra startet ohne Absturz."

# „Herunterladen“ (1.3.16): yt-dlp unpacked, an address looked up, a file turned into an MP3, a stream in pieces joined,
# the result laid into Downloads — under the release build's R8 (LadeProbe). Until 1.3.15 the first download ended the
# app, on every phone, and nothing here had ever started one. It serves its own files; no website decides about it.
adb logcat -c
adb shell am broadcast -n "$pkg/.LadeProbe" > /dev/null
probe=""
for _ in $(seq 1 300); do
  log="$(adb logcat -d)"
  grep -q "Process: $pkg, PID" <<< "$log" && fail "Herunterladen: Sondra ist abgestürzt"
  probe="$(grep -o "SondraApp: Lade-Probe: .*" <<< "$log" || true)"
  grep -q "Lade-Probe: \(fertig\|FEHLER\)" <<< "$probe" && break
  sleep 1
done
echo "$probe"
if ! grep -q "Lade-Probe: fertig" <<< "$probe"; then
  adb logcat -d | grep -A 25 "Lade-Probe: FEHLER" | tail -60 || true
  fail "Herunterladen: die Probe kam nicht ans Ende"
fi
grep -q "Lade-Probe: Dienst läuft$" <<< "$probe" || fail "Herunterladen: der Dienst für den Hintergrund startet nicht"
echo "Herunterladen: yt-dlp und FFmpeg laufen auf dem Gerät."

# „Quellen“ with a real extension, under the release build's R8: a public
# store is added, one extension installed, its titles listed, a chapter
# downloaded (QuellenProbe; only the shell may send it). A class or method the
# extension misses fails here; a site that does not answer only says so.
# The app has no store built in — this address is the test's.
adb logcat -c
adb shell am broadcast -n "$pkg/.quellen.QuellenProbe" \
  --es store "https://raw.githubusercontent.com/keiyoushi/extensions/repo/index.pb" \
  --es pkg "eu.kanade.tachiyomi.extension.all.mangadex" > /dev/null
probe=""
for _ in $(seq 1 600); do
  log="$(adb logcat -d)"
  grep -q "Process: $pkg, PID" <<< "$log" && fail "Quellen: Sondra ist abgestürzt"
  probe="$(grep -o "SondraApp: Quellen-Probe: .*" <<< "$log" || true)"
  # The second chapter goes straight to a stand-in Drive (1.2.18); its line ends the probe.
  grep -q "Quellen-Probe: \(Direkt nach Drive\|Netz\|FEHLER\)" <<< "$probe" && break
  sleep 1
done
echo "$probe"
# 1.2.20: whether a real title opens from its web address — said, not a failure (sites change their addresses).
grep -o "Quellen-Probe: Adresse .*" <<< "$probe" | sed "s/^/::notice::/" || true
grep -q "Quellen-Probe: FEHLER" <<< "$probe" && fail "Quellen: die Erweiterung läuft nicht"
grep -q "Quellen-Probe: geladen" <<< "$probe" || fail "Quellen: keine Erweiterung geladen"
# „Nur Drive“: once Drive holds a chapter, its phone copy has to be gone (not only marked so).
grep -q "Quellen-Probe: Entfernen gescheitert" <<< "$probe" && fail "Quellen: „Nur Drive“ liess das Kapitel auf dem Handy"
# „Nur Drive“ with a page that hands over its Drive access: nothing in Download/Sondra/Lesen at all.
grep -q "Quellen-Probe: Direkt nach Drive gescheitert" <<< "$probe" && fail "Quellen: direkt nach Drive ging nicht oder liess etwas auf dem Handy"
# 1.2.19: the list against Download/Sondra/Lesen — taken in, deleted (gone from MediaStore), corrected, Drive.
grep -q "Quellen-Probe: Liste gescheitert" <<< "$probe" && fail "Quellen: die Liste stimmt nach Prüfen oder Löschen nicht"
grep -q "Quellen-Probe: Liste: \(aufgenommen\|nicht geprüft\)" <<< "$probe" || fail "Quellen: die Liste wurde nicht geprüft"
if grep -q "Quellen-Probe: Netz" <<< "$probe"; then echo "::warning::Quellen: die Seite der Quelle antwortete nicht — geprüft ist das Laden, nicht der Download"; fi
if [ -n "$shots" ]; then
  adb exec-out screencap -p > "$shots/quellen.png"
fi
echo "Quellen: eine echte Erweiterung lädt und läuft."
