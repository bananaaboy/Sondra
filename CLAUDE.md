# Sondra

Deutschsprachiges Medienstudio, das im Browser rechnet. Vite 7 · React 19 ·
TypeScript · Tailwind v4 · zustand. Oberflächentexte sind **Deutsch**,
Codekommentare **Englisch**.

Wer das Produkt sucht — Publikum, Hauptaufgabe, die gesetzten Einschränkungen
und die gemessenen Grenzen, die Versprechen begrenzen — findet es in
[PRODUCT.md](PRODUCT.md). Diese Datei hier hält die gestalterischen
Entscheidungen, und zwar als einzige: zwei Regeldateien driften auseinander und
ziehen spätere Arbeit in verschiedene Richtungen.

## Design

**Die gestalterischen Entscheidungen stehen in [DESIGN.md](DESIGN.md).** Eine
massgebliche Datei je Sache — Produktwahrheit in `PRODUCT.md`, visuelle Welt in
`DESIGN.md`, Betrieb hier. Zwei Kopien derselben Regel driften auseinander, und
die veraltete gewinnt dann den nächsten Edit.

Am 20.9.2026 wurde die visuelle Welt mit Impeccable **ersetzt**, nicht
aufpoliert. Nur die Farben waren gesetzt; Typografie, Aufbau, Raster und
Formensprache sind neu: ein ruhiges, flaches Blatt — keine Kästen, kein
Schatten; getrennt wird mit Linie und Luft. Am 23.9.2026 kamen auf Wunsch die
Rundungen dazu (Blöcke 16 px, Bedienelemente 10 px, Pillen), zusammen mit
einer neu aufgebauten Startseite.

Der erste Wurf nahm die Messhaltung zu wörtlich und setzte die Oberfläche in
die Sprache eines Eichscheins: „Prüfgegenstand", „Verfügbare Verfahren", eine
Klauselnummer auf jeder Überschrift, ein leeres Formular als Einstieg. Noch am
selben Tag zurückgebaut, nachdem der Nutzer es gesehen hatte. Die Lehre steht
hier, weil sie jeden weiteren Edit betrifft: **das Messen gehört in die Art,
wie Zahlen berichtet werden, nicht in die Wörter auf der Tür.**

Das Wenige, was hier stehen muss, weil es jeden Edit betrifft:

- **„Merkliste“ heisst seit dem 27.12.2026 überall „Serien“** (1.3.16, Wunsch: „merkliste heisst ab sofort serien“).
  Jedes sichtbare Wort: Reiter, Texte, Meldungen, Widgets, Kurzbefehl, Setup, Anytype-Seite. **Innen bleibt der alte
  Name** — `MerklistePanel`, `lib/merkliste.ts`, `sondra:saved_links`, `data-merk-…`, die Datei in Drive
  (`Sondra/Merkliste/Sondra-Merkliste.sqlite`, sonst fänden sich ältere Geräte nicht), die Endung `.sondra-liste` — und in
  dieser Datei steht er noch, wo sie das Innere beschreibt. Die Adresse ist `#serien`; `#merkliste` führt weiter dorthin
  (`formerSlug` in `panelMeta.tsx`, `renameAddress` in `usePanelRoute.ts`). Ein neuer Text sagt nie „Merkliste“; das
  Szenario „serien“ sucht danach.
- **Nichts Lesbares auf der Platte** (stehende Ansage vom 27.12.2026: „ab jetzt jedes feature … so sicher wie möglich …
  also keine rohe daten auf der festplatte, verschlüsselt“). Jede neue Funktion — Website, Windows, Android — fragt
  zuerst: was legt sie ab, und wer kann es lesen? `localStorage` ist von selbst versiegelt; IndexedDB über
  `sealJson`/`sealBytes`; in der Windows-App Dateien nur über `files.mjs`; in Android über `DeviceKey.write`,
  Vergängliches über `Fleeting`, Einstellungen über `SealedPreferences`. **Auch der Zwischenspeicher des Browsers ist
  Platte:** Fremdes, das etwas über die Person sagt, wird mit `cache: 'no-store'` geholt. Was seiner Natur nach lesbar
  bleibt (eine Datei in Downloads, der Arbeitsordner von yt-dlp), sagt die Seite.
- **Keine Karten, kein Schatten auf dem Blatt — aber gerundet.** Abschnitte
  trennt eine Linie und Luft. Rundung nur über die Tokens: `rounded-card`
  (16 px) für Blöcke, Kacheln, Popover; `rounded-nav` (10 px) für Knöpfe und
  Felder; `rounded-pill` für Filter, Schalter, Punkte. „Keine Angst vor
  Radius" war die ausdrückliche Ansage. Ausnahme, ebenso gewünscht:
  Zeitflächen — Zeitleiste, Wellenformen, Klavierrolle, Editorbühne — bleiben
  eckig. Die eine Schattenstufe gehört dem, was wirklich
  über dem Blatt schwebt: Editor-Platte, Popover, Ablage-Overlay, die
  kleinen Leisten unten und die Karte der Geräte.
- **Klartext, kein Amtston.** Überschriften heissen, was sie sind —
  „Werkzeuge", nicht „Verfügbare Verfahren". Sie-Form und nüchterner Ton
  bleiben; Behördendeutsch war nie dasselbe wie Sachlichkeit.
- **Werkzeuge sind Kacheln.** Die rund vierzig Werkzeuge stehen als Kachelfeld,
  nach Gruppen geordnet und über ein Feld filterbar — ausdrücklich so
  gewünscht. Eine getönte Fläche gibt der Kachel ihre Kante, kein Rahmen und
  kein Schatten. Zweispaltig ab der kleinsten Breite. Die Reiterleiste steht
  auch auf der Startseite, auf jeder Breite (Wunsch vom 23.10.2026: „im
  Startmenü kann man die Navbar nicht sehen“); unterhalb `sm` war sie dort
  ausgeblendet, weil sie abgeschnitten wurde — seit „Mehr“ wird nichts mehr
  abgeschnitten. **Die Startseite seit dem 28.10.2026** („sie ist sehr
  cluttered“; vorher zwei Kästen, Plakette „100 % lokal & privat“, drei
  Bildkarten und 45 gleich schwere Kacheln am Stück, 4 300 px auf dem
  Handy): ein getönter Einstieg (Überschrift, ein Satz in Sie-Form, „Datei
  auswählen“, „Von Adresse laden“; der ganze Block nimmt eine Datei an),
  „Filme und Serien“ (Merkliste mit „Weiter: …“, Abspielen, Ordner,
  Herunterladen), dann „Werkzeuge“ je Gruppe unter ihrer Überschrift, zwei
  Reihen sichtbar, der Rest hinter „Noch n Werkzeuge für …“; eine
  Gruppenpille zeigt die Gruppe ganz, die Suche alles. Kacheln auf
  `panel-soft`, Hinweis höchstens zwei Zeilen. Kein Windows-Block mehr unten
  — die Kopfzeile hat „App herunterladen“, und in der Android-App warb er
  für Windows. **Mit Bildern seit dem 2.12.2026** (1.2.10, „mit Grafiken“;
  `components/StartArt.tsx`): der Einstieg zweispaltig mit einer Studio-Szene
  rechts (Bühne mit Bild, Untertitel und Welle, daneben Foto und Lied; erst ab
  `sm`, das Handy behält seine Höhe), „Filme, Serien und Manga“ als sechs
  Kacheln mit je eigenem Bild (Merkliste, Lesen, Abspielen, Ordner,
  Herunterladen, Kalender). **„Heute weiterschauen“ ist seit dem 3.12.2026
  (1.2.11) weg** („damit die neuen Kacheln sichtbar sind“): die Kachel
  „Merkliste“ sagt „Weiter: Serie · Folge“ und öffnet genau diese Serie
  (`requestOpenSeries`). Die Bilder sind SVG in den Farben der Palette
  (`fill-ink`, `fill-panel-mid`, Bühne nur in `stage-*`), ohne Text, ohne
  eigene Bewegung ausser dem einmaligen Ankommen (`rise`, die Welle `pop`),
  `aria-hidden`; keine Rastergrafik, nichts geladen. Ein `fullPage`-Bildschirm-
  foto von Playwright zeigt die Szene blass — eine Eigenheit der Aufnahme,
  nicht der Seite (das Bild im Sichtfeld stimmt). **Seit dem 15.12.2026 (1.3.5)
  in den Formen** („die Startseite im Design wie in den Einstellungen und
  Lockscreen“; dann „die untere Reihe sieht nicht so gut aus“): der Einstieg
  zeigt rechts drei Formen mit dem Zeichen in der Mitte (`WayInArt` in
  `Home.tsx`, neigt sich zum Zeiger, ein Klick wechselt die Formen), die sechs
  Kacheln je ein Bild aus drei Formen mit Symbol (`TileArt`, `MEDIA_SIGNS`), die
  Werkzeuge ein Zeichen je Gruppe (`TouchMark`, `GROUP_SHAPE`), das unter dem
  Zeiger seine Form annimmt; keine Ringe mehr, die Tönung gibt die Kante. Die
  Studio-Szenen aus `StartArt.tsx` stehen nur noch in der Galerie (`SCENES`). **Seit dem 27.12.2026 (1.3.16) sind die
  Formen die Seite** („das Startscreen schöner … überall beim Screen“; DESIGN.md, „Die Formen sind die Seite“): der
  Einstieg auf einem Feld grosser Formen, die Kacheln mit halb so grossen Bildern, „Serien“ mit dem Cover der nächsten
  Serie, jede Werkzeuggruppe mit ihrem Bild, der Rest als letzte Kachel (`data-more-tools`) statt einer Zeile.
- **Die Seite nutzt die ganze Breite** (2.12.2026, 1.2.10: „überall 100 %
  width“): `shell` hat keine Obergrenze mehr, nur einen Rand, der mitwächst
  (`clamp(16px, 2.5vw, 48px)`). Die Breite gehört dem Inhalt, der sie tragen
  kann — das Kachelraster geht von 2 über 3, 4 und 5 auf 6 Spalten, leere
  Werkzeuge stehen zweispaltig (Satz links, Ablage rechts), Herunterladen hat
  rechts eine Spalte, Kapitel stehen in zwei oder drei Spalten. Mehr Fläche heisst mehr sichtbare Kacheln, nicht breitere — und ein
  Formularfeld oder ein Suchfeld wächst gar nicht mit. Die Editorbühne wächst
  stattdessen in die **Höhe** (`clamp(460px, 58vh, 760px)`), weil auf einem
  hohen Monitor die Leere unter ihr das eigentliche Problem war.
- **Eine Leiste, nicht drei.** Kopfzeile, Sitzungsleiste und Reiter-Kasten
  standen übereinander, dazu rechts in jedem Werkzeug eine Sitzungsspalte mit
  fünfzehn Knöpfen — „mega cluttered". Jetzt: Kopfzeile mit Dateimenü, Reiter
  als ihre zweite Zeile, die Sitzung einen Klick hinter dem Dateinamen. Keine
  ausgegrauten Knöpfe für Fälle, die gerade nicht bestehen; sie erscheinen mit
  ihrer Voraussetzung. Auf kleinen Breiten kürzt sich der Text, nicht die
  Aussage (der Download-Knopf sagt „App"). Ausblenden über einen Wrapper, nicht mit
  `hidden` auf einem `Button`: dessen eigenes `inline-flex` gewinnt. **Reiter,
  die nicht in die Zeile passen, stehen hinter „Mehr“** (`PanelTabs`,
  gemessen, der gewählte immer sichtbar) — nie abgeschnitten, nie seitlich
  zu wischen; vorher endete die Zeile auf jedem Laptop in „Miki…“.
- **Nichts steht vor der Seite.** FFmpeg lädt im Hintergrund, nie hinter einem
  Ladebildschirm. Ein Werkzeug, das wartet, zeigt das Warten bei sich. Jedes
  Werkzeug ist ein eigener Chunk (`later` in `Dashboard.tsx`, seit 1.3.10 statt `React.lazy`) und wird
  erst beim Öffnen geholt, der Rest im Leerlauf; ein neues Panel gehört in
  `TOOLS` dort, nicht als statischer Import. **Auf einem Telefon wird nichts
  vorgeholt** (`FETCH_LIGHT` in `lib/desktop.ts`: Android, iPhone/iPad oder
  „Daten sparen“): weder der FFmpeg-Kern (32 MB WebAssembly, bei jedem Start
  der Android-App übersetzt) noch die vierzig Werkzeuge — das war der
  Hauptgrund, dass die App „mega schlecht“ lief. Player und Herunterladen
  werden erst beim ersten Öffnen eingehängt und bleiben dann (Film und
  Download laufen hinter anderen Werkzeugen weiter); vorher kosteten sie
  jeden Besuch 800 KB Skript. Die Merkliste schreibt bei jeder Änderung
  sofort ihr JSON und die SQLite-Kopie erst 1,5 s später oder beim Verlassen
  (`sondra:sqlite_db_stale` sagt dem nächsten Start, dass das JSON neuer
  ist) — ein „+1“ kostete ein Telefon sonst 150 ms.
- **Ordner** (`#ordner`, `FolderPanel.tsx`, `lib/folder.ts`, 1.1.12): die
  Dateien eines Ordners auf diesem Gerät als Kacheln (Vorschaubild aus dem
  Video bei ~15 %, Bild verkleinert beim Dekodieren, Dauer; `lib/thumbnails.ts`,
  zwei gleichzeitig, nur für Kacheln auf dem Schirm) oder als Liste; Art,
  Suche (auch in Unterordnern, ohne Akzente), Sortierung natürlich („2“ vor
  „10“), Unterordner zum Hineingehen oder alles darunter. Auswählen wie im
  Dateimanager (`clickSelect`: Klick, Strg/⌘, Umschalt; Pfeile, Leertaste,
  Strg+A, Escape), dann Abspielen (`sendToPlayer`, die Liste wird ersetzt),
  In die Sitzung, Als ZIP, In Drive, Löschen nach Rückfrage. Edge, Chrome und
  die App bekommen den Ordner selbst (File System Access): gemerkt in
  IndexedDB (`sondra-ordner`), beim nächsten Mal nur angeboten („„Anime“
  wieder öffnen“), nie still gelesen; Löschen fragt einmal nach Schreibrecht.
  **Löschen geht zuerst in einen Papierkorb von Sondra** (30.10.2026,
  `binFiles`/`restoreBinned` in `lib/folder.ts`): der Ordner `Sondra-Papierkorb`
  oben im gewählten Ordner — das Betriebssystem hat für einen Ordner, den
  der Browser freigibt, keinen —, die Dateien wandern dorthin
  (`FileSystemFileHandle.move`, wo der Browser es kann, sonst bis 256 MB
  kopiert und erst danach das Original entfernt; ein grösserer Film wird
  gemeldet und bleibt liegen). „Rückgängig“ steht gleich bei der Meldung und
  legt jede Datei in ihren Ordner zurück, ohne eine inzwischen belegte
  Datei zu überschreiben (Nummer statt dessen); „Endgültig löschen“ bleibt
  im Dialog daneben. Der Papierkorb-Ordner steht nicht in der Liste
  (`SKIPPED`). **Den Papierkorb sieht man** (30.10.2026, „ich sehe papierkorb
  nicht“; `FolderBin.tsx`): „Papierkorb (n)“ rechts in der Leiste der Seite
  und „Papierkorb ansehen“ bei der Meldung nach dem Löschen öffnen ein
  Fenster mit allem, was darin liegt — Name, woher, wann —, zum Zurücklegen
  oder, nach einer zweiten Frage, endgültig Löschen. Woher es kam, steht in
  `.sondra-papierkorb.json` im Papierkorb (Punkt: der Scan überspringt sie;
  Hilfe, keine Pflicht — ohne sie geht eine Datei nach oben in den Ordner);
  ein Ordner, den es inzwischen nicht mehr gibt, wird neu angelegt, `..` in
  einer Notiz nie befolgt. In Drive zeigt dasselbe Fenster Drives eigenen
  Papierkorb (`trashed = true`, `drive.file` zeigt nur, was Sondra anlegte;
  `untrash`, `remove`). Firefox/Safari: `webkitdirectory`, einmal
  eingelesen, ohne Löschen — die Seite sagt das. Die Kachel bekommt den Fokus
  nur, wenn er schon in der Liste ist; vorher nahm die erste ihn beim
  Ankommen und scrollte dorthin. **Lange Ordner** (30.10.2026): 240 Dateien je Seite, und „Weitere … zeigen“
  drückt sich selbst, sobald es 900 px vor dem Bildschirm steht
  (`IntersectionObserver`) — ein Ordner ist eine Liste zum Scrollen, nicht
  eine zum Durchklicken. Was nicht im Bild ist, wird weder berechnet noch
  gezeichnet (`cv-tile`, `cv-row` = `content-visibility: auto`, Grösse
  `auto` gemerkt): die Knoten bleiben, deshalb sieht Strg+A jede Datei,
  Umschalt-Bereiche und Pfeiltasten auch. Eine echte Fenster-Liste
  (nur die sichtbaren Knoten) wurde erwogen und gelassen: sie müsste Fokus,
  Bereichsauswahl und die Vorschaubilder neu erfinden. Szenario „ordner“ mit
  3 000 Dateien.
  **Untertitel im Ordner** (30.10.2026, `lib/autoSubtitles.ts`,
  `lib/subtitleFiles.ts`, `FolderSubtitles.tsx`): eine `.srt`/`.vtt` mit dem
  Namen des Films im selben Ordner (auch `Name.de.srt`) geht beim
  Abspielen aus dem Ordner von selbst mit in den Player (`playFiles`). Gibt es
  keine, hört das Sprachmodell des Browsers die Datei ab („Untertitel
  erzeugen“ unter der Auswahl: FFmpeg liest den Ton über WORKERFS als
  16-kHz-Mono, dann Whisper wie im Untertitel-Werkzeug, dieselben
  Einstellungen `sondra:sprache`/`sondra:sprachmodell`) und schreibt `Name.srt`
  neben den Film — ohne Schreibrecht als Download. **Nie eine Online-Suche:**
  eine Untertitel-Datenbank wäre ein fest verdrahteter Anbieter, dem gesagt
  wird, was man schaut. Das Fenster sagt vorher, dass das Modell einmalig von
  Hugging Face kommt und der Ton das Gerät nicht verlässt.
  **Weiterschauen:** Folgen von Serien der
  Merkliste im Ordner (`folderSeries`) — gesehen markiert, die nächste (der
  Stand, sonst die nach der zuletzt gesehenen) mit dem Rest dahinter in den
  Player. **Die Merkliste spielt aus dem Ordner** (`lib/folderLibrary.ts`:
  ein Ordner für beide Seiten, `useFolder`, `folderEpisodes`, `playQueue`):
  eine Pille über der Liste („„Anime“ · 3 Serien darin“, sonst „Ordner mit
  Folgen wählen“), ▶ auf der Kachel, „Folge n abspielen“ vor „Folge n
  laden“ auf der Serie samt „Im Ordner: Staffel 1: 1–3“, im Staffel-Fenster
  ein Strich unter jeder Folge, die daliegt, und „Aus dem Ordner abspielen“.
  Der gemerkte Ordner wird beim Öffnen der Merkliste nur dann von selbst
  gelesen, wenn der Browser die Erlaubnis noch hält (nur Namen, Grössen,
  Daten), sonst steht er als Pille zum Klicken da. Der Serienname auf der
  Ordner-Karte öffnet die Serie in der Merkliste. **Doppelte finden** (`lib/duplicates.ts`): nur gleich grosse Dateien
  werden gelesen, bis 32 MB ganz (SHA-256), darüber an 32 Stellen; behalten
  wird die ohne „(1)“/„Kopie“, sonst die älteste. `npm run verify:folder`.
  **Der Ordner mit dem Finger** (8.11.2026, Version 1.2.1, „den Tab Ordner
  verbessern“; `FileItem`, `FolderSheet` in `FolderPanel.tsx`): erkannt wird
  der Finger an `pointerType === 'touch'`, nicht an der Breite — ein Tablet
  mit Maus bleibt ein Mauspult. Ein **Tipp spielt ab**, **langes Drücken**
  (450 ms, weiter als 10 px Bewegung bricht es ab) **wählt aus**, und der Tipp,
  der das lange Drücken beendet, spielt nichts; ist etwas gewählt, wählt jeder
  Tipp weiter, und die Auswahlleiste unten (Zahl, Abspielen, die übrigen
  Handlungen — sie umbricht auf dem Handy) ist die Bedienung dafür. Das Kontextmenü des Browsers ist für den Finger
  aus, `event.detail < 2` verhindert, dass der zweite Tipp eines Doppeltipps
  nachspielt. Auf dem Handy steht **eine Zeile**: Suche und „Ansicht“ (der
  Knopf zählt, was vom Üblichen abweicht); Art, Ordnung, Ansicht, die anderen
  Ordner und „Zuletzt geöffnet“ liegen in einem Blatt von unten (`sheet`
  Bewegung, Escape und Tipp daneben schliessen, der Fokus bleibt darin und
  kehrt zurück), aktive Filter stehen als Marken daneben, der Papierkorb ist
  ein Chip, und die Hinweise (Drive: „nur was Sondra anlegte“) sind
  eingeklappt, „Mehr“ klappt sie auf. Ab `sm` bleibt alles in der Leiste.
  **„Weiterschauen“ gab es schon** (`ContinueRow`); es wurde nur zur flachen
  Zeile (72 px) mit Serie, Staffel und Folge. **Folgen unter ihrer Serie**
  (`groupBySeries` in `lib/folder.ts`, „Nach Serie“): Überschrift mit
  Serienname (öffnet sie in der Merkliste) und Staffel, „5 hier · 2 von 12
  gesehen“ und einer 3-px-Linie für das Gesehene hier; Folgen nach Nummer
  (`episodeMatch`), was zu keiner Serie der Merkliste passt, kommt danach
  unter „Weitere Dateien“. Am Schauen zuerst, Staffeln aufsteigend, Staffel 0
  (Filme) zuletzt. Pille **„Ungesehen“** zeigt nur, was die Merkliste noch
  nicht abgehakt hat (Dateien ohne Serie bleiben), **„Neu“** nur, was seit dem
  letzten Besuch dieses Ordners hinzukam. **Die Ansicht gehört dem Ordner**
  (`lib/folderMemory.ts`): Art, Sortierung, Ansicht, Tiefe, „Nach Serie“ und
  „Ungesehen“ je Ordner (`sondra:ordner:je`, höchstens 40; Drive als
  `drive:<Name>`), der zuletzt benutzte Satz (`sondra:ordner`) ist die Vorgabe
  für einen neuen Ordner. Der Zeitpunkt des vorigen Besuchs
  (`sondra:ordner:besuch`) bleibt für die Sitzung stabil (`lastVisit`, Map im
  Modul) — sonst wäre „Neu“ nach dem Einlesen leer. **Zuletzt geöffnete
  Ordner** (`mergeRecent`, IndexedDB `sondra-ordner`, Schlüssel `liste`, fünf,
  der gerade offene zuerst, gleiche Ordner per `isSameEntry` zusammen, sonst
  per Name): am Schreibtisch „Zuletzt“ als Menü in der Leiste, auf der
  leeren Seite eine Taste je Ordner („„Musik“ öffnen“), auf dem Handy im
  Blatt; auch sie werden nie still gelesen, nur angeboten. **Der Ordner-Tab
  liest den gemerkten Ordner genau einmal von selbst** (`triedHandle`,
  `triedDrive`): ein Ordner, der inzwischen fehlt, liess die Wirkung vorher
  ohne Ende neu lesen. Szenarien „ordner-handy“ (390 × 844, Touch) und
  „ordner-zuletzt“ (echte Ordner im Dateisystem der Seite). Das Verhalten
  des Fingers ist in einem simulierten Chromium (`hasTouch`, CDP-Touch)
  geprüft, nicht auf einem echten Telefon.
- **Serien ohne Arbeit** (14.11.2026, „alles ist mega kompliziert … so simpel und
  benutzerfreundlich wie möglich, dass jeder damit klarkommt“ — die grösste
  Priorität): man tut drei Dinge — eine Serie finden oder hinzufügen, schauen,
  sehen wie weit man ist. **„Serie hinzufügen“ ist ein Feld** (`AddDialog`,
  Name oder Adresse, Enter): dazu nur „Wie weit sind Sie?“ (ganz neu, oder
  schon angefangen mit der nächsten Folge). Die Länge einer Serie wird nie
  verlangt oder geraten — `countsUnknown` ist die Vorgabe, die Folgenzahl
  kommt aus AniWorld/AniList, wenn man „Suchen“ drückt (fragt AniList; nie von
  selbst, „kein Anbieter fest verdrahtet“) oder später auf der Serienseite.
  Staffeln, Filme, Cover, Tags und Status liegen hinter „Mehr Angaben“
  (die alte Form, unverändert). Der Fokus gehört dem Feld: `Dialog` setzt ihn
  auf sein erstes Bedienelement, deshalb holt ihn `AddDialog` nach 80 ms
  zurück. **Der Ordner legt Serien an** (`findNewSeries`, `seriesToMerkItem`
  in `lib/folder.ts`, `NewSeriesOffer` in `FolderPanel.tsx`): was die
  Dateinamen als Serie verraten (`guessEpisode`) und die Merkliste nicht
  kennt, steht oben als „2 Serien erkannt“ mit „Auf die Merkliste“ je Serie
  oder „Alle“ — **zwei Folgen genügen**, ein einzelnes „Ocean's 11“ ist ein
  Film —, „Nicht fragen“ merkt den Titel (`sondra:ordner:ignoriert`). Die
  Serie beginnt bei der ersten Folge dort, Länge unbekannt; danach sagt die
  Zeile „steht jetzt auf der Merkliste · Ansehen“. **Die Kopfzeile der
  Merkliste hat drei Dinge** (Suche ab sechs Einträgen, „Serie hinzufügen“,
  „Mehr“); Verlauf, Würfeln, Statistiken, Teilen, Ansicht, Ordnung und — in
  der App — „Neue Folgen melden“ und Discord stehen im Menü `MoreMenu`
  (schliesst bei Klick daneben und Escape; eine Wahl darin lässt es offen,
  eine Handlung schliesst es über `data-closes`). **Die Serienseite hat einen
  Weg nach vorn:** „Folge n abspielen“ (aus dem Ordner, sonst als Stream,
  sonst nur „gesehen“), „Folge n gesehen“, „Bearbeiten“; Laden, Nächste
  Folgen laden, Online suchen und Empfehlen hinter „Mehr“. **Die leere
  Merkliste führt:** „Ordner mit Serien wählen“ oder „Eine Serie eintippen“,
  kein Formular. **Die Startseite** führt über die Kachel „Merkliste“
  („Weiter: …“) mit einem Klick zur zuletzt geschauten Serie (bis 1.2.10 stand
  dort eine eigene Reihe „Heute weiterschauen“). Szenario „serien“, Prüfung
  `findNewSeries` in `npm run verify:folder`. Auf einem Entwicklungsrechner stürzte Chromium am 14.11.2026 ab (SIGTRAP), sobald die
  Ordnerseite einen Ordner aus dem Dateisystem der Seite (OPFS) las — auch mit dem Stand
  von vor dieser Änderung; die Ursache ist nicht geklärt. Das Szenario „serien“
  benutzt deshalb einen Ordner im Speicher (wie „ordner“); „ordner-zuletzt“ liest
  noch OPFS und lief dort nicht. **Einordnen ohne Fenster** (`unfiledEpisodes` in
  `lib/folder.ts`, `FilingOffer` in `FolderPanel.tsx`): in einem Drive-Ordner
  steht oben „3 Folgen liegen noch lose“ mit „Einordnen“ — was die Merkliste am
  Namen kennt und noch keine Notiz trägt und nicht schon in
  „Serien/Titel/Staffel n“ liegt, geht mit einem Klick durch `fileIntoSeason`
  (je Serie und Staffel, mit der Folge als Notiz, nichts umbenannt). Was kein
  Titel der Liste trifft, bleibt liegen; das Fenster „In Staffel einordnen“
  bleibt in der Auswahlleiste für alles andere. Es gibt kein „Rückgängig“: die
  Dateien liegen danach in Drive im Staffel-Ordner. **Ein Reiter je Aufgabe**
  (2.12.2026, 1.2.10, „fass alle Tabs zusammen, wo es Sinn macht“;
  `family()` in `panelMeta.tsx`, `FamilySwitch.tsx`): Geräte + Handy spiegeln
  stehen als **ein** Reiter
  ohne Menü (er öffnet die erste Ansicht), oben auf der Seite stehen die
  Ansichten als Pillen (`nav`, `aria-current`, `data-family-switch`); jede
  behält ihre Adresse. **Galerie, Abspielen und Ordner bleiben eigene Reiter**
  (am selben Tag ausdrücklich gewünscht: „Galerie soll einen eigenen Tab
  haben“, „Ordner und Abspielen trennen“), **und der Kalender ist seit dem
  4.12.2026 wieder ein eigener Reiter neben der Merkliste** („Merkliste von
  Kalender trennen“). Zwölf Einträge; Aufnehmen hält nur
  noch Bildschirm und Mikrofon. Szenarien greifen Knöpfe im Werkzeug über
  `[role="tabpanel"]`, nicht über `main`/`#studio` — der Umschalter steht
  ausserhalb und trägt dieselben Namen. **Die Reiter folgen den
  Aufgaben** (`PANELS` in `panelMeta.tsx`): Start, Merkliste, Kalender,
  Lesen, Galerie, Abspielen, Ordner, Herunterladen, Geräte, Handy spiegeln, dann die Werkzeuge — bei knapper Breite
  stehen die Werkzeuge hinter „Mehr“, nicht die Aufgaben. **Die Werkzeuge
  stehen in drei Gruppen** (18.11.2026, „zu viele Tabs … alle noch haben, aber
  anders umgesetzt“; `TAB_ENTRIES` in `panelMeta.tsx`): Bearbeiten (Umwandeln,
  Video, Bilder, Untertitel), Ton (Ton, Mischen, Spuren trennen, Lautstärke,
  Zerschneiden, Tonart), Aufnehmen (Bildschirm, Handy spiegeln, Mikrofon) —
  je ein Knopf mit Menü, zwölf Einträge in der Zeile statt einundzwanzig (mit Kalender, Lesen und Galerie). Der Knopf
  einer Gruppe nennt das gewählte Werkzeug („Ton · Mischen“), der Strich
  gleitet darunter. Die Zeile ist ein `nav` mit Knöpfen und `aria-current`, kein
  `tablist` (ein Tab, der ein Menü öffnet, ist kein Tab); Pfeile bewegen den
  Fokus, Enter öffnet, Escape schliesst und gibt den Fokus zurück. „Mehr“
  bleibt als Rückfall auf dem Handy, mit den Gruppen als Überschriften;
  `PANELS` und `TAB_ENTRIES` müssen dieselbe Reihenfolge haben (im
  Entwicklungsmodus geprüft), sonst stimmen Pfeil- und Wischrichtung nicht.
  Szenario „spiegeln“. Der Drive-Nachbau der
  Szenarien (`scripts/e2e/lib.mjs`) versteht jetzt `addParents`/`removeParents` und
  Notizen beim Verschieben.
- **Handy spiegeln** (`#spiegeln`, `PhoneMirrorPanel.tsx`, `phone/MirrorView.tsx`,
  `lib/phoneMirror.ts`, `lib/hidKeyboard.ts`, `lib/phoneAudio.ts`, 18.11.2026,
  „wie scrcpy, einfacher, im Tab, mit Buttons und Erklärung“; am selben Tag neu
  gestaltet: schöner, Tastatur und Maus von selbst, `--keyboard=uhid`, Ton, und ein
  Fenster, das frei stehen kann): der Bildschirm eines Android-Handys. **In der
  Seite ist er ein Block des Tabs** (rechts neben den Hinweisen, `panel-soft`,
  Titelzeile mit Ton, Bildschirmfoto, „In einem eigenen Fenster öffnen“, Beenden;
  das Bild bis zu 760 px hoch, in seiner Form) — **nicht schwebend und nicht
  ziehbar**: ein Fenster in der Seite endet am Rand der Seite und liess sich nur
  hoch und runter bewegen („geht nur hoch oder runter auf der Website“, so
  entfernt am 18.11.2026). **Frei stehen kann das Handy erst auf den Knopf**
  „In einem eigenen Fenster öffnen“: ein echtes Fenster des Betriebssystems,
  überall auf dem Bildschirm, auch auf einem zweiten, mit eigener Grösse (das Bild
  füllt es in seiner Form). In Chrome und Edge ist es ein **Picture-in-Picture-Fenster**
  für Seiten (`documentPictureInPicture.requestWindow`): Titelleiste und nichts
  sonst — **keine Adressleiste** (ein `window.open`-Fenster zeigte „about:blank“ und
  dazu eine Adresszeile, die sich nicht ausblenden lässt); in der Windows-App und in
  Browsern ohne diese Schnittstelle ein einfaches Fenster (`window.open('',
  'sondra-handy', 'popup=yes…')`, in der App ohne Adressleiste; dort erlaubt
  `setWindowOpenHandler` in `desktop/electron.mjs` genau dieses eine leere Fenster).
  Die Seite füllt das leere Fenster selbst: Schriften und Thema werden kopiert
  (`dress`), der Inhalt ist ein React-Portal. **Das Bild ist ein einziges Canvas**,
  vom Tab einmal gemacht (der Decoder zeichnet darauf) und zwischen Seite und
  Fenster nur umgehängt; in der Seite steht währenddessen „Das Handy steht in einem
  eigenen Fenster“ mit „Zurück in die Seite“. Schliessen des Fensters bringt das
  Handy zurück, Beenden oder Verlassen des Tabs schliesst es. Blockiert der Browser
  ein einfaches Fenster, sagt die Seite es. Beide Fensterarten prüft das Szenario
  „spiegeln“ (Chromium 153 hat die Schnittstelle, auch kopflos). Der Tab selbst: links fünf Schritte
  (Entwickleroptionen, USB-Debugging, Datenkabel, „Handy verbinden“,
  „Zulassen“; beim Verbinden werden sie abgehakt), rechts auf `panel-soft` eine
  Zeichnung, der Knopf, „Ton übertragen“, „Flüssig/Scharf“; verbunden steht dort
  die Belegung (Linksklick tippt, Rechtsklick Zurück, Mittelklick Start, Tasten)
  und das Fenster schwebt an der Stelle der Karte. Dahinter „Wenn es nicht
  klappt“. **Tastatur und Maus verbinden sich durch Benutzen:** das Fenster
  nimmt den Fokus, wenn das Bild beginnt, beim Klick und wenn der Zeiger darüber
  steht (ausser ein Feld hat ihn); solange es ihn hat, geht jede Taste ans Handy,
  Strg+Alt+Esc gibt ihn zurück, beim Verlieren werden alle Tasten losgelassen.
  **`--keyboard=uhid`** (`hidKeyboard.ts`): beim Start legt Sondra auf dem Handy
  eine virtuelle USB-Tastatur an (Control-Nachricht UHID_CREATE, Gerät 1,
  Boot-Tastatur-Beschreibung aus der USB-HID-Spezifikation) und schickt je
  Taste einen Bericht (Umschalttasten, bis sechs Tasten, ErrorRollOver);
  die Taste gilt nach `KeyboardEvent.code`, also nach Lage, das Layout wendet das
  Handy an (Hinweis „y und z vertauscht“ steht in der Hilfe). Lehnt das Handy
  UHID ab (die Ausgabe des Servers sagt es), gehen Zeichen und die wichtigsten
  Tasten als eingegebener Text bzw. Tastencode weiter, und die Seite sagt es.
  `npm run verify:hid`. **Ton** (`phoneAudio.ts`): der Server nimmt auf, was das
  Handy abspielt (Android 11+, Opus), WebCodecs `AudioDecoder` und Web Audio
  setzen es knapp vor die Uhr; was mehr als 0,4 s zu spät kommt, wird
  verworfen. Der AudioContext entsteht im Klick. Das Handy ist währenddessen
  stumm (so macht es scrcpy ohne `--audio-dup`); Stummschalter im Fenster,
  Schalter vorher auf der Seite. **Wie:** WebUSB statt `adb`-Programm — Tango ADB
  (`@yume-chan/*`, MIT, exakt festgeschrieben) spricht ADB, der scrcpy-Server
  3.3.3 (Genymobile, Apache-2.0, 90 KB) liegt unverändert in
  `src/assets/scrcpy/` und kommt über Vite als `assets/…jar` mit; er wird nie
  aus dem Netz geholt („kein Anbieter fest verdrahtet“, und offline geht es
  so auch), vor dem Aufspielen per SHA-256 geprüft und nur für die Dauer der
  Verbindung ins temporäre Verzeichnis des Handys gelegt. Client und Server
  müssen dieselbe Version nennen: der Server bricht sonst sofort ab —
  `npm run verify:scrcpy` prüft Prüfsumme, Version, Festschreibung und die
  Lizenztexte. Bild: H.264 über WebCodecs auf ein WebGL-Canvas. Der
  ADB-Schlüssel liegt in IndexedDB („Tango“) in diesem Browser, nicht in
  `localStorage`; ohne ihn würde „Immer von diesem Computer zulassen“ nie
  halten. **Wo es geht:** Edge/Chrome am Computer und die Windows-App; nicht in
  Firefox/Safari (kein WebUSB) und nicht in der Android-App (`IN_ANDROID_APP`)
  — dort steht ein Satz, kein toter Knopf. Das Chunk wird nicht im Leerlauf
  vorgeholt. In Electron gibt es keine Geräteliste: `select-usb-device` in
  `desktop/electron.mjs` fragt **immer** in einem Dialog, welches Handy (auch bei
  einem; ohne Handy sagt er, woran es liegen kann); `setDevicePermissionHandler`
  nur für die eigene Herkunft. **Das Ereignis gehört der Session**
  (`session.on('select-usb-device')`), nicht dem Fenster: am `webContents` hörte
  niemand zu, Electron brach die Anfrage sofort ab, und die Seite sagte „Kein Handy
  gewählt“, ohne je eine Wahl zu zeigen (18.11.2026; `verify:scrcpy` prüft es). **Nie gegen ein echtes Handy gelaufen** — auch UHID, Ton und der
  Electron-Teil nicht (dort nur Syntax). **Die Naht für Tests:** `startMirror`
  lässt sich durch `globalThis.__sondraMirrorTest` ersetzen; das Szenario
  „spiegeln“ bringt damit ein Handy aus Stand-in-Bild und Protokoll mit und prüft
  Fenster, Ziehen, Grösse, Merken, Maus (links/rechts/Mitte/Rad), Tasten und die
  Rückgabe der Tastatur — nicht die Verbindung. Der Name im Reiter ist nicht
  „scrcpy“: Apache-2.0 §6 erlaubt keine Markenverwendung; genannt wird scrcpy als
  Herkunft. **Lizenzen:** Tango (MIT) und scrcpy (Apache-2.0) stehen auf
  `public/lizenz.html` mit den vollständigen Texten (`public/lizenzen/`, ebenso
  in `desktop/lizenzen/`); bei jeder neuen Fassung des Servers Datei,
  Prüfsumme (`phoneMirror.ts`, README) und Client gemeinsam tauschen.
- **Dateien der Sitzung lassen sich umbenennen** (1.1.11): Stift im
  Dateimenü oder Doppelklick auf den Namen; die Endung bleibt neben dem
  Feld stehen, was Windows ablehnt (`\ / : * ? " < > |`, CON …), wird
  gesagt statt still ersetzt (`renamedFile` in `lib/format.ts`). Die
  behaltene Sitzung schreibt dafür nur den Datensatz um die gespeicherte
  Datei neu — vorher gingen ein neuer Name und eine neue Reihenfolge bei
  einem Neustart verloren, weil nur geänderte Bytes geschrieben wurden.
- **Die Sitzung bleibt auf dem Gerät,** auf ausdrücklichen Wunsch vom
  24.9.2026 (`lib/sessionStore.ts`, IndexedDB). Beim Start wird die letzte
  angeboten („Letzte Sitzung: Wiederherstellen / Verwerfen“), nie still
  geladen. Der Schalter „Sitzung auf diesem Gerät behalten“ im Dateimenü
  löscht beim Abschalten alles — die alte Regel „Schliessen ist die
  Löschtaste“ für geteilte Rechner. Dekodierter Ton wird nicht gespeichert.
- **Der Einstieg zeigt die nächste Handlung,** nicht den Zustand der leeren
  Sitzung. Ohne Datei steht dort, was die Seite kann und der Knopf, der sie
  startet — kein Formular mit leeren Feldern.
- **Zwei Schriften, semantisch getrennt.** Public Sans setzt die Oberfläche,
  Courier Prime das, was die Maschine eingetragen hat — Messwerte,
  Dateinamen, Timecodes. Nie Mono als Kostüm für „technisch". Cormorant lebt
  für genau ein Wort weiter: die Wortmarke ist eine bindende Zusage.
- **`panel-cool` ist für genau eine Aussage da:** hier läuft etwas nicht
  lokal. Seit dem 23.9. trägt sie die fette Warnung im Downloader
  („Achtung: Herunterladen läuft nicht lokal", Ring in Tinte), seit dem
  22.10. dazu den einen Satz im Fenster „Google Drive“ („Was Sie in Drive
  speichern, verlässt dieses Gerät …“), seit dem 28.10. den Satz zum Weg über
  Drive unter „Geräte“, seit dem 25.11. den zum WebDAV-Ordner im Herunterladen —
  dieselbe Aussage, sonst nichts. Den Lokal-Chip
  in der Kopfzeile gibt es nicht mehr — dass Sondra lokal rechnet, ist die
  Prämisse; die Ausnahme steht dort, wo sie passiert. An seinem Platz sitzt
  „App herunterladen" mit dem Fenster „Sondra als App“ (bis 980 px; neu
  am 28.10.2026, „app herunterladen teil ist auch nicht gut designed“ —
  vorher sechs Kacheln in vier Grössen unter einer 76-px-Wortmarke, Android
  als Fussnotenzeile): zwei Reiter, **Windows** und **Android**, der des
  Geräts in der Hand zuerst (`ON_ANDROID`). **Neu gezeichnet am 3.12.2026**
  (1.2.11, „das Menü zum Herunterladen von Sondra neu gestalten“): je Reiter
  ein Bild des Geräts auf `panel-soft` — seit dem 15.12.2026 (1.3.5, „soll auch
  das neue Design bekommen“) aus drei Formen mit dem Symbol des Geräts
  (`DeviceArt` in `GetApp.tsx`; Laptop- und Telefon-Zeichnung sind weg), Kopf
  mit `ShapeArt` und Zeichen, Häkchen und Schritte in Formen, „Andere Wege“ mit
  `TouchMark` —, daneben der Hauptweg (`MainWay`: Name, Fakten in Courier,
  drei Häkchen, ein grosser Knopf in Tinte; darunter bei Windows der Store als
  ruhiger Link). Darunter bei Windows „Andere Wege“ als drei Kacheln
  (`OtherWay`), bei Android „So installieren Sie sie“ als nummerierte
  Kacheln. Die Wege: „Website als App“
  (Edge/Chrome-Installation über `lib/install.ts`, der einzige Weg, den die
  intelligente App-Steuerung nicht blockiert, solange das Setup unsigniert
  ist), „Portabel“ (die .exe ohne Installation) und das Setup für den
  anderen Prozessor. Der Store-Link geht auf den Eintrag
  (`MICROSOFT_STORE` in `lib/desktop.ts`, Store-ID 9P0JXR5GNSMG, live seit
  1.10.2026); ohne ihn steht „Microsoft Store: bald verfügbar“ als Satz da. In der App selbst entfällt der Knopf. Die Palette hat kein Rot, und sie braucht keins. **In der App gilt die
  Prämisse der Warnung nicht:** dort startet `desktop/downloader.mjs` einen
  eigenen yt-dlp-Dienst auf 127.0.0.1:9000, und statt der Warnung steht ein
  ruhiger Block auf `panel-soft`, der den Haftungssatz wörtlich behält. Der
  Dienst hat keine eigenen Extraktoren (anders als das Brücken-Skript), holt
  yt-dlp nur nach Nachfrage und antwortet nur Sondra: der App-Seite und
  sondra.lizge.ch.
- **Der Downloader hat einen Weg für Portale: das Feld oben.** Es fragt einen
  verbundenen Dienst zuerst und übernimmt dessen Einstellungen. Wird die Seite
  lokal ausgeliefert (App, Brücke), ist der Schalter für externe Downloader von
  Anfang an an. Kein Spiegel-Hinweis, der nach einer Weile aufpoppt.
- **Was gerechnet wurde, wird als Schritt mit Werten berichtet.** Das
  Mikrofon-Werkzeug zeigt nach dem Einstellen jede Stufe (Hochpass, Brummen,
  Rauschminderung, Gate, Kompressor, Lautheit) mit den Zahlen, die sie benutzt
  hat, und vorher/nachher zum Umschalten. Ein Mikrofon wird roh geöffnet und
  beim Verlassen des Werkzeugs freigegeben.
- **Was automatisch gewählt wird, wird gesagt, nicht gefragt.** Der
  Downloader nannte den Weg automatisch und stellte daneben drei Knöpfe zur
  Handauswahl. Jetzt steht der gewählte Weg als Satz da, die Handauswahl ist
  ein Klick dahinter. Weggenommen wird dabei nichts.
- **Ton und Zerschneiden sind Studios.** Ton im Editorrahmen
  (`EditorShell`, acht Werkzeuge in der Schiene, je eines im Inspektor) auf
  der Tonbühne (`editor/SoundStage.tsx`: Stage-Schwarz, Zeitlineal,
  Transport darunter, Leertaste spielt). Zerschneiden in zwei Rahmen:
  Schneiden (sechs Verfahren in `lib/chop.ts`, der Plan steht vorher auf
  der Welle, ein gezogener Bereich lässt sich allein schneiden) über Bühne
  und Transport; darunter Pads und Pattern als ein Rack — jede Zeile beginnt
  mit dem Pad — mit Reiter-Spalte. Keine gestapelten Karten mehr — „mega
  cluttered" war der Befund.
- **Herunterladen in einer Spalte** (3.12.2026, 1.2.11: „nicht 2 Kacheln
  und Split“; am 2.12. kurz zweispaltig): der getönte Block mit Adresse,
  Optionen, Warnung bzw. App-Satz und an seinem Fuss „Wohin die Datei geht“
  (`DeliveryFlow`: Adresse → Dienst oder App → Ablage als eine Zeile mit
  Pfeilen, auf dem Handy untereinander; der mittlere Schritt auf
  `panel-cool`, genau wenn er nicht lokal läuft; „Ändern“ öffnet die
  Einstellungen beim Feld „Verhalten“). Darunter Fund, Stapel, Fehler, dann
  „Zuletzt geladen“ (flach, eine Zeile je Adresse) und „Weitere Wege“ (drei
  Kacheln nebeneinander), alles so breit wie die Seite. `AdvancedDownloader`
  bleibt immer eingehängt.
- **Der Downloader zeigt alle Wege offen** („Weitere Wege", drei Kacheln),
  und die Brücken-Anleitung fragt, ob Node.js (bei cobalt auch Git) schon da
  ist. Nach `winget install` liest PowerShell den PATH neu ein, sonst kennt
  dasselbe Fenster `node` nicht.
- **Einstellen heisst hören.** Im Ton-Editor ist jeder Effekt ein Schalter,
  ein Regler schaltet ihn ein, und die Wiedergabe läuft durch dieselbe Kette,
  die „Übernehmen" offline rendert. Blenden stehen in der Welle selbst bzw.
  als Rampe da, bevor sie gerechnet sind. Im Zerschneiden wird ein gezogener Bereich erst
  auf Bestätigung ein Pad.
- **Zustand ist eine Marke am Rand,** kein Kasten: `Notice` annotiert mit
  `●` und `!`, statt den Hinweis einzurahmen.
- **Untertitel laufen mit Whisper im Browser** (`workers/transcribe.worker.ts`,
  transformers.js). Das Modell kommt beim ersten Gebrauch von Hugging Face und
  wird dort gesagt, wo es passiert; die ONNX-Laufzeit ist mitgebaut, nicht vom
  CDN. `onnxruntime-node` und `sharp` sind über `overrides` durch leere Pakete
  in `stubs/` ersetzt — die Browser-Fassung braucht sie nie, und ihr
  Installationsskript scheitert in Umgebungen ohne freien Download.
  Eingebrannt wird mit im Browser gezeichneten Bildern je Untertitel, nicht
  mit libass: das stürzt in diesem FFmpeg-Build ab. x264 immer mit
  `-preset medium`; `veryfast` stürzt ebenso ab.
- **Jedes Werkzeug hat eine Adresse.** `#umwandeln`, `#tonart`,
  `#spuren-trennen` — die Slugs stehen in `panelMeta.tsx`, das Routing in
  `usePanelRoute`. Der Start ist die blanke Wurzel. Ein neues Panel ohne Slug
  ist unfertig. Ein `popstate`, das beim selben Werkzeug bleibt (zurück von
  einer Serie zur Merkliste), setzt keine Marke „kommt aus der Adresse“ —
  sonst schrieb der nächste Reiterklick die Adresse nicht, und Neuladen
  öffnete das falsche Werkzeug. Und wer die Marke setzt, findet die Adresse
  meist schon richtig vor: dann wird sie dort auch gelöscht, sonst blieb
  nach einer eingetippten Adresse oder einem Link der nächste Wechsel —
  etwa „Folge abspielen“ aus der Merkliste — ohne Adresse.
- **`muted` auf einer Tönung ist der Fallstrick dieser Welt.** Auf
  `panel-mid` mass er sich im dunklen Thema dreimal bei Lc 59.3, Boden ist 60.
  Auf getöntem Grund gehört Sekundärtext auf `prose` oder die Tönung auf
  `panel-soft` — aber erst messen, dann setzen.
- **Kontrast wird gemessen, nicht geschätzt.** APCA: Fliesstext ≥ Lc 75,
  sekundär ≥ 60, Überschriften ≥ 45, Nicht-Text ≥ 15. Eine Palettenänderung
  ist erst fertig, wenn sie durch die Zahlen gelaufen ist — und eine getönte
  Fläche verschiebt den Grund, auf dem gemessen wurde.
- **Bewegung sagt, woher etwas kommt** (29.10.2026: „es hat überall viel zu
  wenig Animationen“). Der Strich unter den Reitern gleitet, ein Werkzeug
  kommt von der Seite seines Reiters, Listen kommen gestaffelt
  (`rise-list`), Menüs klappen aus ihrem Knopf (`drop`), Leisten kommen vom
  unteren Rand (`dock`), Blätter fahren auf dem Handy hoch (`sheet`),
  Dialoge haben Ein- und Ausgang (global auf `dialog`, keine eigene
  Animation daneben), hell/dunkel blendet über. Eintritte füllen
  `backwards`. Liste und Gründe: DESIGN.md, „Motion“.
- **Keine Eyebrows.** Ausnahmslos gebannt, auch als Platzhalter. Eine
  Überschrift trägt sich selbst. Versalien gibt es nur im `Badge`.
- **Kein Bauteil ohne Fehler-, Leer-, Lade-, Fokus- und Deaktiviert-Zustand.**

Vor einer Gestaltungsänderung: `DESIGN.md` lesen. Das Skill dazu liegt unter
`.claude/skills/impeccable/`; der Richtungsvertrag mit dem Seed-Key steht in
`.impeccable/surfaces/src-app-tsx.md`.

## Betrieb

- **Nur auf `main` arbeiten** (Wunsch vom 16.12.2026: „nur noch auf main
  schaffen“): direkt auf `main` committen und pushen — keine Arbeits- oder
  Neben-Branches (wie `gurt/…`) anlegen oder nutzen.
- `npm run dev` · `npm run build` · `npm run typecheck`
- Offline: `public/coi-serviceworker.js` hält nach einem Besuch alle Dateien
  aus `offline.json` (ein Vite-Plugin schreibt die Liste beim Build) und
  löscht, was frühere Fassungen im Cache liessen. WebAssembly-Kerne nur bei
  Gebrauch.
- **Browser-Szenarien** (`npm run build && npm run verify:e2e`, `scripts/e2e/`,
  Workflow „Browser“): zwei Geräte, die sich Dateien schicken (direkt, über
  Drive, Ablehnen, Fälschungen, Neuinstallation, Text und Links, Abspielen
  auf dem anderen Gerät, Ordner in beide Richtungen, drei Übertragungen auf
  einmal, Fortsetzen nach einer gekappten Leitung), der Ordner „Sondra“ in
  Drive samt Löschen, die Bewegung (Reiterstrich, Dialoge, Menüs, ruhige
  Bewegung), „Beim Minimieren pausieren“ und der Player auf dem Handy (Tippen,
  Doppeltippen, Steuerung ein- und ausblenden), der Ordner auf dem Handy (Tippen,
  langes Drücken, Blatt, Gruppen, Ansicht je Ordner), die zuletzt geöffneten
  Ordner und der Weg zu einer Serie (ein Feld, Ordner erkennt, „Mehr“,
  Startseite). Drive läuft als Nachbildung im Prozess des Tests
  (`scripts/e2e/lib.mjs`), `run.mjs` startet `dev-service` selbst. Jedes
  Szenario ist ein eigener Prozess; neue Funktionen bekommen dort ihr
  Szenario, nicht nur eine Prüfung unter Node.
- `npm run dev:service` serviert `dist/` zusammen mit den Funktionen unter
  `api/`, was `vite preview` nicht kann — nötig, um den Downloader lokal
  durchzuspielen.
- **„Öffnen mit Sondra“**: `desktop/installer.nsh` trägt Sondra nur unter
  `OpenWithProgids` ein, nie als Standard (der Workflow prüft das). Dateien
  aus der Befehlszeile oder vom zweiten Start reicht `electron.mjs` über
  `server.mjs` (`/geoeffnet/<token>`, einmal abrufbar) an die Seite.
- **Microsoft Store als MSIX** (`npm run build:desktop -- --store`, im
  Workflow bei jedem Lauf: gebaut, mit Wegwerf-Zertifikat installiert,
  gestartet, Artefakt „Sondra-Store-MSIX“). Das unsignierte Setup lehnt der
  Store ab (Richtlinie 10.2.9), das MSIX signiert er selbst. Die Identität aus
  Partner Center steht in den Repository-Variablen `STORE_IDENTITY_NAME`,
  `STORE_PUBLISHER`, `STORE_PUBLISHER_NAME` (als Variable oder Secret; und `STORE_DISPLAY_NAME`, sonst
  „Sondra Studio“); ohne sie entstehen Testwerte. In der Store-Fassung
  (`process.windowsStore`) sind der eigene Updater und das Nachladen von
  yt-dlp aus: der Store aktualisiert selbst und erlaubt kein nachgeladenes
  Programm (10.2.2). yt-dlp wird dort nur benutzt, wenn es schon da ist
  (`winget install yt-dlp.yt-dlp`), und die Fehlermeldung sagt genau das.
  Kacheln macht `scripts/store-tiles.mjs` aus `icon-512.png`.
- **Video-Editor: grosse Dateien und fremde Formate.** Eine gewählte Datei
  bleibt als `asset.source` (der File) an der Sitzung; die Vorschau spielt
  direkt von dort, und FFmpeg liest sie über WORKERFS
  (`runFfmpegOnDisk`, `probeDisk`), statt sie erst in den Speicher zu
  kopieren. Spielt der Browser die Datei nicht (AVI, MPEG-4, H.265 in
  Firefox) oder ohne Ton (AC-3/DTS im MKV), macht `lib/playable.ts` eine
  Vorschau: umpacken, nur den Ton wandeln, oder klein neu rechnen — so wenig
  wie nötig, mit Fortschritt auf der Bühne und „Ohne Vorschau weiter".
  Geschnitten wird immer das Original. **libopus stürzt in Stereo ab
  Komplexität 5 ab** (gemessen am 14.10.2026, auch unter Node; der Tab
  stirbt) — bis 4 läuft es bei jeder Bitrate. Jede Opus-Kodierung geht
  deshalb über `opusArgs` in `lib/convert.ts` (`-compression_level 4`).
  **VP9 kommt in diesem Build nie an** (einfädig Absturz, mehrfädig Hänger);
  WebM ist VP8 (`vp8Args`). Für Vorschauen weiter Vorbis oder AAC.
- **Umwandeln muss eine Datei liefern** (`lib/convertRun.ts`): gewählte
  Dateien liest FFmpeg über WORKERFS statt sie zu kopieren; stürzt der
  mehrfädige Kern ab oder schweigt er 90 s, folgt ein zweiter Versuch auf dem
  einfädigen (`loadFfmpeg({ singleThread: true })`, `FfmpegCrash`). Was
  dann noch scheitert, steht als Satz da, FFmpegs Zeilen einen Klick
  dahinter. `npm run verify:convert` schickt jedes Format mit den üblichen
  Einstellungen durch den echten Kern, jeden Lauf in eigenem Prozess — ein
  Absturz dort beendet den Prozess wie sonst den Tab. **Vorlagen**
  (`lib/convertPresets.ts`, 21.10.2026): „Für WhatsApp“, „Instagram Reel“,
  „Hörbuch“, „Klein für E-Mail“ als Pillen unter dem Format, je mit dem, was
  sie für ein Video und — wo sinnvoll — für einen Ton bedeuten; eigene
  Vorlagen sind die Einstellungen unter einem Namen im `localStorage`
  (`sondra:umwandeln:vorlagen`). Reel braucht `videoFrame: 'vertical'`
  (1080 × 1920, eingepasst mit Rändern, nie beschnitten). Die Bildrate steht
  deshalb für jedes Videoformat da, nicht nur für GIF. `verify:convert`
  schickt jede Vorlage durch den echten Kern.
- **Abspielen** (`PlayerPanel.tsx`, `lib/player.ts`): der Media Player,
  nur zum Ansehen und Anhören. Dateien werden nie in die Sitzung gelesen,
  sondern über eine Object-URL auf dem File abgespielt; solange das Werkzeug
  offen ist, gehören fallengelassene Dateien ihm (`claimDrops`, in
  `useGlobalIngest`). Eine .srt/.vtt mit gleichem Namen wird Untertitel.
  Fremde Formate über dieselbe Vorschau wie im Video-Editor (`playable.ts`),
  hier bis 720p; neu rechnen nur auf Klick, weil es so lange dauert wie der
  Film. „Weiter bei“ und Lautstärke bleiben im `localStorage` dieses Geräts.
  Seit dem 2.10.2026 ein Player wie die bekannten: Steuerung über dem Bild
  auf einem Verlauf, blendet sich beim Abspielen aus (Maus nach 4 s, Finger
  nach 7 s). **Auf dem Handy** (8.11.2026, „alles wird zu schnell
  ausgeblendet, du kannst im Video nichts machen“): ein Tipp ins Bild
  entscheidet nach dem Stand beim Aufsetzen des Fingers (`shownAtTouchRef`),
  nicht nach dem, was der Druck selbst geweckt hat — vorher holte
  `pointerdown` die Leiste und `touchend` blendete sie sofort wieder aus; war
  sie oben, geht sie erst nach dem Doppeltipp-Fenster weg (320 ms), damit
  „zehn Sekunden vor“ nicht flackert. Der Verlauf über dem Bild ist nur Farbe
  und fängt keinen Tipp ab (`pointer-events-none`, nur die Steuerung selbst
  nimmt Tipps an); auf einem Handy-Bild lag er vorher über fast der ganzen
  Fläche. Szenario „abspielen“ (390 × 844, Touch, `film.webm`); alles Einstellbare
  hinter dem Zahnrad (`player/SettingsMenu.tsx`): Qualität (kleinere Fassung
  per FFmpeg, der Film läuft weiter), Tempo, Untertitel samt Grösse und
  Hintergrund, Tonspur, Bild (Einpassen/Füllen, Helligkeit, Kontrast,
  Sättigung, Spiegeln), Ton (Verstärkung bis 300 %, Nachtmodus über Web
  Audio), Wiedergabe (weiter, wiederholen, Sprungweite). Vier Grössen: neben
  der Liste, Kinomodus (T), fensterfüllend (W, Esc) und Vollbild (F). Der
  Rahmen ist gerundet — ein Ort zum Ansehen, keine Messfläche —, die eine
  Farbe darauf ist `stage-accent`. Fensterfüllend braucht `:root.player-fill`,
  sonst hält die Einblende-Animation des Panels das `fixed` gefangen.
  **Der Player hängt nicht im Panel mit `key`** (`Dashboard.tsx`): der
  `key={panel}`, der die Einblendung neu startet, baute ihn bei jedem
  Werkzeugwechsel ab — der Film stand still, und die kleine Leiste „läuft
  weiter“ erschien nie. Der Visualizer gehört der Musik (nur dann läuft der
  Ton durch Web Audio dafür), das Menü fällt unter den Rahmen, wenn der
  niedriger als 400 px ist. WAV (PCM 8/16/24 bit, 32 bit Float) spielt der
  Browser selbst — `browserPlaysAudio` kannte PCM nicht, und jede WAV ging
  erst durch FFmpeg.
  **Vorspann überspringen** (1.1.10): über einer Folge (Video, ab 4 Min.) in
  den ersten sechs Minuten — einem Drittel einer kurzen — ein Knopf, der um
  die Länge des Vorspanns springt (S); im Abspann, den letzten 2:30 oder
  einem Achtel, „Nächste Folge“ (N). Die Regeln stehen als reine Funktionen
  in `lib/player.ts` (`openingOffered`, `nextOffered`). Die Länge gehört der
  Serie auf der Merkliste (`opening`, reist mit nach Anytype), sonst
  `settings.opening`, 1:30. **Schlaf-Timer**: 15, 30, 60 Minuten oder Ende
  des Titels, nicht gespeichert; die letzten zehn Sekunden wird es leiser
  (`sleepFade`), dann angehalten und die eingestellte Lautstärke zurück.
  „Ende des Titels“ hält an, statt „Automatisch weiter“ zu folgen.
  **Vorspann am Ton** (1.1.11, `lib/introPrint.ts`, `lib/introDetect.ts`,
  `workers/intro.worker.ts`): zwei Folgen einer Serie der Merkliste werden
  verglichen — die ersten acht Minuten per FFmpeg (WORKERFS) als 8 kHz mono,
  daraus ein Fingerabdruck nach Haitsma/Kalker (10 Frames/s, 33 Bänder
  300–2000 Hz, Fenster 2048 — mit 1024 stimmten versetzte Folgen nur zu
  gut der Hälfte überein), und das längste Stück, das beide teilen, ist der
  Vorspann. Gereiht nach übereinstimmenden Frames, nicht nach Länge; leise
  Frames zählen nie (zwei Folgen, die mit Stille beginnen, teilen keinen
  Vorspann); die Enden werden nachgeschnitten, bis drei Sekunden und dann
  eine Sekunde daneben dicht übereinstimmen — sonst hing Musik, die danach
  unter anderem Dialog wiederkommt, eine Sekunde dran. Bis zu vier Abdrücke
  je Serie (`intros`, eine neue Staffel bringt oft einen neuen Vorspann),
  reisen mit der Merkliste. In jeder Folge wird der Vorspann im Hintergrund
  gesucht und je Datei behalten (`sondra:abspielen:vorspann`); dann steht
  „Vorspann überspringen“ genau während er läuft und springt an sein Ende,
  auch nach einem Cold Open. Solange gesucht wird, kein Knopf; nicht
  gefunden: die feste Länge wie bisher. Zahnrad → Vorspann.
  **Lesezeichen** (1.1.11): B setzt eins, Umschalt + ←/→ springen,
  Striche auf der Zeitleiste, Liste im Zahnrad mit Namen und „Als Kapitel
  kopieren“ (YouTube-Format, beginnt bei 0:00). Je Datei nach Name und
  Grösse in `sondra:abspielen:marken`, wie „Weiter bei“.
  **Zoom** (6.12.2026, 1.3.0: „Zoom soll nicht nur im Reader sein, auch bei Abspielen“; `lib/playerZoom.ts`,
  `player/usePlayerZoom.ts`): nur für Video, bis 5×. Strg + Mausrad (ein Pinch auf dem Trackpad kommt so an) um den
  Zeiger, zwei Finger, vergrössert zieht die Maus oder ein Finger das Bild — nie über den Rand hinaus (`clampZoom`); Tasten
  `+` `−` `0`, eine Pille oben mit −/%/+/„Zurücksetzen“, dieselbe Gruppe im Zahnrad → Bild. Die Hörer sind die des
  Browsers, nicht Reacts (nur ein nicht-passiver Hörer hält Rad und Wischen vom Scrollen ab); bei 1× scrollt ein Finger
  die Seite weiter. Der Tipp oder Klick, der ein Ziehen beendet, spielt und springt nicht (`justMoved`, 350 ms). Neue
  Datei: zurück auf 1×. Szenario „abspielen“ (Handy: CDP-Pinch, ein Finger zieht; Schreibtisch: Rad um den Zeiger,
  Ziehen ist kein Klick, Tasten). **In keinem echten Android-WebView gepincht.**
  **Mehr Formate** (1.3.0, `lib/mediaFormats.ts`): eine Liste der Endungen für Player, Sitzung und Geräte (`MEDIA_ACCEPT`,
  `VIDEO_PATTERN`/`AUDIO_PATTERN`) — vorher kannte jede Stelle ihre eigene, und die Auswahl bot vieles gar nicht an
  (MTS, VOB, WTV, RMVB, OGV, MXF, DV, Y4M, rohes H.264/H.265 …; Ton bis APE, WavPack, TTA, DSF). Was der Browser nicht
  spielt, geht durch `playable.ts`: Theora fragt den Browser (`canPlay`), Ton wird nur kopiert, was MP4 halten kann
  (sonst AAC), ein Ton-Ersatz ist immer Stereo (`-ac 2`, mono TTA zerbrach AAC), `-strict -2` für FLAC in MP4. **Die
  Probe las Ausgabe-Spuren als Eingabe** (`Output #0` mit `pcm_s16le`): eine Datei ohne Ton bekam eine Phantom-Tonspur
  — `probeText.ts` (die Parser ohne `@ffmpeg/ffmpeg`, damit sie unter Node laufen) liest nur bis `Output #`. `npm run
  verify:playable` schickt 29 Muster (je Endung eine Datei) durch den echten Kern, prüft den gewählten Weg und dass der
  Browser das Ergebnis spielt; MJPEG, Theora und x265 macht ein System-FFmpeg, wenn es eins gibt (im Kern hängen die
  Encoder oder stürzen ab). Nicht in `verify` (wie `verify:convert`: lang).
- **Beim Minimieren pausieren** (30.10.2026, Wunsch: „beim minimieren vom
  fenster alles was am abspielen ist zu pausieren“; `lib/pauseOnMinimize.ts`):
  aus, bis der Schalter unter Zahnrad → Wiedergabe an ist (gemerkt in
  `sondra:pausieren-beim-minimieren`). Hält an, was in Sondra spielt —
  Player, Ton-Editor, Sampler, Sequenzer, Vorschauen — und fängt beim
  Zurückkommen nicht von selbst wieder an. Medienelemente findet nur
  `play()` selbst (`new Audio()` der Wellenform steht in keinem DOM), also
  wird es einmal umhüllt; was über Web Audio spielt, meldet sich mit
  `registerPauser`. Ein Film im Bild-in-Bild bleibt. Die Windows-App sagt
  Minimieren selbst (`onWindowState`, 1.1.23); sonst, im Browser und in der
  Android-App, gilt die verborgene Seite — also auch der Wechsel zu einem
  anderen Tab, und der Schalter sagt das.
- **Bildschirm aufnehmen** (`lib/screenRecord.ts`): Im Browser fragt der
  Browser. Electron hat keinen eigenen Dialog — die Seite holt die Quellen
  über das Preload (`captureSources`, `desktopCapturer`), der Nutzer wählt,
  `pickCaptureSource` merkt sich die Wahl, und der
  `setDisplayMediaRequestHandler` in `electron.mjs` gibt genau diese Quelle
  heraus; ohne Wahl lehnt er ab. Ton des Rechners ist Loopback (ganzer
  Rechner). MediaRecorder-WebM wird mit FFmpeg per Stream-Kopie nachgearbeitet,
  sonst fehlen Dauer und Index.
- **Portabel** (`Sondra-Portable[-arm64]-<Version>.exe`, im Release auch als
  `Sondra-Portable.exe`): electron-builders Ziel „portable“, gebaut aus
  demselben entpackten App-Ordner wie das Setup (`--prepackaged`), nicht ein
  zweites Mal gepackt. Der Starter entpackt bei jedem Start in einen
  temporären Ordner und sagt über `PORTABLE_EXECUTABLE_DIR`, wo die .exe
  liegt. Die Daten liegen in `Sondra-Daten` daneben (`app.setPath` vor dem
  Single-Instance-Lock; nicht schreibbar → `%APPDATA%\Sondra Portabel`),
  der Port ist 47198 statt 47199 — sonst nähme sie neben der installierten
  App einen zufälligen und damit bei jedem Start eine leere Merkliste. Keine
  Registrierung (`registerSondraProjectIcon` aus). Sie ersetzt sich nicht
  selbst: der Updater liest nur `latest.yml` und bietet die neue Datei an
  (`available`, `download`). `latest.yml` nennt weiter nur das Setup; das
  Build-Skript stellt sie wieder her, falls der Portable-Lauf sie anfasst.
  Der Workflow startet sie zweimal aus einem eigenen Ordner und prüft
  Datenordner und Port.
- **Arm64**: `npm run build:desktop -- --arm64` (und `--store --arm64`). Der
  Workflow baut x64 auf `windows-latest` und arm64 auf `windows-11-arm`, beide
  mit denselben Prüfungen; der Release-Job legt beide Setups ins Release und
  führt die `latest.yml` zusammen (`scripts/merge-update-info.mjs`, x64
  zuerst — electron-updater nimmt die Datei mit der eigenen Architektur im
  Namen, sonst die erste).
- `npm run build:desktop` baut die Windows-App (Electron, NSIS-Setup nach
  `release/`); vorher einmal `npm ci --prefix desktop`. Quelle in `desktop/`,
  Electron steht bewusst nur in `desktop/package.json`. `release/` wird nicht
  eingecheckt.
- **Die App aktualisiert sich selbst** (`desktop/updater.mjs`,
  electron-updater, GitHub-Releases von `bananaaboy/Sondra`). Sie liest
  `latest.yml` aus dem neuesten Release; der Desktop-Workflow lädt die Datei
  mit dem Setup hoch und bricht ab, wenn sie fehlt. Ein Release ohne
  `latest.yml` ist für installierte Apps unsichtbar. In der App sitzt an der
  Stelle von „App herunterladen" der Update-Knopf (`AppUpdate.tsx`, über
  `desktop/preload.cjs`): „Nach Updates suchen", Fortschritt beim Laden,
  „Auf x.y.z aktualisieren", wenn es bereit ist; nicht gedrängt, beim
  Schliessen wird ohnehin installiert. Scheitert es, steht „Update nicht
  möglich" sichtbar da, mit „Setup laden" daneben — nie nur im Tooltip.
  `nsis.packElevateHelper` bleibt gesetzt: nur dann steht
  `isAdminRightsRequired` in `latest.yml`, und das Update geht bei der
  Installation für alle Benutzer direkt über elevate.exe. Alles, was der
  Updater sagt, steht in `sondra.log`. Neue Version: `version`
  in `package.json` und `desktop/package.json` erhöhen, **oben in
  `src/changelog.json` einen Eintrag anlegen**, dann den Workflow mit
  „release“ starten.
- **Was ist neu** (`src/changelog.json`, `WhatsNew.tsx`, 28.10.2026,
  Wunsch: „auf allen Plattformen einen Release-Log, wo steht, was in jeder
  Version dazugekommen ist“): eine Liste für Website, beide Apps und die
  GitHub-Release-Notizen — für Menschen geschrieben, nicht als Commit-Log.
  Geöffnet über die Versionsmarke neben dem Namen und die Fusszeile; nach
  einem Update einmal eine Zeile unter der Kopfzeile („Neu in 1.1.20 …“,
  `sondra:gesehene-version`), ein erster Besuch bekommt sie nicht.
  `verify:changelog` (in `verify`) bricht ab, wenn die Version aus
  `package.json` nicht oben steht; der Release-Schritt setzt den Eintrag
  als „Neu in x“ vor die Notizen (in PowerShell gelesen — Nodes Ausgabe
  verbog die Codepage die Umlaute).
- Umgebungsvariablen der Bereitstellung:
  - `SONDRA_SECRET` — verschlüsselt die Adressen, die der Proxy weiterreicht (`api/_token.js`, 1.3.13). Fehlt es,
    leitet der Server den Schlüssel aus einem anderen eigenen Secret ab; ohne jedes antwortet `/api/stream` mit 503.
    **Nie wieder ein Ersatzwort im Quelltext** — das Repository ist öffentlich.
  - `SONDRA_PROVIDER_URL` — ein cobalt-kompatibler Anbieter. Ist einer
    hinterlegt, wird er zuerst gefragt und liefert volle Auflösung und die
    Portale, für die es hier keinen Extraktor gibt. Ohne ihn bleibt YouTube auf
    der progressiven Spur (in der Regel 360p).
  - `SONDRA_PROVIDER_KEY` — dessen `Api-Key`, falls verlangt.
  - `VITE_GOOGLE_CLIENT_ID` — der OAuth-Client „Webanwendung“ für Google
    Drive, beim Build gelesen. Ohne ihn bietet die Website Drive nicht an.
  - `GOOGLE_CLIENT_SECRET` — dessen Secret, **nur für `api/google-token.js`**.
    Damit bleibt die Anmeldung auf der Website; ohne es gilt sie eine Stunde.
    Rotieren: bei Google ein zweites Secret anlegen, hier eintragen, neu
    bereitstellen, das alte löschen — niemand muss sich neu anmelden.
  - `SPENDEN_URL` (oder `VITE_SPENDEN_URL`) — wohin „Sondra unterstützen“ führt, überall
    (Website, Setup, Portabel, Store-Fassung, Android-App); nur https, öffentlich, beim Build
    gelesen. Ohne sie gibt es keinen Spenden-Teil. Für die Windows-App als Repository-Variable
    `SPENDEN_URL`. Eine Adresse (Stripe Payment Link, Betrag dort gewählt), eine mit `{betrag}`
    (`https://paypal.me/name/{betrag}`), oder eine Liste von Stripe Payment Links
    `3=https://buy.stripe.com/…, 5=…, frei=…` (siehe „Spenden“ unten); die Währung der
    Beschriftung `SPENDEN_WAEHRUNG` (Vorgabe CHF).
  - **Kein Server-Secret gelangt in die Seite.** Was der Browser-Code hält,
    steht im JavaScript jedes Besuchers, „Secret“ in Vercel hin oder her: so
    lag das Google-Secret am 22.10.2026 offen im Bundle (`define` und
    `envPrefix: ['VITE_', 'GOOGLE_', 'VERCEL_']`). Der Build bricht jetzt ab,
    wenn eines dieser Secrets in einer Datei stünde (`noServerSecrets` in
    `vite.config.ts`).
- **Hintergrund-Downloads & Floating Minibar (1.1.19):** In `Dashboard.tsx`
  wird `DownloaderPanel` mit `hidden={panel !== 'downloader'}` dauerhaft im
  DOM gehalten — aktive Downloads brechen bei einem Wechsel in andere Werkzeuge
  (Player, Editor, Merkliste) nicht mehr ab. Sobald ein Download läuft und ein
  anderes Werkzeug aktiv ist, erscheint unten rechts eine schwebende Minibar
  mit Live-Fortschrittsbalken, Download-Rate (MB/s), verbleibender Zeit,
  Titel sowie Pause- und Abbruchknöpfen. Ein Klick fokussiert den Downloader.
- **Screen Wake-Lock & Power Save Blocker (`lib/backgroundDownload.ts`, 1.1.19):**
  Hält Bildschirm und Betriebssystem während aktiver Downloads oder Wiedergabe
  wach (Screen Wake Lock API im Browser, `powerSaveBlocker` in Electron).
  Bei Verbindungsabbrüchen greift ein automatisches Auto-Resume.
- **Fertigstellungs-Gong (`lib/backgroundDownload.ts`, 1.1.19):** Bei
  abgeschlossenem Download erklingt ein dezenter zweistimmiger Sinusklang
  (659,25 Hz & 880 Hz) über die Web Audio API.
- **Zero-RAM Direct-to-Disk (1.1.18):** In der Desktop-App schreibt
  `desktop/downloader.mjs` bzw. `/api/direct-save` Datenströme via Node
  `fs.createWriteStream` direkt in den Serien-Zielordner der Festplatte,
  ohne Zwischenspeicherung im Browser-Heap (0 MB zusätzlicher RAM-Verbrauch).
- **Speicherziele des Herunterladens** (25.11.2026, Wunsch: die Speicher-Optionen
  von Sondra AD auch hier; `DownloadDeliveryMode` und `deliveryOf` in
  `DownloaderPanel.tsx`, `DownloadTargets.tsx`, `lib/storageLayout.ts`,
  `lib/webdav.ts`, `desktop/webdav.mjs`): neben Sitzung und Drive gibt es **Datei
  in einen Ordner oder auf ein NAS** (in der App; ein eingetippter Pfad wie
  `\\NAS\Medien\Anime` geht, `sondra:set-download-dir` prüft „absolut und
  beschreibbar“), **Drive + Ordner/NAS**, **Nur WebDAV** und **Drive + WebDAV**.
  Was sich nicht haben lässt, weicht dem, was bleibt (`deliveryOf`: Drive-Modus
  ohne Drive wird Ordner bzw. Sitzung, WebDAV ohne App oder ohne Eintrag wird
  Drive bzw. Sitzung); die Auswahl zeigt den gewählten Modus weiter und sagt,
  dass er auf seine Einrichtung wartet. **Die Ordnerstruktur** ist für Ordner,
  NAS und WebDAV dieselbe (`episodeFolder`): „Sondra“ (`Serie / Staffel 1`,
  Filme in „Filme“) oder „Jellyfin & Plex“ (`Serie / Season 01`, „Specials“);
  ohne Serie liegt die Datei im Zielordner selbst. Drive bleibt bei
  „Sondra/Heruntergeladen“. **WebDAV gibt es nur in der Windows-App:** NAS- und
  Nextcloud-Server senden kein CORS, und das Passwort gehört nicht in die Seite.
  Adresse und Benutzer stehen in `webdav.json`, das Passwort mit `safeStorage`
  in `webdav-passwort.bin` (ohne Schlüsselspeicher nur im Speicher, und die
  Karte sagt es); die Seite konfiguriert, testet (PROPFIND, `Depth: 0`;
  404 auf dem Zielpfad heisst „wird beim ersten Speichern angelegt“) und
  entfernt über `sondraApp.webdav(…)`, **liest das Passwort nie zurück**.
  Das Feld beginnt leer, nichts ist eingebaut („kein Anbieter fest verdrahtet“);
  die Adresse darf kein Passwort tragen (`credentials-in-address`), und der
  eine Satz „verlässt dieses Gerät“ steht auf `panel-cool`. **Gesendet wird nur,
  was der Server der App selbst hat:** `/api/direct-save` lädt die Datei auf
  die Platte (bei „Nur WebDAV“ in einen Zwischenordner, danach gelöscht) und
  schickt genau diese Kopie, gestreamt (`node:http(s)` mit stehender `Content-Length` — Nextcloud hinter nginx
  und manches NAS speichern einen gestückelten Körper leer —, nie ganz im Speicher;
  die Zertifikate sind die von Node und die des Systems wie in `api/extractors.js`,
  ein NAS mit eigenem, in Windows eingetragenem Zertifikat geht also; und
  `server.requestTimeout = 0`, sonst bricht Node jede Anfrage nach fünf Minuten ab,
  ein Film über eine langsame Leitung ist länger); Bytes, die die Seite schon hält (HLS, FFmpeg
  hat die Datei angefasst), gehen über `PUT /api/webdav-upload`. Nie ein Pfad aus
  der Seite, und Pfadteile aus der Seite verlieren `..` und Windows-Zeichen
  (`pathParts`). Weiterleitungen folgt der Dienst nicht — ein PUT, das ein
  301 auf https verliert, verliert seinen Körper; die Meldung sagt, welche
  Adresse einzutragen ist. Scheitert WebDAV, liegt die Datei in der Sitzung
  (Rückfallweg) bzw. bleibt die lokale Kopie, und die Meldung nennt den Grund
  (`webdavProblem`). **Beide Routen prüfen die Herkunft** (`isOwnRequest`,
  `Sec-Fetch-Site` und `Origin`): ein POST mit `text/plain` braucht keine
  Erlaubnis, jede Webseite im Browser hätte `127.0.0.1` zum Schreiben auf die
  Platte und, jetzt, zum Senden an das NAS bewegen können. **Die Antwort von
  `/api/direct-save` heisst `savedPath`/`bytesWritten`** — vorher `path`/`size`,
  und die Seite las `savedPath`: der Zero-RAM-Weg griff in der App nie und
  fiel stets auf den Speicher zurück. Drive nimmt in diesen Modi die Datei vom
  Server der App (`offeredUrl`, `sendDirectToDrive`), nicht aus einem zweiten
  Speicherabzug. **Grenzen:** auf Android und im Browser kein WebDAV; geht der
  Download über den Speicher (nur Ton, Umwandeln, HLS), nimmt „Datei“ den
  Standard-Downloadordner und nicht den eingetippten NAS-Pfad (`saveBytes`);
  die Android-App kann Drive/WebDAV nicht nachschalten (`downloadDirect`
  schreibt in einem Zug). **Nie gegen ein echtes NAS gelaufen** — nur
  `npm run verify:webdav` (Nachbau mit MKCOL, PUT, PROPFIND, 401, 507, 301 und
  den Server der App; Passwort nicht im Klartext auf der Platte, `..` klettert
  nicht, fremde Herkunft 403).
- **Lesen** (`#lesen`, `LesenPanel.tsx`, `reader/MangaReader.tsx`, `lib/manga.ts`,
  `lib/zipRead.ts`, `lib/mangaMemory.ts`, 29.11.2026, Wunsch: ein Manga-Leser,
  weil die Mangas bisher über „Handy spiegeln“ aus Mihon gelesen wurden):
  Manga, Manhwa und Comics aus einem Ordner auf diesem Gerät — **leer, bis ein
  Ordner gewählt ist; es gibt keine eingebauten Quellen.** Bis zum 4.12.2026
  holte Sondra gar nichts von Manga-Seiten (ein eigener Abruf fremder Seiten:
  gross, brüchig, viele Seiten liefern Inhalt ohne Erlaubnis). **Seither gibt es in
  der Android-App „Quellen“** (Wunsch: „in Android einen extra Untertab …
  Quellen … die gleiche Quelle wie Mihon … vom Handy aus alle Chapters
  downloaden über Sondra“, „standardmässig sind keine Quellen gegeben“): Sondra
  baut keinen eigenen Abruf, sondern führt Mihons Erweiterungen aus einem Store
  aus, den die Person selbst einträgt — siehe „Quellen“ unten. Gelesen wird, was Mihon schreibt
  (`downloads/<Quelle>/<Titel>/<Kapitel>` als Bilderordner oder `.cbz`,
  `local/<Titel>/…` mit `cover.jpg` daneben) und alles, was so liegt.
  **Die Bibliothek sind reine Funktionen über Pfade** (`buildLibrary`): ein
  Kapitel ist eine `.cbz`/`.zip` oder ein Ordner mit Bildern und ohne Bilderordner
  darunter — ein `cover.jpg` neben Kapiteln ist das Titelbild, kein
  Ein-Seiten-Kapitel; eine Serie ist der Ordner, in dem die Kapitel liegen;
  `autobackup`, `cache`, `_tmp` (unfertiger Download), `.nomedia`, `__MACOSX`
  zählen nicht; Kapitel nach Nummer („Chapter 12.5“, „Kapitel 3“, „Band 2“),
  Mihons „Scanlator_“-Vorsatz fällt weg. CBR und PDF werden gezählt und
  nicht gelesen — die Seite sagt es. **Der Ordner wird nur auf Namen gelesen**
  (`scanMangaFolder`, bis 400 000), Seiten erst beim Öffnen eines Kapitels, die
  Bytes einer Seite erst, wenn sie ins Bild kommt (nicht `scanHandle` aus dem
  Ordner-Tab: dessen Grenze von 20 000 Dateien liesse eine Mihon-Bibliothek
  still abgeschnitten). Der Ordner hat seinen **eigenen** Schlüssel in IndexedDB
  (`sondra-lesen`), nicht den des Ordner-Tabs mit den Filmen; beim nächsten Mal
  wird er nur angeboten. **Ein CBZ wird mit wahlfreiem Zugriff gelesen**
  (`openZip` über `ByteSource { size, read(start, end) }`): das Verzeichnis am
  Ende, dann nur die Seiten, die gebraucht werden — später derselbe Weg über
  `Range` aus Drive. Gespeichert und gepackt (`deflate-raw` über
  `DecompressionStream`), Zip64, Datenbeschreiber, Namen in UTF-8 und CP437; ein
  Archiv mit Passwort oder anderer Packart ist ein Satz, kein Absturz.
  **Der Leser** hängt im Body, nicht im Panel (die Einblende-Animation hielte
  ein `fixed` gefangen): Streifen (Manhwa), Seite, Doppelseite, „Von rechts“ für
  Manga, Höhe/Breite, Tasten (Pfeile, Leertaste, Bild, Pos1/Ende, `[` `]` für
  das Kapitel, F Vollbild, Esc), Tippzonen. Seiten kommen in Reichweite des
  Fensters und werden weit dahinter losgelassen (`URL.revokeObjectURL`), ein
  Kapitel mit 200 Seiten hält nur eine Handvoll. **Der Stand** gehört dem Titel
  und dem Kapitelnamen, nicht dem Pfad (`standKey`): dasselbe Kapitel, einmal von
  `G:\` und später aus Drive gelesen, behält seine Stelle; höchstens 60 000
  (`STANDS_KEPT`, 1.3.15).
  Auf dem Handy beginnt die Leiste verborgen. `npm run verify:reader`, Szenario
  „lesen“ (Ordner im Speicher, echte PNG und CBZ). **Drive als zweite Quelle**
  (30.11.2026, `lib/driveRead.ts`, `reader/DriveSource.tsx`): ein **eigener, nur
  lesender Zugang** (`drive.readonly`), getrennt vom Datei-Zugang `drive.file` der
  Kopfzeile, der bleibt wie er war — `drive.file` sieht nur, was Sondra ablegte,
  nicht was Mihon oder ein Sync-Programm dort hinlegte. Eigener OAuth-Client,
  eigener Cookie (`sondra_drive_read`, `kind: 'read'` an `api/google-token.js`),
  eigene Schlüsseldatei in der App (`google-drive-lesen-schluessel.bin`,
  `sondra:drive-read` im Hauptprozess, `createGoogleDrive` mit `scope`/`keyName`);
  nie `include_granted_scopes`. Namen in der Bereitstellung: Vercel
  `GOOGLE_READ_CLIENT_ID` (nur die ID darf `VITE_` tragen) und
  `GOOGLE_READ_CLIENT_SECRET` (nie mit `VITE_`; `noServerSecrets` sperrt es),
  GitHub Variable `GOOGLE_READ_CLIENT_ID` und Secret `GOOGLE_READ_CLIENT_SECRET`
  für die App. Ohne Client sagt der Block „noch nicht eingerichtet“;
  eine Einrichtungs-Anleitung steht **nicht** im Reiter (am 1.12.2026 auf Wunsch
  entfernt — die Namen oben genügen), nur ein Feld für eine eigene Client-ID, das
  nur für diesen Browser gilt (Stunden-Token). Vorher steht, was
  Sondra braucht („nur Lesen“, eigene Anmeldung, die Kapitel müssen in Drive
  liegen). Gelesen wird der Ordner nach Namen (viele Ordner je Frage, 1.3.9, Verknüpfungen
  werden Ordner), Bytes erst beim Öffnen: ein CBZ mit `Range`, ganz geholt, wenn
  Range abgelehnt wird. **Nie gegen echtes Google gelaufen** — nur `verify:drive-read`,
  `verify:drive` (Nachbauten) und das Szenario „lesen“ (Drive per `route`, die
  App-Brücke als Attrappe). Die Anmeldung im Browser, in der Windows-App
  (Loopback) und in Android (`openSignIn`) ist der des Datei-Zugangs nachgebaut,
  aber nicht mit Google erprobt; in Android gilt sie nur für eine Seite, die das
  Fenster überlebt (keine Wiederaufnahme nach beendeter App).
  **Mihon-Sicherung** (`lib/mihonBackup.ts`): `autobackup/*.tachibk` wird beim
  Lesen des Ordners mitgenommen (nur `cache` bleibt draussen; die Bibliothek
  ignoriert `autobackup` weiter), gzip-Protobuf mit eigenem Leser — Felder
  `BackupManga` 1/2/3/16, `BackupChapter` 2/4/6/9 — und übernimmt **nur fertig
  gelesene Kapitel** (Serie nach Titel, Kapitel nach Name oder Nummer; vorhandene
  Stände bleiben; Datum 1, damit nichts Echtes verdrängt wird). **Das Format ist aus Mihons Quelltext, nicht an einer echten Sicherung
  geprüft;** die Seite sagt es. `verify:mihon`.
  **Comick** (`lib/comick.ts`, `reader/ComickTracking.tsx`, `public/comick.html`):
  Gelesenes nach Comick melden, einseitig, nach Mihons Tracker
  (mihonapp/mihon#4056: `comick.dev/api/auth/oauth2/…`,
  `api.comick.dev/integrations/v1/me/library/{hid}`, PKCE ohne Secret, Bereiche
  `library:read library:write offline_access`, PUT neu, PATCH weiter, 55 Anfragen
  je Minute). **Anmelden wie bei Mihon** (1.12.2026: „sich anmelden, dann wird alles getrackt und
  hinzugefügt“): Sondras App bei Comick (`comick.dev/developers/apps`, Typ „Browser or
  mobile app without a private backend“, Erlaubnis `library:write`, Weiterleitung
  `https://<Adresse>/comick.html`) steht mit ihrer **Client-ID in der Bereitstellung**
  (Vercel `COMICK_CLIENT_ID` oder `VITE_COMICK_CLIENT_ID`; öffentlicher PKCE-Client, kein
  Secret, also darf die ID in der Seite stehen; `COMICK_BUILT_IN`) — dann genügt „Mit Comick
  anmelden“. Ohne sie bleibt das Feld für die eigene Client-ID — **eine Anleitung zur
  Registrierung steht nicht im Dialog** (am 1.12.2026 auf Wunsch entfernt; die Werte stehen
  hier); Comicks Dokumentation war gesperrt, die Registrierung ist
  nach Mihons TODO beschrieben und **nie ausprobiert** (ob Comick `https://…/comick.html` als
  Weiterleitung nimmt, ist offen — Mihon brauchte ein eigenes Schema, `app.mihon://`).
  **Tracking von Hand, wie bei Mihon** (1.12.2026: „für jedes … manuell hinzufügen … den richtigen
  Manga/Manhwa suchen“): auf jeder Serienseite steht **„Tracking“** (`SeriesTracking` in
  `ComickTracking.tsx`; vorher versteckt unter „Mehr → Comick …“ und ohne Anmeldung leer) und die
  Zeile darüber nennt „Comick: <Titel>“. Der Dialog sucht beim Öffnen von selbst nach dem Namen der
  Serie, zeigt Treffer mit Cover, Art (Manga/Manhwa/Manhua nach Land) und Jahr; ein Klick verknüpft
  **und trägt sofort in die Comick-Bibliothek ein** (`trackSeries`: Stand, Sterne, zuletzt gelesenes
  Kapitel; nichts gelesen = Titel ohne Fortschritt). Danach „Jetzt übertragen“, „Anderen Titel
  wählen“, „Lösen“. Ohne Anmeldung führt derselbe Dialog zur Anmeldung. Gilt für jede Serie, auch für
  eine, die der Abgleich von selbst falsch oder gar nicht zugeordnet hat.
  **Ein Abgleich von selbst** (`syncComickLibrary`, Schalter „Meine Serien bei Comick eintragen“,
  an): nach der Anmeldung und bei jedem Lesen eines Ordners sucht Sondra jede Serie bei Comick
  (`matchSeries`: nur ein Titel mit **genau** dem Namen zählt — `pickHit`, bei zwei gleichnamigen
  das Land der Art —, nie ein Näherungstreffer, sonst stünde der falsche Titel in einer fremden
  Liste), ordnet zu und trägt ein, was fehlt (Stand, Sterne, gelesene Kapitel; Später = Plan to
  read). Eine Serie nach der anderen im Abstand von 1,2 s (55 Anfragen je Minute), im Hintergrund,
  mit Anzeige in der Kopfzeile und im Comick-Dialog; eine Serie ohne Treffer wird eine Woche nicht
  erneut gefragt („Jetzt abgleichen“ fragt doch), steht aber als „Ohne Treffer“ da und lässt sich
  auf ihrer Seite von Hand zuordnen. Ein gelesenes Kapitel einer noch nicht zugeordneten Serie
  versucht es einmal selbst. Comicks eigene Dokumentation war für automatische Abrufe
  gesperrt (403), die Felder stammen aus dem Mihon-Code und sind nie gegen Comick
  geprüft. Fertig gelesene Kapitel gehen von selbst (schaltbar) und nur vorwärts;
  Abgeschlossenes bleibt abgeschlossen.
  Mit der Serie gehen **Stand und Bewertung** an Comick
  (`comickMeta`: Am Lesen = Reading, Später = Plan to read, Pausiert = On hold,
  Fertig = Completed, Abgebrochen = Dropped; Sterne × 2 als Wertung 2–10),
  sobald man sie ändert (`pushComickMeta`, nach 1,5 s Ruhe eine Anfrage) und mit
  jedem gemeldeten Kapitel; abschaltbar („Stand und Bewertung mitsenden“). Ohne
  die Wertung zu ändern, bleibt eine Wertung bei Comick, wie sie ist (leer wird nie
  gesendet). Der Satz „verlässt dieses Gerät“ steht auf
  `panel-cool`. Tokens im `localStorage` (wie AniList). **In der Windows-App**
  (`desktop/comick.mjs`, `comick-rules.mjs`, `sondraApp.comick`; 1.12.2026, „anmeldung
  von desktop geht garnicht“): die Seite läuft dort auf `127.0.0.1`, das Comicks App nicht
  kennt — die Weiterleitung war nicht eingetragen, das Anmeldefenster ging in den
  Systembrowser, die Anfragen kamen aus einer fremden Herkunft. Jetzt öffnet die App ein
  **eigenes Fenster** (im Speicher, nichts bleibt auf der Platte) mit der Weiterleitung
  **der Website** (`https://sondra.lizge.ch/comick.html`, die bei Comick eingetragene) und
  fängt die Antwort ab, **bevor die Seite geladen wird** (`onBeforeRequest`, `will-redirect`):
  Code und state kommen aus der Adresse. Austausch des Codes, Erneuerung und alle Anfragen
  gehen **über die App** (`net.mjs`, die Zertifikate des Systems) zu genau zwei Hosts
  (`comick.dev`, `api.comick.dev`, https, nur Authorization/Content-Type/Accept) — nie
  aus der Seite. **Nie gegen Comick gelaufen**; das Fenster ist ein eingebetteter
  Browser: bietet Comick eine Anmeldung über einen Dienst an, der solche Fenster
  verbietet (Google tut es), geht dort nur E-Mail und Passwort. Android: noch nicht.
  **Die Client-ID kommt in die App beim Bauen** (`COMICK_CLIENT_ID` als Repository-Variable oder
  Secret, im Workflow „Desktop“ an den Bau gereicht — Vercel kennt der Bau der App nicht);
  ohne sie fragt die App nach der Client-ID, wie die Seite ohne eingebaute.
  `verify:comick` (Stand-in mit der App-Tür, die Regeln), Szenario „lesen“.
  **Was in „Lesen“ getan wird, bleibt — sofort und mehrfach** (1.12.2026, „es speichert
  auch nichts … bewertung, bild, wo ich in welcher seite bin … und sofort“;
  `lib/lesenStore.ts`, `desktop/durable.mjs`, `sondraApp.durable`): das `localStorage`
  ist klein und mit den Covern der Merkliste geteilt; ein Wert, der nicht mehr passte,
  ging **ohne Meldung** verloren (die Stände auch). Jetzt geht jede Änderung an Stand,
  Serien-Einstellungen, Lesereinstellungen, Quelle, Ansicht und Comick-Zuordnungen im
  selben Augenblick auch nach IndexedDB (`sondra-lesen-daten`) und in der App in eine
  Datei (`userData/lesen-daten/`, je Schlüssel, über eine Temporärdatei — seit 1.3.9 mit Wiederholung, denn Windows
  lehnt das Umbenennen ab, solange jemand die alte Datei offen hat (`replaceFile`), und der Wert war still weg —, nur
  `sondra:lesen:*` und `sondra:comick:*`, **nie das Token**). Beim Öffnen von „Lesen“
  gewinnt je Schlüssel die neueste der drei Kopien (`hydrateLesen`, Zeit in
  `<Schlüssel>@`); `getLesen` liest den Gewinner auch dort, wo `localStorage` ihn nicht
  halten kann. Was nur im `localStorage` lag (von früher), wird nachgetragen. **Die
  Leseposition wird mit jeder Seite sofort gespeichert** — ein Zeitgeber (400 ms) verlor
  sie, wenn man danach gleich den Leser oder die App schloss (nur für das Kapitel, dessen
  Seiten gezeigt werden: `shownChapter`, sonst stünde beim Kapitelwechsel die Seite des
  vorigen dort). `verify:lesen-store`, Szenario „lesen“ (localStorage verweigert alles von
  „Lesen“, Neuladen).
  **„Lesen“ über Drive abgleichen** (1.12.2026, „es speichert die sachen von lesen nicht in der
  drive wie bei der merkliste zb bilder bewertung einstellungen“; `lib/lesenDrive.ts`,
  `lesenMerge.ts`, `lesenDriveIo.ts`, `lesenSyncState.ts`): eine Datei — bis 1.2.7 `Sondra/Lesen/Sondra-Lesen.json`, seit 1.2.8 die
  gemeinsame SQLite-Datei der Merkliste (unten, „Eine Datenbank“) —, die jedes Gerät des Kontos liest, **zusammenführt** (je Ding gewinnt die
  spätere Änderung, nichts wird gefragt) und nur zurückschreibt, wenn sie nicht schon genau das hält.
  Darin: die Stände (`mt` = wann zuletzt geschrieben; `at` bleibt, was der Verlauf zählt), was ein Kapitel
  „ungelesen“ machte (`sondra:lesen:entfernt`, damit ein anderes Gerät es nicht zurückbringt — ein
  später neu gesetzter Stand gewinnt), jede Serie mit **Cover, Sternen, Notiz, Schlagwörtern, Stand
  und Lesart** (`SeriesPrefs.updatedAt`; eine geleerte Serie bleibt als Zeitstempel stehen), die
  allgemeinen Leseeinstellungen und die Zuordnungen zu Comick-Titeln. **Nicht** darin: woher die
  Bibliothek gelesen wird, wie sie gezeigt wird, die Anmeldung bei Comick (Gerätesache), und nicht
  die Seiten der Kapitel. Runden beim Öffnen von „Lesen“ und 2,5 s nach jeder Änderung
  (`watchLesen`, über `onLesenChange` im `lesenStore`; was eine Runde selbst einsetzt, löst keine neue
  aus); Schalter „„Lesen“ über Drive abgleichen“ im Drive-Fenster (`DriveSettings.lesen`, an) mit
  der Zeile „Abgeglichen um …“ und „Jetzt abgleichen“. Eine Datei in Drive, die keine von „Lesen“ ist,
  wird nie überschrieben. Der Teil, der mit Drive spricht, ist `LesenIo` — so läuft die Prüfung ohne
  Drive: `verify:lesen-drive`. **Nie gegen echtes Google gelaufen.**
  **Bibliothek, Cover, Serien** (1.12.2026, „cover viel zu oversharpened“,
  „customization wie bei der Merkliste“, „jedes Mal automatisch aufrufen“,
  „Kapitelnummer, nicht random string“, „Buttons oben im Reader“): Cover
  zeichnet `CoverImage` (Zeichenfläche in Geräte-Pixeln, aus Halbierungen) statt
  eines `<img>`; `CoverField`/`FrameEditor`/`TILE_FORMATS` sind aus
  `MerklistePanel.tsx` nach `components/CoverField.tsx` gezogen und gelten für
  beide. Je Serie (`lib/mangaSeries.ts`, `sondra:lesen:serien`, nach dem
  Titel abgelegt wie die Stände): Cover (Datei, klein gespeichert, oder
  Adresse) mit Ausschnitt und Format (Manga 5:7 oder Poster), eigener Name, Art
  (Manga: Seite von rechts · Manhwa: Streifen · Comic: Seite von links —
  `KIND_DEFAULTS`), Ansicht (Modus, Richtung, Breite, Füllen), Favorit. **Was im
  Leser umgestellt wird, gilt für diese Serie** (`setSeriesReader`); die Ordnung
  der Quellen: allgemeine Einstellung → Art → Serie. Kapitel heissen
  **„Kapitel 12“** (`chapterLabel`: die Nummer aus dem Namen, sonst die Stelle in
  der Liste; ein Hash steht nie da, ein Titel dahinter nur, wenn er mehr sagt).
  Gelesen **von Hand**: je Kapitel ✓/↺, „bis hier“, alle gelesen/ungelesen
  (`markChapters`; von Hand Markiertes bekommt das Datum 1 wie die Sicherung). **Aufbau
  wie die Merkliste, 1:1** (1.12.2026: „darf nicht cluttered sein … so wie
  Merkliste, einfach angepasst für Mangas und Manhwas“; geteilte Teile in
  `components/MerkParts.tsx`: `ProgressBar`, `MoreMenu`/`MenuItem`, `NamePoster`):
  Kopf mit „Lesen“, einer Zeile („3 am Lesen · 2 neu · 40 Kapitel gelesen ·
  Ordner“), Suche (ab sechs Serien), „Anderer Ordner“ und „Mehr“ (Drive, Mihon,
  Comick, Ordnung); darunter Pillen mit Zahlen (Alle, Am Lesen, Neu, Gelesen,
  Favoriten — eine leere nur, solange sie gewählt ist) und Gruppen mit
  Überschrift und Zahl; Kachel wie die der Merkliste (Poster, Name, „Kapitel 12,
  Seite 3“ mit **+1** = nächstes Kapitel gelesen, Balken, Quelle, beim Darüberfahren
  Prozent und „n von m gelesen“). Die Serienseite: Kopf mit Poster, grossem Namen,
  Stand, Balken, **Weiterlesen**, **Bearbeiten** (Dialog: Name, Art, Ansicht,
  Favorit, Cover) und **Mehr** (alles gelesen/ungelesen, Comick); darunter
  „Kapitel“ mit einer Zeile je Kapitel (✓/↺, „bis hier“ vom ersten
  ungelesenen Kapitel an, immer sichtbar). **Drive, Mihon und Comick sind Dialoge, keine Blöcke auf
  der Seite**; es gibt keine „Weiterlesen“-Reihe mehr — „Am Lesen“, nach zuletzt
  gelesen geordnet, ist sie. Ordnung (Zuletzt gelesen, Name, Meiste ungelesen)
  und Filter merkt `sondra:lesen:ansicht`. **Vollständig wie die Merkliste** (1.12.2026: „sehr
  incomplete“): der **Stand** setzt die Person (`READ_STATUS_OPTIONS`: Am Lesen,
  Später, Pausiert, Fertig, Abgebrochen — `statusFor`: was gesetzt ist, gilt, auch
  gegen das Gelesene; ohne Angabe schätzt Sondra nur den Anfang: nichts gelesen =
  Später, etwas = Am Lesen, alles = Fertig; „Sondra raten lassen“ nimmt es
  zurück); die Gruppen und Pillen der Bibliothek folgen diesem Stand. **Bewertung**
  1–5 Sterne statt Favorit (ein alter Favorit wird 5; `Rating`/`Stars` aus
  `MerkParts.tsx`), **Notiz**, **Schlagwörter** (Pillen-Reihe zum Filtern),
  **Gelesen bis Kapitel** (setzt den Stand: bis dahin gelesen, danach ungelesen),
  „Kapitel n gelesen“ auf der Serienseite und +1 auf der Kachel. Die Bibliothek:
  „Nur Ungelesenes“, Poster oder Liste (`ViewChoice`, `SeriesRow`), Ordnung nach
  Zuletzt gelesen, Name, Meiste ungelesen, Beste Bewertung. „Mehr“ hat Verlauf,
  **Zufällige Serie würfeln**, Statistiken und **Sicherung** (`lib/mangaLog.ts`:
  seit 1.2.8 die SQLite-Datenbank, siehe „Eine Datenbank“; eingelesen wird
  zusammengeführt, mit „Rückgängig“). Der Verlauf und die Zahlen zählen nur, was bis zur letzten Seite
  gelesen wurde und einen Tag hat; von Hand Markiertes und aus Mihon Übernommenes
  hat das Datum 1 (gelesen, aber ohne Tag). **Kapitelnummern** kommen aus dem
  ganzen Dateinamen (`chapterNumber`: „Chapter 12“, „Ch.12.5“, „c012“, „Kapitel
  0007“, nie ein Stück eines längeren Worts; auch „Chapter 12_Teil 2“ ist 12 und
  nicht 2). Eine Listenansicht der Poster gibt es jetzt (wie dort). **Der Reiter
  öffnet den gemerkten Ordner von selbst** (`sondra:lesen:quelle`): Drive, wenn
  das die letzte Quelle war und die Anmeldung hält (App oder dauerhaft), sonst der
  Ordner auf dem Gerät, wenn der Browser die Erlaubnis noch hält. Fragt der
  Browser neu (nach einem Neustart), bleibt es bei **einem Klick** — eine
  Erlaubnis lässt sich nur aus einem Klick erbitten; der Knopf „… wieder öffnen“
  ist dann der erste. **Was gelesen ist, bleibt für die Sitzung** (3.12.2026,
  1.2.11, „Lesen soll geladen bleiben … so ist es auch bei der Merkliste“):
  Bibliothek und Quelle liegen im Modul (`kept` in `LesenPanel.tsx`); wer den
  Reiter wechselt und zurückkommt, sieht sie sofort, ohne dass der Ordner neu
  gelesen wird — geöffnet wird die Bibliothek, nicht die zuletzt offene Serie
  (wie in der Merkliste). Erst „Anderer Ordner“ oder ein Neuladen liest neu.
  **Schnell auch nach dem Neuladen** (4.12.2026, „braucht immer seine Zeit, bis es
  alle Kapitel gefunden hat“, „Covers schneller laden“; `lib/mangaCache.ts`,
  IndexedDB `sondra-lesen-cache`): die Namen der letzten Lesung eines Ordners
  (`scans`, bei Drive mit Kennung und Grösse je Datei) stellen die Bibliothek
  sofort hin, und der Ordner wird dahinter neu gelesen („Sucht nach neuen
  Kapiteln …“); nur wenn er andere Namen findet, ändert sich die Bibliothek
  (`sameNames`). Gelesen wird der Ordner mit acht Unterordnern zugleich
  (`WALK_PARALLEL`). **Titelbilder** werden einmal klein gemacht (in Halbschritten auf
  höchstens 600 px Höhe, JPEG) und in `covers` behalten (höchstens 1 500), für die
  Sitzung auch im Speicher — eine Kachel, die wiederkommt, liest nichts; fünf
  (bis 1.3.8 drei) entstehen gleichzeitig, 600 px bevor die Kachel ins Bild kommt. Szenario
  „lesen“ (ein absichtlich langsamer Ordner: die Bibliothek steht nach unter 3 s).
  **Der Leser hat eine eigene Form** (4.12.2026: erst „wie Mihon“, dann „sieht
  nicht nach Sondra aus, sondern barebone“ und „übernimm es nicht von Mihon, komm
  mit etwas Eigenem“): auf der dunklen Bühne schweben **Kapseln in Papier und
  Tinte des Themas** mit der einen Schattenstufe — oben links Zurück, Name und
  Kapitel (der Kapitelname ist selbst die Auswahl „Zu Kapitel springen“, die Liste
  liegt unsichtbar darüber), oben rechts Bild, Ganze Seite, Vollbild; unten **das
  Kapitel als Seitenband**: je Seite ein Segment (gelesen, hier, noch nicht; ab
  161 Seiten ein durchgehender Balken), darüber „Seite 3/24“ in Courier, die
  Kapitelpfeile daneben, ein unsichtbarer Schieber „Seite wählen“ darüber für
  Finger, Maus und Tasten; ausgeblendet bleibt das Band als feine Linie am Fuss.
  **Ab `sm` steht rechts eine Schiene** wie in den Studios (Ansicht, Richtung bzw.
  Breite, Einpassen, Zoom — Symbol über Namen), **am Handy ein Blatt**
  „Leseeinstellungen“ mit denselben Wahlen als Pillen. Beim Aufziehen eines
  Ausschnitts weicht alles einer Kapsel unten mit „Abbrechen“. Die Bedienung steht
  **von Anfang an da, auch am Handy** (ein Tipp in die Mitte blendet sie aus und
  wieder ein) — **in der Android-App geht sie, sobald gelesen wird** (1.2.21, unten). **Die Bühne des Lesers ist dunkel in beiden Themen** — Schrift
  direkt auf ihr ist `stage-ink`, nie `on-ink` (am 1.12.2026 stand die Leiste im
  dunklen Thema unlesbar auf Schwarz; das Szenario misst den Kontrast jeder
  Beschriftung oben). **Zoom** (1–4×): Mausrad über einer
  Seite, im Streifen Strg + Mausrad (das Mausrad allein scrollt dort; ein Pinch
  auf dem Trackpad ist Strg + Rad), „+“ „−“ „0“, die Knöpfe in der Leiste,
  Doppelklick (1 ↔ 2,5×), zwei Finger; vergrössert wird um den Zeiger, ein Zug
  verschiebt das Bild, ein Tippen blättert dann nicht. **Schmal, Mittel, Breit**
  sind 55, 75, 100 % des Fensters mit einer Obergrenze, die mitwächst
  (`stripWidth`: 770, 1050, 1400 px) — mit einer Grenze für alle waren Mittel und
  Breit auf einem breiten Monitor dieselbe Spalte.
  **Auf dem Handy** (1.12.2026, „noch responsive machen“; Szenario „lesen“, 390 × 844):
  `MoreMenu` öffnet zu der Seite, auf der es ganz Platz hat, und wird sonst in den
  Bildschirm zurückgeschoben (vorher lief es links aus dem Bild); auf der Serienseite steht das
  Titelbild neben dem Namen, „Lesen: Kapitel n“ geht über die ganze Breite; die Zeile über der
  Bibliothek bricht an ihren Leerzeichen um; die Leiste des Lesers hält Abstand zur Notch.
  Szenario „lesen“ (Naht `__sondraLesenRemembered` für den
  gemerkten Ordner im Speicher).
  **CBR und PDF** (1.2.7, `lib/comicFormats.ts`): `.cbr`/`.rar` und `.pdf` sind Kapitel wie `.cbz`
  (`Chapter.type` `cbr`/`pdf`; nicht gelesen werden nur `.7z`, `.cb7`, `.epub` — die Seite zählt sie).
  **Die ersten Bytes entscheiden, nicht der Name** (`sniffArchive`): ein `.cbr` ist oft ein ZIP,
  ein `.cbz` ab und zu ein RAR. RAR liest `node-unrar-js` (MIT; der offizielle unRAR-Quelltext als
  WebAssembly — dessen Lizenzabsatz steht in `comicFormats.ts` und `public/lizenzen/`, er verlangt
  das), PDF `pdfjs-dist` (Apache-2.0, die **Legacy-Fassung** `legacy/build` — die normale braucht neuere Browser-Funktionen: in der CI mit Chromium 141 las sie kein PDF, und die Android-App läuft auf dem WebView, den das Telefon hat): jede Seite wird auf eine Zeichenfläche gerendert und als
  JPEG weitergereicht (höchstens 2 400 px breit, `PageSet.load`), das Dokument geht mit dem Kapitel
  (`PageSet.dispose`). **Beide Bibliotheken werden erst beim Öffnen eines solchen Kapitels geholt**
  (`import()`), unrar-.wasm und pdf.js samt Worker stehen **nicht** im Vorab-Cache
  (`offlineList` in `vite.config.ts`); kein CDN, keine Schrift- oder cMap-Server (Schriften, die ein
  PDF nicht einbettet, fehlen — Comics sind Bilder). **Beides wird ganz gelesen** (bis 600 MB;
  RAR hat keinen wahlfreien Zugriff, ein PDF brauchte ihn nur teilweise): aus Drive heisst das, die
  Datei einmal ganz zu laden. Ein Archiv mit Passwort ist ein Satz. `pdfjs-dist` listet
  `@napi-rs/canvas` als optionale Abhängigkeit (nur für Node, ein Download, der ohne freien Zugang
  scheitert): `overrides` ersetzt es durch `stubs/napi-rs-canvas`. Geprüft ohne echte `.rar`-/PDF-Dateien
  aus der Welt: `scripts/rar-fixture.mjs` schreibt ein RAR 5 von Hand (gespeichert, nicht gepackt —
  ein Packer wäre `rar`, den es hier nicht gibt; gelesen wird es vom echten unrar), `pdf-fixture.mjs`
  ein PDF; **gepackte RAR (Methode 1–5, solid) sind nicht an echten Dateien erprobt**.
  `verify:reader` (Kennung, Bibliothek), Szenario „lesen“ (RAR, ZIP als `.cbr`, PDF im Leser).
- **Comick: holen und der Weg über den Systembrowser** (1.2.7, `lib/comick.ts`,
  `ComickTracking.tsx`, `public/comick.html`): **„Von Comick holen“** auf der
  Serienseite und im Comick-Dialog (`pullProgress`, Schalter `pull`): was bei
  Comick gelesen steht, markiert hier Kapitel als gelesen — nur vorwärts, nur
  mit Datum 1 wie die Mihon-Sicherung, nie etwas Ungelesenes. **Anmelden ohne
  eingebettetes Fenster** (Google lässt in einem solchen keine Anmeldung zu):
  „Im Browser anmelden“ öffnet Comick im Systembrowser, `comick.html` zeigt dort
  den Code mit einem Kopierknopf (`state` mit Vorsatz `comick.copy.`), der Code
  wird in Sondra eingefügt (`codeFromPasted`, mindestens 8 Zeichen) und gegen
  Token getauscht (`finishComickInBrowser`) — dieser Weg gilt auch in der
  Android-App, wo ein Popup nicht ankommt. Nie gegen Comick gelaufen.
- **Bilder aus dem Leser und die Galerie** (1.2.7, Wunsch: „von Panels Bilder
  machen … bei Manhwa nur eine bestimmte Stelle“, „eine Galerie, in der man
  mehrere Ordner als Reiter hat, der Screenshot-Ordner standardmässig drin“;
  `lib/readerShot.ts`, `lib/gallery.ts`): in der Leiste des Lesers **„Bild“**
  (Ausschnitt mit der Maus oder dem Finger aufziehen, Esc bricht ab, unter 16 px
  zählt nicht) und — nur in Einzel- und Doppelseite, im Streifen gibt es keine
  „ganze Seite“ — **„Ganze Seite“**. Gezeichnet wird aus den **Bildpunkten der
  Seite** selbst (`<img data-shot>`), nicht vom Bildschirm: Zoom und Skalierung
  unschärfen nichts, ein Ausschnitt über zwei Seiten des Streifens ist ein Bild,
  die Ränder neben einem schmalen Streifen zählen nicht; PNG, längste Seite
  höchstens 8192. Der Name ist `Serie - Kapitel n - Seite 3` (einfache
  Bindestriche: er wird auch der Dateiname auf dem Gerät und in Drive). Die
  Aufnahme geht in den Ordner **„Screenshots“** der Galerie und, wenn Drive für
  „Lesen“ verbunden ist, zusätzlich nach `Sondra/Dateien/Bilder`.
  **Die Galerie ist ein eigener Reiter** (`#galerie`, `GalleryPanel.tsx`, 1.2.8,
  Wunsch: „Galerie soll einen eigenen Tab haben … man kann mehrere Ordner
  hinzufügen, von denen es lesen soll“; vorher eine Ansicht in „Lesen“): Ordner
  als Reiter (`role="tablist"`), **„Screenshots“ ist immer der erste und lässt
  sich weder löschen noch umbenennen**. **„Ordner hinzufügen“** — so viele, wie
  man will, jeder ein Reiter „Name · Gerät“, **mit allen Unterordnern** (bis acht
  Ebenen, höchstens 5 000 Bilder, `Sondra-Papierkorb`, `.…` und Systemordner
  nicht): in Edge, Chrome und der App bleibt der Ordner selbst (`showDirectoryPicker`,
  Handle in IndexedDB, nur lesend, beim nächsten Mal nur angeboten; derselbe
  Ordner zweimal ist derselbe Reiter, `isSameEntry`), in Firefox, Safari und der
  Android-App werden die Bilder einmal hineinkopiert (`webkitdirectory`,
  `importImages`, ein neuer Ordner mit dem Namen des gewählten). **„Bilder
  hinzufügen“** legt Dateien in den gezeigten Ordner. Ein Geräteordner verliert
  beim Entfernen nur seinen Reiter. Die Bilder liegen in IndexedDB
  `sondra-galerie` mit kleiner Vorschau; Vorschauen der Gerätedateien entstehen
  erst, wenn die Kachel ins Bild kommt, drei zugleich (`GalleryThumb.tsx`) — **nicht**
  in `localStorage`. **„Screenshots“ ist seit 1.3.1 auf jedem Gerät dasselbe** (`lib/galleryDrive.ts`): der
  Ordner `Sondra/Dateien/Bilder` in Drive (der Datei-Zugang) ist seine Quelle — vorher schickte der Leser seine
  Bilder dorthin, aber jedes Gerät zeigte nur die eigenen. Hier Gemachtes geht hinauf, was nur in Drive liegt,
  kommt als bekannt, aber nicht geholt (die Bytes erst, wenn die Kachel ins Bild kommt, dann behalten); hier
  Gelöschtes geht in Drives Papierkorb (ohne Drive gemerkt in `sondra:galerie:entfernt`), in Drive Fehlendes geht
  auch hier. Eigene Ordner der Galerie reisen nicht mit. Der Betrachter: Pfeile,
  Esc, „Auf Gerät speichern“, „In Drive“, „Verschieben …“, Löschen mit zweiter
  Frage und **„Als Cover verwenden …“** (`CoverTarget` in `GalleryPicker.tsx`):
  eine Serie von „Lesen“ (die Namen der zuletzt gelesenen Bibliothek,
  `rememberLesenTitles`, die, aus der das Bild stammt, oben) oder ein Eintrag der
  Merkliste. Umgekehrt steht im Cover-Feld beider Reiter **„Aus der Galerie“**
  (`GalleryPicker`, erst beim Öffnen geladen). Das Bild wird dabei wie ein Cover
  aus einer Datei klein gemacht (`coverFromFile`) und **an der Serie** gespeichert —
  nichts zeigt zurück in die Galerie: das Cover bleibt, wenn das Bild dort
  gelöscht wird, und reist mit Liste und Drive. Szenario „lesen“.
  **Neu gemacht am 3.12.2026** (1.2.11, „verbessere Galerie, ist zu schlecht“):
  Kopf mit Bild, Ordner-Reiter als Pillen mit Symbol (Screenshots, Ordner,
  Gerät). **Die Bilder behalten ihre Form:** Reihen, in denen jede Kachel mit
  der Breite ihres Bildes wächst (`flex-grow` = Seitenverhältnis, die letzte
  Reihe streckt sich nicht; die Form kommt aus dem Datensatz oder, bei
  Gerätedateien, aus der Vorschau, `ratioOf` in `GalleryThumb.tsx`), statt
  3:4-Ausschnitten; der Name liegt beim Darüberfahren auf dem Bild. Gruppiert
  nach Tag („Heute“, „Gestern“, Datum), auf dem Gerät nach Unterordner. Suche
  (ab sieben Bildern), Ordnung (Neueste, Älteste, Name; Gerät: Name) und zwei
  Grössen, gemerkt in `sondra:galerie:ansicht`. **Bilder lassen sich auf die
  Seite ziehen** (in den gezeigten eigenen Ordner, sonst „Screenshots“).
  **„Auswählen“** nimmt mehrere: Leiste unten mit Zahl, Alle/Keine, „Als ZIP
  speichern“, Verschieben, Löschen mit zweiter Frage. Der Betrachter: grosse
  Pfeile auf dem Bild, ein Klick (oder Z) zeigt die Originalgrösse, Wischen mit
  dem Finger, Pos1/Ende, Entf fragt nach dem Löschen; unten Datum und Herkunft.
- **Quellen** (nur Android-App, 4.12.2026, 1.2.12; `android/app/src/main/kotlin/ch/lizge/sondra/quellen/`,
  `lib/quellen.ts`, `reader/QuellenView.tsx`, `lib/mihonDrive.ts`): in „Lesen“ stehen oben die Pillen
  **„Bibliothek | Quellen“** — nur, wo `SondraNative` da ist; die Website und die Windows-App
  zeigen dort seit 1.3.17 nur Gemerktes (ihnen fehlt die Laufzeit, die eine Android-Erweiterung braucht). **Nichts ist
  eingebaut:** ein Store kommt über die Adresse, die man in Mihon unter „Erweiterungs-Repos“ einträgt
  (`index.min.json`, `repo.json` oder `index.pb`; nur https), und vor dem Vertrauen stehen Name,
  Anzahl und der **Signaturschlüssel** in Courier samt dem Satz, dass Erweiterungen mit Sondras
  Rechten laufen. Danach nimmt die App nur Erweiterungen, die mit genau diesem Schlüssel signiert
  sind (SHA-256 des Zertifikats), nennt der Store später einen anderen, vertraut sie ihm nicht mehr
  (`key-changed`). Keiyoushi steht nur in den Prüfungen (Workflow, `launch-check.sh`), nie im Code
  der App. **Der Wirt** ist Mihons eigener Weg, übernommen (Apache-2.0, `public/lizenzen/mihon-…`):
  die Schnittstelle `source-api` (Pakete `eu.kanade.tachiyomi.*`), `NetworkHelper`, Injekt mit
  denselben Bindungen, `DelegateLastPathClassLoader`; die APK wird geladen, nicht installiert
  (`filesDir/exts/<Paket>.ext`, schreibgeschützt), Lib-Fassung 1.4 bis 1.6, ab Android 8 (wie
  Mihon). OkHttp bleibt bei **5.4.0**: 5.5 verlangt compileSdk 37. **Erweiterungen rufen Mihons
  Klassen beim Namen**, R8 sieht das nie — die Regeln in `proguard-rules.pro` halten die Pakete;
  `scripts/android-abi.mjs` prüft im Workflow 60 zufällige Erweiterungen eines öffentlichen Stores
  gegen den Release-Dex (jede Klasse, Methode, jedes Feld), ausser `SChapter.Thumbnail`, das Keiyoushis Kern (12.2026)
  nur anfasst, wenn die App `getThumbnail` hat (per Reflection gefragt, erkannt am Text "getThumbnail") — Sondra hat es
  nicht, Kapitelbilder gibt es also nicht (seit dem
  22.12.2026 fragt der Kern so auch nach Wertung, Zahlen, Links, Zusatzangaben und Zugang, „tachiyomix 1.7“: `GUARDED` in
  `scripts/android-abi.mjs`, vor jedem neuen Eintrag in `AppSupport.kt`/`LibConversions.kt` des Stores nachlesen); **Mihons Bilddecoder** (`tachiyomi.decoder`, `ca.mpreg.imagedecoder`) fehlt
  in Sondra, die wenigen Erweiterungen, die Seiten damit entwürfeln (z. B. Toonlook), gehen nicht — die Prüfung nennt sie,
  bricht aber nicht ab, und `QuellenProbe` (nur `adb shell`,
  `android.permission.DUMP`) spielt auf dem Emulator den ganzen Weg: Store, Erweiterung
  (MangaDex), „Beliebt“, Kapitel, Download — am 4.12.2026 dort durchgelaufen (19 Seiten). Ein
  echtes Telefon hat es noch nicht gesehen, und was die Seite davon sieht — die Oberfläche, das Lesen
  über `/__app/mihon/` mit Range, die Bilder über `/__app/quellen/bild` — ist nur mit der
  nachgebauten App im Szenario geprüft, nicht im WebView. **Geladen** wird wie Mihon ablegt:
  `Download/Sondra/Lesen/downloads/<Quelle (SPRACHE)>/<Titel>/<Kapitel>.cbz` mit `ComicInfo.xml`,
  `cover.jpg` daneben (ab Android 10 MediaStore, sonst mit Speicher-Erlaubnis), ein Kapitel nach
  dem anderen, drei Seiten zugleich, mit `quellen-job`-Ereignissen für die Leiste unten. **„Lesen“
  liest das Handy** („Auf diesem Handy geladen“, `phoneRoot`): die App bedient genau die Dateien
  ihrer Liste unter `/__app/mihon/…` mit Range (der Service Worker lässt `/__app/` durch), Bilder
  der Quellen unter `/__app/quellen/bild` mit den Kopfzeilen der Quelle. **„Sondra/Lesen“ in
  Drive:** ist Drive verbunden (der Datei-Zugang `drive.file`), gehen fertige Kapitel auch dorthin
  (Schalter, an; Satz auf `panel-cool`), und „Lesen“ auf Website und Windows-App öffnet
  „„Sondra/Lesen“ in Drive“ ohne zweite Anmeldung — Sondra hat die Dateien selbst angelegt. Der
  Lesezugang `drive.readonly` („Anderer Ordner in Google Drive …“) steht auf der leeren Seite und in „Mehr“
  nur, wo er eingerichtet ist (5.12.2026, 1.2.17: „will es eine Google-ID statt den Sondra-Ordner zu lesen“ —
  auf Website und Android-App ist er es nicht, der Eintrag fragte nur nach einer Client-ID). **„Aus Google Drive
  („Sondra/Lesen“)“** steht überall, wo Drive eingerichtet ist, auch ohne Anmeldung: der Klick meldet mit dem
  Zugang der Kopfzeile an (`connectDrive`, im Klick, sonst blockt der Browser das Fenster) und liest dann. Eine App vor 1.2.12 antwortet `rejected`, die Seite sagt „Aktualisieren
  Sie Sondra“. Szenario „quellen“ (nachgebaute App, echte CBZ mit Range).
  **Neu geordnet am selben Tag** (1.2.13, „es lädt nicht richtig runter … bei vielen Anbietern sieht es
  nicht gut aus … merken ohne alles zu downloaden … ein Anbieter mit mehreren Sprachen in einer Kachel …
  Sprachen filtern … eine Suche für alle … unter Mehr migrieren“; `lib/quellenLibrary.ts`): **zwei
  Teile** als Pillen, „Quellen“ (Gemerktes, die Anbieter) und „Erweiterungen“ (Stores, Installieren,
  „Alle aktualisieren“; ein neuer Store ohne Installiertes öffnet dort). **Eine Kachel je Erweiterung**
  (`groupSources`), nie je Sprache — die Sprachen stehen auf ihrer Seite als Pillen, die übrigen hinter
  „Weitere Sprachen (n)“; das Symbol kommt aus dem Katalog (`sondra:quellen:symbole`). **Eine Wahl der
  Sprachen für alles** (`sondra:quellen:sprachen`, Vorgabe die des Browsers und Englisch, leer = alle;
  `all`/`multi` immer, `other` nur bei allen). **Eine Suche über alle Quellen** (`searchAll`, vier
  zugleich, Reihen mit Treffern zuerst). **Merken ohne Laden:** „Merken“ legt den Titel nach
  `sondra:lesen:quellen` (ein Schlüssel von „Lesen“, also IndexedDB und App-Datei wie die Stände),
  „Gemerkt“ steht oben, „Nach neuen Kapiteln suchen“ zählt nach. **Online lesen:** ein Kapitel öffnet
  im Leser direkt aus der Quelle — `MangaRoot.openOnline`, die App nennt die Seitenzahl (`pages`) und
  liefert jede Seite unter `/__app/quellen/seite?q=&c=&i=` (Seitenlisten im Speicher, acht Kapitel,
  drei Versuche je Bild); ein geladenes Kapitel liest das CBZ. Der Stand gehört Titel und Kapitelname
  wie überall, also gilt online Gelesenes auch für das Geladene. **„Migrieren …“** unter „Mehr“ auf
  einem Titel und auf einer Serie der Bibliothek (`requestMigrate`): die Suche über alle Quellen mit
  dem Titel, dann ein Fenster, das sagt, wie viele gelesene Kapitel es dort gibt (nach Nummer); mit
  hinüber gehen Gelesenes und, wo der neue Titel nichts hat, Sterne, Notiz, Stand und Cover; „Kopieren“
  lässt den alten gemerkt. **Laden, das hält** (`QuellenService.kt`): ein Vordergrunddienst `dataSync`
  mit Teil-Wakelock und einer Meldung (Kapitel, Seiten, „Abbrechen“) läuft genau so lange wie die
  Schlange — ohne ihn fror Android die App ein, sobald das Handy weglag, und die Seiten kamen als
  Zeitüberschreitung zurück; danach eine Meldung „n geladen, m nicht geladen“. Gestoppt wird er erst
  nach `startForeground`. Die Erlaubnis für Meldungen wird beim ersten Laden einmal gefragt. Eine
  Seite wird viermal versucht; MediaStore übernimmt eine schon fertige Datei und räumt halbe
  Einträge weg. Die Leiste unten sagt nach dem Laden den Grund des ersten Fehlers und hat „Erneut
  versuchen“ (`download-retry`) und „Schliessen“ (`download-clear`). Eine App von 1.2.12 lädt diese
  Seite schon (die Website ist die Seite der App) und kennt `pages`, `download-retry`,
  `download-clear` und `path` nicht: „Lesen“ aus der Quelle sagt dann „erst ab 1.2.13“ statt in
  den Leser zu gehen, ein geladenes Kapitel findet `openTitle` auf der Liste des Handys nach Titel
  und Name (Szenario „quellen“, Block 1.2.12). **Ein gelesenes Kapitel bleibt gelesen**, wenn es
  wieder geöffnet und auf einer früheren Seite verlassen wird (`readAtOpen` im Leser, wie Mihon);
  ungelesen macht es nur „als ungelesen markieren“. Der Dienst ist gebaut und
  durch Lint, aber auf keinem Telefon gelaufen. **Die Pfade der Liste tragen `downloads/`**
  (`MihonFolder`: `downloads/<Quelle>/<Titel>/<Kapitel>.cbz`), und `/__app/mihon/` bedient genau diese
  Form (`keptPath` in `lib/quellen.ts`); die Seite setzte bis 4.12.2026 ein zweites `downloads/` davor und
  nahm beim Abruf eines weg. „Auf diesem Handy“ traf so zufällig den richtigen Pfad, aber ein Kapitel,
  das von der Seite eines Titels geöffnet wurde (`openTitle` mit dem `path` der App), war auf einem
  echten Handy ein 404 — der Nachbau im Szenario machte denselben Fehler und blieb grün. Drive bekam
  dadurch `Sondra/Mihon/downloads/downloads/…` (heute `Sondra/Lesen/…`); beim Lesen zählt das als `downloads/…`
  (`mihonDrivePaths` in `lib/mihonPaths.ts`, die richtige Ablage gewinnt), damit ein Titel aus beiden
  Ordnern eine Serie bleibt; das doppelte `downloads/` wird nicht verschoben. Er hält sich jetzt an die Form der App.
  **Der Ordner heisst „Lesen“, nicht „Mihon“** (4.12.2026, „Ordner soll nicht Mihon sondern Lesen heissen“): auf
  dem Handy `Download/Sondra/Lesen`, in Drive `Sondra/Lesen` (neben der alten `Sondra-Lesen.json`, die die
  Bibliothek nicht stört). Was schon in `Sondra/Mihon` lag, zieht einmal um: in Drive `relocate` in
  `driveClient.ts` (über `fromOldFolder` in `lib/mihonDrive.ts`, vor dem Senden und vor dem Lesen; gleichnamige
  Ordner werden zusammengelegt, eine Datei, deren Name in „Lesen“ schon belegt ist, bleibt liegen und wird beim
  nächsten Mal wieder versucht, der leere alte Ordner geht in Drives Papierkorb; gemerkt in
  `sondra:quellen:drive-umgezogen`), auf dem Handy `MihonFolder.moveFromOld` beim ersten Lesen der Liste
  (MediaStore: `RELATIVE_PATH` umgeschrieben, die Adresse bleibt; vor Android 10 `renameTo` und neue Adresse;
  Marke `quellen/umgezogen` erst, wenn nichts mehr liegt). Was nicht umziehen kann, bleibt, wo es ist, und wird
  von dort weiter bedient. Die Pfade der Liste (`downloads/…`) und `/__app/mihon/` ändern sich nicht. Der Teil auf
  dem Handy wirkt erst mit der nächsten App-Fassung und ist auf keinem Telefon gelaufen; der in Drive prüft
  `verify:drive` gegen den Nachbau. **Ein
  Fehler ist Code und Grund** (`error`, ab 1.2.14 `detail`: `network`, `storage`, `source`, …); 1.2.13
  schickt die Ausnahme selbst als `error`, und `jobProblem` liest das (vorher stand nur „Die Quelle
  meldete einen Fehler.“ da). **Die Notiz der Quelle reist mit** (`memo`, ab 1.2.15): neuere
  Erweiterungen legen an `SChapter`/`SManga` eine eigene Notiz ab (`memo`, ein `JsonObject`, z. B. der
  Pfad des Titels) und verlangen sie beim Laden der Seiten zurück — ohne sie „IllegalStateException:
  Refresh the chapter list“, auf einem echten Handy am 4.12.2026 so gemeldet. Die Brücke gibt sie als
  JSON-Text mit jedem Titel und Kapitel heraus, die Seite hält sie (`QBook.memo`, `QChapter.memo`) und
  schickt sie bei `manga`, `download` und `pages` zurück; die App merkt sich die Notiz der zuletzt
  gelesenen Kapitel auch für `/__app/quellen/seite` (`pageMemos`, 64). Szenario „quellen“: der Nachbau
  lehnt ein Kapitel ohne seine Notiz genau so ab.
  **Speichern: Drive, Handy oder beides** (5.12.2026, ab 1.2.16, „mehrere Speichermöglichkeiten … Standard nur
  Drive … mehrere Chapters und Bilder auf einmal … Speichergrenze“; `QuellenSettings.kt`, `Storage` in
  `QuellenView.tsx`): die **App** hält die Einstellungen (`quellen/einstellungen.json`), weil die Schlange im
  Dienst auch ohne Seite läuft — `place` „Nur Google Drive“ (Vorgabe), „Handy und Drive“, „Nur Handy“;
  `chapters` 1–4 gleichzeitig (Vorgabe 2, je ein Arbeiter, `startWorkers`), `pages` 1–8 je Kapitel (4);
  `limitMb` (0 = keine). **Nur Drive** schreibt das Kapitel zuerst aufs Handy (die App kann Drive nicht
  selbst erreichen), die Seite schickt es nach `Sondra/Lesen`, prüft die Grösse in Drives Antwort und sagt
  dann `in-drive`; **erst dann** entfernt die App die Kopie — und nur bei Kapiteln, die unter „Nur Drive“
  geschrieben wurden (`Kept.keepOnPhone`, für alles von vorher `true`: nichts Altes verschwindet) und wenn
  jetzt noch „Nur Drive“ gilt (wer vor dem Senden zu „Handy und Drive“ wechselt, behält sie). Ein
  Kapitel nur in Drive bleibt auf der Liste (`phone: false, drive: true`): es wird nicht neu geladen, die
  Titelseite sagt „✓ In Drive“, `/__app/mihon/` bedient es nicht, und `phoneRoot` liest es aus Drive. Ohne
  Drive bleibt alles auf dem Handy (die Zeile sagt es); gesendet wird, solange Sondra läuft. **Die Grenze**
  wird vor dem Holen und vor dem Schreiben geprüft (`waitForRoom`, das Schreiben prüft unter dem Schloss `room`
  noch einmal, sonst schrieben zwei Arbeiter beide in denselben Platz): wartet noch etwas auf Drive, wartet das
  Kapitel („Wartet auf Drive“) — aber nur, solange Drive etwas annimmt; zwei Minuten ohne `in-drive` (Drive
  nicht verbunden, Seite zu) und es scheitert mit `limit`. Sondra löscht dafür nichts
  von selbst; „Vom Handy entfernen, was in Drive liegt“ (`free-phone`) fragt zweimal. Eine App bis 1.2.15
  antwortet `rejected`: dort bleibt der alte Schalter („ab Sondra 1.2.16“); beim ersten Start von 1.2.16
  wird ein früheres „nicht nach Drive“ zu „Nur Handy“. Szenario „quellen“ (Drive-Nachbau: nur nach ganzem
  Upload weg, gescheiterter Upload lässt alles liegen, Grenze, 1.2.15, Übernahme des alten Schalters).
  Parallel laden, Grenze und das Entfernen sind gebaut und durch Lint, aber **auf keinem Telefon gelaufen**.
  **Die Wahl gilt wirklich** (5.12.2026, 1.2.17, „egal was ich auswähle, es speichert auf Handy und Drive“):
  `sendRound` nimmt den alten Schalter nur noch bei `rejected` (App vor 1.2.16); jeder andere Fehler beim Lesen
  der Einstellungen lässt die Runde aus — vorher galt er als „alte App“, und der alte Schalter (Vorgabe an)
  schickte unter „Nur Handy“ nach Drive. `removeLocal` zählt erst als entfernt, wenn die Zeile danach weg ist
  (`delete` antwortete mit 0 Zeilen, etwa für eine Datei nach einer Neuinstallation, und das galt als gelöscht —
  die Liste sagte Drive, das Kapitel lag weiter auf dem Handy); was Android nicht löschen lässt, zählt
  `stuck`, und die Zeile unter „Speichern“ sagt es. **„Nur Google Drive“ ausdrücklich gewählt** (`set-settings`
  mit `place: drive`, auch ein Klick auf die schon gewählte Pille) gilt für alle Kapitel (`releaseToDrive`:
  `keepOnPhone` aus, was Drive schon hat, geht sofort vom Handy, die Antwort sagt `removed`); die Vorgabe
  allein entfernt weiter nichts von vorher. Ein übernommener Eintrag (`adopt`) folgt der Ablage von jetzt.
  Eine App 1.2.16 kennt beides nicht — die Seite verspricht dann nichts davon. Die Emulator-Probe
  (`QuellenProbe`) prüft unter „Nur Drive“, dass die Datei nach `inDrive` wirklich weg ist.
  **Neue Kapitel von selbst** (1.2.17, „auto check nach neuen chapters ist wichtig“; `lib/quellenWatch.ts`, in
  `App.tsx` nur mit `ANDROID_BRIDGE` nachgeladen): eine Minute nach dem Start, dann wenn die letzte Runde älter
  als drei Stunden ist (alle 30 Min. und beim Zurückkommen in die App nachgesehen, `sondra:quellen:geprueft`);
  Titel, die in der letzten Stunde geöffnet oder geprüft wurden, bleiben aus. Eine Runde, in der keine Quelle
  antwortete, zählt nicht. Neues steht als „n neu“ und kommt als Meldung (`notify-new`, eigener Kanal „Neue
  Kapitel“; eine App 1.2.16 antwortet `rejected`, dann nur „neu“). Nichts wird geladen, und solange Sondra
  geschlossen ist, wird nicht gesucht. `checkBooks` zählte bis dahin bei jeder Runde das Neue noch einmal dazu
  und setzte für einen Titel ohne Zahl nie einen Anfang; jetzt ist „neu“ = jetzt minus beim letzten Öffnen,
  eine Runde zugleich (`useBookCheck` zeigt sie unter „Gemerkt“, wer sie auch begann). Szenario „quellen“
  (Auto-Runde, Meldung, nicht doppelt, 1.2.16 ohne Meldung, „Nur Handy“ mit Fehler, „Nur Drive“ später gewählt).
  Meldung, Kanal und das echte Löschen sind auf keinem Telefon gelaufen, nur gebaut und durch Lint.
  **Direkt nach Drive, nie aufs Handy** (5.12.2026, 1.2.18, „Gibt es keinen Weg, es so zu machen, dass nie eine
  Datei auf dem Handy kommt“; `DriveDirect.kt`, `feedAppDrive`/`watchAppDrive` in `lib/mihonDrive.ts`): unter
  „Nur Google Drive“ lädt **die App selbst** hoch. Die Seite fragt mit `direct: true` (`directToDrive`: nur wenn
  die App `direct` in ihren Einstellungen nennt und Drive eingerichtet ist); die App packt das CBZ im eigenen
  Cache (`cacheDir/quellen-drive`, einmal je Prozess beim Start geleert — nicht bei jedem Neubau der Seite, der Dienst kann gerade daraus senden), schickt es resumabel nach
  `Sondra/Lesen/downloads/<Quelle>/<Titel>` und löscht die Cache-Kopie; die Liste nennt es `phone: false, drive:
  true` (`rememberInDrive`). **Nichts davon steht je in `Download/Sondra/Lesen`**, und die Speichergrenze zählt es
  nicht. Ob direkt, entscheidet der **Auftrag** (`Job.direct`), nicht ob gerade ein Token da ist — sonst landete ein
  Kapitel aus dem Augenblick vor dem ersten Token auf dem Handy; beim Packen wird die Ablage noch einmal gelesen
  (wer inzwischen „Handy“ wählte, bekommt es aufs Handy). **Der Zugang ist der der Seite** (`drive-token`: Token,
  Ablauf, die Kennung von `Sondra/Lesen/downloads` aus `driveAccessFor` — die Seite kennt „Sondra“, zwei Suchen
  danach könnten zwei anlegen): beim Start, bei An-/Abmelden und Kontowechsel, auf Nachfrage der App
  (`quellen-drive`) und alle 40 Min. **Läuft die Stunde ab, erneuert die App selbst:** das Cookie `sondra_drive` der
  dauerhaften Anmeldung liegt im WebView (`CookieManager`, Pfad `/api/google-token`), die App schickt es mit
  `{action:'refresh'}` an die Funktion der Website (ohne `Origin`, also gleiche Seite) — so geht eine Schlange mit
  dem Handy in der Tasche weiter. Das Token nur im Speicher, nie auf der Platte, im Protokoll oder in `detail`;
  gesendet nur an Googles Drive-Adressen und die eigene Funktion. Ordner werden unter einem Schloss gesucht/angelegt
  (zwei Kapitel eines Titels legten sonst zwei „<Titel>“ an); gleicher Name und gleiche Grösse wird nicht noch einmal
  geschickt. **Ohne Drive kein Ausweichen aufs Handy:** abgemeldet (`linked: false`) scheitert das Kapitel sofort
  (`drive-signin`), ohne Token wartet es („Wartet auf Google Drive“, `drive-wait`, auch in der Meldung) bis 30 Min.,
  lehnt Drive ab (`drive`, mit Grund). Unter „Speichern“ sagt die Zeile es. „Handy und Drive“ und „Nur Handy“
  bleiben, wie sie waren; eine App bis 1.2.17 kennt `direct` nicht und geht den alten Weg. Szenario „quellen“
  (Nachbau lädt selbst in den Drive-Nachbau: ganz, ein Ordner je Titel, nie auf dem Handy, Nachfrage, abgemeldet,
  Drive lehnt ab; die alten Blöcke laufen als 1.2.17). Die Emulator-Probe (`QuellenProbe.directCheck`) lädt ein
  zweites Kapitel mit `direct` gegen einen Drive-Nachbau im Prozess (`DriveDirect.stand`) und fragt **MediaStore**,
  ob etwas in `Download/Sondra/Lesen` steht. Gegen das echte Google und auf einem Telefon ist es nicht gelaufen.
  **Löschen und den Stand prüfen** (5.12.2026, 1.2.19, „Kapitel löschen, auch in Bulk … checken, ob die Status noch
  stimmen, z. B. steht auf Handy, obwohl du nichts hast … Bibliothek aktualisieren, sowie einzelne Kapitel, wo einfach
  Drive checkt“; `lib/quellenCheck.ts`, `MihonFolder.verify`/`driveState`/`delete`): **die Wahrheit des Handys kennt die
  App** (`verify`: MediaStore ab Android 10 — nur Dateien dieser Installation —, davor der Ordner; was die Liste „auf dem
  Handy“ nennt und nicht mehr da ist, ist es nicht mehr und fällt ohne Drive von der Liste; eine fertige Datei, die die
  Liste nicht kennt, wird aufgenommen), **die von Drive die Seite**: sie liest „Sondra/Lesen“ (`readDriveTree` mit
  `make: false` — Prüfen legt nie einen Ordner an; die alten `downloads/downloads/…` zählen mit, `mihonDrivePaths`)
  und gibt der App die Liste (`drive-state`); eine abgeschnittene Liste wird nie benutzt (die App hielte das Fehlende
  für weg). **Was während des Lesens nach Drive kommt, behält seine Marke** (`asOf`, wann die Seite Drive zu lesen
  begann: kam seither etwas nach Drive — `lastInDrive`, auch über `in-drive` — oder wurde der Eintrag seither
  geschrieben, nimmt diese Runde keine Drive-Marke weg; sonst kippte ein laufendes „Alle laden“ beim Öffnen des
  Titels zurück auf „Laden“). Unter „Nur Drive“ nimmt `drive-state` die Handy-Kopie dabei weg wie `in-drive`. **„Bibliothek
  aktualisieren“** unter „Speichern“ prüft alles, **ein Titel prüft sich beim Öffnen einmal selbst**, und der Stand
  eines Kapitels ist ein Menü („✓ Handy und Drive“ — die App nennt `drive` je Kapitel) mit **„In Drive nachsehen“**
  (nur dieser Pfad) und **„Löschen …“**. **Löschen** (einzeln, „Geladene löschen …“ im Kopf, oder **„Kapitel
  auswählen“** mit `useBulkPick` und einer eigenen Leiste: Laden, Gelesen/Ungelesen, Löschen): ein Fenster fragt „Vom
  Handy“ und „Aus Google Drive“; **Drive zuerst**, in Drives Papierkorb (30 Tage), das Cover mit dem letzten Kapitel
  des Titels dort; nur was Drive nahm (oder nie hatte), verliert die Marke „in Drive“. Dann die Handy-Kopien
  (`removeLocal`, das Cover mit dem letzten Kapitel auf dem Handy). Ohne Drive-Anmeldung bleibt Drive, wie es ist,
  und das Fenster sagt es. Gelesen bleibt gelesen (der Stand gehört Titel und Kapitelname). **Nur ab 1.2.19:** die
  App nennt `dir` am Titel und `check` in den Einstellungen; eine ältere zeigt nichts davon (sie antwortete
  `rejected`). Szenario „quellen“ (falscher Stand berichtigt, ohne Ordner anzulegen; ein Kapitel in Drive
  nachgesehen; einzeln aus beiden gelöscht samt Cover; zwei gewählt und vom Handy gelöscht; App 1.2.18 ohne all das).
  Die Emulator-Probe (`QuellenProbe.listCheck`) schreibt eine Datei über MediaStore, lässt `verify` sie aufnehmen,
  löscht sie über `delete` (und fragt MediaStore, ob sie weg ist), löscht eine zweite von Hand und lässt `verify` die
  Liste berichtigen, dann `drive-state` hin und zurück. Gegen das echte Google und auf einem Telefon ist es nicht
  gelaufen. **Bis zehn Seiten je Kapitel** (1.2.19, „damit nicht alle Seiten einzeln geladen werden“): `pages` 1–10
  (`QuellenSettings.MAX_PAGES`). Die Seiten gehen über OkHttps eigene Schlange (`Call.await` reiht ein), und die liess
  ab Werk nur **fünf Anfragen je Host** zu — schon zwei Kapitel zu vier Seiten wurden gebremst, mehr kamen fast einzeln,
  was auch eingestellt war. `NetworkHelper` gibt dem Client deshalb einen `Dispatcher` mit Kapitel × Seiten je Host
  (40) und einen Verbindungsvorrat derselben Grösse; Erweiterungen bauen auf `client.newBuilder()` und erben beides,
  ihre eigenen Ratenbegrenzungen gelten weiter. Die Pille „10“ steht nur, wo die App `check` nennt (vor 1.2.19 kappt
  sie auf 8). Gemessen ist der Gewinn nicht — kein Telefon, keine Zeiten.
  **Eine Adresse öffnet den Titel** (6.12.2026, 1.2.20, „auf mobile direkt von der Adresse ohne laden lesen“;
  `openUrl` in `QuellenBridge.kt`, `AddressPage` in `QuellenView.tsx`): eine http(s)-Adresse im Suchfeld von
  „Quellen“ (`webAddress`, `searchOrOpen`) geht nicht in die Suche, sondern an `open-url`. Die App nimmt die
  installierten Quellen, deren `baseUrl` dieselbe Seite nennt (ohne `www.`/`m.`; nach der Wahl der Sprachen, dann
  `all`/`multi`, höchstens vier), und versucht bei jeder zuerst den Pfad selbst und zwei Elternpfade als Titel
  (`getMangaUpdate`, 30 s, nur mit Namen und Kapiteln; ein Kapitel, dessen `url` oder `getChapterUrl` die Adresse
  ist, wird mitgenannt), dann die Suche der Quelle mit der Adresse und mit den Wörtern des Pfads — genommen wird nur
  ein Treffer mit derselben Adresse, einem Pfad darunter, dem einzigen Treffer der Adresssuche oder genau dem Namen,
  nie ein Näherungstreffer. Höchstens 120 s. Keine Quelle für die Seite: `url-no-source` („keine Erweiterung“, mit
  „In allen Quellen suchen“ und „Zu den Erweiterungen“); nichts gefunden: `url-not-found`. Die Antwort trägt Titel
  und Kapitel wie `manga`, die Seite öffnet sie ohne zweite Anfrage (`preloaded`) und ein genanntes Kapitel sofort im
  Leser, online (`openChapter`). **Teilen aus dem Browser** („In Sondra lesen“, eigener `SEND`-Filter für
  `text/plain` im Manifest): `Bridge.received` nimmt die erste http(s)-Adresse aus dem Text und reicht sie als
  `{link}` über `opened`; `useGlobalIngest` setzt `requestAddress` und `#lesen`, „Lesen“ öffnet „Quellen“ mit ihr.
  Eine App bis 1.2.19 antwortet `rejected`, die Seite sagt „erst ab 1.2.20“; ab 1.2.20 nennt die App `openUrl` in
  den Einstellungen. **Bis acht Kapitel zugleich** (`MAX_CHAPTERS` 8, Pillen 1, 2, 3, 4, 6, 8 nur, wo die App
  `maxChapters` nennt): die Seiten warten als Dateien im Cache, nicht im Speicher; OkHttp darf je Host
  Kapitel × Seiten (80), der Vorrat hält bis zur Hälfte davon untätige Verbindungen. **Gemerktes steht in der
  Bibliothek — nur in der App** („die wo gemerkt sind sollen auf Handy immer in Bibliothek da sein und auf Desktop
  halt nur die wo geladen sind“; `reader/KeptBooks.tsx`): unter der Bibliothek „Gemerkt aus „Quellen““, was nicht
  schon als Serie dort steht (`seriesKey`), mit Cover (eigenes, sonst das der Quelle), „n gelesen“ und „neu“; ein
  Tipp öffnet den Titel in „Quellen“ (`requestBook`). Auf der Website und in der
  Windows-App steht sie nicht in der Bibliothek (lesen liesse sie sich da nicht), seit 1.3.17 aber unter „Quellen“. **Der Leser sagt, dass er je Serie
  einstellt** („Nur diese Serie“ in der Schiene, „Gilt nur für …“ im Blatt, Rücksetzen auf die Vorgabe der Art);
  Zoom wird seit 1.3.5 gemerkt (je Serie und Hand, unten). Szenarien „quellen“ (Adresse eines Kapitels liest genau dieses online, Seite ohne
  Erweiterung, Gemerktes in der Bibliothek, geteilter Link, acht Kapitel; App 1.2.19 ohne all das; Website ohne
  Gemerktes) und „lesen“ (Einstellung bleibt bei der Serie, auch nach dem Neuladen, eine andere Serie unberührt).
  **Nur gegen den Nachbau geprüft:** ob echte Erweiterungen eine Adresse über den Pfad oder die Suche finden, hängt
  von jeder einzelnen ab; Teilen und acht Kapitel sind auf keinem Telefon gelaufen, und der Kotlin-Teil liess sich
  hier nicht bauen (das Gradle-Plugin war nicht erreichbar) — das tut der Workflow „Android“.
  **Lesen in der App blendet alles aus, der Streifen ist eine Strasse** (6.12.2026, 1.2.21: „beim Lesen alles
  ausgeblendet inkl. der Bar ganz oben … am Ende einfach weiterscrollen, als ob das nächste Kapitel drangehängt wär …
  im Fullscreen soll sich der Screen nicht drehen“; `MangaReader.tsx`, `immersive` in `Bridge.java`/`MainActivity`):
  solange der Leser offen ist, bittet die Seite die App um `immersive` — Status- und Navigationsleiste weg
  (`BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`, ein Wischen vom Rand zeigt sie kurz), nach Schatten, Dialog oder
  Erlaubnis wieder weg (`onWindowFocusChanged`), der Grund dahinter schwarz statt Papier; `leaveFullscreen` zeigt die
  Leisten nicht mehr, solange gelesen wird. Eine App bis 1.2.20 antwortet `rejected`, das wird übergangen. Die
  Leiste des Lesers steht beim Öffnen da und geht in der App, sobald gelesen wird (`readingMoved`: eine eigene
  Bewegung des Streifens über 48 px — Finger, Rad, Taste, nicht das Springen zur gemerkten Stelle — oder eine
  umgeblätterte Seite); ein Tipp in die Mitte holt sie. **Vollbild dreht nicht mehr:** `onShowCustomView` setzte
  `SENSOR_LANDSCAPE`, und der Vollbild-Knopf des Lesers ist Element-Vollbild, geht also dort durch — jetzt
  `SCREEN_ORIENTATION_LOCKED` (die Lage, in der das Handy gehalten wird). Der Player bittet für einen Film im
  Querformat weiter selbst um Querformat (`fullscreen-orientation`). **Der Streifen geht ins nächste Kapitel über**
  (`Segment`, `above`/`below`): drei Seiten vor dem Ende wird das nächste Kapitel geöffnet und hängt unter einer
  Naht („Kapitel 13“, `data-seam`) im selben Scroller; seine Seiten kommen über denselben Beobachter
  (`data-below-page`, `fetchPage`/`putSlot` nach Kapitel-Kennung). Passiert die Naht die Leselinie (35 %), wird es
  das gelesene Kapitel, **wie es steht** (`takeBelowRef`, `handoff`): keine neue Öffnung, kein Sprung, kein
  `scrollTo` — das gelesene bleibt darüber stehen (die letzten sechs Bilder, sonst nur seine Höhe), damit sich
  nichts verschiebt; was davor kam, behält nur die Höhe. Vorher wird es als gelesen gespeichert (und an Comick
  gemeldet). Die Effekte, die bei einem Kapitelwechsel alles zurücksetzen (Zoom, Öffnen, Bilder loslassen),
  übergehen eine Übernahme; der letzte Effekt löscht die Marke. Rückwärts in ein früheres Kapitel geht es nicht
  von selbst — dafür bleiben die Kapitelwahl und `[`. Kann das nächste nicht geöffnet werden, steht der Knopf
  „Nächstes Kapitel“ wieder da. Pos1/Ende gehen an Anfang und Ende **dieses** Kapitels. Seitenmodi blätterten
  schon immer ins nächste Kapitel. Szenarien „lesen“ (weitergescrollt: Kapitel 2 ist gewählt, `scrollTop` nicht
  0, Kapitel 1 gelesen, ohne Knopf) und „quellen“ (`immersive` an und aus, Leiste geht beim Lesen). **Auf keinem
  Telefon gelaufen**; ob ein Wisch mit Schwung über die Naht ruckelt, ist nicht gemessen.
  **Der Schieber und seine Lage** (6.12.2026, 1.2.22: „die Slider-Bar geht nicht … optional auf der Seite statt unten“;
  `reader/PageSlider.tsx`, `lib/readerDevice.ts`): das Seitenband ist selbst der Schieber (`role="slider"`,
  `data-page-slider`) — vorher lag ein unsichtbares `<input type=range>` darüber, und in der App sass das Band in der
  Gestenleiste, `readingMoved` blendete die Leiste mitten im Ziehen aus, und im Streifen setzte das Scrollen den Daumen
  zurück. Jetzt fängt er Finger und Maus (`setPointerCapture`), der Daumen folgt, eine Marke sagt „2 / 24“, und der
  Leser hört auf ihn (`onSteer`: solange gezogen wird und 900 ms danach blendet nichts aus). Pfeile, Bild auf/ab (±10),
  Pos1/Ende. **Wo er steht, gehört dem Gerät, nicht der Serie** (`sondra:leser:geraet`, ausserhalb von
  `sondra:lesen:*`: reist nicht mit Drive, liegt nicht unter dem PIN): „Unten“, „Links“, „Rechts“ — seitlich als
  stehende Leiste (`data-side-band`) mit Kapitelpfeilen, die Schiene der Einstellungen weicht auf die andere Seite —
  und **„Vollbild beim Öffnen“** (Element-Vollbild beim Einhängen des Lesers; der Browser kann es ablehnen, dann
  bleibt es still). In der Schiene unter „Auf diesem Gerät, für alle Serien“, am Handy im Blatt. Szenarien „lesen“
  (Klicken, Ziehen mit Marke, Tasten, rechts stehend, senkrecht gezogen, Vollbild beim Wiederöffnen, gemerkt) und
  „quellen“ (in der App bleibt die Leiste beim Ziehen stehen).
  **Die Ränder des Handys** (1.2.22: „es soll dein Handy erkennen und alle Elemente anpassen, dass nichts blocked
  wird“; `noteEdges`/`edges()` in `MainActivity`, `insets` in `Bridge.java`, `applyEdges` in `lib/android.ts`): die
  App misst je Seite Aussparung (`displayCutout`), Gestenbereich (`systemGestures`, oben `tappableElement`) und ein
  Drittel des Eckradius (`RoundedCorner`, ab Android 12), zieht ab, was der Rahmen der App schon freihält, und
  schickt es in CSS-Pixeln (Ereignis `insets`, auch auf Nachfrage). Die Seite setzt `--app-edge-*`; `theme.css` macht
  daraus `--edge-*` = das Grössere von `env(safe-area-inset-*)` und dem Wert der App. **Alles, was am Rand klebt,
  nimmt `var(--edge-*)`, nie `env(safe-area-inset-*)` allein** — Leser (Kapseln, Band, Schiene, Blatt), Player im
  Vollbild, die kleine Leiste des Players, Erinnerungen, Sperre, Blätter in Ordner, Galerie, Quellen, Herunterladen.
  Kein `viewport-fit=cover`. Eine App bis 1.2.21 antwortet `rejected`, dann bleibt es bei `env()`. Szenario „quellen“
  (die nachgebaute App meldet Ränder, nichts liegt darin). **Auf keinem Telefon gelaufen.**
- **PIN-Schutz** (seit 1.3.9 „Sperre“: Umfang, Muster und Sichtschutz siehe dort; 6.12.2026, 1.2.21: „einen PIN-Schutz einrichten, damit die Daten für Merkliste, Lesen und so
  geladen werden dürfen … lokales Passwort … nicht einfach so lesbar und umgehbar … serverless“; `lib/vault.ts`,
  `components/LockScreen.tsx`, `components/PinDialog.tsx`, `main.tsx`): **verschlüsselt, nicht nur gefragt.** Ein
  zufälliger Datenschlüssel (32 Byte) versiegelt jeden geschützten Wert mit XChaCha20-Poly1305
  (`@noble/ciphers`, MIT, exakt festgeschrieben — synchron, damit `localStorage` synchron bleibt); er selbst liegt
  nur eingewickelt da (AES-GCM unter einem Schlüssel aus PBKDF2-SHA-256, 600 000 Runden, eigenes Salz; in
  `sondra:sperre`). PIN und Schlüssel stehen nirgends; der Datenschlüssel lebt im Speicher der Seite vom Entsperren
  bis zum Neuladen. **Wie:** `installVaultShim` legt sich vor allem anderen um `Storage.prototype` (nur für
  `localStorage` und nur für `isGuarded`: Merkliste samt `sqlite_db`, `sondra:lesen:*`, `sondra:comick*`,
  Kalender, Stellen/Marken/Vorspann des Players, Download-Verlauf, neue Folgen, geteilte Teile, das Drive-Token der
  Stunde) — Schreiben versiegelt (`§S1:` + Base64), Lesen öffnet und behält den Klartext im Speicher; ein Wert, der
  versiegelt nicht mehr passt, wirft wie vorher. Die Kopien daneben versiegeln `lesenStore.ts` (IndexedDB und die
  Dateien der Windows-App: `sealText`/`openText`) und `sondraDb.ts` (`Sondra.sqlite` in IndexedDB und in der App:
  `sealBytes`, Kopf `SondraSperre1`; `desktop/durable.mjs` nimmt diesen Kopf neben dem von SQLite an — eine App bis
  1.2.20 lehnt ihn ab, dann bleibt die Kopie in IndexedDB). **`main.tsx` lädt den Rest von Sondra erst nach dem
  PIN** (`import('./App')`): viele Module lesen `localStorage` beim Laden. Vorher steht nur `LockScreen` (Feld,
  „Entsperren“, „PIN vergessen?“; Ziffern-Tastatur, wenn der PIN nur Ziffern ist — das steht als einziges in
  `sondra:sperre`). **Festlegen, ändern, entfernen** unter „Mehr“ → „PIN-Schutz …“ in Merkliste und „Lesen“:
  Festlegen versiegelt sofort alles Vorhandene (`rewriteLocal`, dann `onReseal`: die Kopien werden neu
  geschrieben), Ändern wickelt nur den Schlüssel neu ein, Entfernen (mit PIN) legt alles wieder offen hin.
  „Nach 5 Minuten im Hintergrund wieder sperren“ (aus) lädt die Seite neu (`watchIdleLock`); „Jetzt sperren“
  ebenso — der Schlüssel bleibt bis dahin, sonst schriebe das Speichern beim Verlassen Klartext. **Grenzen, auch in
  der Seite gesagt:** ein kurzer PIN lässt sich mit einer Kopie der Browserdaten offline durchprobieren (sechs
  Ziffern sind eine Million Versuche, PBKDF2 bremst nur); das Warten nach fünf Fehlversuchen (30 s, verdoppelt, bis
  eine Stunde, `sondra:sperre:fehl`) ist Höflichkeit, kein Schloss. Vergessen heisst löschen (`forgetAll`: die
  geschützten Schlüssel und beide IndexedDB-Datenbanken; Drive bringt seine Kopie bei der nächsten Runde zurück).
  **Nicht geschützt** (seit 1.3.10 anders: je Bereich, siehe dort): was in Drive oder Anytype liegt (deren Anmeldung schützt es), der Zwischenspeicher der Cover
  und Kapitelnamen (`sondra-lesen-cache`), die Galerie, die Sitzung, die Einstellungen der Quellen und die Liste
  der geladenen Kapitel in der Android-App. `verify:sperre` (Siegel, Shim, falscher PIN, Warten, manipuliertes
  Siegel, Entfernen), Szenario „sperre“ (roh gelesen: nichts lesbar in `localStorage` und beiden IndexedDB-Kopien;
  nach dem Neuladen nur die Sperre ohne Titel in der Seite; falscher PIN, richtiger PIN, Entfernen, Vergessen).
  Nicht auf einem Telefon und nicht in der Windows-App gelaufen.
  **Wie eine Handy-Sperre** (6.12.2026, 1.2.22: „besser designed, so wie bei Anytype PIN lock … zusätzlich
  Fingerabdruck“; `components/PinPad.tsx`): Punkte und ein rundes Tastenfeld (unten links der Finger, unten rechts
  löschen; Ziffern und Rücktaste auch von der Tastatur), bei bekannter Länge öffnet die letzte Ziffer ohne Knopf — die
  Länge steht deshalb in `sondra:sperre` (`length`, ein PIN aus 1.2.21 lernt sie beim ersten Entsperren). Festlegen
  ebenso: einmal, dann wiederholen; „Stattdessen ein Passwort“ behält das Feld. **Fingerabdruck in der App**
  (`Fingerprint.java`, Brücke `fingerprint`: `state`, `enroll`, `open`, `forget`): ein AES-GCM-Schlüssel im
  Android-Keystore (`sondra-sperre`, nur mit starker Biometrie, jede Nutzung einzeln bestätigt, ungültig sobald ein
  Finger dazukommt) wickelt den Datenschlüssel ein; das Eingewickelte steht in `sondra:sperre` (`bio`), der Schlüssel
  verlässt den Keystore nie. Ab Android 11 (`BiometricPrompt` mit CryptoObject); darunter kein Schalter. Die Sperre
  fragt in der App beim Erscheinen selbst; Abbrechen führt zum PIN, ohne Fehlermeldung. Ein neuer Finger auf dem
  Handy (`invalidated`) löscht die Kopie, die Sperre sagt es. PIN entfernen oder vergessen vergisst auch den
  Keystore-Schlüssel. **Im Browser** ein Passkey des Geräts mit der Erweiterung PRF (HKDF daraus wickelt den
  Schlüssel ein); nur wo der Browser PRF liefert, sonst sagt der Schalter es, und nie auf `127.0.0.1` (die
  Windows-App hat deshalb keinen). Szenario „sperre“ (Tastenfeld, Tastatur, falscher PIN ohne Knopf, Passwort mit
  Feld; eine nachgebaute App: Finger einrichten, abbrechen, beim Start öffnen, neuer Finger, Vergessen beim
  Entfernen). **Der echte Keystore, der Fingerabdruck und Passkeys mit PRF sind auf keinem Gerät gelaufen** — der
  Java-Teil ist gebaut und durch Lint (Workflow „Android“).
  **Am Schreibtisch eigen, mit Formen** (6.12.2026, 1.3.0: „das PIN-Teil nicht wie auf dem Handy auf Desktop … nicht so
  basic … Formen wie Squircles … animiert, so dass es satisfying ist“; `lib/shapes.ts`, `PinPad`, `LockScreen`):
  `usePinDesk` = `(pointer: fine) and (min-width: 640px)` — die Hand entscheidet, nicht die Breite allein. Am
  Schreibtisch ein grosses Squircle-Feld je Ziffer mit Schreibmarke (`data-pin-desk`, `data-pin-slots`; Rand in `line`, Lc ≥ 15 gegen
  die Seite in beiden Themen — die Tönung allein mass im dunklen 0 —, das nächste Feld mit Rand in Tinte), darunter zwei
  Reihen Tasten (1–5 und löschen, 6–0 und Finger), die beim Tippen auf der Tastatur mitdrücken; die Sperre ist
  zweigeteilt: links ein Bild aus drei Formen, das mit jeder Ziffer wechselt und sich dreht (`LockArt`), Wortmarke und
  ein Satz, was verschlüsselt ist; rechts die Felder. Am Handy das Tastenfeld mit Squircle-Tasten, die beim Drücken ihre
  eigene Form (`KEY_SHAPES`) annehmen und sich mit Tinte füllen; die Punkte sind Formen. Alle Formen sind Polygone mit
  60 Punkten im selben Winkel (gleiten in jedem Browser ineinander, `d:` täte es in Safari nicht), die Form liegt auf
  einem inneren Span (der Fokusring bleibt). Falsch schüttelt, richtig dreht die Formen auf und hebt die Sperre weg,
  dann erst `onOpen` (650 ms; ohne Bewegung sofort). Die Feder (`--ease-spring`) gibt es nur hier (DESIGN.md, „Die
  Formen der Sperre“); seit 1.3.2 stehen die Formen auch als stilles Zeichen in Merkliste, „Lesen“ und
  Herunterladen (DESIGN.md, „Wo die Formen sonst stehen“). Szenario „sperre“ (Felder am Schreibtisch, Tastenfeld schmal, Polygone mit 60 Punkten).
- **Einstellungen** (6.12.2026, 1.2.23: „Einstellungen, wo nicht Tab sind … Google Drive, PIN und so weiter“;
  `components/Settings.tsx`): ein Fenster, **kein Reiter** — das Zahnrad rechts in der Kopfzeile
  (`SettingsButton`, `data-settings-button`, hält das Fenster; `SettingsDialog.tsx` wird erst beim ersten Öffnen
  geholt und eingehängt, danach bleibt es — der erste Besuch eines Handys zahlt nichts dafür, und vorher steht kein
  zweites `[data-pin-dialog]` im DOM), „Einstellungen“ in der Fusszeile und `openSettings()`
  (Ereignis `sondra:einstellungen`). Teile, getrennt mit Linie und Luft: Darstellung und Gefühl (Erscheinungsbild als
  Pillen, Vibration), Google Drive (Stand, Anmelden/Trennen, die drei Schalter, „Ordner, Projekte und Übertragungen …“
  öffnet das Drive-Fenster; der Satz auf `panel-cool`), PIN-Schutz (`PinSettings` — derselbe Inhalt wie `PinDialog`,
  der ihn nur umrahmt; weggelegt fällt er auf den ersten Schritt zurück, sonst hörte ein halbes Tastenfeld weiter auf
  Ziffern), Lesen auf diesem Gerät (Seitenleiste, Vollbild beim Öffnen), Abspielen und Herunterladen (Beim Minimieren
  pausieren, Klang nach dem Download, Sitzung behalten, Meldungen aufs Handy), Über Sondra. **Neu als Einstellung ist
  nur die Vibration;** alles andere schreibt dieselben Schlüssel wie bisher und steht weiter dort, wo es wirkt.
  **Vibration** (`lib/haptics.ts`, `haptic(kind)`: `tap`, `tick`, `toggle-on`/`-off`, `long`, `success`, `error`):
  Taste des PIN-Felds (`tap`), löschen (`tick`), falscher PIN und zwei ungleiche Eingaben (`error`), Entsperren und
  Festlegen (`success`), jeder `Toggle` und jede Pille der Einstellungen, jede Seite, die der Finger auf dem
  Seitenschieber überstreicht (nicht das Aufsetzen), langes Drücken im Ordner (`long`), Antippen beim Auswählen mit dem
  Finger (Ordner, `BulkEdit`), +1 in Merkliste (die letzte Folge `success`) und „Lesen“, Doppeltipp im Player, ein
  fertiger Download. In der App geht es über die Brücke (`haptic`, ohne Antwort, `sendToApp`) an
  `View.performHapticFeedback` — die Rückmeldung des Systems, die der Einstellung „Berührungsrückmeldung“ des Handys
  folgt (`SEGMENT_TICK`, `TOGGLE_ON/OFF` ab Android 14, `CONFIRM`/`REJECT` ab 11, darunter `CLOCK_TICK`,
  `VIRTUAL_KEY`, `LONG_PRESS`); im Browser `navigator.vibrate`, nur mit Finger (`pointer: coarse`) — Computer und
  iPhone haben keine, das Fenster sagt es statt eines toten Schalters. Zwei Stösse in 25 ms sind einer.
  `sondra:vibration` (`off`), Vorgabe an; der Schalter bestätigt das Einschalten mit einem Antippen. Eine App bis
  1.2.22 antwortet `rejected` und bleibt still. Szenario „einstellungen“ (Zahnrad, Fusszeile, Thema, Leser,
  PIN festlegen und entfernen, halbe Eingabe verworfen; eine nachgebaute App zählt die Stösse und schweigt, wenn
  Vibration aus ist). **Auf keinem Telefon gespürt** — der Java-Teil ist gebaut und durch Lint.
- **1.3.1** (9.12.2026; Szenarien „lesen-neu“, „sperre-geraete“, „einstellungen“, „quellen“):
  **„Lesen“ liest „Sondra/Lesen“ in Drive von selbst**, sobald Drive verbunden ist und keine andere Quelle
  gemerkt ist. **„Aktualisieren“** (`data-lesen-refresh`) liest die Quelle neu, ohne die Bibliothek auszublenden:
  sie bleibt stehen und bekommt dazu, was neu ist. **Neue Kapitel** (`lib/newChapters.ts`,
  `reader/NewChapters.tsx`, `sondra:lesen:neu`): was ein Lesen mehr fand als das vorige (`chaptersAdded`), steht
  als Liste „Neue Kapitel“ (Knopf mit Zahl unter „Lesen“, `data-new-chapters`) mit Serie, Kapitel und wann;
  gelesen fällt es heraus. **Zoom im Leser** (`lib/readerZoom.ts`): zwei Finger zoomen Streifen und Seite, die
  Stufe steht als Pille („250 %“). **Was gezeichnet wird, folgt der Hand direkt** — ein Transform am Element
  (`column` im Streifen, `pageLayer` in Seiten), keine Darstellung durch React dazwischen; React erfährt den Zoom erst
  beim Loslassen (`commit`: im Streifen Breite und Scroll in einem Zug, `flushSync`, die Seite unter der Hand bleibt,
  wo sie gezeichnet war). Vorher änderte jede Bewegung die Breite der Spalte, jedes Bild wurde neu gesetzt und der
  Scroll kam ein Bild später nach — „sehr verbuggt“. Zwei Finger ziehen das Bild auch mit (die Mitte zwischen ihnen),
  über 25 %/400 % hinaus mit Widerstand und beim Loslassen zurückfedernd, nahe 100 % rastet es ein; ein Zug mit einem
  Finger am vergrösserten Bild läuft kurz nach. Hat der Browser schon zu scrollen begonnen (`cancelable` falsch),
  zoomen die Finger nur. Zweimal tippen (Streifen und Seite, in der Seite nicht auf den Rändern zum Blättern)
  vergrössert oder geht auf 100 % zurück. „+“, „−“, „0“ und ein Doppelklick gleiten (220 ms, Kurve wie
  `--ease-settle`, nicht bei weniger Bewegung); das Mausrad und die Finger gleiten nie. Szenario „lesen-neu“ (Anker
  unter den Fingern, Bild wächst schon während der Geste, kein Transform bleibt hängen, Federn bei 400 %, Seite:
  zoomen und mitziehen, kein Umblättern, Doppeltipp). Die Formen in den Einstellungen **drehen sich nicht mehr**
  (Wunsch vom 9.12.2026); sie neigen sich zum Zeiger, geben beim Drücken nach, und jede Wahl im Teil gibt dem Bild
  einen Schlag (`PartArt`, `beat`). **Einstellungen je Hand** (`Hand` = `desk`/`phone` in `lib/readerDevice.ts`): was eine neue
  Serie bekommt, steht je Art und je Hand (`PRESETS_BUILT_IN`, eigene in `sondra:lesen:arten`), unter
  Einstellungen → Lesen → „So beginnt eine neue Serie“; eine Serie, deren Art Sondra erkannte
  (`kindFromPages`, ab zwei Seiten, gemerkt in `sondra:lesen:arten-erkannt`), beginnt so. **„Laden“ im Leser**
  (`MangaRoot.keep`, nur für Kapitel aus einer Quelle der Android-App): dieses, die nächsten vier oder alles
  Ungelesene ab hier in die Schlange. **PIN auf allen Geräten** (`lib/vaultShare.ts`,
  `PinShareLine.tsx`): wahlweise „Nur auf diesem Gerät“ oder „Auf allen Geräten“; dann liegt der
  **eingewickelte** Datenschlüssel (nie der PIN) in `Sondra/Sperre/Sondra-Sperre.json` (`mode`
  `pin`/`local`/`removed`, `at`). Ein anderes Gerät desselben Kontos sieht eine Zeile „Übernehmen …“ und braucht
  einmal den PIN; ein geänderter PIN gilt dort bei der nächsten Prüfung (alle 20 Min. und beim Zurückkommen), ein
  entfernter ebenso. Was ein Gerät hat, steht in seinen signierten `caps` (`pin`, `pin-off`, `pin-shared`).
  **Einstellungen neu** (`SettingsDialog.tsx`, im Stil der Sperre: je Teil ein Bild aus drei Formen, links die
  Liste, am Handy erst die Liste): dazu **Geräte** (dieses Gerät mit Namen und PIN-Stand, die anderen mit
  „offen“, gesehen und PIN, Entfernen nur für nicht offene) und die **Vibrations-Demo** (bis 1.3.17 `VibrationDemo.tsx`, s. 1.3.18:
  drei kleine Animationen, die Stösse genau auf ihren Schlägen). **Schnee** (`lib/snow.ts`, `Snow.tsx`,
  `sondra:schnee`: Dezember — die Vorgabe —, Immer, Aus): ein Canvas über allem, das keinen Klick fängt, ruht im
  Hintergrund und bei ruhiger Bewegung (ab 16.12.2026 erweitert auf sieben **Festtage**, s. unter 1.3.5). **„Was ist neu“** neu gestaltet (`WhatsNew.tsx`): Kopf mit den Formen,
  Suche, Pillen je Linie, die zwei neuesten offen, ältere gefaltet. **Nicht gelaufen:** gegen echtes Google
  Drive (Galerie, PIN über Geräte, „Sondra/Lesen“), auf einem Telefon (Pinch nur per CDP nachgestellt, nie in einem
  echten WebView; Vibrationen gespürt), „Laden“ im Leser gegen echte Erweiterungen.
- **1.3.2** (10.12.2026; Szenarien „profile“, „lesen-neu“, „einstellungen“): **Profile** (`lib/profiles.ts`,
  `lib/profilesDrive.ts`, `components/Profiles.tsx`; Wunsch: „Profile für Lesen und Merkliste … falls du Mangas hast, wo
  du in der Schule nicht lesen kannst … 1 Main, wo nie gelöscht werden kann … separater Lesezustand oder gleich wie
  Main … mehrere auswählen, hinzufügen und entfernen“). **Ein Profil ist eine Ansicht, keine zweite Liste:** je Teil
  (`merk`, `lesen`) ein `scope` `{mode: all | only | except, ids, state: main | own}`. Die Liste selbst bleibt ganz
  (Abgleich, Export, Anytype sehen alles); was gezeigt wird, geht durch `merkView`/`useMerkView` (Merkliste,
  Startseite, Kalender, Ordner, Player-Haken, neue Folgen, Galerie-Cover, Einordnen) bzw. `shows(profile.lesen, …)`
  (Bibliothek, Gemerktes, neue Kapitel; Verlauf, Statistik und Würfeln rechnen über die gefilterte Bibliothek).
  **Eigener Stand:** in der Merkliste eine Auflage je Profil über `updateMerkItem` (beim Umstellen mit dem Stand des
  Hauptprofils gefüllt), in „Lesen“ ein Vorsatz `@<id>@` vor dem Schlüssel der Stände (`standPrefix`). Gespeichert in
  `sondra:profile` (unter dem PIN) und in Drive `Sondra/Profile/Sondra-Profile.json` — die Serien dort nur mit Kennung,
  nie mit Namen; zusammengeführt je Profil nach `updatedAt`. **Welches gilt, ist Sache des Geräts**
  (`sondra:profil:aktiv`), ein neues Gerät beginnt im Hauptprofil. Das Hauptprofil zeigt immer alles und lässt sich
  nicht löschen; wird ein Profil gelöscht, das gerade gilt, geht das Gerät ins Hauptprofil. **„Nur mit PIN zum
  Hauptprofil“** (nur mit PIN): in einem anderen Profil verlangt **jeder** Wechsel den PIN (`unlock`), und die
  Einstellungen zeigen dort nur die Profile zum Wechseln (`useProfilesLocked`, `data-profile-locked`) — kein „Alles“,
  keine Auswahl, kein Löschen, kein neues Profil, und in der Auswahl der Seite kein „Zu Profil“, nur „Aus … nehmen“;
  sonst holte jede dieser Handlungen die versteckten Serien ohne PIN zurück. **Grenze, gesagt:** die Datei in Drive ist
  nicht unterschrieben; wer das Konto hat, kann sie ändern. **Mehrere auf einmal:** `ProfileBulk` in der Leiste von
  `BulkEdit` beider Seiten; in den Einstellungen `SeriesPicker` mit Häkchen. **Die Häkchen sind Knöpfe mit
  `role="checkbox"`, keine `<input type=checkbox>`:** im Fenster der Einstellungen (`onClickCapture` für den Schlag des
  Bildes) kam `onChange` eines echten Kästchens nie an. Je Profil „Cover zeigen“ (`useCoversShown`, aus = Name auf der
  Kachel). **Datum je Kapitel** (`lib/chapterDates.ts`): „hinzugefügt heute“, „hinzugefügt 3. Dez.“ — die Zeit der
  Datei (Drive `modifiedTime`, `lastModified` auf dem Gerät, `QKept.at` aus „Quellen“), nie als Erscheinungstag
  ausgegeben; gemerkt in `sondra-lesen-cache` (Version 2, `dates`), ein gemerkter Scan ohne Daten wird neu gelesen.
  **Formen** (`ShapeArt`, `ShapeMark`) im Kopf von Merkliste, „Lesen“, Herunterladen und an ihren Überschriften, still.
  **Einstellungen** wechseln ihre Teile ohne Drehung (`part-in`). **Schneller:** der Schnee zeichnet über WAAPI auf dem
  Compositor (Leerlauf am gedrosselten Handy 45 % → 0,4 % Rechenzeit, Scrollen 59 % → rund 16 %), die Bilder der
  Einstellungen rechnen nur sichtbar. Merkliste und „Lesen“ mit 200 Einträgen: gemessen gleich schnell wie 1.3.1 (das
  Scrollen kostet Malen der Kacheln, nicht die Formen — ohne Schatten, `clip-path` und Animationen gleich). Die Sperre
  ist nicht gemessen. **Nicht gelaufen:** gegen echtes Google Drive (Profile über Geräte), auf einem Telefon, die
  Kapitel-Daten aus einem echten Geräte-Ordner.
- **1.3.3** (11.12.2026; Szenarien „lesen“ (Archiv von Hand, nach dem Neuladen, Zurückholen), „lesen-neu“, „quellen“ (nichts doppelt in der Schlange), „merkliste“, „einstellungen“; `verify:lesen-drive`: Archiv und Sendetag in `extra_json` der Merkliste):
  **Galerie ohne Kopien** (`lib/galleryDrive.ts`, `lib/md5.ts`): ein Bild, das hier und in Drive lag, stand zweimal da;
  jetzt wird am Inhalt verglichen (Drives `md5Checksum` gegen die MD5 der Bytes hier, `oneOfEach`), und eine Runde
  legt Doppelte zusammen. **Leser-Zoom am Handy** (`MangaReader.tsx`): jede Fingerbewegung wird höchstens einmal je
  Bild gezeichnet (`requestAnimationFrame`, `paint`/`draw`), `touchstart` ist nicht passiv, `will-change` nur bei
  grobem Zeiger. **„Lesen“ merkt die Stelle** (`lib/lesenPlace.ts`, `sondra:lesestelle`, unter dem PIN): offene
  Serie, Scrollhöhe und ob der Leser offen war; wer den Reiter verlässt oder neu lädt, steht wieder dort — ein offener
  Leser geht im zuletzt gelesenen Kapitel auf (die Seite ist dessen Stand), ein geschlossener bleibt zu. Gesucht wird
  in der Bibliothek des Profils, das gilt (`useLayoutEffect`, vor dem ersten Bild): eine Serie, die es verbirgt, geht
  nie wieder auf. **„Neue Kapitel“ wie Mihon** (`reader/NewChapters.tsx`, `lib/newChapters.ts`): nach Tag
  gruppiert, je Zeile Cover (`SeriesThumb` bzw. das Bild der Quelle), Serie, Kapitel, „erschienen …“ (Datum der
  Quelle) oder „gefunden …“, Zustand (gelesen, geladen, wird geladen, online), ein Tipp liest. **Von selbst laden**
  (nur App, `takeArrived` in `lib/quellenLibrary.ts`, Schalter `autoDownload`, an): was eine Runde der Suche nach
  neuen Kapiteln gemerkter Titel findet und weder gelesen noch auf dem Handy oder in Drive ist, geht in die Schlange
  — mit der Ablage aus „Speichern“ (`directToDrive`), danach `noteBookChapters` mit `queued`. Im Hintergrund der
  Runde: die Meldung „neues Kapitel“ wartet nicht auf die Schlange. **„Alle neuen laden“** (`loadAllNew`, Knopf
  `data-load-all-new` im Fenster „Neue Kapitel“, nur App, Wunsch vom 11.12.2026): je Titel die Kapitelliste neu
  gefragt (mit `memo`), dann alles aus der Liste — und bei Titeln mit `fresh`, die die Liste nicht nennt, die
  neuesten `fresh` — was weder gelesen noch auf dem Handy noch in Drive noch schon eingereiht ist, älteste zuerst in
  die Schlange (`markQueued`); auch mit „von selbst laden“ aus. Ein Kapitel, das schon in der Schlange steht
  (`queued` in `sondra:lesen:neu`), wird nie ein zweites Mal geschickt — auch nicht von der Runde selbst. „Neue
  Kapitel“ steht in der App auch ohne offene Bibliothek, sobald die Liste etwas hält. **`MoreMenu`** setzt einen
  Platz nur, wenn er sich ändert, und legt ein Menü, das weder darüber noch darunter passt, so tief, wie es passt —
  vorher ein Absturz (React #185) am Handy, sobald „Mehr“ in „Lesen“ höher als der Platz wurde. **Archiv** (`lib/archive.ts`,
  `components/ArchiveRules.tsx`, `sondra:archiv` unter dem PIN): je Teil (`merk`, `lesen`) Regeln — fertig nach n
  Tagen (oder sofort), abgebrochen nach n Tagen, nicht angefasst seit n Tagen; `archive: {state: in|out, at}` an der
  Serie (Merkliste: am Eintrag, reist mit JSON, Anytype und — seit 1.3.3 auch der Sendetag `airing`, der dort bis dahin fehlte — in `merkliste_items.extra_json`, der letzten Spalte, damit ältere Dateien und Leser nicht verrutschen;
  „Lesen“: in `SeriesPrefs`, in SQLite über `extra_json`). Von Hand archiviert gilt immer; „Zurückholen“ setzt
  `out`, und eine Regel greift erst wieder, wenn danach etwas geschah (`archivedBy`). Archiviertes bleibt gespeichert
  und im Abgleich, steht nur nicht in der Liste, sondern unter der Pille „Archiv“. **Kopf und Leiste neu** (DESIGN.md,
  „Der Kopf einer Liste“). **Einstellungen des Herunterladens** in fünf Teilen (Wohin, Datei, Sprache, Danach,
  Rechner; `SETTINGS_PARTS` in `DownloaderPanel.tsx`), „Ändern“ in der Zeile „Wohin die Datei geht“ öffnet „Wohin“.
  **Vibrations-Demo neu** (bis 1.3.17; s. 1.3.18): vier Szenen (Hüpfen: tap, tap, tick; Drehen: sechs tick, dann
  toggle-on; Einrasten: long, success; Daneben: tap, error) je mit eigener Bühne, Zeitleiste mit einem Punkt je Stoss,
  dazu „Selbst ausprobieren“: Drehknopf (`role="slider"`, zwölf Rasten, ein tick je Raste, magnetisch, Pfeiltasten)
  und „Gedrückt halten“ (tap, nach 900 ms success; früher losgelassen toggle-off). **Nicht gelaufen:** auf einem
  Telefon (Zoom, Vibration gespürt), gegen echtes Google Drive (Galerie-Abgleich), das Laden von selbst gegen echte
  Erweiterungen.
- **1.3.4** (14.12.2026; Szenarien „galerie“, „lesen-neu“, „quellen“, „merkliste“, „lesen“, „wrapped“;
  `verify:wrapped`, `verify:reader`): **Die Galerie ist auf jedem Gerät dieselbe** (`lib/galleryDrive.ts`,
  Wunsch: „alle Geräte das selbe sehen … reloaden … keine doppelt … zeigt nicht immer alle an“): nicht nur
  „Screenshots“, **jeder eigene Ordner** liegt in Drive (`Sondra/Dateien/Bilder/<Name>`); Anlegen, Umbenennen,
  Entfernen und Verschieben gehen mit. Ordner eines Geräts (Handle) bleiben auf ihrem Gerät. Eine Runde erneuert
  die Stunde still (`ready()`) und sagt, wenn Drive einen Klick will (`wantsSignIn`) — vorher lief nach einer
  Stunde nichts mehr, und jedes Gerät zeigte, was es zufällig hatte. **„Aktualisieren“** fragt sofort; Doppelte
  am Inhalt (MD5) wie seit 1.3.3. Drei Ansichten (`data-gallery-mode`: Reihen, Raster, Liste; `sondra:galerie:ansicht`).
  **„Neu“ in „Lesen“** (`splitNew`, `weekStart`, `markNewSeen` in `lib/newChapters.ts`; `reader/NewChapters.tsx`):
  „Neu“ = erschienen seit Montag dieser Woche (Datum der Quelle, sonst gefunden), weder gelesen noch geladen;
  „Neu geladen“ = diese Woche geladen und nicht gelesen; Älteres eingeklappt. „Gesehen“ (`seen`, je Gruppe oder
  alle) nimmt es aus der Zahl, ohne es gelesen zu machen; Gesehenes steht eingeklappt darunter. Eine Zeile je
  Serie und Tag statt je Kapitel. Gemessen (400 Einträge, CPU 4× gedrosselt, Playwright): Öffnen 623 → 253 ms,
  Knoten 3 272 → 599 (Scrollen nicht gemessen). **Vier Ansichten** in Merkliste und „Lesen“ (`MerkView`, `ViewChoice` in
  `MerkParts.tsx`, `LibraryLayout`): Poster, Kompakt (`data-merk-compact`, `data-lesen-compact`), Liste, Tabelle
  (`MerkTable`, `LesenTable`; Spaltenkopf sortiert, zweiter Klick dreht um, `aria-sort`). **Sondra Wrapped**
  (`lib/wrapped.ts`, `components/wrapped/`): ein Jahresrückblick aus dem, was auf dem Gerät liegt — Merkliste
  (`history`, `yearRecap`), Stände von „Lesen“ (nur fertig gelesene Kapitel mit Tag), Downloads
  (`sondra:wrapped:zahlen`, gezählt in `recordDownload` erst seit 1.3.4 — `since` merkt den Anfang, und Wrapped sagt dann „seit 14. Dez.“ statt das Jahr zu behaupten), Screenshots der Galerie; nach dem Profil, das gilt.
  **Verfügbar vom 1. Januar bis 7. Februar** (`wrappedWindow`) für das Jahr davor: dann eine Zeile auf der Startseite
  (`WrappedBanner`) und ein Knopf unter Einstellungen → Über Sondra, sonst dort „ab dem 1. Januar verfügbar“.
  Szenen auf einem Canvas in 1080 × 1920 (`scenes.ts`), dasselbe für Bildschirm, Bilder (PNG je Szene, als ZIP
  über `saveBytes`) und Video (`captureStream` + MediaRecorder, MP4 wo der Browser es schreibt, sonst WebM).
  Nichts verlässt das Gerät. **Ohne Unschärfe beim Scrollen:** die klebende Kopfzeile (`AppShell.tsx`) und die Bewertungsmarke auf den Postern von Merkliste und „Lesen“ trugen `backdrop-blur` über einer zu 95 % bzw. 85 % deckenden Fläche — kaum zu sehen, aber bei jedem gescrollten Bild neu gerechnet; jetzt deckend ohne Unschärfe. Gemessen ist dieser Teil nicht (diese Umgebung zeichnet ohne Grafikkarte). **Lange Listen scrollen leichter**
  (gemessen: Merkliste mit 300 Serien, CPU 4× gedrosselt, 40 Bilder zu 120 px, Median je Bild, je zwei Läufe):
  Poster 55–80 → 29–41 ms, Kompakt 51–84 → 30–43, Liste 30–53 → 18–41, Tabelle 37–71 → 19–45; zur Tabelle wechseln
  650–1100 → 260–510 ms. Drei Dinge: **jede Kachel** (`Pickable`, also Poster und Kompakt in Merkliste und „Lesen“)
  trägt `cv-pick` (`content-visibility: auto`, `contain-intrinsic-size: auto 280px`, `overflow-clip-margin: 24px` —
  sonst schnitte die Eindämmung den Auswahlring ab), **Listenzeilen** `cv-line`; **Tabellen** zeichnen ihre Zeilen in
  Schritten zu 60 (`useGrowingRows`, `MoreRows` in `MerkParts.tsx`: eine Tabellenzeile kann ihr Zeichnen nicht
  aussetzen, der nächste Schritt kommt 900 px vor dem Ende von selbst; Sortieren und Strg+A gehen über die Daten);
  **der Schnee hält still, solange gescrollt wird** (`Snow.tsx`, eine Viertelsekunde nach dem letzten Scrollen geht er
  weiter): seine Animationen kosteten trotz Compositor je Bild einen Stil-Durchgang aller Flocken, 20–30 ms je Bild am
  gedrosselten Handy. Ungedrosselt und 2× gedrosselt liegt danach jede der vier Ansichten im Median bei 17 ms je
  Bild (p90 bis 27 ms bei Poster 2×), also bei 60 Bildern je Sekunde. **Nicht gelaufen:** gegen echtes Google Drive (Galerie über Geräte), auf einem
  Telefon, das Video im Android-WebView (ob MediaRecorder dort ein Canvas aufnimmt, ist offen).
- **1.3.5** (15.12.2026; Szenarien „lesen“, „lesen-neu“, „galerie“, „merkliste“, „wrapped“, „einstellungen“,
  „quellen“; `verify:lesen-drive`, `verify:wrapped`): **Leser-Vorgaben je Hand** (`lib/mangaSeries.ts`): am Handy gilt
  nur `reader.phone`, nie die Einstellung des Schreibtischs (vorher borgte das Handy sie); Drive führt `desk` und
  `phone` getrennt zusammen (`mergeSeriesReader` in `mangaSeries.ts`, aufgerufen aus `lesenMerge.ts`, je Hand die spätere), und eine Serie ohne erkannte
  Art nimmt die Vorgabe „Nicht erkannt“ (`PresetKind` `other`). **Der Zoom bleibt** (Wunsch: „pro Gerät merken … auch der Zoom“):
  `ReaderSettings.zoom`, je Serie und Hand wie Ansicht und Breite (nie in der allgemeinen Einstellung oder einer
  Vorgabe der Art); geschrieben 600 ms nachdem die Hand losliess (`keepZoom` nach `commit`), 100 % heisst „nichts
  gemerkt“; ein neues Kapitel und ein Wechsel der Ansicht beginnen beim gemerkten Zoom statt bei 100 %. Zoom allein
  macht eine Serie nicht „eigen“ (`readsOwnWay`), und „Zurück zur Vorgabe“ lässt ihn stehen. **Der Leser** (`MangaReader.tsx`): die Schiene trägt
  nur, was der Serie gehört (oben „Diese Serie“), als Squircles, die gewählte Wahl in ihrer eigenen Form (Sprache der
  Sperre, Wunsch: „im neuen Stil wo die Einstellungen und Lockscreen hat“); „Mehr“ am Fuss öffnet daneben alle
  Leseeinstellungen (`data-reader-panel`, Klick daneben und Escape schliessen nur das Feld; am Handy das Blatt) als
  Bildkacheln (`reader/ReadChoices.tsx`, `TileChoice`, `role="radiogroup"`, statische SVG auf der Bühne) in „Nur diese
  Serie“ und „Auf diesem Gerät, für alle Serien“ (Seitenleiste, Vollbild beim Öffnen). Dieselben Kacheln unter
  Einstellungen → Lesen (Wunsch: „in den main Einstellungen hässlich“): Seitenleiste als Bilder, die Vorgaben je Art als
  einklappbare Zeilen mit Vorschau und Beschreibung (`KindPreset`, `data-kind-toggle`, eine offen), Computer/Handy als
  Umschalter; Kapseln deckend `bg-canvas` ohne
  Unschärfe; das Band ohne das Wort „Seite“, die Zahl daneben, höchstens 560 px. **„Als Kacheln“** (`KachelFrame` in
  `MerkParts.tsx`, `MerkKachel`, `SeriesKachel`; `data-merk-tiles`, `data-lesen-tiles`): 4:5, Cover über die ganze
  Kachel, Stand als Marke oben, eine Platte mit Name, Stand, +1 und Balken — die Platte lässt Tipps zur Kachel durch
  (`pointer-events-none`, nur +1 nimmt sie); alle Serien zusammen, ohne Regale. **Galerie:** Drive kann zwei
  gleichnamige Ordner „Bilder“ halten (zwei Geräte legten sie zugleich an); `tree` liest jetzt alle (`allFoldersAt`),
  und ein Bild zählt nach Endung oder `image/*` (`isDrivePicture`, auch ohne Endung). Keine Tagesgruppen mehr; Datum,
  Grösse, Abmessungen, Ordner stehen im Betrachter unter „Infos“ (`FileInfo`, Taste I, gemerkt in
  `sondra:galerie:infos`; am Handy ein Blatt). **Tagebuch für Wrapped** (`lib/wrappedLog.ts`,
  `sondra:lesen:tagebuch`, reist wie die Stände von „Lesen“, unter dem PIN): je Gerät festgehalten, wann eine Folge
  gesehen (`updateMerkItem`; mehr als drei auf einmal gelten als Nachtrag und zählen nicht), ein Kapitel fertig
  gelesen, etwas geladen oder ein Screenshot gemacht wurde; drei Jahre. Wrapped nimmt die Vereinigung aus Tagebuch und
  den alten Quellen — so zählen auch entfernte Serien, gelöschte Bilder und Downloads vor 1.3.4. Schalter und
  „Festgehaltenes löschen“ unter Einstellungen → Über Sondra (`sondra:wrapped:aus`). Seit 1.3.8 ist das Tagebuch auf
  allen Geräten dasselbe (unten, „Gleich auf jedem Gerät“); der Verlauf der Merkliste wird über Geräte weiter als
  ganzer Eintrag zusammengeführt. **Jede Szene
  mit eigener Bewegung** (`scenes.ts`): Filmstreifen, aufgefächerte Seiten, Ziffernrad, Kette, Uhrzeiger, Konfetti;
  vier Übergänge im Wechsel. Zahlen passen in ihre Form (`fittedSize` in `scenes.ts`: eine Zahl in Courier wird bis zur
  Breite ihrer Form verkleinert, nie mit „…“ gekürzt; geprüft mit sechsstelligen Werten im Bild, nicht im Szenario). **Wrapped endet mit einer Zusammenfassung** (`wrapped/WrappedSummary.tsx`,
  `data-wrapped-summary`): nach der letzten Szene (von selbst oder mit →) alle Zahlen auf einer Seite in DOM statt Canvas
  (Folgen, Sehzeit, Kapitel, Seiten, Tage, am Stück, Downloads, Bilder), stärkster Monat und Tag, der Typ, die
  meistgeschauten Serien und Manga; ← geht zur letzten Szene, „Noch einmal ansehen“ an den Anfang. Die Endkarte im Bild
  nennt dazu Seiten und Tage. **Nicht gelaufen:** gegen echtes Google Drive (doppelte Ordner, Leser-Vorgaben über
  Geräte), auf einem Telefon.
  **Wrapped, nachgebessert** („Progressbar verbuggt, Übergänge nicht smooth“): jedes Segment der Leiste wird in jedem
  Bild gesetzt (`data-wrapped-segment`; vorher blieb nach ← das verlassene halb voll), Halten über 280 ms hält nur an
  und blättert nicht (`TAP_MS`), ein Tipp geht genau eine Szene weiter. Die Szenen **kreuzen sich** auf dem Canvas
  (`drawCrossing`, `CROSSING` 0,8 s): die alte läuft weiter und dunkelt ab, die neue kommt durch eine Maske — vier im
  Wechsel (Squircle-Raster, Form, Blatt von unten, Iris) —, statt einer Akzentfläche, die das ganze Bild füllte
  (gemessen: Akzentanteil 0,84 → unter 0,1). Zusammenfassung und Neubeginn blenden ein (`wrapped-in`). **Das
  Sondra-Zeichen** (`logo` in `scenes.ts`: die fünf Balken, die beim Ankommen auseinandergleiten) steht in der ersten
  Szene, oben links in jeder und auf der Endkarte; die Zusammenfassung trägt es im Kopf. Szenario „wrapped“ (Leiste
  nach ←, Halten, Tipp, kein Farbblitz — alle vier scheiterten vor der Änderung).
  **Der Leser, flüssiger und mit mehr** („der Reader braucht mehr Funktionen und mach es smoother“): Seiten werden vor
  dem Zeigen dekodiert (`decode()` in `fetchPage`, `decoding="async"`) und blenden ein (`page-in`, 180 ms, nur
  Deckkraft); was im selben Bild ankommt, geht mit **einem** Render hinein (`arriving`, je Kapitel). **Im Seitenmodus
  wischt der Finger** (`swipe`, nur Touch und bei 100 %): die Seite folgt ihm, ab einem Fünftel der Breite oder mit
  Schwung blättert sie, sonst federt sie zurück; jede neue Seite gleitet aus der Richtung herein, in die geblättert
  wurde (`shownBefore`, WAAPI, nicht beim Ziehen am Schieber, nicht bei ruhiger Bewegung). **Neu, alles je Gerät**
  (`sondra:leser:geraet`, `ReaderComfort.tsx`, im Feld des Lesers und unter Einstellungen → Lesen): „Bildschirm bleibt
  an“ (an; `holdScreenAwake`, beim Zurückkommen neu erbeten), „Abdunkeln“ 0–70 % und „Warmes Licht“ (eine Schicht
  über den Seiten, `data-reader-shade`, ohne z-index, sonst multiplizierte „warm“ mit nichts), „Abstand zwischen den
  Seiten“ (14 px im Streifen), und **„Automatisch“** oben rechts im Streifen (Taste A, `data-reader-auto`): scrollt von
  selbst in fünf Tempi (`AUTO_SPEEDS`), ein Finger hält es, das Rad pausiert es kurz, es geht über die Naht ins nächste
  Kapitel und hält am Ende des letzten; bei ausgeblendeten Leisten steht ein „Anhalten“ unten rechts. **Gemessen**
  (Streifen, 50 Seiten 720 × 1300–2200, Rad, Playwright ohne Grafikkarte): JavaScript spielt kaum eine Rolle, keine
  langen Aufgaben; das Zeichnen der Software dominiert, und dort ändert das Vorab-Dekodieren nichts (vorher und nachher
  Median 16,7 ms, ungedrosselt 3–4 % Bilder über 20 ms, 4× gedrosselt 16–19 %). Der Gewinn gilt dem Handy, wo das
  Dekodieren beim ersten Zeichnen ruckt — **dort nicht gemessen.** Szenarien „lesen“ (Feld, Wachhalten, Schicht,
  Fuge, Automatisch und Taste A) und „lesen-neu“ (Wischen folgt dem Finger, kurzer Zug federt zurück, links weiter,
  rechts zurück, gleitet herein). Auf keinem Telefon gewischt; der Bildschirm-Wachhalter ist nur als Aufruf geprüft.
  **Festtage** (wo und wie sie gezeichnet sind, seit 1.3.18 ganz neu, s. dort; 16.12.2026, Wunsch: saisonale Dekorationen als Erweiterung von `Schnee`; `lib/festtage.ts`,
  `components/Festtage.tsx` — re-exportiert als `Snow` in `Snow.tsx` —, `SettingsDialog.tsx`): sieben Anlässe
  (`neujahr` 31.12.–2.1., `valentin` 14.2., `ostern` Karfreitag–Ostermontag nach Gauss/Meeus, `bundesfeier` 1.8.,
  `halloween` 29.–31.10., `schnee` 1.–31.12. mit Priorität 1 hinter Weihnachten/Neujahr, `weihnachten` 24.–26.12.
  mit Schnee). Unter Einstellungen → Darstellung je Festtag wählbar als „Zur Zeit“, „Immer“ oder „Nie“ (plus „Alle
  zur Zeit“ / „Alle aus“): höchstens ein Festtag steht auf „Immer“ (setzt alle anderen sechs auf „Nie“; ein anderer
  auf „Zur Zeit“ stuft ein bestehendes „Immer“ auf „Zur Zeit“ zurück). Gespeichert in `sondra:festtage` samt
  Migration und Rückspiegelung von `sondra:schnee` (`useSnow`/`setSnow` bleiben kompatibel). Dezente Inline-SVGs
  (keine Emojis) auf `z-30` (`pointer-events: none`, unter Leser, Player und Dialogen); jede Bewegung läuft per WAAPI
  ausschliesslich auf `transform` und `opacity` ohne `var()` in Keyframes, pausiert bei `document.hidden`
  (bis 1.3.6 auch beim Scrollen — seit 1.3.7 nicht mehr, s. dort) und bleibt unter `prefers-reduced-motion: reduce` ausgeblendet. Geprüft über
  `verify:festtage` sowie Szenarien „einstellungen“ und „bewegung“.
- **1.3.6** (17.12.2026; Szenarien „einstellungen“, „bewegung“, „abspielen“, „galerie“, „lesen“, „merkliste“;
  `verify:festtage`, `verify:search`, `verify:reader-extras`, `verify:player-gestures`, `verify:gallery-extras`,
  `verify:full-backup`): **Festtage-Verankerung** (`Festtage.tsx`): Overlay auf `z-[15]` direkt unter der klebenden
  Kopfzeile (`useHeaderBottom` per `ResizeObserver`), sodass Spinnweben, Tannenzweige, Girlanden und Lampions bündig
  an der unteren Header-Linie ansetzen (oben und beim Scrollen) und weder Wortmarke noch Reiter überdecken; der
  Spinnenfaden schliesst über den gesamten Ablauf lückenlos oben ab. **Globale Schnellsuche** (`lib/globalSearch.ts`,
  `CommandPalette.tsx`, `SearchButton` in `AppShell.tsx`): in den Formen der Einstellungen gestaltet, erreichbar über
  `Strg+K` / `⌘K` und den Such-Knopf in der Kopfzeile (am Handy als Lupe); sucht über Werkzeuge, offene Sitzungsdateien,
  Merkliste, „Lesen“-Serien, Galerie-Ordner und Einstellungsbereiche und springt direkt zum Ziel (`requestOpenSeries`,
  `openSettings`, Galerie-Ordner). **Leser-Erweiterungen** (`lib/mangaSeries.ts`, `lib/lesenMerge.ts`,
  `lib/readerTrim.ts`, `lib/readerDevice.ts`, `MangaReader.tsx`, `ReaderComfort.tsx`, `SeriesParts.tsx`,
  `LesenPanel.tsx`): Seiten-Lesezeichen mit Notiz (Taste B oder Knopf oben, `[data-reader-bookmark-popover]`, obere
  Leiste auf `z-30` über der `z-20`-Seitenleiste, offenes „Mehr“-Feld auf `z-[35]`), auf der Serienseite
  (`[data-series-bookmarks]`) und im Leser abrufbar und über Google Drive gemergt (`mergeSeriesBookmarks`); dazu
  Auto-Randbeschnitt (`trimMargins` in `sondra:leser:geraet`, `detectTrimMargins` in `readerTrim.ts`) gegen breite
  weisse oder schwarze Scan-Ränder. **Player-Wischgesten** (`components/player/usePlayerGestures.ts`,
  `PlayerPanel.tsx`): am Handy (`touch`/`pen`, bei 100 % Zoom) vertikales Wischen links (Helligkeit) und rechts
  (Lautstärke), horizontales Ziehen zum Spulen mit Zeitvorschau sowie Doppel-Tipp links/rechts (±10 s, mehrfach
  stapelbar) mit eigenem HUD. **Galerie-Erweiterungen** (`lib/gallery.ts`, `lib/galleryDrive.ts`, `GalleryPanel.tsx`,
  `ImagePanel.tsx`): Favoriten mit Stern und Filter-Pille (`GALLERY_META_FILE = .sondra-galerie.json`, Tombstone-Merge
  über Google Drive), Diashow im Vollbild mit Tempo-Wahl (3/5/8/12 s) und Fortschrittsbalken, Zoom (Pinch, Doppel-Tipp,
  `+`/`−`/`0` bis 400 %) sowie Rückspeichern aus dem Bild-Werkzeug als Kopie oder Ersatz. **Komplett-Sicherung**
  (`lib/fullBackup.ts`, `SettingsDialog.tsx`): unter Einstellungen → Über Sondra Export/Import als `.sondra`-Datei
  (`kind: 'sondra-komplett'`, ohne OAuth-/Token-/PIN-Daten, optional verschlüsselt via PBKDF2-SHA256 +
  XChaCha20-Poly1305) mit Vorschau und verlustfreiem Merge in Merkliste, „Lesen“, Profile, Kalender, Galerie-Favoriten,
  Einstellungen und Wrapped-Tagebuch. **Nicht gelaufen:** gegen echtes Google Drive (Lesezeichen- und Favoriten-Abgleich
  über Geräte) sowie auf einem echten Telefon.
- **1.3.7** (17.12.2026; Wunsch: „Dekorationen im UI reparieren, Performance des neuen Designs verbessern und auf
  allen restlichen Seiten das neue Design übertragen“; Szenarien „einstellungen“, „bewegung“, „kalender“, „galerie“,
  „spiegeln“, „abspielen“, „ordner“, „merkliste“, „geraete“): **Festtage in zwei Schichten** (`Festtage.tsx`): was
  durch die Seite zieht (Gespenster, Fledermäuse, Funken, Herzen, Blüten, Sterne, Hase, Kürbis, Eier) liegt **hinter**
  dem Inhalt (`data-fest-behind`, `z-[-1]`; die Hülle in `App.tsx` ist `isolate`, also malt die Schicht über ihrem
  `bg-canvas` und unter allem anderen) — vorher lag es auf `z-[15]` über Überschriften und Text, am Handy mitten im
  Inhalt. Schnee, Konfetti und was an der Kopfzeile hängt (Tannenzweig, Spinnweben, Girlanden, Lampions) bleiben vorne
  (`data-festtag`, `z-[15]`). Das Szenario „einstellungen“ prüft, dass keine Figur über `main` liegt
  (`elementsFromPoint`). **Beim Scrollen halten die Festtage nicht mehr an:** eine angehaltene WAAPI-Animation
  verlässt den Compositor, und jede Flocke kostete dann je gescrolltem Bild einen Stil-Durchgang (gemessen, Weihnachten,
  CPU 4× gedrosselt, ein Rad-Scroll: BeginMainFrame 2 378 ms mit Anhalten, 1 367 ms ohne, 494 ms ohne Festtage).
  **Keine Hover-Morphe beim Scrollen** (`lib/scrolling.ts`: `data-scrolling` an `<html>` bis 160 ms nach dem letzten
  Scroll; `theme.css`: `.hover-still` nimmt dann keinen Zeiger an, `.shape-morph` gleitet nicht): eine Kachel, die
  unter dem stehenden Zeiger vorbeizog, morphte ihren `clip-path` und malte jedes Bild neu — die Startseite mit dem
  Zeiger über den Kacheln kostete 1,3–1,4 s je Scroll, danach 0,3–0,46 s (4× gedrosselt). `WayInArt` und `PartArt`
  lesen ihre Lage erst im Animationsbild. **Der Kopf auf jeder Seite** (`components/PageHead.tsx`: `PageHead`,
  `ToolHead`, `PageArt`, `Features`, `Feature`; DESIGN.md, „Jede Seite hat diesen Kopf“): Kalender (Woche als Zeile,
  Knöpfe rechts), Galerie, Abspielen, Ordner (leer), Geräte, Handy spiegeln, alle Werkzeuge und die gemeinsame leere
  Ansicht (`NothingLoaded`). Format-Chips → eine Courier-Zeile, Feature-Kästen → `Feature` mit `ShapeMark`,
  `Card tone="sheet"` ohne Linie über dem Kopf. `PageHead` wanderte aus `MerkParts.tsx` (das ihn weiterreicht), damit
  kein Werkzeug-Chunk die Teile der Merkliste lädt. **Nicht gelaufen:** auf einem Telefon (Scroll-Kosten nur
  gedrosselt in Chromium gemessen).
- **Gleich auf jedem Gerät** (18.12.2026, 1.3.8; `lib/sharedRound.ts`, `lib/driveShared.ts`; Szenario „abgleich“,
  `verify:shared`): der Kalender (eigene Einträge), „Weiter bei“ des Players und das Wrapped-Tagebuch liegen je als
  kleine JSON-Datei unter „Sondra“ in Drive — `Kalender/Sondra-Kalender.json`, `Abspielen/Sondra-Weiter.json`,
  `Wrapped/Sondra-Tagebuch.json` —, je mit einem Schalter im Drive-Fenster und unter Einstellungen → Google Drive
  (`DriveSettings.kalender`/`weiter`/`tagebuch`, an). Eine Runde wie bei den Profilen (`sharedRound`): lesen,
  zusammenführen, hier einsetzen, wenn es sich unterscheidet, zurückschreiben nur, wenn die Datei nicht schon genau
  das hält; eine fremde Datei unter dem Namen wird nie überschrieben; eine leere Sache legt keine Datei an.
  **Zusammengeführt** wird so, dass die Reihenfolge der Geräte nichts ändert: Kalender je Eintrag die spätere Änderung
  (`mergeCalendars`), Gelöschtes hinterlässt Kennung und Zeit (`sondra:kalender:entfernt`, unter dem PIN, 400 Tage) —
  ein später geänderter Eintrag kommt zurück; Stellen je Datei (`Name|Grösse`) die spätere (`mergePlaces`), zu Ende
  Geschautes als `s: 0`, damit eine alte Stelle nicht zurückkommt, höchstens 120 (vorher 50 reine Sekunden — die alten
  gelten als „Zeit 0“ und verlieren gegen jede neue); das Tagebuch jedes Ding einmal nach Kennung, mit der früheren
  Zeit (`mergeJournals`), „Festgehaltenes löschen“ setzt `cleared` und löscht damit auch auf den anderen Geräten.
  **Wann:** beim Start, beim Anmelden und Einschalten, 2,5 s nach einer Änderung (Stellen höchstens alle 30 s — sie
  ändern sich beim Schauen alle paar Sekunden), alle 20 Min., beim Zurückkommen (höchstens alle 15 s) und **sofort,
  wenn das Fenster in den Hintergrund geht** — sonst wäre die Stelle vom zugeklappten Laptop nicht in Drive, wenn das
  Handy den Film öffnet. Eine Runde nach der anderen für alle drei (nie zwei, die „Sondra“ zugleich anlegen). Der
  Player fragt beim Öffnen einer Datei nach den Stellen und bietet „Weiter bei“ auch an, wenn die Stelle erst
  ankommt, nachdem der Film begonnen hat (solange er unter 15 s steht). Das Tagebuch gleicht nur ab, solange
  „Für Sondra Wrapped mitschreiben“ an ist. In Drive liegen damit Dateinamen und Serientitel im Klartext (wie die
  Merkliste); Drives Anmeldung schützt sie, nicht der PIN. **Nie gegen echtes Google gelaufen** — nur gegen den
  Nachbau (zwei Geräte im Szenario, ein Drive in einer Map unter Node).
- **1.3.9** (22.12.2026; Szenarien „sperre“, „sperre-geraete“, „profile“, „einstellungen“, „spenden“, „merkliste“,
  „lesen“, „lesen-neu“, „galerie“, „abgleich“; `verify:sperre`, `verify:drive-fast`, `verify:sound`,
  `verify:donate`): **Die Sperre betrifft zuerst nur Merkliste, Kalender und „Lesen“** (Wunsch: „Merkliste und Lesen
  standardmässig gesperrt … optional alles, so wie es jetzt ist“; `scope` `tabs`/`all` in `lib/vault.ts`,
  `VaultGate.tsx`, `useVault.ts`). Unter `tabs` startet Sondra ohne Frage, die drei Reiter zeigen die Sperre an ihrer
  Stelle, und was sonst aus ihnen stammt (Startseite, Suche, Haken im Player, Wrapped, Sicherung) steht nicht da,
  solange `hidden` gilt. Offen liegen dort der Verlauf des Herunterladens und die Stellen des Players (`ONLY_ALL`).
  `all` ist das Verhalten bis 1.3.8. Eine Sperre von früher (ohne `scope`) fragt noch einmal ganz und gilt danach für
  die Reiter, mit einer Zeile, die es sagt. Der Umfang gehört dem Gerät und reist nicht mit der Sperre. **Ohne
  festgelegtes Geheimnis ist nichts gesperrt** — die Reiter weisen darauf hin. Nach Minuten sperren heisst unter
  `tabs`: die Reiter gehen zu, der Schlüssel bleibt im Speicher der Seite (`gateTabs`; Player und Downloads laufen
  weiter), unter `all` lädt die Seite neu und der Schlüssel ist weg. **Muster, PIN oder Passwort** (`method`;
  `PatternPad.tsx`, `lib/lockPattern.ts`: neun Punkte, mindestens vier, auch mit Tasten): eine Ableitung für alle
  drei; ein Muster ist schneller durchprobiert als ein Passwort, und die Seite sagt es. Fingerabdruck oder Gesicht, wo
  das Gerät es für Apps freigibt (starke Biometrie; `bioName` nennt es nach dem Gerät). **Der Sichtschutz**
  (`lib/privacyCover.ts`, `[data-privacy-cover]`; Wunsch: „sieht man für eine Sekunde, was man am Machen gewesen
  ist“): nur wenn nach Minuten gesperrt wird (`armed`), legt sich beim Verbergen der Seite eine deckende Fläche
  darüber, im Fenster der Windows-App und in der Android-App je eine eigene, bis die Seite `painted` meldet. In einem
  gewöhnlichen Browser kann das letzte Bild des Systems höchstens ein Bild lang stehen. **Scrollen mit dem Finger:**
  kein `scroll-behavior: smooth` für die ganze Seite, `touch-action: manipulation`, `data-scrolling` nur, wo etwas
  schweben kann, Kacheln merken sich ihre wirkliche Höhe (`--pick-h`), Schnee als eine Animation je Flocke und
  weniger davon. Gemessen (Chrome als Handy, CPU 4× gedrosselt): Stil-Berechnung der Startseite 2265 → rund 700 ms,
  Merkliste 2099 → rund 1000 ms; die Seite der Merkliste ist von Anfang an 35 285 px hoch statt erst 58 587.
  **Schneller aus Drive** (`lib/driveWalk.ts`, `lib/aheadSource.ts`): bis 40 Ordner in einer Frage, bis sechs Fragen
  zugleich (300 Serien: 9 Fragen statt 301); CBZ in Blöcken zu 128 KB, gemerkt bis 40 MB, nach drei Lesungen 6 MB
  voraus; Cover fünf zugleich. **Herunterladen mit Ton** („beim Downloader wird kein Sound heruntergeladen“;
  `desktop/downloader.mjs`, `public/sondra-ytdlp.mjs` — dieselben Regeln in beiden —, `lib/streamSound.ts`): yt-dlp
  nennt eine HLS-Tonspur „kein Bild, Ton unbekannt“; gelesen als „kein Ton“ nahm der Dienst dann das erste Format, oft
  Bild oder Ton allein. Eine Haupt-Playlist mit eigener Tonspur holte die Seite nur als Bild (`fetchHlsTunnel`, weg;
  jetzt `fetchHlsStream`, zusammengefügt in `finishLocalJob`). Nennt eine Adresse nur Bilder ohne Ton, bekommt jedes den
  passenden Ton (`withSound`) und geht nicht direkt auf die Platte. Lehnt YouTube die Tondatei ab (403, zeitweise),
  nimmt der Dienst der App dieselbe Spur als Stream (`looseSelectors`; die Brücke meldet den Fehler nur). Mit echtem yt-dlp gelaufen: YouTube,
  Dailymotion, Apples und Mux’ Teststreams — alle mit Bild und Ton. **Spenden ruhen** (unten). **Nicht gelaufen:** auf
  einem Telefon, in der gebauten Windows-App, gegen echtes Google Drive, mit echtem Fingerabdruck oder Gesicht.
- **1.3.10** (23.12.2026; Szenarien „sperre-bereiche“, „tresor“, „fernbedienung“, „untertitel“, „ziele“, „buch“,
  „bilder“, „geplant“, „widgets“, „lesen-abgleich“; `verify:together`, `verify:timed-text`, `verify:sequel`,
  `verify:epub`, `verify:photo`, `verify:background`): **Die Sperre gilt je Bereich** (`areas` in `lib/vault.ts`, Wörter in
  `vaultAreas.ts`): Merkliste/Kalender/„Lesen“, Galerie, Ordner, Geräte (diese vier vorgewählt), Player, Heruntergeladenes,
  Sitzung, gespiegeltes Handy; „Alles“ bleibt als eigene Wahl. `areaClosed(area)` fragt, ob etwas gerade dahinter steht,
  `seals(area)`, ob es verschlüsselt wird. Bilder und Dateien (Galerie, Zwischenspeicher von „Lesen“, Tresor) versiegelt ein
  eigener Schlüssel (`vaultFiles.ts`, AES-GCM), den die Sperre einwickelt — eine neue PIN schreibt nichts Grosses neu.
  **Nur ausgeblendet, nicht verschlüsselt:** Dateien eines Ordners, die Sitzung, einzeln gesperrte Serien; die Seite sagt es.
  **Einzelnes sperren** (`locked` an Serie oder Galerie-Ordner, `privateHidden`): fragt noch einmal, was auch offen ist.
  **Sofort sperren** (`lockNow.ts`): Schloss in der Kopfzeile, Strg+Umschalt+L, Handy aufs Gesicht (`DeviceMotionEvent`, nur
  solange es etwas zu sperren gibt); erst hält an, was spielt. **Tresor** (`#tresor`, `lib/tresor.ts`, `SafePanel.tsx`):
  Dateien in versiegelten Stücken zu 1 MB in IndexedDB `sondra-tresor`, je Stück an Datei und Nummer gebunden; Filme spielen
  per Range über den Service Worker, der die Seite fragt; nur auf diesem Gerät, keine Sicherung; im Reiter „Ordner“ die
  zweite Ansicht (`family()`). Vergessen löscht ihn.
  **Fernbedienung und „Gemeinsam schauen“** (`deviceLink.ts`, `watchTogether.ts`, `playerPort.ts`, `DeviceLink.tsx`): eine
  offene WebRTC-Leitung, angeboten wie eine Übertragung (`caps`), nie über Drive als Umweg — ein Tastendruck, der vier
  Sekunden später ankommt, steuert nichts. Beim gemeinsamen Schauen führt keine Seite: beide halten sich an eine Zeitlinie,
  und die Uhren werden verglichen. **Player** (`timedText.ts`, `player/TimedText.tsx`): zwei Untertitel zugleich und
  Liedtexte (`.lrc`, oder am Gesang erkannt) zeichnet Sondra selbst, einen einzelnen weiter der Browser. **Bücher**
  (`epub.ts`, `bookPage.ts`, `reader/BookReader.tsx`, `bookDevice.ts`): die Seiten eines EPUB werden aus einer Liste erlaubter
  Elemente **neu gebaut**, nie eingesetzt; die Stelle ist ein Anteil am Text und reist als gezählte Seite zu 1 500 Zeichen.
  **Fortsetzung** (`sequel.ts`): fragt AniList nur auf Klick, nur mit dem Titel. **Wochenziel** (`weekGoal.ts`): gezählt aus
  dem Verlauf und den Tagen der Stände, reist mit der Kalender-Datei. **Speicher** (`storageUse.ts`, Einstellungen →
  Speicher): gemessen, wo es liegt, nicht aus der einen Zahl des Browsers. **Bilder** (`editor/ImageExtras.tsx`):
  Vergrössern mit `src/assets/upscale/vergroessern-4x.onnx` (gebaut von `scripts/make-upscaler.py`; WebGPU, sonst WASM),
  Text lesen (`ocr.ts`) — **spricht den Worker von tesseract.js selbst an**: dessen `createWorker` benennt mitgebrachte
  Sprachdaten falsch und wartet dann ewig —, Standort entfernen (`photoPrivacy.ts`) ohne neu zu kodieren. Modell und Sprachen
  kommen von der eigenen Adresse und stehen in `offline.json` unter `onDemand`. **Windows: weiterlaufen und planen**
  (`desktop/background.mjs`, `lib/background.ts`, `lib/downloadPlan.ts`, `DownloadPlan.tsx`): Schliessen fragt nur, solange
  etwas lädt oder geplant ist (oder „Weiterlaufen“/„Beenden“ gewählt), das Symbol steht neben der Uhr, `closed` hält alles
  Spielende an; ohne Symbol wird minimiert statt versteckt. Ein Plan merkt sich Adresse und Art, nie die gefundene Datei,
  und beginnt höchstens eine Viertelstunde verspätet von selbst. **Android-Widgets** (`Widgets.java`, `WidgetNext`,
  `WidgetNew`, `lib/widgets.ts`): die Seite sagt, was darin steht, die App zeichnet es — so neu wie das letzte Mal, als Sondra
  offen war. **Gilt die Sperre für „lists“, geht kein Titel hinaus, auch solange sie offen ist** (den Startbildschirm sieht
  jeder); dasselbe gilt für die Meldung neuer Kapitel. Ein Tipp führt über `#merkliste/<id>` und `#lesen/neu`
  (`lib/openPart.ts`). `WidgetProbe` zeichnet beide im Workflow auf dem Emulator. **Abgleich von „Lesen“**: Runden 2,5 s nach
  jeder Änderung, beim Weggehen, jede Minute und beim Zurückkommen; ein Gerät mit Comick meldet, was eine Runde brachte.
  **Schneller öffnen:** `React.lazy` + `Suspense` hielt jedes erste Öffnen 300 ms zurück — `later()` (`lib/later.tsx`) zeigt
  Code, der da ist, sofort; ein neues Panel nimmt `later`, nicht `lazy`. Die Einstellungen sind in Teile zerlegt
  (`components/settings/`), und kein Fenster legt mehr eine Unschärfe über die ganze Seite (`bg-veil` dunkelt sie
  in beiden Themen ab). Schliessen, Weiterlaufen,
  Zurückholen und Beenden liefen in der echten App (Electron 44 unter Linux mit Xvfb), nicht unter Windows. **Nicht
  gelaufen:** auf einem Telefon (Widgets, Umdrehen), Fernbedienung und
  „Gemeinsam schauen“ zwischen zwei echten Geräten, gegen echtes AniList und Comick.
- **1.3.11** (24.12.2026; Szenario „downloader-kalender“; `verify:extractors`, `verify:multipart`,
  `verify:calendar-feeds`): **Serien im Herunterladen** (`api/extractors.js`, `api/resolve.js`,
  `SeriesSeasonsView.tsx`, `DownloaderPanel.tsx`): Serien-Adressen wie `aniworld.to/anime/overgeared` zeigen alle
  Staffeln plus den Reiter „Filme“ (`staffel-0`) als aufklappbare Zeilen; Episodenlisten laden erst beim Aufklappen
  (`seasonOnly`), sodass vorab kein Hoster-Sturm entsteht. **Veraltete Merkliste-Links** (`s.to` → `serienstream.to`,
  `/anime/stream/`, `/serie/stream/`, alte `/filme`) heilt `repairMerkItemUrl` beim Laden, Abspielen und Prüfen
  automatisch. **Automatisches Einordnen** (`merkliste.ts`, `DownloaderPanel.tsx`, `googleDrive.ts`, `desktop/server.mjs`):
  Folgen, die aus einer Merklisten-Serie gestartet werden, landen nach dem Laden direkt unter `<Serie>/<Staffel n|Filme>`
  (Desktop, WebDAV, Android) bzw. `Sondra/Serien/<Serie>/<Staffel n|Filme>` (Drive). **Multipart-Download**
  (`lib/multipart.ts`, `studio.ts`, `desktop/server.mjs`): Dateien per Range in vier parallelen Teilen, HLS mit sechs
  Verbindungen, Desktop `/api/direct-save`. **Merkliste aus Link & Zurücksetzen** (`MerklistePanel.tsx`, `merkliste.ts`):
  Einfügen einer Serien-Adresse übernimmt Titel, Cover, Beschreibung, Genres, Staffeln samt Filmen und Status;
  „Anpassungen zurücksetzen“ (`resetMerkItemFromLink`) holt diese Angaben erneut vom Link, ohne gesehene Folgen anzutasten.
  **Laufend / Hiatus / Angekündigt & Erscheinungsfenster** (`merkliste.ts`, `calendar.ts`, `CalendarPanel.tsx`):
  neue Stände `ongoing`, `hiatus`, `upcoming` sowie `airing.{from,until,returnDate,returnNote}` synchronisieren
  Start-, Pausen- und Rückkehr-Meilensteine automatisch in den Kalender (`merkShare` behält die bestehenden Wire-Slots).
  **Release-Kalender importieren** (`lib/calendarFeeds.ts`, `api/extractors.js`, `CalendarPanel.tsx`, `driveShared.ts`,
  `fullBackup.ts`): AniWorld (`/animekalender`), SerienStream (`/serienkalender`), AniList, LiveChart und `.ics`-Feeds
  per Adresse einbinden, nach Serie, Sprache und angezeigten Feldern filtern, per „Aktualisieren“ oder automatisch bei
  jedem Start von Sondra (`watchCalendarFeedsOnStart`) auffrischen; Quellen reisen über Drive und die Komplett-Sicherung
  mit.
- **1.3.12** (25.12.2026; Szenarien „merkliste“, „lesen“, „serien“, „quellen“; `verify:extractors`; Wunsch: „es ist
  ass, und die Ansichten bei Lesen und Merkliste sind alle ausser 2 scheisse“): **Serienseite und Ansichten neu**
  (`MerkParts.tsx`: `SeriesHead`, `HeadNote`, `SeriesFace`, `Shelves`, `CompactShelf`, `LineEntry`, `SegmentBar`,
  `TickBar`; Aufbau und Gründe in DESIGN.md, „Fünf Ansichten“ und „Die Serienseite“). Kacheln und Tabelle blieben;
  Poster, Kompakt und Liste sind neu, in Merkliste und „Lesen“ aus denselben Teilen: die Merkliste füllt `SeriesFace` in
  `useMerkFace`, „Lesen“ in `useLesenFace` — eine neue Ansicht liest nur dort. **Die Ansichten und „Filter“ stehen in der
  Leiste über der Liste**, nicht mehr in „Mehr“; Szenarien wählen sie als `radio` („Als Liste“ …) direkt. Ein erreichtes
  Ziel steht nur noch in „Bis wohin?“, das dann beim nächsten sinnvollen Ende beginnt. **Warum nichts geladen wird,
  hat einen Grund** (Meldung des Nutzers: „Für dieses Video konnte kein aktiver Stream aufgelöst werden … Nutzen Sie
  die Sondra Windows-App“): die Extraktoren geben weiter `null` und schreiben den Grund in `options.report`
  (`noteMiss` in `api/extractors.js`: `not-there`, `no-hosters`, `no-episodes`, `site-blocked`, `unreachable`,
  `site-error`), `missed` in `api/resolve.js` macht daraus Code und Satz, und **wohin man ausweichen kann, sagt nur die
  Seite** (`placeAdvice` in `lib/studio.ts`): der Server weiss nicht, ob er in der Windows-App läuft. Was ein verbundener
  Dienst (yt-dlp) sagte, steht dabei, statt verschluckt zu werden. **Filme haben zwei Adressen** (`/filme/film-N`,
  `/staffel-0/episode-N`), und beide werden in beide Richtungen versucht, auch wenn die Seite statt 404 zur Serie
  weiterleitet; wer nach einer Folge fragt und auf der Serie landet, bekommt `not-there` und nie mehr die erste Folge,
  die dort verlinkt ist. Direkt abspielen und das Vorausladen im Player nehmen die Reihenfolge der Sprachen mit
  (`languagePriority`). **Nicht gelaufen:** gegen das echte AniWorld und echte Hoster (von hier nicht erreichbar, nur
  Nachbauten); welcher der Gründe hinter der gemeldeten Meldung stand, ist deshalb nicht bekannt.
- **1.3.13** (26.12.2026; Wunsch: „Lücken beheben … alle, die von alten Versionen updaten, sollen keine der Probleme
  haben, und alles soll verschlüsselt sein, wo verschlüsselt werden kann“; Szenarien „update“, „modelle“,
  „sperre-geraete“, „geraete“, „einstellungen“; `verify:security`, `verify:sperre`, `verify:devices`, `verify:together`):
  **Verschlüsselt, auch ohne Sperre** (`lib/deviceKey.ts`, `lib/sealing.ts`, `lib/vault.ts`): ein Schlüssel je Gerät
  versiegelt **jeden** Wert in `localStorage` (ausser `OPEN_KEYS`: Thema und die Angaben der Schlüssel selbst), die
  Datenbanken von Merkliste, „Lesen“, Galerie, Cover-Speicher und Sitzung und den ADB-Schlüssel (`lib/adbKey.ts`). Er
  liegt nur eingewickelt da: in der Windows-App mit `safeStorage` (`sondra:device-key`), in Android im Keystore
  (`DeviceKey.java`, Brücke `device-key`), im Browser und in der portablen Fassung unter einem nicht auslesbaren Schlüssel
  in IndexedDB. **Zwei Lagen:** `§G1:`/`§G2:` (Gerät) und, was die Sperre deckt, `§S1:`/`§S2:` (Sperre) — nie beide
  übereinander. `§G2:`/`§S2:` schreiben 15 Bit je Zeichen (`dense`), sonst passte eine lange Merkliste versiegelt nicht
  mehr in den Speicher des Browsers. **Neue Schlüssel in `localStorage` sind damit von selbst versiegelt;** roh liest sie
  im Szenario nur `localStorage[k]`, `getItem` geht durch den Shim. Neue Datenbanken nicht: dort `sealBytes`/`sealJson`
  benutzen. Ist der Schlüssel verloren (Windows neu, Profil kopiert), wird nichts überschrieben; `LostKey.tsx` fragt.
  **Grenze, auch in der Seite gesagt** (Einstellungen → Speicher, `data-encryption`): im Browser liegt der Schlüssel im
  selben Profil; gegen eine Kopie des ganzen Profils hilft nur die Sperre. **Update von alten Fassungen:** der erste Start
  versiegelt, was lesbar dalag (`main.tsx`, vor allem anderen), der Service Worker löscht die alten Caches samt
  durchgereichten Antworten, die App versiegelt `herunterladen.json`, `push.json`, `webdav.json`, `anytype.json` und
  leert ihr altes Protokoll einmal. Durchgespielt mit der echten 1.3.12 im selben Profil. **Überschrieben heisst nicht weg** (`lib/sweep.ts`): Chromium
  hängt an seine Datenbankdateien nur an, der alte Text stand nach dem Versiegeln noch wochenlang im Profil. Deshalb
  füllt und löscht Sondra danach zweimal eine Wegwerf-Datenbank mit 30 MB am Stück, worauf der Browser seine Dateien neu
  schreibt (viele kleine Runden reichten nicht: die alte Datei liegt bald zwei Ebenen tiefer, und dorthin räumt er erst,
  wenn darüber mehr als 10 MB liegen; und vor dem Löschen braucht er dafür 2,5 s);
  für `localStorage` schreibt es sofort und dann jede Minute 64 KB Rauschen, siebenmal (der Browser gibt dort den Takt
  vor; nach rund fünf Minuten oder vier Starts ist das Alte weg). Ebenso nach jedem Festlegen, Ändern und Entfernen einer Sperre.
  **Einen Fall erreicht das Rauschen nicht** (gefunden am 27.12.2026, nach 1.3.15): was in `localStorage` einmal mit über
  64 KB auf einmal ankam, liegt zwei Ebenen tief, und dorthin geht der Browser von selbst nie — der alte Text blieb für
  immer. Die Windows-App lässt den Speicher deshalb neu schreiben (`desktop/storage.mjs`, `lib/storageRewrite.ts`): nur
  `clearStorageData` für **alle** Herkünfte beginnt eine neue Datei (`clearData`, auch mit `excludeOrigins`, nicht). Beim
  ersten Start danach gibt die Seite ihre versiegelten Werte der App (`speicher-umzug.json`), lädt neu und legt sie zurück,
  bevor nach dem Geräteschlüssel gesehen wird; die Datei bleibt, bis der Browser sie geschrieben hat. Nach einer Änderung der
  Sperre beim nächsten Start noch einmal. Nicht, wenn `port.json` da ist (dann gibt es einen zweiten Speicher). Eine Seite
  im Browser und die Android-App haben keinen solchen Weg: dort bleibt es beim Rauschen. `verify:storage`. Das Szenario „update“ liest dafür die Dateien selbst
  (`scripts/e2e/disk.mjs`), und der Ablauf „Desktop“ installiert das veröffentlichte Setup von 1.3.12, benutzt es und
  installiert das neue darüber (`scripts/desktop-update-test.mjs`; 1.3.12 ist dort festgelegt: die letzte, die lesbar
  ablegte). `localStorage.clear()` lässt den eingewickelten Schlüssel stehen, sonst wäre alles in IndexedDB verloren.
  Eingabefelder ohne eigene Angabe bekommen `autocomplete="off"` (`main.tsx`), sonst merkt sich
  der Browser getippte Serien lesbar. **Listen in Drive**
  (`lib/driveSeal.ts`, Kopf `SondraDrive1`): versiegelt, genau wenn die Sperre „auf allen Geräten“ gilt — sonst läge der
  Schlüssel daneben. Abgeleitet aus dem Datenschlüssel der Sperre (`accountKey`), mit Kennung (`kid`), damit ein Gerät
  weiss, warum es nicht lesen kann, und nie darüber schreibt; frühere Schlüssel merkt sich `sondra:drive:siegel`. Eine
  neue Sperre mit anderem Schlüssel wird nie still übernommen (`takeSharedChange`: `other`). Vergessen: „In Drive neu
  beginnen“ (`startAnewInDrive`). **Wer nicht lesen kann, wird immer hingeführt** (1.3.14, 26.12.2026, Frage des Nutzers: „wie?“):
  `useDriveShut` merkt, welche Listen zublieben; `DriveSealedNote` steht in der Merkliste und einmal im Drive-Fenster, mit
  „Sperre eingeben …“ zu Einstellungen → Sperre. „Nicht hier“ nimmt nur die Zeile oben weg, das Angebot bleibt dort —
  vorher verschwand beides, und die Meldung schickte auf eine Seite ohne Knopf. Eine Ablehnung von vor 1.3.13 (Wert ohne
  `listen:`), als sie nichts kostete, wird einmal neu gefragt. Liegt die Sperre nicht mehr in Drive, sagt dieselbe Stelle,
  welches Gerät hilft (`data-pin-shut`). Fassungen vor 1.3.13 lassen eine versiegelte Datei liegen und gleichen erst nach dem
  Update wieder ab. **Post und Übergabe der Geräte** (`sealMessage`, `lib/handoverSeal.ts`): je Gerät ein ECDH-Schlüssel
  (`box` im signierten Eintrag), Nachrichten und Dateien über Drive öffnet nur der Empfänger; hatte ein Gerät je einen
  (`sondra:geraete:siegel`), wird ihm nichts Lesbares mehr geschickt. **Neue Geheimnisse** mindestens PIN 6, Muster 6,
  Passwort 8 (`LEAST`), Sicherung 10 — kürzere von früher öffnen weiter, mit Hinweis (`data-pin-weak`). **Server**
  (`api/_net.js`, `_gate.js`, `_token.js`, `_player-script.js`): jeder Sprung einer Weiterleitung und jede aufgelöste
  Adresse wird beim Verbinden geprüft (`publicLookup`); `/api/stream` gibt nur Film, Ton und Bilder ohne Skript heraus
  (`harmlessType`), nie an fremde Seiten; Grenzen je Minute; YouTubes Skript läuft in QuickJS statt `node:vm`. Die
  Kopfzeilen (CSP, nosniff, kein Einbetten) stehen **einmal** in `vercel.json`; die App liest sie dort
  (`desktop/headers.mjs`), `public/_headers` und `staticwebapp.config.json` halten dieselben. **Kein Inline-Skript mehr**
  in einer Seite unter `public/` oder in `index.html`: die CSP führt es nicht aus (deshalb `start.js`,
  `google-drive.js`, `comick.js`); Worklets liegen in `src/worklets/`. **Auch eine Bibliothek darf sich kein Skript
  bauen** (`blob:` als Skript ist gesperrt, als Worker erlaubt): transformers.js tat es mit der ONNX-Laufzeit, und
  Whisper startete nicht mehr, bis `env.useWasmCache` aus war — gefunden vom Durchklicken der installierten App,
  seither prüft es das Szenario „modelle“ mit einem winzigen Ersatzmodell. **Windows-App:** `origin.mjs` (genau dieselbe
  Herkunft und der eigene Name, für jede Route und jede IPC-Nachricht: `page.handle`), `programs.mjs` (Programme nur mit
  vollem Pfad), `files.mjs` (versiegelte Dateien; geschrieben wird nur in gewählte Ordner), nie
  `--no-check-certificates`, WebDAV und ntfy ohne https nur im eigenen Netz, Electron (44.13.4 seit 1.3.18) mit `electronFuses`. Das arm64-Setup startet
  NSIS 3.12 direkt als `.exe` (`armNsis` in `build-desktop.mjs`): über die `.cmd` kommen Anführungszeichen seit
  cross-spawn 7.1 doppelt an, und ältere Fassungen haben kritische Lücken. Eine
  Brücke von vor 1.3.13 meldet das Herunterladen. **Android:** `allowBackup=false`, nie gemischte Inhalte. **Abläufe:**
  jede Action ist auf einen Commit festgelegt, der Android-Schlüssel nur in dem Schritt, der signiert; „Sicherheit“
  (`security.yml`) prüft jede Woche Pakete und die Kopfzeilen der Website. **„Gemeinsam schauen“:** Änderungen, die sich
  kreuzten, liessen beide auseinanderlaufen (`CROSSING` in `lib/watchTogether.ts`). **Nicht gelaufen:** auf einem
  Telefon, gegen echtes Google.
- **1.3.15** (27.12.2026; Szenarien „comick“, „quellen“, „lesen“; `verify:comick`, `verify:reader`,
  `verify:lesen-drive`, `verify:merkliste`; Meldung: „ich kann sache nicht richtig übertragen von comick, bis hier lesen
  und als gelesen markieren … gehen nicht“): **Die Ursache war eine Obergrenze.** `STANDS_KEPT` hielt 5 000 Stände,
  geordnet nach dem Lesetag — von Hand, aus Comick und aus Mihon Markiertes trägt das Datum 1 und fiel auf einem vollen
  Regal im selben Schreiben wieder weg, ohne ein Wort. Jetzt 60 000 (`MAX_STANDS` beim Zusammenführen 100 000), und was
  gerade geschrieben wird, fällt nie weg. **Wer etwas begrenzt, wirft nie das weg, was eben verlangt wurde.** Damit das in
  den Browser passt, liegt eine lange Liste gepackt da (`lib/placesText.ts`: `{v:2, s:{serie:{kapitel:…}}}` ab 1 500
  Einträgen, darunter wie bisher; gelesen wird beides); `readStands` gibt dasselbe Objekt, bis sich etwas ändert — **nie
  hineinschreiben**, sondern `saveStands`/`removeStands`. `patience` lässt grosse Listen länger ruhen, bevor die Datenbank
  geschrieben wird (60 000: 0,6 s). **Markieren sagt, was geschah** (`reader/MarkedDock.tsx`, `useMarking`): „55 Kapitel als
  gelesen markiert. Rückgängig“, bei einem einzelnen Haken weiter hinten „Auch alles davor“; in der Bibliothek, auf der
  Serienseite und in „Quellen“ (Haken je Zeile, „Bis hier gelesen“ in der Auswahlleiste, „Tracking (Comick) …“ unter
  „Mehr“). Eine Entfernung merkt sich nur, was einen Stand hatte: „Gelesen bis Kapitel 10“ notierte vorher alle späteren
  als ungelesen gemacht, und Comick durfte sie danach nie mehr melden. **Kapitelnummern**: „012v2“, „005 - The 100 Girls“,
  eine Zahl im Serientitel („86 - 12“); ein ganzer Band hat für Comick keine Nummer (`trackedNumber`). **Comick**
  (`lib/comick.ts`): Nummern gehen als Text mit bis zu zwei Stellen (12.5 kam als 12 an); was Sondra nur schätzt, überschreibt
  keinen Stand dort (`ComickMeta.guessed`), 8,5 Punkte bleiben 8,5; der Abgleich läuft nach einem Fehler weiter und nennt die
  Serien, bei denen es nicht ging; Markiertes geht von selbst hinüber, auch ohne Drive (`reportMarked`); „Von Comick holen“
  übernimmt auch, was hier ungelesen gemacht wurde (`asked`), dazu Pausiert und Abgebrochen, und sagt immer, wo Comick steht
  und warum nichts dazukam. In einem Profil mit eigenem Stand läuft der Abgleich nicht von selbst. Ein gemerkter
  oder verknüpfter Titel in „Quellen“ gleicht beim Öffnen einmal ab, ein nur angesehener nie. **Merkliste bei vollem
  Speicher:** die SQLite-Kopie neben dem JSON weicht, statt dass die Änderung abgelehnt wird (`writeJson`). **Kacheln und Rollen:** `.hover-still` nimmt 160 ms nach dem
  Scrollen keinen Zeiger an, und ein Klick in dieser Zeit ging durch die Kachel hindurch; `lib/scrolling.ts` sucht sie beim
  Druck neu und klickt sie (Szenario „bewegung“). Gefunden hat das **`npm run verify:buttons [werkzeug …]`**
  (`scripts/press-every-button.mjs`): drückt in jedem Werkzeug jeden Knopf einzeln, dazu alles, was ein Druck öffnet (rund
  3 500 in 28 Ansichten, anderthalb Stunden, nicht in `verify`; besser in Teilen, `… leser lesen`), und meldet, was wirft, verdeckt ist oder nichts tut — daher auch „FFmpeg
  jetzt laden“ mit Fortschritt und Fehler und ein Satz statt stummer Knöpfe bei null Pads im Zerschneiden. Er
  scrollt den Knopf zuerst ins Bild und wartet, bis die Seite ruht: vorher meldete er Kacheln als verdeckt, die nur gerade
  rollten (`.hover-still`). Lässt sich ein Kapitel nicht öffnen, sind im Leser Zoom, „Automatisch“, „Bild“ und „Merken“
  ausgegraut (`disabled={!pages}`), ebenso im Zerschneiden der letzte Block der Song-Kette, der nie weggeht (seit 1.3.16). Gedrückt wird nur, was obenauf liegt (`ON_TOP`: Fenster, Leser). **Nicht
  gelaufen:** gegen das echte Comick (nur Nachbau nach Mihons Tracker), auf einem Telefon, gegen echtes Google.
- **1.3.16** (27.12.2026; Szenarien „laden-handy“, „sperre-groessen“, „cover“, „serien“, „profile“; `verify:security`,
  `verify:drive`, `verify:drive-read`; Wunsch: Sperre überall responsive, „Serien“, der Absturz beim Herunterladen auf
  Android, nichts Lesbares auf der Platte, Namen von Profilen, die Startseite und das Design): **Der Absturz auf Android**
  kam von R8: Python und FFmpeg werden mit commons-compress entpackt, das seine Zip-Klassen mit `newInstance()` baut; R8
  sah niemanden die Konstruktoren rufen, nahm sie weg, und der erste Download beendete die App mit einem `Error`, den
  niemand fing — in jeder Fassung bis 1.3.15. Die Keep-Regel steht in `proguard-rules.pro`, `YtDlp.java` fängt auch
  `Throwable`, und **`LadeProbe` geht den ganzen Weg bei jedem Bau auf dem Emulator, mit der Release-APK**: entpacken,
  nachsehen, laden, zu MP3 machen, ein HLS zusammensetzen, ablegen. Eine Prüfung ohne R8 hätte es nie gesehen. Geladen
  wird in einem Vordergrunddienst (`LoadService`), sonst hält Android es an, sobald das Handy weggelegt wird; die Seite
  zeigt nur, wie es steht (`lib/phoneDownload.ts`: die Aufträge gehören dem Modul, wer wartet, fragt auch nach, weil eine
  Meldung verloren gehen kann). Die Seite der App ist die Website, also auch die einer alten App: vor 1.3.16 wird sie
  nicht mehr nach yt-dlp gefragt (`PHONE_OUTDATED`), sondern sagt, dass sie zu aktualisieren ist.
  **Die Sperre auf jeder Grösse** (`--lock-*` in `theme.css`, `PinPad`, `PatternPad`, `LockScreen`): gemessen an Breite
  und Höhe, quer steht das Feld neben dem Text. **Namen und Zahlen lassen sich leeren** (`NameInput`, `NumberInput` in
  `ui/primitives.tsx`, `useDraft`): das Feld hält, was getippt wird, auch nichts; gespeichert wird erst ein Name, und ein
  leer verlassenes Feld zeigt wieder den alten. Nie `value={name || 'Vorgabe'}` an ein Feld. **Nichts Lesbares:** Android —
  Seiten eines Kapitels, CBZ und Cover im Cache (`Fleeting`: AES-CTR mit einem Schlüssel, der nur im Speicher lebt, wahlfrei
  lesbar für den Upload), Einstellungen der Quellen und ihrer Erweiterungen (`SondraApp.getSharedPreferences` →
  `SealedPreferences`; Androids lesbare XML wird einmal übernommen und gelöscht), kein Netz-Cache auf der Platte mehr,
  und lehnt der Keystore ab, bleibt etwas im Speicher statt lesbar in der Datei. `WidgetProbe` prüft es auf dem Emulator.
  Windows — fremde Bilder gehen über den eigenen Server (`desktop/pictures.mjs`: `onBeforeRequest` lenkt jede
  https-Bildanfrage auf `/api/bild` mit einem Schlüssel je Start, `no-store`; mit Electron 44 gemessen: vorher lag die
  Adresse jedes Covers in `Cache_Data`, danach nichts); der alte Zwischenspeicher wird einmal geleert, in Android ebenso.
  Überall — Antworten von Google Drive holt die Seite und der Service Worker mit `no-store` (gemessen in Chromium: ein
  gewöhnliches `fetch` liegt lesbar auf der Platte, auch bei `max-age=0`), Cover von anderen Adressen ebenso und behalten
  sie versiegelt neben denen von „Lesen“ (`held` in `CoverImage.tsx`), so stehen sie auch ohne Netz da. **Grenze** (seit 1.3.17 über `/api/cover` behoben): ein
  Rechner, der seine Bilder nicht lesen lässt (kein CORS), wurde im Browser weiter als gewöhnliches Bild gezeigt, und das
  behält der Browser. **Design:** DESIGN.md, „Die Formen sind die Seite“ (`ShapeField`, `EmptyState`, `ShapeLoader`,
  `shapeFor`, `icon-shape`). **Nicht gelaufen:** auf einem Telefon, gegen echtes Google.
- **1.3.17** (28.12.2026; Szenarien „cover-holen“, „galerie-fenster“, „merkliste“, „lesen“, „quellen“, „profile“,
  „galerie“; `verify:comick`, `verify:lesen-drive`, `verify:security`; Wunsch: „bei lesen und serien sollen die covers von
  anderen quellen kommen können mit denen sie verbunden sind … wo es im drive speichert und dann nutzt“, „alle sachen wo man
  auf comick gespeichert hat … rüber kopieren … unter quellen auffindbar“, „bessere mehrfachauswahl … alles responsive“,
  „in der gallerie … fenster alle schön“): **Cover aus Quellen** (`lib/coverSources.ts`, `components/CoverSearch.tsx`):
  Comick (der verknüpfte Titel zuerst) und die installierten Quellen für „Lesen“, die Seite der Serie für „Serien“, AniList
  für beide — **AniList wird nie von selbst gefragt**, was verbunden ist, antwortet beim Öffnen. Gewählt wird eine Adresse,
  wie von Hand eingetragen. Für viele (`runCovers`) zählt nur ein Titel mit genau demselben Namen, eigene Cover bleiben, ausser
  man will es anders. **Cover in Drive** (`lib/coverStore.ts`, `Sondra/Cover`, Schalter `cover`, an): jede Adresse, die eine
  Liste nutzt, liegt dort klein (600 px); ein Gerät fragt zuerst sich, dann Drive, dann den Anbieter. Der Dateiname ist ein
  Hash der Adresse; gilt die Sperre für das Konto, ist das Bild versiegelt und der Name ein HMAC mit deren Schlüssel. Nach 30
  Tagen ohne Nutzung in den Papierkorb, nur wenn die Listen eben abgeglichen wurden. Neue Cover-Adressen gehen immer durch
  `coverAddress`/`holdCover`, nie als `<img src>`. **`/api/cover`** (`api/cover.js`, gemeinsam mit der Windows-App
  `api/_picture.js`): holt ein Bild, das der Anbieter keiner Seite lesen lässt; die Adresse steht im Körper eines POST, nie in
  der Zeile, die das Hosting protokolliert. Damit fällt die Grenze aus 1.3.16 („kein CORS → liegt lesbar im Zwischenspeicher“)
  auf der Website weg; ohne `SONDRA_SECRET` antwortet die Funktion nicht, dann gilt sie wieder. **Von Comick kopieren**
  (`lib/comickCopy.ts`, `reader/ComickLibrary.tsx`, `fetchComickLibrary` in `lib/comick.ts`): die ganze Bibliothek dort als
  gemerkte Titel mit der Quelle `comick` (`COMICK_SOURCE`), nur gelesen, nichts wird bei Comick geändert. **Wie Comick eine
  lange Liste teilt, ist nirgends beschrieben:** Sondra folgt dem, was die Antwort sagt, versucht sonst Seite, Versatz und Stand,
  und sagt es, wenn es nicht alles sein muss (`complete`). In der App verbindet „Mit einer Quelle verbinden“ jeden Titel mit der
  ersten Quelle, die genau diesen Namen hat; gelesen gilt danach nach Kapitelnummer. **Gemerktes reist mit** (`lib/bookList.ts`,
  Tabelle `lesen_gemerkt` in der SQLite-Datei): bis 1.3.16 blieb es auf dem Gerät. „Quellen“ steht deshalb auch auf der Website
  und in der Windows-App (`QuellenLite` in `reader/KeptShelf.tsx`), sobald etwas gemerkt oder Comick verbunden ist — zum
  Finden und Ordnen, nicht zum Lesen; in der Bibliothek steht Gemerktes weiter nur in der App. **Mehrfachauswahl neu**
  (`BulkEdit.tsx`: `useBulkPick`, `PickButton`, `BulkDock`, `stateAction`, `starsAction`, `tagAction`, `askAction`): dieselbe
  Leiste für Serien, Lesen, Gemerktes, Kapitel und Galerie; eine neue Handlung ist ein `BulkAction`, dessen Antwort `{said, undo}`
  die Leiste zeigt. Szenarien greifen sie über `[data-bulk="…"]` und `[data-bulk-choice="…"]`. **Der Betrachter der Galerie**
  steht in `GalleryViewer.tsx` (DESIGN.md, „Die Galerie zeigt Bilder in ihrer Form“); verschwindet der gedrückte Knopf mit
  seinem Feld, holt er den Fokus zurück, sonst gingen die Tasten nicht mehr. **Was aus einem Dateifeld kommt, wird sofort
  in ein Array genommen**, vor dem ersten `await`: das Feld wird gleich geleert, und auf einem langsamen Gerät waren Bilder,
  die vor den Ordnern der Galerie da waren, ohne ein Wort weg. `verify:buttons` kennt dazu `galerie-bilder`,
  `galerie-betrachter`, `galerie-auswahl`, `serien-auswahl`, `lesen-auswahl`, `quellen`, `quellen-titel`. **Langes Drücken
  zählt nach der Uhr des Fingers** (`event.timeStamp`), nicht nur nach dem Zeitgeber: war die Seite währenddessen
  beschäftigt, kam das Loslassen zuerst an, und das Bild ging auf statt gewählt zu werden (`BulkEdit.tsx`, `FolderPanel.tsx`;
  Szenarien „galerie-fenster“, „ordner-handy“ mit `restWhileBusy`). **Übergaben zwischen Reitern** (`lib/openPart.ts`)
  tragen Titel nur noch im Speicher der Seite: `sessionStorage` ist nicht versiegelt. **Nicht gelaufen:** gegen das echte
  Comick, AniList und Google Drive, auf einem Telefon.
- **1.3.18** (31.12.2026; Szenarien „doppelte“, „cover-quellen“, „film-bild“, „fluid“, „einstellungen“, „startseite“;
  `verify:festtage`, `verify:twins`, `verify:player-shot`, `verify:vibration`, `verify:security`; Wunsch: „von der
  Dekoration her sind sie nicht alle ganz schön auf dem Handy und absolut nicht responsive“, „erkennt keine doppelten“,
  „Covers von einer Quelle wählen, wo definitiv die meisten der Serie hat“, „das Screenshot … brauche ich in Serien auch“,
  „lass alles fluid sein“, „der Vibrations-Test ist sehr dry“, „mach noch Security Review und fix alle Probleme“):
  **Festtage neu gezeichnet** (`lib/festScene.ts` rechnet, `components/fest/` zeichnet): drei Orte mit eigenem Platz —
  die **Girlande** unter der Kopfzeile (`FestTop`, `data-fest-frieze`: gehört zur Seite, rollt mit ihr weg, liegt nie auf
  einer Überschrift), eine kleine **Szene** auf der Linie der Fusszeile (`FestBottom`) und das **Wetter**
  (`Festtage`: winzig, wenig, je Teil eine einzige `transform`-Animation). Wie viele Bögen, wie viele Anhänger und wie gross,
  folgt aus der Breite (`festUnit`, `frieze`): `verify:festtage` hält jede Breite von 280 bis 3840 gegen die Regeln.
  Nichts wird mehr in eine Ecke geschoben, halb durchsichtig oder hinter einen Block gelegt; was unter 1.3.5 bis 1.3.7 über
  `z-[15]` und zwei Schichten steht, gilt nicht mehr. **Ein Szenario, das eine Höhe misst, rechnet die Girlande heraus**
  (`ordner-handy`), sonst hängt es am Datum. **Doppelte** (`lib/titleTwins.ts` rein, `lib/twinCleanup.ts` räumt,
  `reader/Twins.tsx`): sicher ist nur derselbe Name ohne Gross/klein, Akzente, Zeichen und „(Official)“ — oder derselbe
  verknüpfte Comick-Titel; Ähnliches, andere Namen und Ausgaben („Colored“) sind „Vielleicht“ und nie von selbst gewählt.
  **Wer bleibt, hat der Nutzer festgelegt:** was Kapitel hier hat, vor dem, was keine hat; haben beide welche, der mit
  mehr; sonst, was sich lesen lässt, dann, was früher da war. Der Bleibende ist mit seinem Grund markiert, die übrigen
  sind vorgewählt, und vor dem Löschen steht da, wie viele Kapitel mitgehen. Was der Gehende wusste (Gelesenes, Sterne,
  Stand, Schlagwörter, Notiz, Cover, Comick), bekommt der Bleibende **vorher**; gelöscht wird nur, was Sondra selbst
  geladen hat, in Drive in den Papierkorb, nie etwas in einem eigenen Ordner. „Von Comick kopieren“ legt einen Titel, den
  es hier schon gibt, nicht mehr ein zweites Mal an, sondern verknüpft ihn. „Kein Doppel“ merkt sich das Paar.
  **Cover je Quelle** (`lib/coverSources.ts`): jede installierte Quelle steht für sich (`q:<id>`) mit der Zahl ihrer
  Cover, die mit den meisten zuerst; für viele Serien zählt Sondra an höchstens zwölf (`countCovers`, `COMPARED`), wer die
  meisten kennt, und was der besten fehlt, darf auf Wunsch von den anderen kommen. AniList zählt erst auf den Klick mit.
  **Bild aus dem Player** (`lib/playerShot.ts`, `player/PlayerShot.tsx`; Knopf im Bild, Taste G, mit Umschalt der
  Ausschnitt): das ganze Bild oder ein Stück davon, aus den Bildpunkten des Films statt vom Bildschirm (Zoom und Fenstergrösse machen nichts unscharf, Helligkeit
  und Spiegeln gehen mit), nach „Screenshots“ der Galerie mit Serie, Folge und Zeit im Namen; von der Karte
  aus auch als Cover. Ein Film aus dem Tresor hat den Knopf nicht. **Übergänge** (`lib/exits.ts`, `lib/travel.ts`,
  `Glide.tsx`, `Fold.tsx`; DESIGN.md, „Motion“): Menüs, Blätter und Leisten gehen, wie sie kamen — ein Beobachter für die
  ganze Seite, kein Bauteil muss etwas wissen; was er selbst
  einsetzt und wegnimmt, muss er übersehen (`takeRecords`), sonst dreht er sich endlos und die Seite steht —, ein Cover wächst aus seiner Kachel in den Kopf der Serie und zurück,
  gefilterte Listen gleiten, Aufklappbares entfaltet sich, Balken laufen über `transform`. Beim Sperren ist alles sofort
  weg. (Die Reise eines Covers geht seit 1.3.19 ohne View Transitions, s. dort.) **Ein Szenario, das
  eine Serie öffnet, wartet auf `[data-cover-box="head"]`,** bevor es liest. **Ein Szenario, das nach dem Schliessen nachsieht, wartet auf das Verschwinden:** der gehende Knoten steht noch
  rund 0,2 s da, ohne Kennung, Rolle und `data-…`. **Vibration ausprobieren** (`components/vibration/`, `lib/pit.ts`,
  `lib/wheel.ts`, `lib/rhythms.ts`): Kiste mit Formen (werfen, kippen, schütteln), Polster zum Platzen gegen die Zeit,
  Glücksrad, acht Pads mit Rhythmen und Aufnahme, darunter ein Streifen, der jeden Stoss aufzeichnet. `haptic(kind, power)`
  kennt dafür eine Stärke; eine App vor 1.3.18 macht daraus den üblichen Stoss, ein Browser einen längeren.
  **„Gemeinsam schauen“:** solange der Film der eingeladenen Seite noch nicht auf der gemeinsamen Stelle ruht (`arrived` in
  `lib/watchTogether.ts`), ist sein eigenes Losspielen niemandes Klick — vorher warf es beide an den Anfang, wenn es sich
  mit einem Sprung kreuzte.
  **Sicherheit, noch einmal durchgesehen:** die Android-App öffnet von aussen nur Seiten von Sondra, nie eine ihrer
  inneren Adressen (`isPage` in `MainActivity`, `isInner` in `Bridge`; **eine neue Adresse unter `/__app/` antwortet mit
  `guarded()`** — nosniff, CSP-Sandbox — und nennt nie HTML oder SVG), und nimmt geteilte Dateien nur als `content:` aus
  fremder Hand; der Emulator prüft es. Links aus fremden Daten (Quellen, Stores, Kalender) gehen durch
  `webLink`/`openLink` (`lib/webLink.ts`). Server: eine Playlist hat höchstens 60 000 Zeilen, bei IPv6 gilt nur, was
  wirklich im Internet liegt. Windows-App: Arbeitsordner für FFmpeg und WebDAV heissen nach ihrem Prozess
  (`desktop/leftovers.mjs`: `workFolder` statt `mkdtemp`), gehen mit Sondra und nach einem Absturz beim nächsten Start; eine
  unlesbare Adresse beendet nur ihre eigene Anfrage; das Anmeldefenster für Comick bekommt keinerlei Rechte. Antworten von
  Comick und AniList holt die Seite mit `no-store`, und die angefangene Anmeldung bei Comick liegt versiegelt statt im
  `sessionStorage`. **Nicht gelaufen:** auf einem Telefon (Vibration nie gespürt, Kippen und Schütteln nur nachgestellt),
  gegen das echte Comick, AniList und Google Drive. Eine ältere Android-App ist erst nach dem Update geschützt.
- **1.3.19** (1.1.2027; Szenarien „lesen-ruhig“, „fluid“, „einstellungen“; `verify:reader`; Meldung: „seit neuem update
  sehr sehr Buggy und laggy dazu scrollen nicht mehr smooth und angenehm in lesen beim lesen und vibrations demo soll
  stoppen wenn man aus den Einstellungen geht animationen sind nicht smooth satisfying und seidig“): gemessen wurde gegen
  1.3.17 und 1.3.18 mit Spuren des Browsers (Handy nachgestellt, Rechenzeit auf ein Viertel gedrosselt). **Was das Lesen
  aufhielt, waren vier Dinge, die nicht das Lesen sind:** (1) Jede Seite schrieb die ganze Leseliste neu, packte und
  versiegelte sie, danach die Datenbank — mit 18 000 Ständen (eine Bibliothek aus Comick oder Mihon) bis zu elf Aussetzer von
  rund 250 ms in zwanzig Schwüngen. Jetzt hat der offene Leser seine eigene Zeile (`savePlace`, `sondra:lesen:hier`,
  versiegelt wie alles); `readStands()` legt sie über die Liste, `foldPlaces()` nimmt sie hinein: nach dem Schliessen,
  beim Weglegen der Seite, beim nächsten Start und **vor allem, was die Liste selbst liest oder schreibt** — wer
  `sondra:lesen:stand` roh liest, ruft vorher `foldPlaces()`. (2) `lib/readingNow.ts`: Datenbank und Runden mit Drive warten
  mit `whenNotReading(name, …)`, bis niemand mehr liest, und laufen sofort, wenn die Seite in den Hintergrund geht. (3) Die
  Festtage liefen hinter dem Leser weiter und kosteten je Bild einen Durchgang durch alle Stile (`lib/pageRest.ts`:
  `useCoversPage()` in **allem, was die ganze Seite deckt**; ein neues Vollbild braucht es auch). (4) Seiten kamen erst
  1 600 px vor dem Fenster — weniger als ein Schwung mit dem Daumen; jetzt 3 600 px voraus (`AHEAD`), und losgelassen wird
  nach Entfernung statt nach Zahl (ein Kapitel aus schmalen Streifen verlor Seiten, die noch im Bild waren).
  **Datenbank in einem Worker** (`lib/databaseBytes.ts`, `workers/database.worker.ts`): gebaut und versiegelt neben der
  Seite; auf der Seite selbst nur, wenn sie gerade weggelegt wird. `sealText` nimmt den Text, der eben für `localStorage`
  versiegelt wurde, noch einmal, statt ihn zweimal zu rechnen. Einen grossen Wert, der gerade neu geschrieben wird, kann
  Chromium einen Augenblick nicht lesen („Failed to read large IndexedDB value“, etwa aus einem zweiten Tab): das heisst nie
  „nicht da“, sondern noch einmal fragen (`lib/readAgain.ts`). Auch das Rauschen nach einem Update (`lib/sweep.ts`) läuft
  in einem Worker. **Cover** (`lib/coverTiles.ts`, `workers/cover.worker.ts`): ein Worker zeichnet, die Seite zeigt ein
  `<img data-cover>`; bis 1.3.18 war jede Kachel ein Canvas, und hundert davon trug die Seite bei jedem gescrollten Bild
  mit. SVG, Bilder ohne CORS und der Ausschnitt-Editor (`live`) zeichnen weiter auf ein Canvas — **ein Szenario sucht
  `[data-cover="there"]`, nie `canvas`** (`middleOf` in `lib.mjs`). **Reise ohne View Transitions** (`lib/travel.ts`):
  `flushSync`, dann fliegt eine Kopie des Bildes über die neue Seite; ein Druck landet darunter, Scrollen beendet sie.
  **Lange Listen bleiben** (`Stays.tsx`, React `<Activity>`, ab 41 Einträgen): zurück zeigt sie erst, was sie zeigte, das
  Neue kommt in einer `startTransition`; was darin eine Messung macht, muss mit 0 × 0 rechnen (`Glide.tsx`). Was nicht mehr
  zu sehen sein darf (einzeln gesperrt, entfernt), zeigt sie auch in diesem Augenblick nicht (`ids`), und die Reise eines
  Covers endet mit jeder Änderung der Sperre. Neu geöffnet zeichnet eine Liste zuerst, was auf den Bildschirm passt
  (`useFirstScreen`), den Rest gleich danach in Stücken: mit 300 Serien dauerte der längste Halt beim Wechsel des Reiters
  256–425 ms, jetzt 112–237; wer Kacheln zählt, wartet kurz. **Festtage**:
  je Teil eine lange WAAPI-Bahn (`components/fest/gait.ts`, `Lively.tsx`) statt CSS in kurzen Runden. **Vibration
  ausprobieren** endet mit dem Verlassen (`VibrationPlay`, Prop `open`; das Fenster der Einstellungen bleibt eingehängt,
  deshalb lief ein Rhythmus weiter). Gemessen (je derselbe Ablauf, 1.3.18 → 1.3.19): Hauptfaden beim Lesen mit Festtag
  4,7 → 2,9 s und dabei 12 000 → 16 500 px weit gekommen; still liegender Leser 326–503 → 0–1 ms je zwei Sekunden; zurück
  in eine Bibliothek mit 300 Serien 6 → 37 gezeigte Bilder. **Nicht gelaufen:** auf einem echten Telefon — alle Zahlen sind
  aus Chromium mit gedrosselter Rechenzeit und ohne Grafikkarte.
- **Eine Datenbank für Merkliste und „Lesen“** (1.2.8, Wunsch: „es braucht einen
  Speichern-Button, dann soll es statt JSON SQLite nutzen … genau so wie im Tab
  Merkliste alles gespeichert wird“, „kann Lesen nicht die gleiche SQLite-Datei
  nutzen wie alles andere?“; `lib/sqlite.ts`, `lib/sondraDb.ts`,
  `reader/SaveLesen.tsx`): „Lesen“ steht in **derselben SQLite-Datei** wie die
  Merkliste, in eigenen Tabellen — `lesen_serien` (Cover auch aus einer Datei,
  Ausschnitt, Form, Name, Art, Stand, Sterne, Notiz, Schlagwörter, Ansicht,
  `updated_at`), `lesen_staende` (Seite, Seiten, gelesen, geändert),
  `lesen_entfernt`, `lesen_comick`, `lesen_einstellungen`. **Auf dem Gerät:**
  `Sondra.sqlite` (Merkliste samt eigener Cover und „Lesen“) in IndexedDB
  `sondra-datenbank` und in der App als Datei im Datenordner (`durable.mjs`,
  `db-read`/`db-write`), geschrieben 1,5 s nach jeder Änderung in einem der beiden,
  beim Verlassen oder Verbergen der Seite und sofort auf **„Speichern“** — wie die
  Merkliste ihr JSON sofort und ihre SQLite-Kopie danach schreibt. **Nicht** im
  `localStorage` (`sondra:sqlite_db` bleibt die kleine Kopie der Merkliste allein):
  die Cover von „Lesen“ sind Bilder, und eine Datenbank, die dort nicht mehr passte,
  ging ohne Wort verloren. **Zuerst lesen, dann schreiben** (1.2.9, `lesenReady` in
  `sondraDb.ts`, einmal beim Start): erst die neueste Kopie je Schlüssel
  (`hydrateLesen`), dann jede Kopie — IndexedDB, die Dateien der App, `Sondra.sqlite` —
  **Ding für Ding** hineingeführt (`lesenStep`: je Stand und Serie gewinnt die spätere
  Änderung). Der Abgleich mit Drive (`sharedRound`) und das Sichern der Datenbank
  (`saveSondraDb`) warten darauf. In 1.2.8 liefen beide beim Start auf dem, was der
  (oft volle) `localStorage` hielt — ältere Sterne, Notizen und Cover aus Drive kamen
  mit frischem Zeitstempel zurück und schlugen die eigenen (Szenario „lesen“: voller
  Speicher, Änderung ohne Drive, Neustart mit Drive; gegen 1.2.8 gelaufen, scheitert es
  dort). Eine Merkliste kommt aus der Datenbank nur zurück, wenn dieses Gerät keine hat.
  **„Speichern“ hält nie auf Drive:** das Gerät meldet sich sofort, die Runde mit Drive
  läuft dahinter („Drive: gleicht ab …“, dann „in Drive“ oder ihr Problem). **„Speichern“** steht in der Kopfzeile von „Lesen“ und im
  Bearbeiten-Dialog neben „Fertig“; es ist ein sofortiges Schreiben zusätzlich zum
  Speichern beim Ändern, kein Entwurf (ein versehentlich geschlossener Dialog verliert
  nichts), startet einen Abgleich mit Drive, wenn der an ist, und sagt
  „Gespeichert um 14:32 · auf diesem Gerät · in der App · in Drive“ — oder sichtbar,
  was nicht ging. **Die Zeile steht unter der Kopfzeile, nicht in der Reihe der Knöpfe**
  (1.2.9, „UI wird zerstört, wenn man Speichern drückt“: dort schob sie „Mehr“ und die
  übrigen Knöpfe auf eigene Zeilen; `SaveLesenLine`, Szenario „lesen“ misst die Knöpfe vor
  und nach dem Drücken). Kopfzeile und Bearbeiten-Dialog haben je ihren eigenen Druck
  (`SavePlace`) — der Dialog öffnet nicht mit der Zeile eines Drucks in der Kopfzeile. **In Drive** liegt alles in `Sondra/Merkliste/Sondra-Merkliste.sqlite`;
  **ein Abgleich für beide Hälften** (`sharedRound` in `googleDrive.ts`, `lesenStep`
  in `lesenDrive.ts`), damit nie zwei Runden die Datei übereinander schreiben. Eine
  Hälfte, deren Schalter aus ist, geht so zurück, wie die Datei sie hielt — nie als
  Kopie dieses Geräts oder leer; eine Datei ohne `lesen_*` (eine ältere Sondra
  schrieb sie) heisst „nichts von Lesen“, nicht „alles entfernt“. **Ältere
  Fassungen:** 1.2.7 und früher schreiben die Datei ohne die Tabellen von „Lesen“
  zurück, wenn sich ihre Merkliste ändert; die nächste Runde eines neueren Geräts
  schreibt sie wieder hinein. Verloren geht dabei nichts: die
  `Sondra/Lesen/Sondra-Lesen.json` von 1.2.7 wird in jeder Runde gelesen,
  zusammengeführt und — **nur wenn es sie gibt** — mit dem zusammengeführten Stand
  zurückgeschrieben (`readLegacyLesen`); ein 1.2.7-Gerät liest also auch, was hier
  geschah, und Entfernungen stehen dort weiter. Neu angelegt wird sie nie. **Die
  Sicherung** in „Lesen“ ist diese Datenbank (`Sondra-<Datum>.sqlite`); eine
  JSON-Sicherung von früher lässt sich weiter einlesen. **Einlesen wie in der
  Merkliste:** zusammengeführt über `lesenStep` (je Stand und Serie gewinnt die
  spätere Änderung, was nur eine Seite hat, bleibt), mit „Rückgängig“ gleich bei
  der Meldung (`importBackup` gibt `undo`: jeder Schlüssel wie vorher). `verify:lesen-drive` (SQLite-Rundweg samt 180-KB-Cover,
  Merkliste daneben unverändert), Szenario „lesen“ (alles einer Serie bleibt nach dem
  Neuladen und kommt, mit geleertem `localStorage` und ohne Kopien je Schlüssel, aus
  `Sondra.sqlite` zurück; Drive-Nachbau: Merkliste aus, „Lesen“ an und umgekehrt,
  ein zweites Gerät bekommt Sterne und Notiz). **Nie gegen echtes Google gelaufen.**
- **Kalender** (`#kalender`, `CalendarPanel.tsx`, `lib/calendar.ts`,
  `lib/calendarReminders.ts`, 26.11.2026, Wunsch: ein Kalender-Tab, in den man
  auch selbst Sachen mit Zeit eintragen kann): die Woche, Montag bis Sonntag —
  sieben Spalten am Schreibtisch, am Handy die Tage untereinander. Zwei Arten
  von Einträgen: **eigene** (Name, Datum, Uhrzeit, Ende, Wiederholung einmalig /
  täglich / jede Woche, Notiz, Erinnerung) in `localStorage`
  (`sondra:kalender`, höchstens 500), und **Serien mit Sendetag** — `airing`
  (`{ weekday, time?, remind? }`) am Eintrag der Merkliste, von Hand
  eingetragen, nie geraten, reist mit der Liste (`normalizeAiring`; ohne diese
  Normalisierung würde `normalize()` das Feld beim nächsten Lesen verwerfen).
  Eine Serie erscheint, solange sie „Am Schauen“ ist, mit „Nächste: Staffel 1,
  Folge 5“; ein Klick öffnet den Eintrag, „Zur Serie“ geht in die Merkliste.
  **Die eigenen Einträge gehen seit 1.3.8 über Drive** (unten, „Gleich auf jedem
  Gerät“); ohne Drive bleiben sie im Browser, und die Seite sagt es. **Rechnen auf Kalendertagen, nie auf Stunden**
  (`addDays` über `Date.UTC`): eine Woche sind sieben Daten, auch die, in der
  die Uhren umgestellt werden; 18:00 bleibt 18:00 (`startsAt`, die Woche hat
  dann 167 oder 169 Stunden). `verify:calendar` läuft in `Europe/Berlin` über
  29.3. und 25.10.2026. **Erinnerungen** nur, solange Sondra offen ist (es gibt
  keinen Server, der ein geschlossenes Programm weckt; der Satz steht unter der
  Woche): alle 30 s `dueReminders` — fällig ab „Zeit minus Vorlauf“ bis 30 Min.
  nach der Zeit, je Vorkommen einmal (`sondra:kalender:erinnert`, eine Woche),
  nichts Älteres wird beim Start nachgeholt. Sie kommen als Zeile unten links
  (`ReminderLines`, immer sichtbar), als Meldung des Systems und, wo
  eingerichtet, aufs Handy. Szenario „kalender“.
- **Meldungen aufs Handy** (nur in der App, `desktop/push.mjs`, `desktop/net.mjs`,
  `lib/push.ts`, `PushSettings.tsx`): ntfy, Telegram oder Pushover, wie bei
  WebDAV — **der Dienst ist die eigene Wahl, nichts ist eingebaut** (das
  ntfy-Serverfeld beginnt leer), die Schlüssel (Bot-Token, Pushover-Schlüssel,
  ntfy-Token) liegen mit `safeStorage` in `push-geheimnisse.bin`, die Seite
  konfiguriert, testet und sendet über `sondraApp.push(…)` und liest nie einen
  zurück. **Keine Protokollzeile trägt eine Adresse** — Telegram führt den
  Token im Pfad; `send` in `net.mjs` meldet nur einen Grund, nie die Adresse.
  ntfy bekommt die JSON-Form (ein Umlaut im Titel passt in keinen Kopf). Wann:
  Download fertig, neue Folge (auch eine bessere Sprachfassung),
  Erinnerung aus dem Kalender — je ein Schalter. `sendAppNotification` kennt
  `push:`; `announce()` in `newEpisodes.ts` ruft `sendPush` selbst auf. Der
  eine Satz „verlässt dieses Gerät“ steht auf `panel-cool`. `net.mjs` hält den
  HTTP-Helfer, den auch WebDAV benutzt. `npm run verify:push`.
- **Danach herunterfahren** (nur Windows-App, `desktop/power.mjs`,
  `PowerAfter.tsx`, `lib/power.ts`): ein Feld „Danach“ — Nichts / Herunterfahren
  / Ruhezustand — beim Einzel-Download und im Stapel; **die Wahl wird nie
  gemerkt** (ein Schalter von gestern schaltete sonst beim nächsten Download
  ab, auf den keiner wartet). Die Seite nennt eine Aktion, nie einen Befehl;
  `power.mjs` kennt genau zwei (`shutdown /s /t 0`, `shutdown /h`). Der
  Energiesparmodus fehlt mit Absicht: `SetSuspendState` geht bei eingeschaltetem
  Ruhezustand in den Ruhezustand. Der Countdown (60 s, „Abbrechen“, „Jetzt“,
  Escape bricht ab) gehört der Seite; stirbt sie, geschieht nichts. Er beginnt,
  wenn nichts mehr lädt oder wartet, **mindestens ein Download fertig wurde**
  (`finishedRun`, gezählt in `recordDownload`) und kein Eintrag nach einem
  Abbruch wieder wartet; er nennt, wie viele fehlschlugen. Ruhezustand aus in
  Windows: der Satz sagt, wie er sich einschaltet. `npm run verify:power`.
- **Sprach-Reihenfolge und bessere Fassungen** (`lib/languages.ts`,
  `LanguageOrder.tsx`, `chooseAniworldLanguage` in `api/extractors.js`,
  26.11.2026): AniWorld hat Deutsch, Deutsch untertitelt und Englisch
  untertitelt; die **Reihenfolge** (`sondra:sprachen`, Voreinstellung wie
  „Automatisch“ schon immer: untertitelt, Deutsch, Englisch — nicht die des
  Beispiels, sonst änderte sich still, was jeder bekommt) wählt je Folge die
  erste Fassung, die es gibt; eine ausdrücklich gewählte Fassung gilt zuerst,
  fehlt sie, **entscheidet die Reihenfolge, nicht der Hoster**. Das passiert in
  einem Aufruf (`languagePriority` an `/api/resolve`, nur die drei Codes). Der
  Dateiname trägt `[Ger-Dub]` weiter nur bei ausdrücklicher Wahl. **Je Folge wird
  gemerkt, in welcher Fassung sie kam** (`langs` am Eintrag, nach dem Laden einer
  Folge einer Serie der Merkliste, aus `currentLangKey`). **Bessere Fassungen
  werden angeboten, nie eingesetzt:** einmal am Tag, in der App im Takt der
  neuen Folgen, fragt `checkLanguageUpgrades` für höchstens sechs Folgen in
  schlechterer Fassung (`languagesOnly`: eine Seite, kein Hoster, zwei Sekunden
  Pause) — eine Folge in der besten Fassung wird nie gefragt — und legt
  `upgrades` an den Eintrag; die Serienseite sagt „Bessere Sprachfassung:
  Folge 3 gibt es jetzt: Deutsch“ mit „Folge 3 laden“ und „Nicht mehr zeigen“
  (`upgradesIgnored`), im Menü „Nach besserer Sprache suchen“ von Hand. **Eine
  Prüfung ist keine Änderung:** sie setzt `updatedAt` nicht (wie
  `onlineAvailable`), das Laden in besserer Fassung schon. **Die geladene Datei
  bleibt, wo sie ist** — Sondra löscht nichts; die neue liegt daneben. Wer „Folge
  3 laden“ nimmt, stellt dabei die gewählte Fassung des Downloaders um (so
  arbeitet das Laden aus der Merkliste immer). `verify:language`, Fälle in
  `verify:extractors`.
- **Herunterladen: Erkennen, Zusammensetzen, Laden** (16.10.2026). Adressen
  liest `extractAddresses` (`lib/download.ts`) aus jedem Text — Komma,
  Semikolon, Zeilen, Anführungszeichen, Punkt am Satzende; ins einzeilige
  Feld kommen sie mit „, " getrennt. HLS (`.m3u8`, auch als `audio/mpegurl`)
  geht durch `/api/stream`: der Dienst schreibt die Playlist um, jede
  Adresse darin bekommt ein eigenes Token, und die Seite setzt die Segmente
  (samt getrennter Tonspur, samt `EXT-X-BYTERANGE`) mit FFmpeg per
  Stream-Kopie zu einer MP4 zusammen (`downloadHls` in `lib/studio.ts`);
  verschlüsselte Streams bleiben abgelehnt. Einträge einer Liste haben eine
  feste `id`, nicht ihre Position — eine Playlist, die sich auffaltet,
  verschob sonst alle Zeilen danach. `boundedFetch` prüft Zertifikate
  immer; hinter einem Schul- oder Firmenproxy hilft der Zertifikatspeicher
  des Systems (`tls.getCACertificates('system')`), nie `rejectUnauthorized:
  false`. `npm run verify:download` prüft das ohne Netz.
- **Abspielen hakt in der Merkliste ab** (`lib/episodeMatch.ts`,
  `player/MerklisteTick.tsx`): aus dem Dateinamen Serie, Staffel und Folge
  („S01E13“, „1x13“, „Titel - 13“, „Staffel 1 Folge 13“), der längste
  passende Titel der Liste gewinnt; ohne Staffel im Namen die eine Staffel,
  die, bei der der Eintrag steht, oder durchgezählt. Ab 90 % wird genau diese
  Folge abgehakt (`seenEpisode`, nie andere, nie wieder ab), der Stand rückt
  über `settle`; unter dem Bild steht es mit „Rückgängig“, abschaltbar im
  Zahnrad („In der Merkliste abhaken“). **Abgehakt wird nur, was in derselben
  Datei unter 90 % lief** (`armed` in `MerklisteTick`): beim Wechsel zur
  nächsten Datei kommt der Name einen Render vor der zurückgesetzten Uhr an,
  und mit „Automatisch weiter“ war jede Folge abgehakt, sobald sie begann.
  Eine Serie von aussen öffnen: `requestOpenSeries` + Reiter wechseln.
- **Neue Folgen melden** (nur in der App, `lib/newEpisodes.ts`): eine Minute
  nach dem Start, dann alle drei Stunden, jede Serie „Am Schauen“ mit
  AniWorld-Adresse nacheinander über das eigene `/api/resolve`. Gemeldet wird
  über eine Windows-Benachrichtigung nur, was seit der letzten Prüfung
  dazukam — die erste merkt sich nur den Stand —, jede Folge einmal; ein
  Klick holt das Fenster nach vorn (`sondra:focus`) und öffnet die Serie.
  **Eine Online-Prüfung ist keine Änderung:** `checkOnlineUpdates` setzt
  `updatedAt` nicht mehr, sonst gewann die ältere Fassung dieses Rechners
  beim Abgleich mit Anytype über Folgen, die anderswo abgehakt wurden.
  **`/api/resolve` liest Optionen aus dem geparsten `body`,** nie aus
  `request.body?.…`: der Server der App (und `dev:service`) reicht den Körper
  als Text weiter, Vercel als Objekt. So lief in der App die Prüfung nie,
  und Sprache und Netzwerkadapter fehlten beim Auflösen. Eine Prüfung löst
  nie eine Folge auf; geht sie nicht, heisst die Antwort `status: 'unknown'`,
  und „Online prüfen“ sagt es in einem Satz. AniWorld steht hinter
  DDoS-Guard und lässt Rechenzentren nicht durch — geprüft wird gegen
  nachgebaute Seiten (`verify:extractors`, `verify:resolve`). Gezählt werden
  nur Links auf die eigene Serie (`/stream/<slug>/staffel-n`); jeder
  Staffel-Link und `data-season-id` machten die „Staffel 21“ einer fremden
  Serie zur neuesten. **Neu ist, was die Liste nicht kennt** (`onlineNews`):
  eine fehlende Staffel oder Folgen über die bekannte Zahl hinaus — im
  Rückstand sein ist nichts Neues. „Auf die Merkliste nehmen“
  (`takeOnlineNews`) ergänzt Staffel oder Zahl, bei geteilten Staffeln den
  letzten Teil, und lässt den Stand über `settle` auf der ersten ungesehenen
  Folge; vorher sprang „Zur neuen Folge springen“ über Ungesehenes hinweg.
- **Discord** (nur in der App, aus bis zum Schalter in der Merkliste,
  `desktop/discord.mjs`): spricht Discords lokale Pipe direkt. Gesendet wird
  erst nach `READY` und dann einmal je Änderung — vorher löste jede Antwort
  Discords einen neuen Rahmen aus, rund 50 000 je Sekunde. Rahmen, die die
  Pipe in Stücken liefert, werden gesammelt, bis sie ganz sind. Ausschalten
  schliesst die Pipe; Discord nimmt den Status dann selbst weg. `npm run
  verify:discord` spielt das gegen eine nachgebaute Pipe durch.
- **Serien** (bis 1.3.15 „Merkliste“; `#serien`, `MerklistePanel.tsx`, Daten in
  `lib/merkliste.ts`): ein Speicher für den Tab und „Merken“ im
  Herunterladen (`useMerkliste`, `localStorage` `sondra:saved_links`,
  Projektdatei unter `merkliste`). „Folge n laden“ legt den Eintrag mit
  `requestLookup` ab und wechselt den Tab; das Herunterladen nimmt ihn beim
  Öffnen (`takePendingLookup`). Covers aus Dateien werden als JPEG
  verkleinert, weil sie im `localStorage` liegen.
  **Gezählt wird nie über das Ende hinaus:** gesehene Folgen jenseits der
  bekannten Anzahl fallen weg (`cleanWatched`), und jede Änderung am
  Gesehenen setzt den Stand über `settle` auf die erste ungesehene Folge —
  ab der Staffel, dann die folgenden, dann Lücken davor; ist alles gesehen,
  wird der Eintrag „Fertig“. Vorher ging der Stand einfach eins weiter, und
  „Alle gesehen“ liess eine Staffel mit 39 Folgen auf „Folge 40“ stehen
  („40/39“). **Teile** (`MerkSeason.parts`) sind Abschnitte einer Staffel,
  keine eigenen Staffeln: die Folgen zählen durch, `episodes` der Staffel
  ist die Summe der Teile (`withParts`), Gesehenes und Stand bleiben an der
  Staffel; `partsOf`/`partProgress` leiten je Teil Bereich und Fortschritt
  ab. Ein offener Teil ohne Gesehenes wird beim Auflösen einfach
  weggenommen. Kacheln sind 2:3 (Filmposter) oder je Serie 5:7 (Manga,
  `tileFormat`, `TILE_FORMATS`); Vorschau und Staffel-Fenster folgen dem
  Format, der Ausschnitt bleibt gültig. Der Ausschnitt eines Covers liegt
  als `coverFrame` (x, y in %, Zoom 1–3) neben jedem Cover — an der Serie,
  der Staffel und dem Teil — und wird von `CoverImage` überall gleich
  gezeichnet (der Editor dafür, `FrameEditor`, ist ein `block`: als
  Inline-Span in einem Wrapper mass er 0 × 0, und kein Bild liess sich
  ziehen): auf einen Canvas in Gerätepixeln (ResizeObserver mit
  `device-pixel-content-box`; weicht der Wert von CSS × `devicePixelRatio`
  ab, gilt das Produkt), aus einer Pyramide von Halbierungen (`halve`), nie
  als `<img>`, das der Browser in einem Schritt verkleinert — das sah
  überschärft aus. Covers aus Dateien: längere Seite 720 px, ebenso in
  Halbschritten, als WebP 0.9 (sonst JPEG 0.92).
  Statistik und ihr Bild in den Grüntönen der Palette (`ink`, `faint`,
  `rule`): Tailwinds Amber und Slate lagen im dunklen Thema bei Lc 0 bis 17,
  „Fertig“ war unsichtbar. Felder in den Fenstern stehen in `Group`, einer
  benannten Gruppe — die Beschriftung allein nannte für Screenreader nichts.
  Export als `Sondra-Merkliste-<Datum>.json`
  (`exportMerkliste`), Einlesen führt zusammen (`mergeMerkliste`: dieselbe
  Serie per `id` oder Name, die zuletzt geänderte Seite gewinnt) und lässt
  sich zurücknehmen.
  **„Bis wohin?“** (25.10.2026, Wunsch: „wie viel man schauen muss, um an
  einen selbst gewählten Punkt zu kommen“; `lib/watchPlan.ts`,
  `WatchPlanner.tsx`): auf der Seite einer Serie, ab `xl` rechts neben
  Kopf und Staffeln (eigene Spalte — als Rasterzeile gestreckt, schob
  „Genauer rechnen“ die Staffeln nach unten), darunter sonst. Ziel ist
  Staffel + Folge oder „Ende Staffel n“ / „Ganze Serie“; gezählt wird ab
  dem Stand, Gesehenes nicht (Lücken davor auch nicht), mit den Längen der
  Serie samt Ausnahmen, Filme nach den Staffeln. Eine Staffel ohne
  Folgenzahl auf dem Weg wird genannt („mind.“), nie geraten. Darunter die
  Rechnung in Worten („21 Folgen à 24 Min., ohne Vorspann (1:30) — statt
  …“), dann „Bei [2] [am Tag | pro Woche] → Tag“ (heute zählt als erster
  Tag) und „Bis zum [Datum] → so viel am Tag“. Das eigene Tempo kommt aus
  dem Verlauf (`recentPace`: vier Wochen, mindestens eine Woche geteilt,
  damit ein Abend keine Gewohnheit wird) und ist die Vorgabe. „Genauer
  rechnen“: von vorn, Vorspann überspringen (am Ton erkannt, an der Serie
  oder wie im Player), Tempo 1–2× (Vorgabe aus dem Player). Tempo und
  Optionen bleiben im `localStorage` (`sondra:merkliste:rechner`). **Ziel
  merken** legt `goal` an die Serie (`{season, episode, by?, setAt,
  count}`, reist mit der Liste): die Serie sagt dann „Ziel: … — noch 6
  Folgen, 2 am Tag reichen · 1 vor dem Plan“ (gegen ein gleichmässiges
  Tempo seit dem Setzen), das Poster „Ziel · noch 6“. Die alte Zeile
  „1/Tag: fertig … · 2/Tag: …“ ist darin aufgegangen.
  **Teilen, nur lesend** (30.10.2026, `lib/merkShare.ts`, `lib/shareCover.ts`,
  `lib/qr.ts`, `MerklisteShare.tsx`; am selben Tag neu gemacht: „bei merkliste
  teilen braucht es einen effektiveren weg“, „ohne server und ohne apis“,
  „bilder auch im link“): die Liste steht im Link selbst, nichts wird
  hochgeladen, kein Dienst gefragt — wer den Link hat, sieht sie. **Gewählt
  wird, was mitgeht:** Am Schauen ist vorgewählt, Pillen je Stand und Häkchen je
  Serie; „Empfehlen“ auf der Seite einer Serie öffnet dasselbe Fenster mit
  genau ihr. Mit Titel, Stand, Bewertung und Fortschritt (abschaltbar),
  **nie** mit den Adressen der Folgen oder Notizen. **Bilder im Link:** je
  Serie ein eigenes kleines Bild, der Ausschnitt der Kachel (`coverFrame`)
  in ihrer Form (2:3 oder 5:7), in drei Grössen — „Winzig“ (6 × 9 Pixel,
  Helligkeit 4 bit, Farbe 4 bit je 3 × 3 Pixel, 33 Byte, glatt vergrössert ein
  Verlauf der Farben), „Klein“ (40 × 60, WebP, JPEG wo der Browser kein WebP schreibt),
  „Gross“ (96 × 144); aus einem Bild im Eintrag oder einer Adresse, die
  CORS erlaubt (sonst bleibt die Serie ohne Bild, das Fenster sagt es).
  Beim Lesen wird ein Bild nur geglaubt, wenn es nach den ersten Bytes
  eines ist (RIFF/WEBP, FFD8FF, oder genau 34 Byte „winzig“) und höchstens
  24 KB wiegt; es wird als `<img>` gezeigt, nie als etwas anderes.
  **Das Format** ist binär (Fassung 2) und in Spalten, damit der Link so kurz
  bleibt wie er kann („halte die links so klein wie möglich“): erst alle Titel
  (ein Block, mit Zeilenumbruch getrennt), dann je Eintrag ein Byte Flags
  (Staffel, Folge, gesehen weichen vom Üblichen ab, Bild, Manga, Stand), dann je
  eins Bewertung, dann nur die Zahlen, die nicht das Übliche sind — Staffel 1,
  Folge 1, nichts gesehen kostet nur sein Flag, und ohne Fortschritt fehlen die
  drei überall —, zuletzt die Bilder; deflate-raw, URL-sicher. Der Hash heisst
  `#g=` (sechs Zeichen weniger als `#geteilt=`, das weiter aufgeht), ein Teil
  trägt einen Namen aus vier Zeichen. Das Fenster zeigt, was die Bilder
  kosten („ohne Bilder: ein Link, 135 Zeichen“). Gemessen an dreissig
  Serien: 568 Zeichen ohne Bilder, 2 124 mit „winzig“ — ein Bild ist rund 52
  Zeichen. Nicht gemacht: ein grösseres Alphabet als Base 64 (rund 5 % kürzer,
  aber `)` `'` `,` `.` am Ende eines Links verwirren die Erkennung in Chats),
  und ein Wörterbuch für deflate (`CompressionStream` kennt keines). Links der
  ersten Fassung (JSON) gehen weiter auf. **Eine lange Liste kommt in Teilen:** ein Link bis 2 000
  Zeichen (Signal und manche Messenger schneiden darüber), sonst
  `#g=<name>.<n>.<von>.<Daten>`, höchstens 40; der Name ist ein Hash der
  Daten, damit Teile zweier Listen sich nie mischen. Wer sie öffnet, sieht
  „Teil 2 von 3 ist da“; die Teile liegen zwei Tage im `localStorage`
  (`sondra:geteilt:teile`) und setzen sich in jeder Reihenfolge zusammen, ein
  Link in einer schon offenen Seite (`hashchange`, gelesen aus `event.newURL`,
  weil das Routing die Adresse schon umgeschrieben haben kann) zählt wie ein
  neuer Tab. **Vier Wege nach draussen:** Link (oder die Links, einzeln
  oder alle auf einmal), „Als Text kopieren“ (`Frieren – S1E12 – 4/5`, eine
  Zeile je Serie, darunter der Link — auch für wen kein Sondra hat),
  **QR-Code** (`qrcode-generator`, Byte-Modus, Stufe L: er wird vom
  Bildschirm gelesen; Links für Codes höchstens 1 100 Zeichen, mehrere Codes
  nacheinander mit Zurück/Weiter; schwarz auf weiss in jedem Thema; die
  Kamera des anderen Telefons öffnet den Link — Sondra braucht keinen
  Lesevorgang), und die **Datei** `Sondra-Merkliste-<Datum>.sondra-liste`
  („SLST“ und dieselben Bytes), für was auch als Teile zu viel wäre. Ausserhalb
  des Browsers wird sie wie jede Datei geöffnet — `ingest` in `useIngest.tsx`
  schickt sie an `offerSharedFile`, nicht in die Sitzung —; Windows-Setup
  (`installer.nsh`: die Endung gehört Sondra allein, also Standard), Android
  (VIEW auf `content://` mit Namen `*.sondra-liste`, `Bridge.takeOpened` nimmt
  jede URI), die installierte Web-App (`file_handlers` mit Logo,
  `share_target`) und das MSIX des Stores (`fileAssociations`, im Lauf des
  Workflows gebaut, installiert und gestartet). Das Logo trägt die Endung
  wie `.sondra`: `DefaultIcon` auf die .exe in `installer.nsh` und, für
  die App ohne Setup-Rechte, in `registerSondraProjectIcon()`. **Empfangen**
  stellt beide Listen nebeneinander (`compareShared`): „Beide haben 5 ·
  nur bei Ihnen 12 · nur bei Mia 8“; die 8 stehen als Häkchen mit Bild,
  „Alle/Keine“, „wie dort“ oder „als Später“ (`entryFromShared`: dann ohne
  Stand, Bewertung und Folge), die gemeinsamen unter „Schon auf Ihrer Liste“.
  Gelesen wird nur Klartext: Obergrenzen (500 Einträge, 16 MB entpackt — eine
  Bombe wird abgebrochen —, Datei höchstens 12 MB), jedes Feld geprüft,
  Steuerzeichen raus. Die Adresse wird beim Laden gelesen, bevor das Routing
  sie umschreibt (`SHARED_AT_LOAD`). `verify:merkliste`, Szenario
  „merkliste“ (Empfehlen mit Bild, Text, QR, Datei, Teile in umgekehrter
  Reihenfolge, alter Link). Die QR-Codes wurden mit zwei Lesern gegengeprüft
  (jsQR, ZXing): jeder Code von Stufe 1 bis 40 liess sich von mindestens
  einem lesen, jsQR scheitert für sich an Stufe 23.
  **Rückblick** (30.10.2026, `lib/recap.ts`, `MerklisteRecap.tsx` in den
  Statistiken): ein Jahr aus den Daten, die jede abgehakte Folge trägt
  (`history`: `advance` und der Player-Haken schreiben sie) — Folgen,
  Sehzeit aus der Länge jeder Folge, stärkster Monat, längste Serie von Tagen,
  die fünf meistgeschauten Serien, zwölf Balken. Eine Folge, die zweimal
  abgehakt wurde, zählt einmal. Was vor dem ersten Datum abgehakt wurde, hat
  keines und zählt nicht; die Seite sagt, seit wann Daten da sind, statt
  ein Jahr zu behaupten. `verify:merkliste`, Szenario „merkliste“.
  **Stände** sind fünf: Am Schauen, Später, Pausiert, Fertig, Abgebrochen
  (Filterpillen nur für Stände mit Einträgen). Etwas neu Gesehenes nimmt
  eine pausierte oder abgebrochene Serie wieder auf (`settle` vergleicht
  die Zahl des Gesehenen), eine geänderte Folgenzahl nicht. MAL „On-Hold“/
  „Dropped“ und AniList „PAUSED“/„DROPPED“ kommen so an statt als „Später“.
  **Als Liste** neben „Als Poster“ (`sondra:merkliste:ansicht`): je Serie
  eine Zeile mit kleinem Poster, Stand, Balken mit Zähler, „noch 6 · 2 Std.
  24 Min.“ und +1 — `li` bekommt `max-w-none`, sonst greift die 34em-Regel.
  Sortierung „Am wenigsten übrig“ (Restzeit, Unbekanntes zuletzt).
  **Mehrere auf einmal bearbeiten** (4.12.2026, „bulk bearbeiten … Shift und Ctrl …
  Status anpassen und alles, was es gemeinsam hat“; `components/BulkEdit.tsx`, in
  Merkliste und „Lesen“ gleich): Strg/⌘ + Klick nimmt eine Serie dazu oder weg,
  Umschalt + Klick einen Bereich (`clickSelect` wie im Ordner), Strg+A alle
  gezeigten, Escape beendet es; mit dem Finger „Mehrere auswählen“ in „Mehr“, dann
  wählt ein Tipp. Eine Leiste unten (`BulkDock`) setzt Stand, Bewertung,
  Schlagwort dazu oder weg und entfernt (nach Rückfrage; die Merkliste mit
  „Rückgängig“); „Lesen“ dazu Art und „gelesen/ungelesen“. Geschrieben wird
  einmal für alle (`setManySeriesPrefs`, ein `setMerkItems`). **„Mehr“ hängt im
  Body** (`MoreMenu` in `MerkParts.tsx`, Portal mit `fixed`, in einem `dialog` in
  diesen): auf der Serienseite schnitt `overflow-hidden` es ab.
  `CoverImage` liegt in `components/CoverImage.tsx`, damit „In Staffel
  einordnen“ Poster zeichnet, ohne die Merkliste zu laden.
- **Merkliste in Anytype** (nur in der App): `desktop/anytype.mjs` spricht im
  Hauptprozess mit Anytypes lokaler API (`127.0.0.1:31009`, `Anytype-Version:
  2025-11-08`), koppelt über den vierstelligen Code (`/v1/auth/challenges`,
  `/v1/auth/api_keys`) und legt den Schlüssel mit `safeStorage` verschlüsselt in
  `userData` ab; die Seite sieht ihn nie, sie schickt über
  `sondraApp.anytype(action, …)` eine Aktion nach der anderen. **Seit Anytype
  0.51.6 kann ein Schlüssel an gewählte Spaces gebunden sein,** und `/v1` lehnt
  ihn ab (403 `v1_not_available_for_scoped_keys`, „…carries a space grant, which
  /v1 cannot honor“). Die erste solche Ablehnung schaltet die Verbindung auf
  `/v2` (`api: 'v2'` in `anytype.json`, neu bestimmt bei jeder Kopplung); ein
  Schlüssel für alle Spaces bleibt auf `/v1`, wo er immer lief. `/v2` hat kein
  „ganze Seite ersetzen“: Schreiben liest `?outline=true`, löscht jeden obersten
  Block (`delete_block`, `recursive`) und fügt den Text als
  `insert_blocks`-Markdown an — höchstens 512 Ops je PATCH, 256 Blöcke je Op,
  deshalb `markdownRuns` (zählt jede Zeile, schneidet nur vor einem neuen
  obersten Block). Ein Space ausserhalb der Freigabe heisst `not-granted`. Im
  Browser geht es nicht: Anytypes API sendet keine CORS-Kopfzeilen
  (anytype-heart, `core/api/server`), und die Merkliste sagt das in einem Satz
  statt eines toten Knopfs. In Anytype liegt eine Seite „Sondra · Merkliste“: oben
  lesbar, unten ein Datenblock (Base64 im Codeblock, damit Anytypes
  Markdown-Umbau ihn nicht verbiegt). Ein Abgleich (`syncMerkliste` in
  `lib/anytype.ts`) liest, führt zusammen (`mergeShared`: je Serie gewinnt die
  zuletzt geänderte Seite, Entferntes bleibt entfernt über
  `sondra:merkliste_removed`, Covers aus Dateien bleiben auf ihrem Gerät) und
  schreibt nur, wenn Anytype nicht schon genau das hält — verglichen mit der
  Seite, nicht mit dem zuletzt Geschriebenen. Läuft beim Öffnen des Tabs und
  2,5 s nach jeder Änderung. **Was bewusst zurückkommt, gilt als jetzt
  geändert** — „Rückgängig“ nach dem Entfernen (`restoreMerkItem`), eine
  eingelesene Datei (`importMerkliste`), das Zurücknehmen davon
  (`revertImport`). Die Seite in Anytype kennt die Entfernung noch, und eine
  Entfernung schlägt jede ältere Änderung: vorher meldete das Einlesen
  „3 neu“, und der nächste Abgleich nahm die drei wieder weg. Eine Entfernung,
  die eine spätere Änderung überholt hat, fällt aus der Liste. Anytypes
  Export lässt die Sprache am Codeblock weg; gelesen wird deshalb ab
  „## Sondra-Daten“. Steht dort ein Block, den Sondra nicht lesen kann, wird
  die Seite nie überschrieben (`unreadable`). **Verbinden lädt die Liste aus
  Anytype** (`loadFromAnytype`, Wunsch vom 21.10.2026: „soll die Daten von
  Anytype laden, ausser man sagt spezifisch nicht“): sie ersetzt die Liste
  dieses Geräts, Covers aus Dateien bleiben, die bisherige lässt sich danach
  mit einem Klick dazunehmen (`importMerkliste`); „Nicht laden — beide
  Listen zusammenführen“ ist die ausdrückliche Ausnahme. Hält die Seite noch
  keine Liste, schreibt der erste Abgleich diese hin. **Antworten von
  Anytype:** nur 401 heisst „Schlüssel zurückgezogen“ und löscht ihn; 403
  ist ein Space mit Leserechten (`forbidden`, der Schlüssel bleibt — vorher
  warf das die Kopplung weg und der Space-Schritt fragte wieder nach dem
  Code); 404 und 410 heissen „Seite fehlt“, die nächste Runde legt sie neu
  an. Jeder Fehler steht mit Anytypes Grund (`detail`) in `sondra.log` und
  klein im Fenster, mit „Erneut“ daneben. Die Liste gehört allein
  `lib/merkliste.ts`; das Herunterladen hält keine eigene Kopie im Projekt.
  `npm run verify:anytype` spielt das gegen eine nachgebaute Anytype-API durch.
- **Google Drive** (22.10.2026, `lib/googleDrive.ts`, `lib/driveClient.ts`,
  `GoogleDrive.tsx`): auf Wunsch alles geordnet in einen Ordner „Sondra“ im
  eigenen Drive — `Projekte`, `Dateien/{Ton,Video,Bilder,Andere}`,
  `Heruntergeladen`, `Merkliste`. Nur Scope `drive.file`: Sondra sieht nur,
  was es selbst ablegte. Die Seite schickt die Dateien selbst zu Google (bis
  5 MB multipart, darüber resumable in 8-MB-Stücken direkt vom File; ein
  308 ohne sichtbares `Range` gilt als ganz angekommen), nie über `api/`.
  Ein Upload nach dem anderen; Projekte und die Merkliste ersetzen
  gleichnamige als neue Version, Dateien mit gleichem Namen und gleicher
  Grösse werden nicht noch einmal geschickt. **Anmelden im Browser:** Popup
  zu Google, zurück auf `public/google-drive.html`, das Token geht über
  einen BroadcastChannel an den Tab — nicht über `window.opener`, den COOP
  same-origin auf dem Weg über Google kappt. Das Token lebt nur im
  Arbeitsspeicher, eine Stunde; danach warten Uploads, und die Kopfzeile
  sagt wieder „Drive anmelden“ (ein Klick, das Popup muss im Klick aufgehen).
  **Anmeldung, die bleibt** (`api/google-token.js`, wenn dort
  `GOOGLE_CLIENT_SECRET` steht und die Client-ID die der Seite ist — die
  Seite fragt beim Laden per GET): Google schickt einen Code statt des
  Tokens (`access_type=offline`, `prompt=consent`), die Funktion tauscht ihn
  mit dem Secret und legt den Refresh-Token in ein Cookie `sondra_drive`
  (HttpOnly, Secure, SameSite=Strict, Pfad nur die Funktion, 180 Tage);
  die Seite bekommt nur das Token für die Stunde und holt das nächste mit
  `refresh`, beim Laden ohne Klick. Ohne das Secret ist das Cookie wertlos.
  „Trennen“ ruft `signout` (bei Google zurückgezogen, Cookie weg). Secret
  und Refresh-Token einer früheren Fassung im `localStorage` löscht
  `readSettings` beim Laden. `npm run verify:google-token`.
  **In der App** (`desktop/googleDrive.mjs`): Google lässt keinen
  eingebetteten Browser anmelden, also Systembrowser und Loopback mit PKCE
  auf einem freien Port, nur für die eine Antwort; der Refresh-Token liegt
  mit `safeStorage` in `userData`, die Seite bekommt über
  `sondraApp.drive('token')` je ein Access-Token. „Trennen“ zieht bei
  Google zurück. Die Knöpfe stehen erst da, wenn ein Client eingerichtet
  ist. **Der Drive-Knopf in der Kopfzeile steht immer da** (`DriveButton`,
  Wunsch vom 22.10.2026: „im Header kein Drive anmelden Button“ — vorher
  erschien er nur während einer Übertragung): ohne Verbindung „Drive
  anmelden“, und der Klick meldet an, während das Fenster daneben Ordner und
  den Satz „verlässt dieses Gerät“ zeigt; verbunden ein ruhiges „Drive“, beim
  Senden Prozent, „Fehler“, kurz „fertig“. Rechts vom Dateimenü, weil dessen
  Ankunftshinweis nach links aufgeht. Platz dafür: „App herunterladen“ heisst
  unter `lg` „App“, die Versionsmarke weicht unter 420 px (die Fusszeile
  nennt sie), unter 360 px stehen Drive und App nur als Symbol mit Namen
  für Screenreader, und Knöpfe schrumpfen nicht (`shrink-0`) — vorher wurde
  der Theme-Knopf auf 14 px gequetscht.
  **Direkt in Drive, ohne Sitzung** (Wunsch vom 23.10.2026: „sachen direkt
  auf die drive speichern … ohne auf die sitzung zu bringen“): „In Drive“
  (`DriveSaveButton`, `saveResultToDrive`) neben „Speichern“ bei jedem
  Ergebnis — Umwandeln, Video, Bilder, Lautstärke, Untertitel (SRT),
  Mikrofon, Mischen, Bildschirm, Herunterladen —, in den Ordner nach Art;
  meldet Warten, Prozent, „In Drive gespeichert“, „Schon in Drive“ und
  „erneut versuchen“ am Knopf selbst, meldet ohne Verbindung an. Eine WAV
  aus dekodiertem Ton wird erst beim Klick gerechnet. Herunterladen kennt
  dazu „Direkt in Google Drive speichern (ohne Sitzung)“ als Verhalten; ohne
  eingerichtetes Drive gilt dort wieder die Sitzung.
  Einrichtung: ein Google-Cloud-Projekt mit der Drive API, Zustimmungs-
  bildschirm mit `drive.file`, darin zwei OAuth-Clients — „Webanwendung“
  (JavaScript-Ursprung der Website, Weiterleitung `…/google-drive.html`;
  ID als `VITE_GOOGLE_CLIENT_ID` in Vercel) und „Desktop-App“ (ID und Secret
  als Repository-Variable `GOOGLE_CLIENT_ID` und Secret
  `GOOGLE_CLIENT_SECRET`; `build-desktop.mjs` backt sie in den
  Hauptprozess). Beide im selben Projekt, sonst sieht die App nicht, was die
  Website ablegte. `npm run verify:drive` spielt Client und App-Anmeldung
  gegen nachgebaute Google-Endpunkte durch.
  **Merkliste über Drive** (Wunsch vom 22.10.2026: „eine json file auf
  drive … als Alternative für Anytype“): der Schalter „Merkliste über Drive
  abgleichen“ macht `Sondra/Merkliste/Sondra-Merkliste.json` zur Liste, die
  alle Geräte desselben Kontos teilen, auch die Website. Eine Runde
  (`syncMerklisteWithDrive`) wie bei Anytype: lesen, `mergeShared`,
  zurückschreiben nur, wenn die Datei nicht schon genau das hält
  (`sharedKey`, verglichen mit der Datei, nicht mit dem zuletzt
  Geschriebenen); eine Datei, die keine Merkliste ist, wird nie
  überschrieben (`unreadable`). Die Datei trägt Einträge wie sie reisen
  (`travelling`, Covers aus Dateien bleiben auf dem Gerät) und die
  Entfernungen; `readMerklisteFile` liest sie wie jeden Export, auch die
  alte Sicherung ohne Entfernungen. Runden beim Verbinden, beim Start der
  App, beim Öffnen der Merkliste, 2,5 s nach jeder Änderung und beim
  Zurückkommen ans Fenster (höchstens jede Minute); nie zwei gleichzeitig.
  Was eine Runde selbst einsetzt, startet keine neue (`applying`). Nichts
  davon geht durch die Upload-Schlange: die Kopfzeile meldet keine
  Merkliste. Auf der Website ohne Token wartet es still; die Merkliste sagt
  „dafür bei Google anmelden“ mit Knopf. Ohne Anmeldung zuvor sagt die
  Merkliste „Über Google Drive abgleichen“ — Schalter an, Anmeldung im
  selben Klick. Erstes Verbinden führt zusammen statt zu ersetzen.
  **Ordner aus Drive** (Wunsch: „ordner soll den vom drive laden, so dass
  man von dort aus die Sachen schauen kann, dann soll es die Merkliste
  aktualisieren“): auf der Seite „Ordner“ „Aus Google Drive“ — der Ordner
  „Sondra“ (`tree` in `driveClient.ts`, Unterordner, Seiten mit
  `nextPageToken`), als `FolderScan` mit `source: 'drive'`; ein Eintrag hat
  dann `drive: { id, mime }` statt `file`. Mehr sieht Sondra in Drive mit
  `drive.file` nicht, und die Seite sagt das. Keine Vorschaubilder (hiesse,
  jeden Film zu holen), kein „Doppelte finden“; „In die
  Sitzung“ und ZIP holen die Dateien zuerst (`fileHere`). Gemerkt wird die
  Quelle (`sondra:ordner:quelle`), und die Merkliste liest Drive von selbst
  wieder ein, sobald angemeldet, sonst „Google Drive einbeziehen“.
  **Löschen in Drive** (Wunsch vom 29.10.2026: „Sachen im Sondra Ordner
  löschen können“): „Löschen …“ steht auch dort, nur geht es in den
  Papierkorb von Drive (`trash` in `driveClient.ts`, PATCH `trashed: true`;
  `trashDriveFiles`), und Dialog und Knopf sagen das („In den Papierkorb“,
  30 Tage wiederherstellbar). Eine Datei, die schon fehlt, gilt als
  gelöscht. **Keine Vorschau neben der Liste** (29.10.2026: „Vorschau im
  Tab Ordner braucht es nicht“): `FolderInlinePreview` und das grosse
  Vorschau-Fenster sind weg, die Kacheln haben die ganze Breite — auch mit
  einer gewählten Datei, die vorher eine Spalte kostete.
  **In Staffel einordnen** (Wunsch vom 22.10.2026: Folgen auswählen, einer
  Serie und Staffel zuweisen, „dann wird ein Ordner erstellt vom Anime und
  die ausgewählten Episoden sind im Ordner in einem anderen Ordner mit der
  ausgewählten Staffel“; `SeasonFiling.tsx`): in der Auswahlleiste eines
  Drive-Ordners. Serie aus der Merkliste (Pillen, vorgeschlagen nach dem,
  was die Dateien schon sind oder heissen — „Episode 01“ schlägt nichts
  vor) oder ein neuer Name, der dann auf die Merkliste kommt; Staffel als
  Zahl (0 = Filme); je Datei die Folge, vorbelegt aus dem Namen, sonst
  weitergezählt. **Neu gestaltet am 25.10.2026** („design das Menü
  besser“): links, was herauskommt — Poster, Staffel, der Zielordner als
  kleiner Baum mit „+ 5 Folgen“ —, rechts Serie (Poster-Pillen), Staffel
  (Pillen der bekannten, „Neu: Staffel 3“, Zähler) mit einem Streifen der
  Folgen (gefüllt: kommt dazu, getönt: gesehen) und die Dateien: Häkchen
  zum Auslassen, Nummer als Zähler, darunter woher sie kommt („schon
  eingeordnet“, „Nummer aus dem Namen“, „weitergezählt — bitte prüfen“).
  Doppelte Nummern und Folgen über das Ende der Staffel stehen an der
  Zeile; „Der Reihe nach nummerieren“ und „Wie erkannt“. Vorher bekam ein
  Bonus-Clip still „Folge 1“ neben S02E01. `fileIntoSeason` legt `Sondra/Serien/<Titel>/Staffel n`
  an (`folderAt`, vorhandene Ordner werden benutzt) und verschiebt jede
  Datei dorthin (`move`: `addParents`/`removeParents`), mit
  `appProperties` `sondraSerie`/`sondraStaffel`/`sondraFolge` — für andere
  Apps unsichtbar, für Website und App im selben Google-Projekt dieselben.
  Umbenannt wird nichts. Erkannt wird eine Datei deshalb zuerst an dieser
  Notiz (`matchHint`), dann am Ordner (`Serien/<Titel>/Staffel n`, auch
  von Hand dorthin gelegt), zuletzt am Namen (`matchFile`). Der Player
  bekommt die Notiz mit (`RemoteMedia.hint`), damit `MerklisteTick` auch
  „Episode 01.mkv“ abhakt. Danach liest die Seite Drive neu und zeigt den
  Staffel-Ordner. **Ein Ordner öffnet mit einem Klick, eine Datei mit
  zweien:** der zweite Klick eines Doppelklicks auf einen Ordner traf, was
  an seine Stelle rückte, und ein Film lief los. Klicks mit `detail ≥ 2`
  bis 600 ms nach dem Wechsel zählen nicht; ein eigener erster Klick hebt
  das auf.
  **Abspielen aus Drive**: der Player bekommt `RemoteMedia` statt eines
  Files (`sendToPlayer`), `source` bleibt leer. Gestreamt über den Service
  Worker: `drive-media/<id>?size=…&type=…` auf dieser Herkunft, der Worker
  holt die Bereiche mit `Range` und `Authorization` von Drive und setzt
  `Content-Range` selbst zusammen (welche Kopfzeilen der Browser von Google
  durchlässt, spielt so keine Rolle). Ein `<video>` kann Drive kein Token
  schicken, und ein Token in der Adresse landete in Protokollen: der Worker
  fragt die Seite per `MessageChannel` (`drive-token-wanted`) und hält es
  nur im Speicher; nach einem 401 fragt er einmal neu. Ob der Worker das
  kann, sagt ein `drive-ping` — ein Worker älterer Fassung nicht. Ohne
  Worker wird die Datei ganz geholt (Fortschritt auf der Bühne) und als
  Blob gespielt. FFmpeg (Vorschau, Qualität, Vorspann am Ton) gilt nur für
  Dateien auf dem Gerät. Fehlt auf der Website die Anmeldung, sagt die
  Bühne „Drive anmelden“ und versucht es danach erneut. Was zu Ende geschaut
  wird, hakt `MerklisteTick` ab wie sonst, und die Runde trägt es nach
  Drive. Getestet mit `PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1`, sonst
  erreichen die Anfragen des Workers in Playwright die Nachbildung nicht.
  **Googles Fenster nur aus einem Klick** (6.12.2026, 1.3.0: „während dem Lesen taucht öfters das Anmelde-Teil von Google
  auf … und schliesst sich automatisch wieder“): nach der Stunde rief jedes Lesen aus „Sondra/Lesen“ (`readDriveRange`,
  `readDriveFile`, `readDriveTree`) über `ready()` `connectDrive()` — Popup bzw. Custom Tab, Google stimmte von selbst zu
  und schloss es wieder. Jetzt holt `renewQuietly` die neue Stunde still (Cookie `sondra_drive`, `refreshWeb`);
  Googles Fenster öffnet nur, was ein Klick verlangt (`ready(interactive)`, `go(interactive)`,
  `saveResultToDrive(…, { interactive })`) und nur, solange der Klick frisch ist (`clickedJustNow`:
  `navigator.userActivation.isActive`). `connectDrive` und `connectRead` lehnen ohne Klick ab (ausser in der App, deren
  Anmeldung über die Brücke geht). Szenario „lesen“: ein Kapitel aus „Sondra/Lesen“, die Stunde läuft während des Lesens
  ab, kein Fenster zu Google — gegen 1.2.23 gelaufen, scheitert es dort.
- **Geräte** (`#geraete`, `DevicesPanel.tsx`, `lib/devices.ts`,
  `lib/deviceIdentity.ts`, `lib/deviceTransfer.ts`; 28.10.2026, Wunsch:
  „verschiedene Geräte verbinden und seamless Daten tauschen“, dazu: „die
  Geräte, wo registriert sind, unique und nicht überschreibbar von anderen
  Geräten“): Geräte desselben Google-Kontos finden sich über Drive, die
  Dateien gehen direkt (WebRTC-Datenkanal, DTLS). Opt-in über „Dieses
  Gerät verbinden“ (`sondra:geraete:an`). **Eindeutig und nicht
  überschreibbar:** jedes Gerät erzeugt beim ersten Verbinden ein
  ECDSA-P-256-Paar, der private Schlüssel ist nicht auslesbar
  (`extractable: false`) und liegt in IndexedDB `sondra-geraet`; die
  Kennung ist der SHA-256 des öffentlichen Schlüssels (20 Zeichen
  Crockford-Base32) — wählen kann man sie nicht, nur verdienen. Jeder
  Eintrag in `Sondra/Geräte/Gerät-<Kennung>.json` ist signiert; Drive kennt
  innerhalb eines Kontos keine feineren Rechte, also gilt: was nicht
  sauber signiert ist oder dessen Kennung nicht zum Schlüssel passt, wird
  von allen ignoriert (`checkRecord`, `pickDevices`), und der Besitzer
  schreibt seinen Eintrag in der nächsten Runde neu und löscht Kopien unter
  seiner Kennung. Jedes Gerät schreibt nur seine eigene Datei. Namen sind
  eindeutig (`uniqueName`: „Laptop 2“); wer einen Namen später nahm als
  ein anderes Gerät (`created`), benennt sich selbst um, nie das andere.
  **Post:** `Sondra/Geräte/Post`, je Nachricht eine Datei mit
  `appProperties` `sondraAn`/`sondraVon`, signiert, höchstens 15 Min. alt,
  nur einmal (`openMessage`); gelesen alle 4 s (im Hintergrund 15 s), der
  Empfänger löscht jede an ihn. Liste alle 30 s, eigener Eintrag alle
  2 Min. („offen“ = in den letzten 3 Min. gesehen). **Ablauf:** Angebot
  mit SDP und Dateiliste → das andere Gerät fragt („Annehmen“/„Ablehnen“,
  auch als schwebende Karte auf jeder Seite, `DeviceInbox`) → Antwort →
  Datenkanal. Protokoll in `deviceTransfer.ts` (64-KB-Stücke, der
  Empfänger bestätigt alle 4 MB, der Sender ist höchstens 16 MB voraus —
  sonst hielte ein langsames Telefon den Film im Speicher). **Kein
  STUN-Server** („kein Anbieter fest verdrahtet“): direkt geht es im
  selben Netz; sonst „Kein direkter Weg“ und — erst auf Klick, auf
  `panel-cool` gesagt — über Drive (`Sondra/Geräte/Übergabe`, nach dem
  Empfang gelöscht; geholt wird nur, was die Notiz `sondraUebergabe` genau
  dieser Übertragung trägt). **Ablage:** Android-App über `openSave`
  (save-begin/chunk/end in 1-MB-Stücken nach Downloads/Sondra), Chromium
  in einen beim ersten Mal gewählten Ordner (`showDirectoryPicker`, Handle
  in IndexedDB), sonst über `saveBytes`. „An Gerät“ steht neben jedem „In
  Drive“ (`DeviceSendButton` in `DriveSaveButton`). `npm run
  verify:devices` (Kennung, Fälschung, Wiederholung, Namen, Flusskontrolle,
  Abbruch); zwei Geräte samt nachgebautem Drive wurden mit Playwright
  durchgespielt (direkt, über Drive, beide Richtungen, Manipulation).
  **Ein IndexedDB-Fehler in `idb` wird zur Ablehnung:** ein Wert, der sich
  nicht speichern lässt, warf im Callback, und das Annehmen hing für immer.
  **Wiedererkennen** (29.10.2026: „nach einem Update oder Reinstall nicht
  mehr erkannt“): Schlüssel und Kennung hängen an der Herkunft, und zu der
  gehört der Port. `desktop/server.mjs` nahm bei belegtem 47199 sofort
  einen zufälligen — nach einem Update, solange der alte Prozess noch
  auslief, war die App ein neues Gerät mit leerer Merkliste. Jetzt: bis 16 ×
  250 ms warten, dann der gemerkte Ersatz aus `port.json` im Datenordner,
  erst dann ein freier, der dort gemerkt wird. Nach einer Neuinstallation
  (oder gelöschten Websitedaten) ist der Schlüssel unwiederbringlich weg —
  „nicht überschreibbar“ heisst genau das. Deshalb fragt `FormerHint`:
  Einträge, die nicht offen sind, dieselbe Art und Plattform haben, vor
  diesem angelegt und höchstens 14 Tage vor ihm zuletzt gesehen wurden,
  stehen mit „Das war dieses Gerät“ (`adoptFormer`: alter Eintrag gelöscht,
  sein Name übernommen) und „Nein, das ist ein anderes Gerät“ (`decided`,
  nie wieder gefragt). „Entfernen“ gibt es nur für Geräte, die nicht offen
  sind; ein lebendes schreibt seinen Eintrag ohnehin neu.
  **Zuverlässig** („funktioniert all 3–5 mal“): ein hartes Aus nach 15 s
  traf auf Post, die im Hintergrund nur alle 15 s gelesen wurde, und auf
  3 s Sammeln der Wege. Jetzt liest die Post jede 1,2 s, solange eine
  Übertragung auf Antwort wartet (nicht beim Fragen), und 400 ms nach jedem
  eigenen Angebot; gesammelt wird bis 8 s; nach 25 s (Sender) bzw. 45 s
  (Empfänger) steht „Kein direkter Weg“ samt Drive-Angebot da, aber die
  Verbindung wartet weiter bis drei Minuten und übernimmt, wenn sie doch
  aufgeht (`waitOpen`). Android hört `.local`-Namen nur mit
  `WifiManager.MulticastLock` (`multicast` in `Bridge.java`, Erlaubnis
  `CHANGE_WIFI_MULTICAST_STATE`, nach 120 s von selbst frei); Electron
  nennt seine Adresse im Netz direkt (`WebRtcHideLocalIpsWithMdns` aus),
  weil Windows-mDNS oft gesperrt ist. Beides wirkt erst mit einer neuen
  App-Fassung.
  **Was ein Gerät kann, steht in seinem Eintrag** (30.10.2026, `caps` im
  signierten Eintrag, `can()`): `text`, `play`, `folder`, `resume`. Eine
  ältere Fassung übergeht eine Nachricht, die sie nicht kennt, ohne
  Antwort — der Absender würde ewig warten —, also bietet er das Neue nur
  Geräten an, die es in `caps` nennen, und die Seite sagt bei den anderen,
  woran es liegt („Dort läuft eine ältere Version …“). Ein Eintrag ohne
  `caps` gilt weiter (die Unterschrift deckt jedes Feld, das da steht); die
  Liste lässt sich nicht nachträglich ändern. Eine neue Fähigkeit gehört
  hier und in `ownCaps()`, nie nur in die Oberfläche.
  **Ein Server in anderen Netzen** (30.10.2026, `lib/deviceServers.ts`,
  `OwnServer` auf der Seite „Geräte“, gefaltet): ein Feld für STUN und eins
  für TURN, leer, nichts eingetragen und nichts eingebaut — „kein Anbieter fest
  verdrahtet“ gilt weiter, denn ein fremder Server sähe jede Adresse. Die
  Adressen (`stun:`/`stuns:`, `turn:`/`turns:`, sonst abgelehnt) liegen im
  `localStorage`; **das TURN-Passwort nie** — es bleibt im Speicher der
  Seite und wird nach dem Schliessen neu gefragt. Die Verbindung nimmt
  `currentIceServers()`; der Server und die Relay-Adressen reisen in der
  Beschreibung durch Drive. Die Karte steht auf `panel-cool`: hier läuft etwas
  nicht lokal.
  **Text und Links** (`sendText`, Nachricht `text`, Karte `NoteRow`): bis
  4 000 Zeichen, nichts öffnet sich von selbst, als Link gilt nur ein
  einzelnes `http`/`https`. **Auf anderem Gerät abspielen** (`play`):
  Filme im Ordner „Sondra“ in Drive — nur Namen und Drive-Kennungen gehen
  (`playOnDevice`), das andere Gerät fragt, dann streamt es selbst; ein
  einzelner Film von diesem Gerät bis 2 GB geht als Übertragung mit
  `play: true` und startet nach der Ankunft im Player, ohne gespeichert zu
  werden (`playTarget`: Blöcke zu 32 MB). **Ordner senden** (`folder`):
  `FileInfo.path`, höchstens 300 Dateien je Übertragung; beim Empfang
  bereinigt `splitPath` jeden Teil (kein `..`, kein absoluter Anfang, acht
  Ebenen), Chromium legt Unterordner im gewählten Ordner an, die
  Android-App über `save-begin` mit `dir` unter `Downloads/Sondra/…`
  (eine App vor 1.1.23 speichert flach), sonst wird der Pfad Teil des
  Namens. „An Geräte senden“ unter einer Auswahl im Ordner: mehrere Geräte
  auf einmal, je eine Übertragung; **zwei senden zugleich** (`takeSlot`), die
  anderen warten auf ihrem offenen Kanal und sagen es. **Fortsetzen**
  (`resume`, `Kept`/`Piece` in `deviceTransfer.ts`): reisst die Leitung ab,
  schreibt der Empfänger zu Ende, was schon in der Warteschlange war, und
  hält die fertigen Dateien und das Stück der angefangenen (`suspend`:
  Ordner-Zugriff schliesst die Datei und öffnet sie mit
  `keepExistingData` wieder, der Browser-Speicher behält seine Teile);
  „Fortsetzen“ beim Sender bietet die Datei noch einmal an, der Empfänger
  nimmt genau diese Übertragung von selbst an (er hat zu diesen Dateien
  schon ja gesagt), meldet in `ready` was er hat (`done`, `from`), und der
  Sender schickt nur den Rest. Ein Stück, das nicht mehr stimmt
  (`intact`), beginnt von vorn — nie wird Falsches angehängt. **Das neue
  Angebot darf nie verloren gehen:** kommt es, bevor der Empfänger den Abbruch
  bemerkt hat (eine Leitung, die ohne Wort starb, zeigt sich spät, und die
  Warteschlange schreibt erst zu Ende), wird es gehalten (`heldOffers`), die
  alte Leitung geschlossen (`lineOf`) und das Angebot aufgenommen, sobald der
  Abbruch eingetragen ist (`releaseHeld`). Vorher verwarf `handle` es, und der
  Sender wartete ewig auf eine Antwort — in der CI gesehen, im Szenario
  „geraete“ nachgestellt: das Laptop erfährt den Abbruch dort 15 s später. Die
  Android-App kann das nicht (ihre Ablage schreibt in einem Zug), also
  nennt sie `resume` nicht. Ein Senden auf einem geschlossenen Kanal heisst
  `closed`, nicht „Datei nicht lesbar“.
- **Android-App** (`android/`, Wunsch vom 22.10.2026: „eine Android-App,
  die über Google Drive läuft statt Anytype“; am 23.10.: „es soll wirklich
  wie eine App sein, nicht Webapp“): eine eigene App um die Website, Paket
  `ch.lizge.sondra`, Java, keine Bibliothek für Web-Apps. `MainActivity`
  hält ein WebView auf `https://sondra.lizge.ch` (Start auf der Startseite wie die Website, seit 28.10.2026; vorher `#merkliste`),
  zwischen den Systemleisten (Insets als Abstand, Tastatur eingeschlossen),
  Startbild über die SplashScreen-API, bis die Seite gezeichnet hat; nur die
  eigene Adresse bleibt drin, alles andere und neue Fenster gehen an den
  Browser. Zurück-Taste geht in der Seite zurück. **Die erste Fassung (TWA,
  Chrome mit Adressleiste bis zur Schlüssel-Freigabe) war dem Nutzer zu sehr
  Website**; dazu stürzte sie ab, weil `ManageDataLauncherActivity` im
  Manifest fehlte — Build und lint merkten es nicht.
  **Was die Seite nicht kann, macht die App** (`Bridge.java`): ein Objekt
  `SondraNative` (androidx.webkit `addWebMessageListener`, nur für die
  eigene Herkunft und den Hauptframe), JSON mit `id` und `type`, die Antwort
  mit derselben `id`; die Seite spricht es über `lib/android.ts`
  (`ANDROID_BRIDGE`, `IN_ANDROID_APP`; dazu `SondraAndroid/<Version>` im
  User-Agent). `sign-in`: die Anmeldung bei Google Drive ist **die der
  Website** (`signInWeb`, Client „Webanwendung“, Code an
  `api/google-token`, Cookie im WebView, `CookieManager.flush()` beim
  Pausieren), nur öffnet die App sie im Browser (Custom Tab, androidx.browser)
  statt im Popup — Google lässt sie im WebView nicht zu. Der `state` trägt
  die Marke `app.`; daran erkennt `google-drive.html`, dass die Antwort der
  App gehört, und schickt sie als `intent://angemeldet?…#Intent;scheme=
  ch.lizge.sondra;package=ch.lizge.sondra;end` (nur dieses Paket; Knopf
  „Zurück zu Sondra“, falls der Browser einen Tipp will). Die App hält die
  Antwort, sagt der Seite `sign-in`, die holt sie mit `sign-in-result`; kommt
  Sondra ohne Antwort nach vorn, `sign-in-closed` (nach 1,5 s). Wurde die App
  unterwegs beendet, nimmt die neue Seite die Antwort (`resumeAppSignIn`, der
  `state` liegt dafür kurz in `sondra:drive:anmeldung`). Eine App, die
  `sign-in` nicht kennt, heisst `app-outdated`. **Zwei Fassungen davor gingen
  nicht:** die Google Play-Dienste (`AuthorizationClient`) verlangten einen
  OAuth-Client „Android“ mit dem SHA-1 des Schlüssels, der fehlte und sich mit
  dem Debug-Schlüssel bei jedem Lauf änderte; danach Loopback wie in der
  Windows-App — dort wartet die App im Hintergrund auf Googles Antwort, und
  Android hält Apps im Hintergrund an. Jetzt steckt nichts von Google in der
  App (der Workflow bricht ab, stünde ein `GOCSPX-` darin), und die Seite ist
  dieselbe wie im Browser. `save-*`: `saveBytes` gibt in der App die Datei in
  Stücken (1 MB, Base64) an `Saver.java`, nach `Downloads/Sondra` (ab
  Android 10 MediaStore, davor mit Speicher-Erlaubnis) — ein WebView kann
  `blob:` nicht speichern; alle Downloads gehen über `saveBytes`.
  `opened`: Teilen und „Öffnen mit“ (Video, Ton) — die App bedient jede
  Datei einmal unter `/__app/opened/<token>` (`shouldInterceptRequest`,
  auch für die Anfragen des Service Workers, der diesen Pfad durchlässt),
  die Seite holt sie, Filme und Ton gehen in den Player (`sendToPlayer`,
  `#abspielen`), anderes in die Sitzung. `theme`: die Seite meldet hell
  oder dunkel, die Systemleisten folgen. Dateiauswahl über Androids
  Auswahl (auch `webkitdirectory`: ein ganzer Ordner, rekursiv), Mikrofon
  mit Laufzeit-Erlaubnis, Vollbild-Video (`onShowCustomView`), offline beim
  ersten Start eine eigene Seite mit „Erneut versuchen“, ein beendeter
  WebView-Prozess baut das WebView neu statt die App zu beenden.
  Kurzbefehle (Merkliste/Ordner/Abspielen) gehen über `ShortcutActivity`:
  Android startet sie mit `CLEAR_TASK`, direkt auf `MainActivity` schlossen
  sie eine laufende Sondra; so wechselt nur der Hash. Version und versionCode
  (`a·10000 + b·100 + c`) aus der `package.json` der Website. AGP 8.13, SDK
  36 (min 24), R8 an (rund 210 KB). `/.well-known/assetlinks.json` schreibt die
  Seite beim Build aus `ANDROID_CERT_SHA256` (Vercel; Komma-Liste): dann
  öffnen Links auf sondra.lizge.ch ohne Rückfrage in der App. Workflow
  „Android“: baut APK und AAB, lint, prüft Paket, Version, Startaktivität und
  Signatur und dass kein Google-Secret drin ist, nennt SHA-256 (für Vercel)
  in der Zusammenfassung, **startet die APK auf einem Android-14-Emulator**
  (`android/launch-check.sh`: Symbol, die Seite spricht mit der App,
  Kurzbefehl, Link, Teilen, der Weg zurück von Google, Neustart —
  kein Absturz, die richtige Adresse; Bildschirmfotos als Artefakt
  „Sondra-Android-Bilder“); Schlüssel aus `ANDROID_KEYSTORE_BASE64`/
  `ANDROID_KEYSTORE_PASSWORD`, sonst Debug-Schlüssel (dann kein Release:
  keine spätere Fassung liesse sich darüber installieren). **Der Schlüssel
  entsteht nie in einem Lauf:** das Repository ist öffentlich, seine
  Artefakte lädt jeder mit einem GitHub-Konto — „new_key“, das ihn einen Tag
  als Artefakt hielt, ist deshalb weg (README, „Android-Schlüssel“).
  **Teil des offiziellen Release** (Wunsch vom 23.10.2026): der Workflow
  „Desktop“ ruft „Android“ als `workflow_call` auf (eigene Prüfungen samt
  Emulator) und legt `Sondra-Android[-<Version>].apk` mit den Setups ins
  Release; signiert der Debug-Schlüssel oder passt die Version nicht, bricht
  das Release ab. „release“ in „Android“ allein hängt die APK an ein
  bestehendes Release. Die Website verlinkt sie (`ANDROID_APK`,
  `releases/latest/download/Sondra-Android.apk`): in „App herunterladen“
  der Reiter „Android“, auf einem Android-Telefon der erste.
  **Herunterladen in der App** (28.10.2026, Wunsch: „eine Möglichkeit wie
  auf Desktop zu downloaden“; `YtDlp.java`, `panels/DeviceDownload.tsx`):
  youtubedl-android 0.18.1 bringt yt-dlp samt Python und FFmpeg mit
  (arm64-v8a, armeabi-v7a, x86_64; `extractNativeLibs` und
  `useLegacyPackaging`, sonst findet die Bibliothek ihre Binärdateien
  nicht), beim ersten Gebrauch entpackt, yt-dlp einmal pro Woche
  aktualisiert. Brücke: `ytdlp-info`, `ytdlp-download` (sofort `{job}`,
  Fortschritt als Ereignis `ytdlp`, auch in einer Benachrichtigung),
  `ytdlp-cancel`; die fertige Datei kommt über MediaStore nach
  Downloads/Sondra. Im Downloader geht in der App jede Portal-Adresse
  dorthin (`forDevice`), AniWorld und seine Hoster weiter über Sondras
  eigene Extraktoren; eine ältere App antwortet `rejected`, dann gilt der
  Weg der Website. Die Aufträge leben im Modul, nicht im Panel — wer das
  Werkzeug verlässt, sieht sie beim Zurückkommen.
  **Updates der App** (`Updater.java`, ab 1.1.20): die App holt die APK
  selbst (`update-download`, Fortschritt in der Kopfzeile) und öffnet dann
  Androids Installer („1.1.21 installieren“). Vorher stand dort ein Link,
  und Chrome hielt die APK bei 99 %, bis jemand im Browser „Trotzdem
  herunterladen“ bestätigte — vom Nutzer am 28.10.2026 so erlebt. Eine App
  vor 1.1.20 kennt `update-state` nicht (`rejected`); dann vergleicht
  `AppUpdate` die Version im User-Agent mit der der Seite und bietet die
  APK über den Browser an, mit genau diesem Hinweis. Die universelle APK ist
  seit yt-dlp rund 150 MB (Python und FFmpeg für drei Architekturen).
  **„Fertig“ fragt die Seite selbst nach** (1.2.9, „bei 100 stuck“): die App sagt es mit
  einer einzigen Nachricht (`tellUpdate`), und eine verlorene (Seite neu verbunden, App im
  Hintergrund) liess „100 %“ für immer stehen. Solange geladen wird, fragt `AppUpdateButton`
  alle 2 s und beim Zurückkommen `updateState`; bei 100 % steht „wird geprüft …“, und öffnet
  Android den Installer nicht (Erlaubnis fehlt), sagt die Kopfzeile es sichtbar. Weil die
  Seite von der Website kommt, gilt das sofort auch in installierten Apps. Szenario
  „app-update“ (eine nachgebaute App, deren Meldung verloren geht). Im Browser hält Chrome
  eine APK bei 100 %, bis „Trotzdem herunterladen“ bestätigt ist — das steht jetzt in den
  Schritten unter „App herunterladen“ → Android.
  **Eine APK je Prozessor** (30.10.2026, `splits { abi }` in
  `build.gradle.kts`, nur mit `-PsplitApks`: Gradle baut kein AAB im selben
  Lauf wie mehrere APKs — „Please disable building multiple APKs when
  building an Android app bundle“ —, der Workflow baut deshalb erst Lint und
  AAB, dann die APKs; ohne die Eigenschaft, also lokal, entsteht eine APK mit
  allen drei Prozessoren): neben der universellen `Sondra-Android.apk` liegen im
  Release `Sondra-Android-arm64-v8a.apk`, `-armeabi-v7a.apk` und `-x86_64.apk`,
  alle mit derselben `versionCode` und demselben Schlüssel, deshalb ersetzt
  jede jede andere. Die x86-Bibliotheken der Abhängigkeiten sind ausgeschlossen
  (`packaging.jniLibs.excludes`), das AAB teilt Google Play selbst. Der
  Workflow „Android“ prüft jede einzelne (Paket, Version, derselbe Schlüssel
  wie die universelle, kein `GOCSPX-`, nur Bibliotheken des eigenen
  Prozessors) und nennt die Grössen in der Zusammenfassung; der Emulator
  installiert die zum eigenen Prozessor (`launch-check.sh`, x86_64).
  `Updater.java` nimmt `Sondra-Android-<erster Eintrag in SUPPORTED_ABIS>.apk`,
  sonst `Sondra-Android.apk`, sonst irgendeine APK; Apps vor dieser Fassung
  nehmen weiter `Sondra-Android.apk` und merken nichts. Die Website verlinkt
  weiter die universelle (`ANDROID_APK`): sie weiss nicht, welcher Prozessor
  im Telefon steckt, und ein 32-Bit-Telefon mit einer 64-Bit-APK bekäme
  „App nicht installiert“.
  Icons: `npm run android:icons` (Vektor-Vordergrund aus den Balken des
  Zeichens, auch für das Startbild; PNGs mit den Helfern aus
  `store-tiles.mjs`). Lokal bauen: Android SDK mit `platforms;android-36`,
  dann `cd android && ./gradlew assembleRelease`.
- **Spenden** (**ruht seit dem 22.12.2026**, 1.3.9, „wird auf Hiatus gesetzt“: `DONATIONS_PAUSED` in `lib/donate.ts` —
  kein Teil, kein Knopf, auch mit `SPENDEN_URL`; zurück mit `false`; 18.12.2026, Wunsch: „spenden teil … will das sondra mit all den features open source
  frei von werbung … bleibt“; `lib/donate.ts`, `components/DonatePart.tsx`): **Sondra verkauft nichts.** Jede
  Funktion bleibt für alle frei, es gibt keine Werbung, und eine Spende schaltet nichts frei — der Teil sagt das,
  bevor ein Betrag dasteht. Ein Teil „Sondra unterstützen“ in den Einstellungen (mit Knopf in „Über Sondra“),
  **nur wo `SPENDEN_URL` gesetzt ist** (oben) — dann überall gleich: Website, Setup, Portabel, Store-Fassung,
  Android-App. **Bezahlt wird über Stripe** (18.12.2026, „nimm add on teil raus wir machen es über stripe“): die
  Add-ons des Microsoft Store samt `SondraStore.exe`, `desktop/storeDonate.mjs` und `planDonation` sind weg; im
  Store gilt Richtlinie 10.8 (Apps, die keine Spiele sind, dürfen eine fremde Zahlungsplattform nutzen). Sondra
  öffnet die Spendenseite im Browser und sieht keine Zahlungsdaten. **`SPENDEN_URL` hat drei Formen**
  (`readDonationSetting`): eine Adresse — ein Knopf, der Betrag wird dort gewählt (ein Stripe Payment Link mit
  „Kunden wählen den Betrag“); eine Adresse mit `{betrag}` — die benannten Beträge (`LINK_AMOUNTS`) und ein
  eigener, hier eingetippt und eingesetzt (PayPal.me u. ä.); oder eine **Liste** `5=https://buy.stripe.com/…,
  10=…, frei=…` (Komma, Semikolon oder Zeile; Rappen mit Punkt, `7.50=`, das Komma trennt) — **ein Stripe Payment
  Link nimmt keinen Betrag aus der Adresse**, deshalb hat jeder Betrag seinen eigenen Link, und `frei` ist die
  Kachel „Eigener Betrag“ (ohne Feld: der Betrag wird bei Stripe gewählt). Höchstens acht Beträge; ein einziger
  schlechter Eintrag (http, Unsinn, doppelt) heisst gar kein Teil, nie eine Kachel, die die falsche Seite
  öffnet. Die Zahl auf der Kachel ist nur die Beschriftung (mit `SPENDEN_WAEHRUNG`); was belastet wird, sagt
  Stripe — beide müssen übereinstimmen. **Die Namen sind Sondras** (18.12.2026, „gib den Spendenoptionen
  Namen“; `DONATION_NAMES`, `nameAmounts`): Ein Kaffee, Eine Folge, Ein Filmabend, Eine Staffel, Die ganze
  Serie, Das ganze Studio — nach Betrag, je mit einem Satz; zwei Beträge teilen nie einen Namen, der grössere
  nimmt den nächsten. `verify:donate`, Szenario „spenden“ (die Einstellung über die Naht
  `__sondraSpendenTest`, ohne eigenen Build). **Nie gegen echtes Stripe gelaufen.**
- **Kein Anbieter wird fest verdrahtet.** Eine fremde Instanz im Code würde
  jede eingegebene Adresse an Dritte schicken, die niemand ausgesucht hat.
