---
name: Sondra
description: Ein Medienstudio, das im Tab rechnet — ein ruhiges, flaches Blatt, auf dem jede Zahl gemessen ist.
colors:
  canvas: "#f8faf8"
  raised: "#ffffff"
  panel-soft: "#e0f0e5"
  panel-mid: "#d2e8d9"
  panel-strong: "#c8e1cf"
  panel-cool: "#e5eff3"
  ink: "#0b4a22"
  ink-hover: "#073517"
  on-ink: "#ffffff"
  prose: "#111a14"
  muted: "#4e6355"
  line: "#cbd7cf"
  rule: "#a7bca9"
  faint: "#799081"
  stage: "#15181a"
  stage-soft: "#1d2124"
  stage-line: "#515a5d"
  stage-ink: "#eef1f0"
  stage-muted: "#aab5b2"
typography:
  display:
    fontFamily: "'Public Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "39px"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.5px"
  headline:
    fontFamily: "'Public Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "25px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.015em"
  title:
    fontFamily: "'Public Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "-0.005em"
  body:
    fontFamily: "'Public Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.55
  small:
    fontFamily: "'Public Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "'Public Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.45
  value:
    fontFamily: "'Courier Prime', ui-monospace, 'SF Mono', Menlo, monospace"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "-0.02em"
    fontFeature: "tabular-nums"
  wordmark:
    fontFamily: "'Sondra Wordmark', ui-serif, Georgia, serif"
    fontSize: "25px"
    fontWeight: 300
    letterSpacing: "-0.01em"
rounded:
  dialog: "20px"
  card: "16px"
  nav: "10px"
  pill: "999px"
spacing:
  "0.5": "2px"
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "8": "32px"
  "9": "36px"
  "12": "48px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.on-ink}"
    typography: "{typography.body}"
    padding: "12px 16px"
  button-primary-hover:
    backgroundColor: "{colors.ink-hover}"
    textColor: "{colors.on-ink}"
  button-quiet:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    padding: "12px 16px"
  button-quiet-hover:
    backgroundColor: "{colors.panel-soft}"
    textColor: "{colors.ink}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
  button-sm:
    typography: "{typography.small}"
    padding: "8px 12px"
  input:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.prose}"
    typography: "{typography.value}"
    rounded: "{rounded.card}"
    padding: "8px 12px"
  select:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.prose}"
    typography: "{typography.small}"
    rounded: "{rounded.card}"
    padding: "8px 12px"
  chip:
    backgroundColor: "{colors.panel-soft}"
    textColor: "{colors.prose}"
    typography: "{typography.small}"
    rounded: "{rounded.nav}"
    padding: "8px"
  chip-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.on-ink}"
  tab:
    backgroundColor: "transparent"
    textColor: "{colors.prose}"
    typography: "{typography.small}"
    rounded: "{rounded.nav}"
    padding: "8px 12px"
  tab-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.on-ink}"
  badge:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    padding: "3px 8px"
  badge-forest:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.on-ink}"
  stat-row:
    backgroundColor: "transparent"
    textColor: "{colors.prose}"
    typography: "{typography.small}"
    padding: "8px 0"
  procedure-row:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.small}"
    padding: "10px 4px"
  procedure-row-hover:
    backgroundColor: "{colors.panel-soft}"
    textColor: "{colors.ink}"
  entry-row:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    padding: "16px 4px"
  icon-button:
    backgroundColor: "transparent"
    textColor: "{colors.muted}"
    rounded: "{rounded.nav}"
    height: "32px"
    width: "32px"
  toggle-track:
    backgroundColor: "transparent"
    height: "16px"
    width: "28px"
  toggle-track-checked:
    backgroundColor: "{colors.ink}"
  toggle-knob:
    backgroundColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    height: "12px"
    width: "12px"
  editor-frame:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.prose}"
    rounded: "{rounded.card}"
  editor-stage:
    backgroundColor: "{colors.stage}"
    textColor: "{colors.stage-ink}"
---

# Design System: Sondra

> Überschriften englisch, weil Werkzeuge sie genau so parsen; Inhalt deutsch wie
> in [PRODUCT.md](PRODUCT.md) und [CLAUDE.md](CLAUDE.md). Die **Tokens im
> Frontmatter sind normativ** — die Prosa sagt, wo und warum sie gelten, und
> wiederholt keinen Wert. Die Werte oben sind das helle Thema; die dunkle
> Umrechnung liegt Token für Token in der Sidecar-Datei (`npm`-Skript
> `scripts/build-design-sidecar.mjs`).
>
> Aufgenommen aus dem gebauten Stand, nicht aus dem Vorhaben. Quellen:
> `src/styles/theme.css`, `src/components/ui/primitives.tsx`, `public/fonts.css`
> und die drei Flächen, auf denen die Welt angewandt ist — `Home.tsx`,
> `AppShell.tsx`, `editor/EditorShell.tsx`.

## Overview

**Creative North Star: „Das ruhige Blatt"**

Sondra misst, und die Oberfläche soll dem nicht widersprechen: ruhig, flach,
ohne Effekt, der etwas behauptet, was nicht gemessen wurde. Jede Zahl in dieser
App wurde gemessen statt geschätzt, und sie wurde auf dem Gerät der Besucherin
gemessen.

Wie weit diese Haltung tragen darf, ist am 20.9.2026 an einem Fehlschlag
geklärt worden. Der erste Wurf hiess „Der Eichschein" und nahm das Bild
wörtlich: die Abschnitte hiessen „Prüfgegenstand" und „Verfügbare Verfahren",
jede Überschrift trug eine Klauselnummer, und die Startseite empfing mit einem
leeren Formular. Es war konsequent und es war unbenutzbar — beim ersten Blick
des Nutzers verworfen. **Das Messen gehört in die Art, wie Zahlen berichtet
werden, nicht in die Wörter auf der Tür.** Geblieben ist die Form, gegangen ist
die Amtssprache.

Daraus folgt alles Weitere, und zwar als Verzicht. Es gibt keine Karten: ein
Formular hat keine Kästen, es hat Linien. (Die runden Ecken sind seit dem
23.9.2026 zurück, siehe „Shapes" — der Rest dieses Absatzes gilt weiter.) Es gab keine runden Ecken, weil eine
gerasterte Seite keine hat. Es gibt keinen Schatten auf dem Blatt, weil nichts
auf dem Blatt liegt — die eine Tiefenstufe ist für die drei Dinge reserviert,
die wirklich darüber schweben. Getrennt wird durch eine gezogene Linie und
durch Raum, nie durch einen Rahmen auf vier Seiten.

Zwei Schriften teilen sich die Arbeit nach Bedeutung, nicht nach Geschmack.
Public Sans setzt die Oberfläche. Courier Prime ist das, was die Maschine
eingetragen hat: Messwerte, Dateinamen, Zeitmarken. Wer die beiden
unterscheiden kann, sieht auf einen Blick, was die Seite fragt und was
gefunden wurde. Die Serife der vorigen Welt ist aus dem System verschwunden und
überlebt allein in der Wortmarke, als eigene Familie `Sondra Wordmark` — eine
gegebene Zusage ist etwas anderes als eine Gewohnheit.

Ausdrücklich verworfen: die Kategorie-Voreinstellung (dunkles Chrom, Neonakzent,
Wellenform als Held) und deren erwartbares Gegenteil, die luftige weisse Seite
mit grosser Serifen-Schlagzeile — das war diese App vor dem Umbau.

**Key Characteristics:**

- Jede Zahl trägt, wie sie gemessen wurde — in der Zahl, nicht in der Überschrift
- Keine Karten und kein Schatten auf dem Blatt; Ecken sind gerundet (16 px Blöcke, 10 px Bedienelemente)
- Zwei Linienstärken statt Rahmen: die Haarlinie und die schwerere Abschnittslinie
- Zwei Schriften, getrennt nach Bedeutung: Oberfläche und eingetragener Wert
- Werkzeuge stehen als getöntes Kachelfeld, gruppiert und filterbar
- Der Einstieg zeigt die nächste Handlung, nicht den Zustand der leeren Sitzung
- Klartext statt Amtston: eine Überschrift heisst, was sie ist
- Ein einziger gesättigter Farbwert, gemessene Kontraste in beiden Themen

## Colors

Warmes Papier trägt die Fläche, ein einziges dunkles Waldgrün ist die
Druckfarbe, und eine dritte Welt — die neutrale Bühne der Editoren —
widerspricht beiden mit Absicht.

**Aufgefrischt am 2.10.2026,** auf Wunsch „moderner und schöner von den
Farben her": Die Tönungen sind klare Minze statt Graugrün, Graphit ist ins
Grünliche gezogen, und das dunkle Thema
ist tiefes Waldschwarz (`#0a110d`) statt Grau, mit hellerer Tinte
(`#a6ecb9`). Das Papier bleibt auf Wunsch Beige (`#f2eee4`, eine Spur
wärmer als vorher), und Weiss ist nirgends grell: Felder stehen auf warmem
Weiss (`#fdfbf6`). Waldtinte `#0f3e1c` und alle Rollen sind geblieben; jede Paarung
ist neu gemessen (Messregel). Die Fläche oben auf der Startseite steht auf
einem einheitlichen, ruhigen Ton (`bg-panel-soft`), und das Symbol einer
Werkzeugkachel sitzt auf einem eigenen kleinen Feld, das beim Zeigen die Tinte annimmt.

**Am 13.10.2026 (1.0.17) heller,** auf „mehr Kontrast im hellen Modus": das
Blatt fast weiss (`#f8faf8`), Felder reinweiss, Tinte `#0b4a22`, Graphit
dunkler. **Am 14.10.2026 die Tönungen wieder grün** (`#e0f0e5`, `#d2e8d9`,
`#c8e1cf`): auf dem fast weissen Blatt war die Fläche oben auf der
Startseite kaum noch zu sehen („das Grün siehst du fast nicht"). Gemessen
(APCA) auf allen drei: gedämpft ≥ Lc 60,9, Fliesstext ≥ 83, Tinte ≥ 72.

### Primary

- **Waldtinte** (`{colors.ink}`): die einzige gesättigte Farbe im System und
  die einzige Druckfarbe. Sie liegt auf den Linien, auf Überschriften, auf
  Kachelsymbolen, auf dem Fokusring und auf der einen gefüllten Aktion je
  Abschnitt. Sie bedeutet genau eines: *hier können Sie etwas tun.*
- **Waldtinte gedrückt** (`{colors.ink-hover}`): ausschliesslich der
  Hover-Zustand gefüllter Flächen. Nirgends im Ruhezustand.
- **Papier auf Tinte** (`{colors.on-ink}`): Text auf gefüllter Tinte.

### Neutral

- **Blatt** (`{colors.canvas}`): Grund der ganzen App. Seit 1.0.17 fast weiss
  mit einem Hauch Grün; das Beige von vorher steht oben in der Geschichte.
- **Feld** (`{colors.raised}`): Weiss erscheint nur, wo ein Feld ausfüllbar ist
  oder wo eine Fläche eine eigene Mechanik hat — Eingaben, der Editorrahmen,
  die Reiterleiste. Nicht als Karte; eine Karte gibt es hier nicht.
- **Blasse Minze** (`{colors.panel-soft}`): eingesetzte Blöcke und der
  Hover-Grund von Listenzeilen.
- **Minze** (`{colors.panel-mid}`) und **Kräftige Minze**
  (`{colors.panel-strong}`): die zweite Tönungsstufe und die Textmarkierung.
- **Kühle Minze** (`{colors.panel-cool}`): reserviert für den einen Hinweis,
  dass etwas nicht lokal läuft — die Warnung oben im Downloader, mit 2 px
  Ring in Tinte und fetter Überschrift. Der einzige kühle Ton im hellen Thema,
  damit er sich nicht in die Reihe der übrigen Tönungen einsortiert. In der
  App, wo der Dienst auf dem eigenen Rechner läuft, fällt die Warnung weg; dort
  steht ein Block auf `panel-soft` mit demselben Haftungssatz.
- **Prosa** (`{colors.prose}`): Fliesstext und Beschriftungen.
- **Gedämpft** (`{colors.muted}`): Sekundärtext, Hinweise, Einheiten.
- **Nicht zutreffend** (`{colors.faint}`): ein Verfahren, das auf die geöffnete
  Datei nicht passt. Blasser als gedämpft, aber ausdrücklich noch lesbar — das
  Abdunkeln der ganzen Zeile mass sich bei APCA Lc 48 gegen ein Ziel von Lc 60
  und wurde dafür verworfen.
- **Haarlinie** (`{colors.line}`): die Linie einer Tabelle. Jede Trennung
  zwischen Zeilen, Feldern und Blöcken.
- **Abschnittslinie** (`{colors.rule}`): die schwerere Linie, die einen Abschnitt
  eröffnet, und der Ring um ein ruhiges Bedienelement.

### Tertiary

- **Bühne** (`{colors.stage}`), mit `{colors.stage-soft}`,
  `{colors.stage-line}`, `{colors.stage-ink}`, `{colors.stage-muted}`: die
  Fläche, auf der ein Bild oder Video bearbeitet wird. In beiden Themen dunkel
  und absichtlich neutral — ein Bild vor Creme wirkt warm, vor Grün kühl, und
  die eine Fläche, die über Farben nicht lügen darf, ist die, auf der man sie
  beurteilt.

### Named Rules

**Die Tinte-wird-ausgegeben-Regel.** Tinte liegt auf Linien, Überschriften und
der einen Aktion, um die ein Abschnitt bittet. Überall sonst ist die Seite
Papier und Graphit. Deckt sie mehr als etwa ein Zehntel eines Bildschirms, ist
sie keine Tinte mehr, sondern Farbe.

**Die Messregel.** Kontrast wird gerechnet, nicht geschätzt, und in beiden
Themen. APCA: Fliesstext ≥ Lc 75, Sekundärtext ≥ Lc 60, Überschriften ≥ Lc 45,
Nicht-Text ≥ Lc 15. Eine Palettenänderung ist erst fertig, wenn sie durch die
Zahlen gelaufen ist — dieser Durchgang fand eine Trennlinie bei Lc 0.0 und eine
gefüllte Schaltfläche bei Lc 70.

**Die Umrechnungsregel.** Dunkel ist eine eigene Abbildung mit eigenem
Kontrastdurchgang, nie eine Invertierung. Tinte und ihr Grund tauschen dort die
Rollen: der einzige gesättigte Wert muss der helle sein, sonst verschwinden
Überschriften und gefüllte Schaltflächen.

**Die Ehrliche-Bühne-Regel.** Die Bühne der Editoren bleibt neutral dunkel und
nimmt an keinem Themenwechsel teil. Sie ist kein Gestaltungsspielraum.

## Typography

**Form Font:** Public Sans (variabel 400–700), mit `ui-sans-serif`,
`system-ui`, `-apple-system`, `Segoe UI`
**Value Font:** Courier Prime (400 und 700), mit `ui-monospace`, `SF Mono`,
Menlo
**Wordmark Font:** `Sondra Wordmark` — Cormorant Garamond, ausschliesslich für
das eine Wort

**Character:** Public Sans existiert, weil eine Verwaltung eine Schrift
brauchte, in der ihre Dokumente gesetzt werden können — eine Amtsschrift der
Herkunft nach, nicht der Assoziation nach, mit den Tabellenziffern, die eine
Seite voller dB, LUFS und Byte-Zahlen braucht. Courier Prime ist die
Schreibmaschine, die auf echten Prüfscheinen die Lücken gefüllt hat. Beide sind
selbst gehostet unter `public/fonts`, kein CDN; nach dem Laden bleibt das Netz
still.

### Hierarchy

- **Display** (`display-lg`): die eine grosse Zeile einer Fläche. Steht in
  Tinte.
- **Headline** (`display-md`): der Kopf eines Hauptabschnitts — „Werkzeuge",
  „Ton, Video und Bilder bearbeiten". Steht in Tinte.
- **Title** (`display-sm`): Dialogtitel und Zwischenüberschriften.
- **Body**: laufender Text und die grosse Schaltflächengrösse. 16 px, weil das
  hier Deutsch ist — lange Wörter, und 14 px verlangt ihnen zu viel ab.
- **Small**: das dichte Werkzeug-Chrome — Anzeigen, Hinweise, Chips, Reiter,
  Formularzeilen. Drei Grössen tragen die ganze Oberfläche, und das ist die
  mittlere davon.
- **Label**: 11 px. Die kleinste Stufe: Kopfzeilen-Angaben, Beschriftungen in
  der Werkzeugleiste des Editors, und als einzige Versalbehandlung der
  gestempelte Badge (Laufweite 0.08em).
- **Value** (`value`): was die Maschine gefunden hat. Rechtsbündig, mit
  Tabellenziffern, in eigener Spalte neben der Einheit. Erscheint in der
  Grösse der Zeile, in der es steht — meist Small oder Label.
- **Wordmark**: das Wort „Sondra" im Kopf, in Gewicht 300. Sonst nirgends.

### Named Rules

**Die Zwei-Schriften-Regel.** Courier Prime steht für etwas, das tatsächlich
gefunden wurde: ein Messwert, ein Dateiname, eine Zeitmarke. Nie als Kostüm
für „technisch". Was die Oberfläche selbst sagt, steht in Public Sans.

**Die Sechs-Stufen-Regel.** Eine grosse Terz ab 16 px, genau sechs Stufen,
nichts dazwischen. Die Vorgängerwelt erklärte fünf Stufen und schrieb daneben
220 Grössen von Hand, darunter 9, 10, 10.5, 11, 12, 13, 13.5 und 14 px für
dieselbe Aufgabe. Zwei Grössen einen Pixel auseinander sind keine Hierarchie,
sondern eine nicht getroffene Entscheidung.

**Die Kein-Anzeigeschnitt-Regel.** Überschriften sind dieselbe Grotesk, nur
grösser und schwerer. Ein Prüfschein hat keine Anzeigeschrift, und die, die
diese App hatte, ist die Schrift, nach der jede Allerwelts-Vorlage greift.

**Die Ein-Wort-Regel.** Cormorant Garamond lädt als eigene Familie
`Sondra Wordmark` und setzt genau ein Wort. Sie ist nirgendwo sonst erlaubt —
auch nicht dort, wo eine Überschrift sie „auch" verwenden könnte.

## Layout

Die Seite ist ein Blatt. `shell` nimmt seit dem 2.12.2026 die **ganze Breite**
des Fensters („überall 100 % width nutzen“), mit einem Rand, der mitwächst
(`clamp(16px, 2.5vw, 48px)`).

Alles komponiert als gerasterte zweispaltige Tabelle: Beschriftung links, Wert
rechtsbündig, Einheit in eigener schmaler Spalte (`w-[4ch]` bis `w-[6ch]`), so
dass eine Spalte von Werten von oben nach unten gelesen werden kann.
Wo eine Zeile einen Zustand hat, steht in einer eigenen Randspalte das Randzeichen
in derselben Achse.

Fliesstext, Listeneinträge und Beschreibungen sind auf **34em** gedeckelt.
Werte, Beschriftungen und Tabellenzellen erreichen die Deckelung nie, weil sie
kurz sind.

Abstände folgen einem 4-px-Raster; 2 px existiert als Halbschritt für
Haarlinien-Versätze. Tatsächlich getragen wird das System von vier Werten —
4, 8, 12 und 16 px — mit 20, 24, 32, 36 und 48 px für die grossen Sprünge.
Um das, was mehr zählt, steht mehr Raum: eine Verfahrenszeile bekommt 10 px
Höhe, eine Eingangszeile 16 px.

Die Umbrüche sind zwei. Unter **640 px** stapeln Formularzeilen Beschriftung
über Feld, und Raster fallen auf eine Spalte. Unter **1024 px** verliert der
Editor seine drei Spalten: die Werkzeugschiene wird zum waagerechten Streifen
unter der Bühne, der Inspektor fällt darunter. Die Reihenfolge bleibt dieselbe —
sehen, Werkzeug wählen, einstellen.

### Named Rules

**Die Klartext-Regel.** Eine Überschrift heisst, was der Abschnitt ist, in der
Sprache der Leserin: „Werkzeuge", nicht „Verfügbare Verfahren". Sie-Form und
nüchterner Ton bleiben — Behördendeutsch war nie dasselbe wie Sachlichkeit.
Diese Regel steht hier, weil der erste Wurf genau daran gescheitert ist.

**Die Keine-Zierziffer-Regel.** Abschnitte tragen keine Nummern. Der Vorgänger
nummerierte 1.1 bis 1.3.4 durch und verteidigte das damit, dass jede Nummer ein
Anker sei; als Bild war es Rauschen auf jeder Zeile. Tiefe Verweise bleiben
trotzdem möglich: jede Kachel behält ihre `id`, nur steht sie nicht mehr
gedruckt daneben.

**Die 34em-Regel.** Die Textspalte wird nicht breiter, weil das Fenster es
wurde. Die Einheit ist `em` und nicht `ch`: ein `ch` ist die Breite der Null und
damit breiter als der Durchschnittsbuchstabe, weshalb eine Deckelung bei 68ch
in Wahrheit bei 90 Zeichen landete.

**Die Dialog- und Lightbox-Regel (Moderne Weite, Rundung & Visuals statt Clutter).**
Modale Dialoge und Lightboxes (`<dialog>`, Popovers) schweben als fokussierte
Bühne über der abgedunkelten Seite (`backdrop:bg-veil`: Tinte im hellen,
Schwarz im dunklen Thema — dort ist die Tinte hell und machte die Seite grün). Keine Unschärfe
dahinter (seit 1.3.10): sie rechnete bei jedem Bild die ganze Seite neu und
liess Fenster zäh aufgehen.
- **Eckenabrundungen (`rounded-[20px]`)**: Keine harten, scharfen Ecken mehr.
  Lightboxes erhalten markante, elegante Eckenabrundungen (`rounded-[20px]`),
  die dem Fenster ein modernes, freundliches und geschlossenes Erscheinungsbild
  geben.
- **Souveräne Breiten-Nutzung & Keine leeren Stellen (Effektives Layout)**:
  Fenster werden nicht künstlich eng gequetscht, dürfen aber niemals riesige,
  unbelebte Leerräume („leere Stellen“) erzeugen. Breite (`size="md"` bis 740 px,
  `size="lg"` bis 960 px) wird aktiv, ausgewogen und effektiv genutzt: Formulare
  und Editoren teilen sich in ein klares 2-Spalten-Layout (links z. B. visuelle
  Medien/Poster/Vorschau, Format, Status und Bewertung; rechts strukturierte
  Eingabe-, Staffel- und Einstellungsfelder). Jede Fläche hat ihre Bestimmung.
- **Kein Clutter — Grafiken & Diagramme statt Textzeilen**: Verzicht auf
  überladene Fließtext- und Listenwüsten. Statt fünf Zeilen Textbeschreibungen
  werden Informationen durch visuelle Grafiken, Fortschrittsbalken,
  segmentierte Verteilungen und Kennzahl-Karten intuitiv transportiert.
- **Logische & benutzerfreundliche Platzierung**: Wichtigste Gesamtkennzahlen
  (Hero Metrics) thronen oben, analytische Verteilungen und Diagramme stehen
  nebeneinander in der Mitte, Details und Aktionen folgen aufgeräumt am Fuß.
- **Schön und Modern**: Grosszügige Abstände, feine Konturen (`ring-1 ring-rule/40`),
  lebendige Akzente aus der Palette und harmonischer Weißraum statt unausgeglichener
  Löcher.

**Die Ikonografie-Regel (Symbole statt Emojis).**
Im gesamten Interface gilt: **Keine bunten System-Emojis** (wie 🎲, 🖼️, 📋, 🎬,
📊, ⭐). Emojis rendern auf jedem Betriebssystem (Windows, macOS, Android, iOS)
in unterschiedlichen Farben, Stilen und Zeilenhöhen und zerstören das
ruhige, typografische Bild.
- **Einfarbige SVG-Vektorsymbole**: Jedes Symbol ist als präzise, geometrische
  SVG auf einem 16×16- oder 20×20-Raster gezeichnet.
- **Farbe und Strich**: Verwendet wird ausschliesslich `currentColor` (damit
  folgt das Symbol immer der aktuellen Tinte oder Textfarbe), mit einer Strichstärke
  von `1.3` bis `1.5` und weichen Kappen (`strokeLinecap="round"` / `strokeLinejoin="round"`).
  Piktogramme begleiten Beschriftungen dezent und harmonisch.

**Die Anti-Pill-Indikator-Regel (Keine überflüssigen Eyebrow-Badges).**
Es braucht im gesamten Interface **nie irgendwelche dekorativen Pill-Indikatoren, Badge-Plaketten oder Eyebrows** über Überschriften oder Modulen (z. B. „100% lokal & verlustfrei", „Schnell & verlustarm im Browser", „Sofortstart ohne Einlesen", „Live-Analyse im Browser").
- **Kein Marketing-Geklingel**: Solche Indikatoren wirken wie Werbe-Slogans statt wie ein präzises, ruhiges Arbeitsgerät. Sie erzeugen visuelle Unruhe („Clutter") und stören den Lesefluss.
- **Klare Typografie ohne Vorbau**: Die Überschrift (`display-md` / `<h2>`) beginnt direkt und ruhig oben an der Karte ohne vorgeschaltete Pillen oder Statuspunkte. Relevante technische Fakten gehören sachlich in den Untertitel oder in die strukturierten Kacheln selbst.

## Elevation & Depth

Es gibt **genau eine Tiefenstufe**, und sie ist im Ruhezustand nirgends auf dem
Blatt. Das Blatt ist der Grund; nichts liegt darauf, also wirft nichts einen
Schatten darauf. Getrennt wird durch Linie, Raum und — für eingesetzte Blöcke —
durch eine Tönung, nie durch Abheben. Die zweite Stufe der Vorgängerwelt ist
mit den Karten verschwunden, die sie anhob.

### Shadow Vocabulary

- **Lift** (`--shadow-lift`, Utility `elevate-lift`): das Einzige, was schwebt.
  Im gebauten Stand trägt es: die Popover und Menüs (auch „An Gerät“), die
  Ablage-Überlagerung beim Ziehen einer Datei, das Bild beziehungsweise Video
  auf der Bühne, die kleinen Leisten unten (Player läuft weiter, Download
  läuft) und die Karte der Geräte (`DeviceInbox`), die auf jeder Seite fragt,
  ob angenommen wird, was ein anderes Gerät schickt. Im dunklen Thema ist
  es eine eigene, deutlich tiefere Umrechnung, keine Anpassung des hellen.

### Named Rules

**Die Nichts-liegt-auf-dem-Blatt-Regel.** Bevor etwas einen Schatten bekommt,
muss beantwortet sein, worüber es schwebt. Lässt sich das nicht beantworten,
schwebt es nicht: dann trennen Linie und Raum.

**Die Getönt-statt-gehoben-Regel.** Ein Block, der in einem Abschnitt sitzt,
bekommt eine Tönung, damit das Auge ihn als eingesetzt liest — nicht einen
Schatten, der ihn als weiteres gestapeltes Objekt behauptet.

## Shapes

**Ecken sind gerundet — seit dem 23.9.2026, auf ausdrücklichen Wunsch.** Die
Welt vom 20.9. war durchgehend eckig; beim Umbau der Startseite hiess es
„keine Angst haben, Radius zu benutzen". Zwei Stufen und die Pille:

- **`card` (16 px):** Kacheln, getönte Blöcke (`mint`, `sage`, `slate`), die
  Ablagefläche, das Windows-Feld, Popover, Formatliste, Editorrahmen.
- **`nav` (10 px):** Knöpfe, Eingabefelder, Auswahllisten, Chips, der
  Download-Knopf, Symbolknöpfe. Etwas enger, damit ein Knopf in einem Block
  konzentrisch sitzt; die Optionen in einer Segment-Schale nehmen 7 px.
- **`pill` (999 px):** Filterpillen auf der Startseite, das Suchfeld dort,
  Schalterkörper und -knauf, der Griff des Schiebereglers, Zustandspunkte.

Was eine Linie ist, bleibt gerade: Abschnittslinien, Haarlinien, der
Reiter-Unterstrich. Der Fokusring folgt der Rundung des Elements.

**Zeitflächen bleiben eckig** (ebenfalls auf Wunsch, 23.9.2026): die
Zeitleiste im Video-Editor, jede Wellenform (Ton-Editor, Lautstärke, Player,
Zerschneiden), die Klavierrollen (Tonart-Ansicht und Pad im Pattern) und die Editorbühne. Eine
Fläche, auf der eine Zeitachse oder ein Bild vermessen wird, beginnt und endet
an einer Kante; eine Rundung schnitte ihr die ersten und letzten Millisekunden
optisch ab. Die Bedienelemente daneben bleiben gerundet.

**Struktur wird gezogen, nicht angedeutet.** Zwei Linienstärken, und der
Unterschied ist nicht Dekoration:

- Die **Haarlinie** (`border-t border-line`, 1 px) ist die Linie einer Tabelle.
  Sie steht zwischen Zeilen, über einem Feld, über einem aufklappbaren
  Unterpunkt.
- Die **Abschnittslinie** (`border-t-2 border-rule`, 2 px) eröffnet einen
  Abschnitt und schliesst die Kopfzeile nach unten ab.

Eine Linie steht immer **auf einer Seite** — auf der, die dem zugewandt ist,
wovon getrennt wird. Eine Regel über dem ersten Eintrag ist zugleich die
Oberkante der Gruppe, also braucht die Gruppe keinen Kasten. Wo ein Umriss
wirklich gebraucht wird, weil eine Fläche eine eigene Mechanik hat — das
Eingabefeld, der Editorrahmen, die Reiterleiste —, ist es ein
`ring-1 ring-inset` in Haarlinien- oder Abschnittslinienstärke, kein `border`
und kein Schatten.

**Symbole**: der projekteigene Strichsatz, 16 px in `components/panelMeta.tsx`,
18–20 px in `components/editor/icons.tsx`, Strichstärke 1.35–1.4, ein Raster.
Nur dort, wo das Symbol eine Information trägt. Keine Symbolbibliotheken, keine
Emoji — auch nicht als Zeichen im Text: ✓, ✕, ↺ oder 📋 kommen je nach System
als bunte Emoji heraus. Ein Zustand in der Liste ist `RowMark` (Punkt,
gefüllter Punkt, gezeichneter Haken, `!`), Drehen ist `RotateIcon`; Pfeile im
Satz („vorher → nachher") und Tastennamen bleiben Schrift.

### Named Rules

**Die Eine-Linie-Regel.** Ein Rahmen auf allen vier Seiten behauptet, das hier
sei ein Objekt auf einer Fläche. In dieser Welt stimmt das für fast nichts. Die
Reihenfolge, in der gegriffen wird: erst Raum, dann Tönung, dann eine Linie,
und erst ganz zuletzt ein Umriss — und der nur für eine Fläche mit eigener
Mechanik.

**Die Formen der Sperre.** Eine Ausnahme mit Datum (6.12.2026, 1.3.0: „nicht so
basic … wie bei Google, wenn sie verschiedene Formen nutzen, wo keine Kreise
sind, sondern Formen wie Squircles … animiert, so dass es satisfying ist“):
die PIN-Sperre und ihr Tastenfeld (`LockScreen`, `PinPad`) zeichnen ihre Flächen
als `clip-path: polygon()` aus `lib/shapes.ts` — Squircle, Keks mit vier bis
neun Buckeln, Kleeblatt, Blume, Stern, Edelstein —, jede mit 60 Punkten im
selben Winkel, damit eine in die andere übergeht. Eine Taste ruht als Squircle
und nimmt beim Zeigen und Drücken ihre eigene Form; jede Ziffer landet als
eine Form; das Bild links (am Schreibtisch) wechselt mit jeder Ziffer. Die
Form liegt auf einem inneren Span, nie auf dem Knopf — `clip-path` schnitte
den Fokusring mit ab.

**Sondra Wrapped** (1.3.4, `components/wrapped/`): der Jahresrückblick ist der
zweite Ort, an dem die Formen sich bewegen dürfen — ein Abspann, kein
Werkzeug. Er steht auf der Bühne (`stage-*`), die eine Farbe ist
`stage-accent`; Zahlen in Courier, Wörter in Public Sans, die Wortmarke in
Cormorant. Die Szenen kreuzen sich (seit 1.3.5): die alte läuft weiter und dunkelt
ab, die neue kommt durch eine Maske aus Formen — nie eine Fläche in Akzentfarbe über
dem ganzen Bild, das blitzte. Das Zeichen (die fünf Balken) steht am Anfang, oben in
jeder Szene und auf der Endkarte. Zahlen kommen mit der Feder, die Formen gleiten ineinander (dieselben
60-Punkte-Polygone, `shapeRadii`). Gezeichnet wird auf ein Canvas in
1080 × 1920, dasselbe für den Bildschirm, die Bilder und das Video. Bei
ruhiger Bewegung stehen die Szenen still in ihrem letzten Bild.

**Wo die Formen sonst stehen** (seit 1.3.1 und 1.3.2): in den Einstellungen und
„Was ist neu“ (je Teil ein Bild aus drei Formen), und seit dem 10.12.2026 als
**stilles Zeichen** in Merkliste, „Lesen“ und Herunterladen (`components/ShapeArt.tsx`:
`ShapeArt` im Kopf der Seite, drei Formen mit einem Symbol, kommen einmal an;
`ShapeMark` vor Gruppen- und Abschnittsüberschriften, je Stand eine eigene Form;
die Profile tragen eine Form als Marke). Dort bewegen sie sich nicht — kein
Morphen, kein Drehen, kein Neigen: ein statischer `clip-path` kostet beim
Scrollen nichts, und eine Seite voller Kacheln ist kein Ort für Bewegung. Die
Feder (`--ease-spring`) und das Ineinandergleiten gehören der Sperre und dem,
was man dort selbst anfasst: der Liste der Einstellungen, „Was ist neu“ und
(seit 1.3.5) der Schiene des Lesers — die Form gleitet beim Darüberfahren und
Wählen, nie von selbst, und nie auf einer Seite voller Kacheln. **Ausnahme seit dem
15.12.2026, gewünscht** („die Startseite im Design wie in den Einstellungen und
Lockscreen“): die Startseite und das Fenster „App herunterladen“. Dort nimmt das
Zeichen einer Kachel unter dem Zeiger seine Form an (`TouchMark`, `TileArt`), und das
Bild des Einstiegs neigt sich zum Zeiger — nur auf Zeigen hin, nie von selbst, nicht
mit dem Finger und nicht bei ruhiger Bewegung; die Listen von Merkliste und „Lesen“
bleiben still. Die
Flächen der Seite (Blöcke, Kacheln, Knöpfe) bleiben bei
`rounded-card`/`-nav`/`-pill`; Formen sind Zeichen, nie Behälter. Die
Einstellungen wechseln ihre Teile ohne Drehung (`part-in`: einblenden, 8 px
hoch; am 10.12.2026 „mega unprofessionell“ genannt).

**Die Formen sind die Seite, nicht ein Zeichen darauf** (27.12.2026, 1.3.16: „das
Startscreen schöner … das neue Design viel viel viel mehr … nicht nur in einer Stelle,
sondern überall beim Screen“). Vorher sass auf jeder Seite ein kleines Bild links oben im
Kopf, der Rest war getönte Leere. Seither gilt, und das geht der Regel „Formen sind
Zeichen, nie Behälter“ vor, wo beide etwas sagen:

- **Grosse Formen im Rücken eines getönten Blocks** (`ShapeField` in `ShapeArt.tsx`):
  vier stille Flächen, die rechts aus dem Block laufen, in `panel-mid`, `panel-strong`
  und `canvas`; jede Seite hat ihre eigenen (`pageField`). Der Block braucht `relative
  isolate overflow-hidden`. Auf dem Handy bleibt die eine grosse. Text darf darüber
  stehen: `prose` und `ink` messen auf allen Tönungen ≥ Lc 72, `muted` ≥ 60,9.
- **Eine leere Seite ist ein Bild mit einem Weg nach vorn** (`EmptyState` in
  `PageHead.tsx`): grosses `ShapeArt`, Titel, ein bis zwei Sätze, Knöpfe — Galerie,
  Tresor, Lesen, Ordner, Kalender, Geräte. Nie mehr ein Satz auf leerem Blatt.
- **Bedienelemente:** der Knauf des Schalters rollt hinüber und wird vom Squircle zur
  Blume; der Griff eines Reglers ist ein Squircle und wird beim Ziehen zur Blume; am
  Kopf eines Balkens rollt ein Keks mit und ist am Ziel eine Blume; das Plus eines
  aufklappbaren Abschnitts steht auf einer Form; ein Hinweis trägt „i“ im Keks oder „!“
  im Stern; Häkchen und Fehler einer Warteschlange ebenso; Symbolknöpfe bekommen unter
  dem Zeiger einen Keks als Grund (`icon-shape`); was gewählt ist, trägt sein Häkchen in
  einer Blume. Ein Fenster und ein Abschnitt tragen eine Form vor dem Titel, gewählt aus
  seinen Wörtern (`shapeFor`) — immer dieselbe.
- **Warten ist eine Form, die sich dreht** (`ShapeLoader`, `Loading`): die eine Form, die
  sich von selbst bewegt, weil Bewegung hier die Aussage ist. Sie kommt 140 ms verspätet,
  damit nichts aufblitzt, was gleich da ist; bei ruhiger Bewegung steht sie.
- **Eine Serie ohne Cover hat trotzdem ein Gesicht:** ihre eigene Form hinter dem Namen.
- **Die Startseite:** der Einstieg steht auf einem Feld grosser Formen; jede der sechs
  Kacheln hat ihr Bild in halber Kachelgrösse, oben rechts aus der Ecke hängend, Text
  unten; die Kachel „Serien“ zeigt das Cover der nächsten Serie, in die Form geschnitten
  (nur, wenn es auf dem Gerät liegt, nie hinter der Sperre und nie, wenn das Profil keine
  Cover zeigt). Jede Werkzeuggruppe beginnt mit ihrem Bild — am Schreibtisch als Spalte
  neben den Kacheln, am Handy darüber —, jedes Werkzeug trägt die Form seiner Gruppe,
  und der Rest ist die letzte Kachel („+10 · Noch 10 Werkzeuge“) statt einer Textzeile.
- **Was bleibt:** Zeitflächen eckig; Tinte höchstens ein Zehntel; **still, bis man
  anfasst** — ein stehender `clip-path` kostet beim Rollen nichts, ein gleitender jedes
  Bild. Blöcke, Kacheln und Knöpfe behalten ihre Radien.

**Der Kopf einer Liste** (11.12.2026, 1.3.3: „Merkliste und Lesen sehen nicht wie das
neue Design vom Lockscreen und den Releasenotes aus und sind sehr cluttered“;
`PageHead`, `StatePills`, `TagPills` in `components/MerkParts.tsx`): ein getönter
Block (`panel-soft`, `rounded-card`) wie der Kopf von „Was ist neu“ — links das
Bild aus drei Formen (`ShapeArt onTint`: auf der Tönung liegt es auf `canvas`),
Titel, eine Zeile, darunter die Zahlen als **eine** Zeile (`data-page-facts`),
rechts die wenigen Knöpfe. Darunter **eine** Leiste: Stand als Pillen mit Zahl
(eine leere nur, solange sie gewählt ist; „Archiv“ still am Ende), rechts die Suche,
**„Filter“** (`MoreMenu pill`: Ordnung, „Nur offene Folgen“ bzw. „Nur Ungelesenes“,
Schlagwörter) und **die Ansichten** (`ViewChoice`) — seit 1.3.12 sichtbar statt hinter
„Mehr“, und nur bei mehr als einem Eintrag. Was gefiltert ist, steht als Pille
darunter und nimmt sich mit einem Klick weg (`ActiveFilter`); ohne Filter steht dort
nichts. Kein Block mit Kennzahlen mehr zwischen Kopf und Liste.

**Jede Seite hat diesen Kopf** (17.12.2026, 1.3.7: „auf allen restlichen Seiten das
neue Design übertragen“; `components/PageHead.tsx`): Kalender, Galerie, Abspielen,
Ordner, Geräte, Handy spiegeln und alle Werkzeuge — auch die leere Ansicht, bevor
eine Datei da ist (`NothingLoaded` in `Dashboard.tsx`). `ToolHead panel=…` setzt
das Bild der Seite (`PageArt`: drei Formen je Seite aus `PAGE_SHAPES`, in der Mitte
das Zeichen, das sie in der Reiterzeile trägt). Was eine Seite liest oder schreibt,
steht als **eine** Zeile in Courier darunter (`formats`, „MP4 · MOV · MKV“) — die
Reihe gerahmter Format-Chips ist weg. Ein Werkzeug, das zeigt, was es kann, tut das
mit `Features`/`Feature`: je Zeile eine stille Form (`ShapeMark`) mit dem Symbol,
Titel und ein Satz, getrennt durch Luft — die gerahmten Kästchen mit Icon-Kachel
daneben sind weg. Ein Abschnitt, der mit diesem Kopf beginnt, braucht keine Linie
darüber (`Card tone="sheet"`): der getönte Kopf ist seine Kante. `PageHead` liegt
in einer eigenen kleinen Datei, weil jedes Werkzeug-Chunk sie lädt; `MerkParts`
reicht sie nur weiter.

**Mehrteilige Einstellungen** (1.3.3, Herunterladen): ein Block auf `canvas`
mit den Teilen als Pillen (`role="tablist"`), immer nur einer offen, „Fertig“
rechts — statt aller Felder untereinander. Eine Wahl mit Erklärung ist eine
Liste aus Zeilen (Name, ein Satz), kein `select`.

**Vibration ausprobieren** (1.3.18, `components/vibration/`; vorher vier kurze Szenen zum Zusehen): die eine Stelle
ausserhalb der Sperre, an der Formen sich bewegen dürfen — hier wird gespielt, also bewegen sie sich. Vier Dinge, alle aus
den Formen gemacht: Kiste, Polster, Rad, Rhythmus; darunter ein Streifen, der jeden Stoss so hoch zeichnet, wie er war.
Was sich bewegt und was man spürt, kommt aus derselben Rechnung, nie aus zwei Uhren nebeneinander. Bühne auf `panel-soft`,
die Formen in den Farben der Palette. Mit weniger Bewegung: keine Kiste, das Rad steht gleich am Feld, Polster und Pads
bleiben. Es ist still, sobald man die Einstellungen, den Teil oder die Stelle verlässt (1.3.19).

**Die Festtage** (1.3.18, `lib/festScene.ts`, `components/fest/`): die eine Stelle mit fremden Farben (`--fest-*`, je ein
Satz für Papier und dunkles Blatt), und deshalb mit festem Platz: eine Girlande in ihrem eigenen Band unter der Linie der
Kopfzeile, eine kleine Szene auf der Linie der Fusszeile, dazwischen nur eine Handvoll winziger Teile, die vorbeiziehen.
Flach, in voller Deckkraft, in Sondras Formen (eine Kugel ist ein `cookie`, eine Blüte die `flower`). Gerechnet für die
Breite, die da ist — ganze Bögen, nie ein abgeschnittener —, und nie über Text oder hinter einem Block. Auf dem Handy
höchstens 60 px hoch, quer 52. Sie ruhen, während gescrollt oder gelesen wird („Motion“).

**Die Zwei-Stärken-Regel.** Es gibt genau zwei Linien: die Haarlinie der
Tabelle und die schwerere Linie, die einen Abschnitt eröffnet. Beide sind eigene Farbtokens und
keine Deckkraft auf Tinte — dieselbe Tinte bei 25 % mass sich auf Papier bei
APCA Lc 25 und im dunklen Thema bei Lc 7.

## Components

### Buttons

- **Shape:** eckig, ohne Radius, ohne Schatten.
- **Primary:** gefüllte Tinte. Die eine Aktion, um die ein Abschnitt bittet.
  Auf der Startseite steht sie dort, wo die Leserin nach dem ersten Satz
  hinsieht — nicht am Fuss einer Tabelle.
- **Quiet:** Feldweiss mit Abschnittslinien-Ring. Eine gerasterte Fläche, die man
  auch drücken kann.
- **Ghost:** ein Wort im laufenden Text, unterstrichen in Abschnittslinie; beim
  Zeigen wechselt die Unterstreichung auf Tinte.
- **Hover / Active / Focus:** Farbwechsel in `--dur-fast`; ein Versatz von 1 px
  nach unten, nur bei feinem Zeiger (`press`). Fokus ist ein 2-px-Ring in Tinte
  mit 2 px Versatz, nie Browserblau.
- **Disabled:** Deckkraft 0.4, `cursor: not-allowed`.

### Chips

- **Style:** blasse Minze mit Haarlinien-Ring, Small, eckig. „Eins aus vier" —
  Seitenverhältnisse, Drehungen, Formate.
- **State:** ausgewählt ist gefüllte Tinte ohne Ring; `aria-pressed` trägt den
  Zustand mit.

### Containers

Es gibt **keine Karte**. `Card` ist der Name der Komponente, nicht ihrer Form:

- **`cream` / `keylime`** sind Abschnitte des Blattes — eine Abschnittslinie über
  die volle Breite, darunter Luft, darunter der Inhalt. Kein Grund, kein
  Rahmen, kein Schatten.
- **`mint` / `sage` / `slate`** sind Blöcke, die *in* einen Abschnitt gesetzt
  sind. Sie bekommen eine Tönung (`panel-soft`, `panel-mid`, `panel-cool`) und
  16 px Innenraum (12 px in `compact`), damit das Auge sie als eingesetzt liest.

### Inputs

- **Style:** Feldweiss, eckig, Haarlinien-Ring nach innen, `border: 0`, Small,
  8/12 px Innenraum. `TextInput` trägt zusätzlich `value` — was eingetippt
  wird, steht in der Schrift der eingetragenen Dinge — und eine Kante in
  `rule` statt `line`, beim Überfahren `muted` und den Textcursor: mit
  derselben Haarlinie wie `Select` las sich ein Feld zum Tippen als Liste
  (15.10.2026, „sieht nach Drop-down aus").
- **Focus:** der Ring wechselt auf Tinte; das Feld verschiebt sich nicht.
- **Field:** eine Zeile des Formulars — Haarlinie oben, Beschriftung, Feld,
  darunter der Hinweis in gedämpft. Unter 640 px stapeln Beschriftung und Feld,
  weil eine deutsche Beschriftung und ein Bedienelement nebeneinander in
  340 px für keines von beiden Platz lassen.
- **Slider:** die Spur ist eine gedruckte Linie, der Griff ein Squircle von
  18 px in Tinte, der beim Ziehen zur Blume wird (seit 1.3.16) — keine OS-Chrome. Der Wert steht
  rechts in der Wertschrift.
- **Toggle:** Körper von 34 × 20 px, Knauf von 14 px (seit 1.3.16 eine Form: Squircle, an eine Blume). Der
  Schalter ist der eine physische Gegenstand auf einem Blatt Papier und deshalb
  das eine, was eine Rundung haben darf.

### Navigation

- **Reiterleiste** (`PanelTabs`): die zweite Zeile der Kopfzeile, Text auf
  deren eigenem Grund. Der gewählte Reiter steht in Tinte, halbfett, mit einer
  2-px-Linie darunter, die auf der Abschnittslinie der Kopfzeile aufliegt; die
  übrigen in Prosa. Bis zum 23.9.2026 war sie ein weisser Kasten mit Ring und
  gefüllter Auswahl unter einer getönten Sitzungsleiste — drei Bänder, bevor
  ein Werkzeug etwas sagte, und das Hauptargument für „mega cluttered". Die
  sechzehn Reiter brauchen rund 1300 px; bis zum 21.10.2026 lief die Zeile
  darunter seitlich weiter und endete auf jedem Laptop in einem
  abgeschnittenen Wort („Miki…“), das sich mit der Maus nicht wischen liess.
  **Jetzt stehen so viele, wie passen, der Rest hinter „Mehr“** (mit der
  Anzahl daneben): gemessen an einer unsichtbaren Kopie der Zeile, in
  Reihenfolge und ohne Lücken; der gewählte Reiter steht immer in der Zeile,
  notfalls an letzter Stelle. „Mehr“ öffnet eine Liste mit Symbol, Name und
  dem einen Satz, was das Werkzeug tut — zwei Spalten, auf dem Handy so breit
  wie der Schirm. Auf der Startseite des Handys fehlt die Zeile weiter, weil
  die Kacheln darunter dasselbe Menü sind. Pfeiltasten wechseln den Reiter,
  auch zu denen hinter „Mehr“; der gewählte bleibt der einzige mit
  `tabIndex 0`.
- **Ein Reiter je Aufgabe** (2.12.2026, „fass alle Tabs zusammen, wo es
  Sinn macht“): zwölf Einträge. Eine Aufgabe hat eine zweite Ansicht, die
  zu ihr gehört — Geräte und Handy spiegeln. Galerie, Abspielen und Ordner
  bleiben ausdrücklich eigene Reiter (Wünsche vom selben Tag), der Kalender
  ist es seit dem 4.12.2026 wieder („Merkliste von Kalender trennen“). Sie
  stehen als **ein**
  Reiter ohne Menü (er öffnet die erste), und oben auf der Seite als Pillen
  (`FamilySwitch`, ein `nav` mit `aria-current`) — dieselben Pillen wie die
  Filter, damit sie als „welche Ansicht“ lesen und nicht als zweite
  Reiterzeile. Jede Ansicht behält ihre Adresse. Die Werkzeuge bleiben in
  ihren drei Gruppen mit Menü (Aufnehmen: Bildschirm, Mikrofon).
- **Werkzeugschiene** (`Rail`): senkrecht 84 px breit auf Feldweiss, Symbol
  über Beschriftung in Label-Grösse; ein Werkzeug mit geänderter Einstellung
  trägt ein 5-px-Quadrat oben rechts. Unter 1024 px waagerecht.
- **Kopfzeile:** klebt oben, schwerere Linie nach unten, Grund `canvas/95` mit
  Unschärfe. Links die Wortmarke mit der Versionsmarke (ein Klick öffnet „Was
  ist neu“), rechts ruhige Bedienelemente: das Dateimenü, „Drive“, „App
  herunterladen" — als einziges getönt — und ein einzelner Themenknopf, der
  durch System, Hell und Dunkel schaltet. Der Download-Knopf öffnet das
  `<dialog>` „Sondra als App“ (Schattenstufe, Hintergrund abgedunkelt, bis
  980 px breit; erst am 28.10.2026, dann am 3.12.2026 neu gezeichnet — „das
  Menü zum Herunterladen von Sondra neu gestalten“). Kopf: Zeichen, „Sondra
  als App“, ein Satz. Darunter zwei Reiter als Pillen, **Windows** und
  **Android**, der des Geräts in der Hand zuerst. Je Reiter links ein Bild des
  Geräts auf `panel-soft` (seit 15.12.2026 `DeviceArt`: drei Formen in
  `canvas`, `panel-mid` und Tinte, das Symbol des Geräts in der Mitte, zwei kleine
  Formen daneben; unter dem Zeiger drehen sich die Ebenen und der Kern nimmt seine
  Form an — vorher ein gezeichneter Laptop und ein Telefon; der Kopf trägt
  `ShapeArt` mit dem Zeichen, Häkchen und Schrittnummern stehen in Formen) und rechts der Hauptweg (`MainWay`: Name in `heading-sm`, die
  Fakten in Courier, drei Häkchen in Tinte, ein grosser Knopf in Tinte; bei
  Windows darunter der Microsoft Store als ruhiger Link, ohne Eintrag „bald
  verfügbar“ als Satz). Darunter bei Windows „Andere Wege“ als drei Kacheln
  auf `panel-soft` (`OtherWay`: Symbol, Name, ein Satz, die Handlung am Fuss):
  Website als App, Portabel, Setup für den anderen Prozessor; zuletzt, über
  einer Linie, der Satz zur fehlenden Signatur. Bei Android „So installieren
  Sie sie“ als nummerierte Kacheln in einer Reihe. Die Balken des Zeichens
  auf einer Tintenfläche (`bar-in`) gibt es nicht mehr.
  Unter `md` steht alles untereinander, das Bild entfällt dort. In der App entfällt der
  Knopf; dort sitzt an seiner Stelle das Update. Den Lokal-Chip („Lokal · 1
  Ausnahme") gibt es seit dem 23.9. nicht mehr; die Ausnahme sagt der
  Downloader selbst, laut.
  „Installieren" und der Suchknopf sind auf Wunsch entfallen; gesucht wird auf
  der Startseite, und Strg/Cmd + K öffnet die Befehlspalette weiterhin überall.
- **Dateimenü** (`SessionMenu` in `AssetList.tsx`): nennt die Datei, an der
  gearbeitet wird, und hält die ganze Sitzung einen Klick dahinter — Wiedergabe,
  Wechseln, Speichern, Entfernen, weitere Datei, Arbeitsspeicher, Alles
  verwerfen. Es ersetzt drei Dinge, die vorher auf jeder Seite standen: die
  Sitzungsleiste, die rechte Sitzungsspalte jedes Werkzeugs mit fünfzehn
  „Damit geht"-Knöpfen (eine zweite Kopie der Reiter) und den Knopf „Weitere
  Datei". Die Werkzeuge sind dadurch einspaltig oder behalten nur ihre eigene
  Seitenspalte. Das Menü trägt die eine Schattenstufe; auf dem Handy liegt es
  fest unter der Kopfzeile über die volle Breite.
- **Geräte** (`DevicesPanel.tsx`, 28.10.2026): eine Spalte bis 760 px, drei
  Abschnitte unter `SectionHead` (mit `max-w-none`, sonst endet die Linie
  nach 34em): „Dieses Gerät“ (Symbol auf Tinte, Name, die Kennung als
  Courier-Kürzel, „Umbenennen“, „Trennen“), „Ihre anderen Geräte“ als
  getönte Zeilen (`panel-soft`, Symbol auf `raised`, „● offen“ oder „zuletzt
  vor …“, „Dateien senden“ in Tinte; eine Datei darüber gezogen färbt die
  Zeile `panel-mid` mit Ring in Tinte) und „Übertragungen“ als Zeilen
  zwischen Linien. Der Weg über Drive steht als ein Satz auf `panel-cool` —
  dieselbe Aussage wie überall: hier verlässt etwas das Gerät. Der Rest der
  Seite ist ruhig; ausser „Dateien senden“ und „Annehmen“ trägt nichts Tinte.
- **Ton und Zerschneiden sind Studios** (14.10.2026, auf „mega cluttered,
  soll studiomässig sein"). Vorher vier Racks und eine Seitenspalte
  untereinander, jedes mit allen Reglern offen. Jetzt:
  - **Ton** steht im Editorrahmen wie Bilder und Video: Schiene mit acht
    Werkzeugen (Schnitt, Pegel, Klang, Säubern, Raum, Tempo, Ausgabe,
    Verlauf), daneben nur die Regler des einen. Die Welle liegt auf der
    **Tonbühne** (`editor/SoundStage.tsx`): Stage-Schwarz, Zeitlineal oben,
    Signal in `stage-accent`, Auswahl und Abspielkopf als Linien in
    `stage-ink`. Darunter die Transportleiste (runder Abspielknopf in Tinte,
    Stopp, Schleife, Zeit in Mono, Zoom), darunter — nur wenn etwas an ist —
    die eine Zeile „Zu hören: …" mit Vorher/Nachher und „Übernehmen".
    Leertaste spielt und hält an.
  - **Zerschneiden** in zwei Rahmen. Oben das Schneiden: sechs Verfahren
    in einer Umschaltreihe (Anschläge, Stärkste, Takt mit Triolen und
    Verschiebung, Pausen, Gleich, Länge), darunter nur die Regler des
    gewählten, darunter auf `panel-soft` was alle teilen (Vorlauf,
    Mindestlänge, Nulldurchgang). **Wo geschnitten wird, steht vorher als
    dünne Linie in `stage-accent` auf der Welle**, und neben dem Knopf
    „ergibt N Pads“ (`lib/chop.ts`, `planChop`). Ein gezogener Bereich kann
    ein Pad werden oder „Darin schneiden“ — nur dort, der Rest bleibt.
    Unten **Pads und Pattern als ein Rack** (14.10.2026, „zusammenführen“):
    das 4 × 4-Feld ist aufgegangen in den Zeilen — jede beginnt mit dem Pad
    selbst (Taste, kleine Welle, Länge; antippen spielt und wählt), dann M,
    Klavierrolle und die Schritte. Rechts die Spalte mit Reitern Pad · Alle
    Pads · Export · Vorgaben; im Pad-Reiter auch sein Schnitt (Anfang und
    Ende in ±1/±10 ms, Halbieren, Mit nächstem verbinden).
  Die Rahmen tragen keine Karte und keinen Schatten: `bg-raised`,
  Haarlinien-Ring, Zwischenlinien.
- **Abspielen ist ein Player, kein Editor** (14.10.2026, auf „sieht kaputt
  aus, soll wie der Rest sein"). Der Rahmen ist gerundet, ein Film steht auf
  Schwarz, Musik auf Stage-Schwarz; die Steuerung liegt über dem Bild auf
  einem Verlauf. Alles darauf sind die Stage-Tokens — `stage/80` für Knöpfe
  über dem Bild, `stage-accent` für Fortschritt und die Aktiv-Marke unter
  einem Symbol —, kein Glas und kein Weiss mit Tinte darauf. Ein Symbol ist
  um die Mitte gezeichnet und einmal gross gegengeprüft (das alte Zahnrad
  sass schief). Musik zeigt ihren Titel auf der Bühne, darüber den
  **Visualizer in `stage-accent`** (ruhend: Punkte in `stage-line`); unter
  einem Film gibt es keinen — der leere Balken darunter war das Kaputte.
  Das Einstellungsmenü liegt über dem Bild, wenn der Rahmen 400 px hoch ist,
  sonst **darunter** (Handy, Musik), statt sich auf drei Zeilen zu quetschen.
  Auf dem Handy kein grosser Mittelknopf: die Leiste hat ihren eigenen. Der
  leere Zustand ist dieselbe Ablagefläche wie in jedem Werkzeug; die Liste
  hat Linien, die laufende Zeile `panel-soft`, die Nummer in Tinte.
- **Pattern** (`StepSequencer`): das Channel-Rack-Raster unter den Pads. Eine
  Zeile je Pad mit „M" (stumm) und dem Padnamen, der das Pad anspielt; 16
  oder 32 Zellen zu 24 × 28 px mit 5 px Rundung, in Vierergruppen abwechselnd
  `panel-mid` und `panel-soft`, eine gesetzte Zelle ist Tinte, der Laufpunkt
  ein 2-px-Ring. Auf dem Handy scrollt das Raster seitlich, statt die Zellen
  unter Daumengrösse zu drücken. Das Notensymbol neben dem Padnamen öffnet
  die **Klavierrolle** des Pads darunter: zwei Oktaven um die Tonhöhe des
  Pads (die Mitte ist C4), eine Spalte je Schritt, eckig als Zeitfläche.
  Klicken setzt, Ziehen verlängert oder verschiebt, ein Klick auf einen Ton
  nimmt ihn weg — ohne Rechtsklick, den Trackpad und Handy nicht haben. Ein
  Pad ist entweder gestept oder gerollt, wie ein Kanal in FL Studio; gerollt
  zeigt seine Zeile die Töne in klein.
- **Ein gezogener Bereich ist eine Frage** (Zerschneiden): er erscheint
  heller auf der Bühne, mit einer schwebenden Leiste „Hören", „Als Pad
  anlegen" und „Verwerfen", und wird erst auf Bestätigung ein Pad. Ein verirrter Zug hinterliess vorher
  ein Pad. Pads löschen: im Pad-Block oder mit Entf.
- **Einstellen heisst hören** (Ton-Editor): jeder Klang-Block ist ein
  Schalter, ein bewegter Regler schaltet ihn ein, und die Wiedergabe läuft
  durch dieselbe Web-Audio-Kette (`lib/liveSound.ts`), die „Übernehmen" danach
  offline rendert — was zu hören war, steht in der Datei. Eine Leiste unter
  dem Transport sagt in einem Satz, was gerade zu hören ist, mit Vorher/Nachher.
  Tempo und Tonhöhe hört man live über einen körnigeren Schieber; übernommen
  rechnet der Phasenvocoder, und der Hinweis sagt das.
- **Blenden sind zu sehen, bevor sie da sind:** im Ton-Editor in der Welle
  selbst — die Säulen werden mit derselben Gleichleistungs-Kurve kleiner, die
  der Ton bekommt, was die Blende wegnimmt, bleibt als schwache Spur stehen,
  und eine Haarlinie folgt der Kurve. Kein Schleier über der alten Welle: der
  las sich als Kasten und zeigte nicht, was zu hören sein wird. Ebenso beim
  Überfahren von „Hier einblenden/ausblenden" über der Auswahl; im
  Video-Editor als Rampe auf der Zeitleiste und als Schwarz über dem Bild, das
  dem Abspielkopf Bild für Bild folgt.
- **Letzte Sitzung** steht über dem Werkzeug als Zeile mit Marke am Rand
  (`RestoreOffer`), wie `Notice`: was es war (Dateien, Grösse, wann, in Mono)
  und zwei Knöpfe, „Wiederherstellen“ und „Verwerfen“. Kein Dialog vor der
  Seite — sie bleibt bedienbar, bis jemand antwortet. Im Dateimenü sagt die
  Fusszeile „auf diesem Gerät gespeichert“ bzw. „wird … gespeichert …“, darunter
  der Schalter zum Abschalten.
- **Einstellungen stehen als Felder, nicht in Kästen** (14.10.2026): eine
  Linie, darunter die Frage in `prose`, darunter die Wahl als `ChoiceRow`,
  `Toggle` oder `Select` — der zeichnet seinen Pfeil selbst, ohne ihn sah
  jede Liste aus wie ein Textfeld. Kein Doppelpunkt am Etikett, keine
  Klammer im Knopf („Nur Ton", nicht „Nur Tonspur (Audio)"). Herunterladen,
  Lautstärke und Spuren trennen hatten getönte Kästen mit Doppelpunkt-
  Etiketten und Browser-Häkchen; eine Liste mehrerer Einträge hat Linien
  zwischen den Zeilen, keinen Kasten je Zeile.
- **Ein ZIP hat einen Namen, den man ihm gibt** (15.10.2026, „dem ZIP einen
  eigenen Namen geben"): `ZipSave` — Etikett „Name des ZIP", ein Feld mit
  dem Vorschlag als Platzhalter und `.zip` dahinter, der Knopf daneben (in
  schmalen Spalten darunter). Leer gelassen gilt der Vorschlag; Getipptes
  wird bereinigt (`zipName`: unerlaubte Zeichen vor Leerraum fallen weg,
  zwischen Wörtern werden sie zum Strich), und der Ordner im ZIP heisst wie
  das ZIP. Doppelte Dateinamen werden „Name (2)". Überall gleich: Sitzung,
  Liste mehrerer Downloads, Zerschneiden, Bilder, Spuren trennen,
  Umwandeln, Lautstärke, Mischen.
- **Die Adresse im Herunterladen ist ein Feld, das wie eines aussieht**
  (15.10.2026): „Adresse" darüber, eine weisse Mulde von 48 px mit Kante in
  `rule`, ein Linkzeichen am Anfang, „Nachsehen" in derselben Höhe daneben.
  Vorher stand eine durchsichtige Zeile in einer gestrichelten Ablagefläche
  mit Pille und Emoji in der Ecke. Eine Textdatei mit Links lässt sich
  weiterhin auf die Stelle ziehen — dann färbt sie sich, und das Etikett sagt
  „Loslassen …" —, oder über „auswählen" im Satz darunter laden. Darunter
  steht eine einzige Zeile: die Dienste (vier mit Namen, „alle zeigen" für
  den Rest, nicht zwanzig Chips) und wie man mehrere Adressen gibt.
- **Das Herunterladen-Tab zeigt das Nötige, der Rest ist gesagt** (16.10.2026,
  „cluttered"): Die Warnung behält jedes Wort, steht aber in drei Spalten
  statt als Liste — ein Viertel der Höhe; der Haftungssatz ist darin fett in
  Tinte. „Was laden" bleibt offen, Dateiname, Untertitel und Netzwerk stehen
  als ein Satz rechts daneben („Dateiname wie das Original · ohne
  Untertitel  Ändern") und öffnen sich auf Klick. Die angebotenen Fassungen
  sind eine Liste mit Linien — Auflösung, Format und Grösse in Mono, „Laden"
  rechts —, sechs sichtbar, der Rest hinter „n weitere Fassungen"; vorher ein
  Rahmen je Auflösung mit einer getönten Kachel je Fassung darin. „Welche
  Wege das Feld oben probiert" steht bei den Weiteren Wegen, nicht unter dem
  Feld. Eine Fehlermeldung trägt ihre Erklärung als Text, nicht als Kasten im
  Kasten.
- **Ein Link in der Zwischenablage ist ein Satz, kein Balken**: unter dem
  Feld, das er füllen würde, ein Punkt in Tinte, „In der Zwischenablage",
  die Adresse ohne `https://www.` in Mono, dann „Einfügen und nachsehen"
  (unterstrichen) und „Nicht jetzt". Kein Rahmen, keine Fläche — als
  getönter Balken über dem Feld sah er aus wie ein zweites Textfeld.
- **Die Merkliste ist ein eigener Tab** (`#merkliste`, `MerklistePanel.tsx`,
  Daten in `lib/merkliste.ts`, gemeinsam mit „Merken“ im Herunterladen).
  Am 20.10.2026 entrümpelt, nachdem sie „sehr cluttered“ war: jede Serie
  zeigte jede Staffel als 240-px-Poster (auch fertige), einen Balken über
  einer Reihe Balken, „Hier sind Sie“ doppelt, und die Fenster jedes Feld
  auf einmal.
  - **Zwei Ebenen** (am selben Tag auf Wunsch): zuerst nur die Serien als
    Poster nebeneinander, nach Stand gruppiert — „Am Schauen“, „Später“,
    „Fertig“ als Überschriften mit Zahl, statt Filter-Chips. Je Poster
    darunter der Name, wo es steht („Staffel 3, Folge 5“, „Alles
    gesehen“, „Nicht angefangen“) und ein Balken; Poster stehen auf einer
    Linie an ihrem Fuss, auch wenn Film- und Manga-Format sich mischen.
    Ohne Cover trägt das Poster den Namen. Suche erst ab sechs Einträgen.
  - **Fünf Ansichten, jede für einen Zweck** (25.12.2026, 1.3.12, für
    Merkliste und „Lesen“; Teile in `components/MerkParts.tsx`; Befund:
    „alle ausser zwei“ taugen nichts). Was eine Ansicht von einer Serie
    sagt, steht in **einem** Satz Angaben (`SeriesFace`: Name, Bild, Stand,
    Anteil, Zähler, nächster Schritt); die Ansichten zeichnen ihn nur
    verschieden. **Als Poster:** zuerst das Band „Am Schauen“ / „Am Lesen“ —
    breite Karten (`ContinueCard`, ab 370 px, vier nebeneinander auf einem
    breiten Monitor) mit Poster, Name, Folge, Balken und dem nächsten Schritt;
    „+1“ ist dort still, gefüllt ist nur, was abspielt oder weiterliest.
    Darunter die übrigen Stände als Regale (`Shelves`): jede Gruppe nimmt so
    viele Spalten, wie sie Poster hat, kurze Gruppen stehen nebeneinander.
    Die Trennkarten in Posterhöhe und „Weitere Serien“ sind weg. **Kompakt**
    ist ein Verzeichnis (`CompactShelf`, `CompactEntry`): eine Zeile je Serie
    in so vielen Spalten, wie die Breite trägt; die Linie unter der Zeile ist
    der Fortschritt. **Als Liste** (`LineEntry`): eine Zeile mit Raum — Name
    und Stand in einer Spalte bis 360 px, daneben die ganze Serie als Balken
    mit einem Stück je Staffel (`SegmentBar`), so lang wie sie Folgen hat.
    **Kacheln und Tabelle** waren die beiden guten und blieben; die Tabelle
    zeigt auf dem Handy zwei Spalten und den Stand unter dem Namen.
  - **Die Serienseite: drei Dinge, jedes an seinem Platz** (1.3.12,
    `SeriesHead`; vorher „ass“: dieselben Zahlen dreimal, eine leere Spalte
    über den Kennzahlen, sechsmal dasselbe Cover). Links das Cover, dahinter
    gross und still die Form des Standes; in der Mitte Name, **eine** Zeile
    Angaben, der Text (vier Zeilen, der Rest auf Klick), Schlagwörter und was
    es zu melden gibt (`HeadNote`: Neues, bessere Sprachfassung, Kalender,
    Ordner, Archiv — ein Zeichen, ein Satz); rechts auf `canvas` die Platte
    „was als Nächstes kommt“ (`data-series-next`): Folge, Prozent, Balken je
    Staffel, „202 von 210 gesehen · noch 8“, ein gefüllter Knopf über die
    ganze Breite, darunter die stillen. Auf dem Handy steht sie gleich unter
    dem Namen. Kein weichgezeichnetes Cover mehr dahinter.
  - **Staffeln** ohne eigenes Bild sind Karten (`SeasonCard`): die Nummer in
    ihrer Form, der Stand, ein Strich je Folge (`TickBar`, bis 52, darüber ein
    Balken). Hat eine Staffel oder ein Teil ein eigenes Cover, bleiben alle
    Poster. **Kapitel** in „Lesen“ sind Kacheln ab 264 px nebeneinander:
    Ungelesenes getönt, Gelesenes ohne Fläche, das angefangene mit einer Linie
    am Fuss, der Haken rechts.
    **„bis hier“** steht vom ersten ungelesenen Kapitel an neben dem Haken,
    ohne Darüberfahren (1.3.15): auf einem Handy gibt es kein Darüberfahren.
    Was ein Druck markierte, sagt eine kleine Leiste am Fuss der Liste
    (`MarkedDock`: „55 Kapitel als gelesen markiert. Rückgängig“, neun
    Sekunden, schwebend wie die übrigen Leisten unten) — das meiste davon
    liegt ausserhalb des Bildes, und ohne Antwort drückt man noch einmal.
  - **Ungesehenes in einem Balken** ist `rule/80`, nicht `panel-strong`: auf
    `panel-soft` mass der alte Grund im dunklen Thema Lc 0 — man sah, was
    gesehen ist, aber nicht, wie viel fehlt.
  - **Ein Klick öffnet die Serie** als eigene Seite: „‹ Merkliste“ zurück,
    darunter der Kopf (oben) und „Staffeln“ mit „Staffel hinzufügen“; daneben
    ab `xl` „Bis wohin?“. Die offene Serie hat einen
    eigenen Eintrag im Verlauf (`history.state.merkliste`): Zurück im
    Browser, an der Maus oder per Wischen führt zur Übersicht, nicht aus
    dem Tab, und Neuladen bleibt in der Serie.
  - **Kacheln:** Poster in 2:3 oder je Serie Manga in 5:7 („Format der
    Kacheln“ neben „Cover“). Der Ausschnitt eines Covers wird im
    Cover-Feld gewählt — die Vorschau ist dieselbe Kachel, ziehen oder
    Pfeiltasten, „Zoom“ 1–3 ×, „Zurücksetzen“ —, gespeichert als
    `coverFrame`. Covers werden selbst verkleinert, nie vom Browser:
    `CoverImage` zeigt ein Bild, das ein Worker in Gerätepixeln aus einer
    Halbierungs-Pyramide zeichnet (bis 1.3.18 ein Canvas je Kachel); ein
    grosses Poster direkt als `<img>` sah überschärft aus. Das Bild zoomt beim Überfahren nicht. Verworfen: die Form vom
    höchsten Cover (Breitbild seitlich abgeschnitten) und das ganze Cover
    mit unscharfer Füllung.
  - **Staffeln:** jede hat ihre eigene Folgenzahl; eine Staffel kann in
    Teilen erscheinen, jeder Teil eine Kachel, die Folgen zählen durch
    (Teil 2 beginnt, wo Teil 1 endet). Ist alles gesehen, steht die Serie
    auf „Fertig“; eine neue Staffel holt sie zurück.
  - **Staffel-Fenster** (`size="md"`): Teil-Pillen, dann was man dort tut —
    „4 von 12 Folgen gesehen“, Balken, „Folge 5 laden / gesehen“, die
    Folgen als Zahlen zum Abhaken (Umschalt: bis hier), „Alle gesehen“,
    „Zurücksetzen“. Anzahl, Name, Cover und Teile stehen eingeklappt in
    „Staffel bearbeiten …“ (`Reveal`) — offen, solange die Anzahl noch
    unbekannt ist.
  - **Bearbeiten:** drei Gruppen ohne Linie über jedem Feld — was die Serie
    ist (Name, Stand, Bewertung, Staffeln mit „Staffel/Filme hinzufügen“,
    Notiz), wie sie aussieht (Cover mit Format), und eingeklappt
    „Herunterladen · Host“ (Adresse, Laden als, Qualität, Sprachfassung,
    Untertitel). Unten „Von der Merkliste nehmen“ und „Fertig“.
  - **Hinzufügen** (`size="md"`): Name, Staffeln, Folgen (je Staffel ein
    Zähler, eine unberührte übernimmt die Zahl der vorigen), „Gerade bei —
    was davor liegt, gilt als gesehen“; Adresse, Filme und Cover
    eingeklappt.
  - **Zustände** (21.10.2026, „Hover und Active sehen komisch aus“): die
    Filter über der Liste sind Pillen wie auf der Startseite — gewählt in
    Tinte, die übrigen getönt mit Haarlinie; vorher war Hover dieselbe
    Tönung wie „gewählt“. Ein Poster ohne Cover hat seine getönte Fläche
    auch in Ruhe, nicht erst beim Überfahren. Der Ring liegt um das Poster,
    nicht um die ganze Spalte, und nur bei Tastatur (Tab, Pfeile) — ein
    Klick setzte vorher einen bleibenden Ring. „+1“ ist eine kleine Pille,
    beim Überfahren in Tinte. „Nur offene Folgen“ ist eine Pille mit
    gezeichnetem Haken statt ☑/☐, der Discord-Schalter erscheint nur in der
    App, wo er wirkt.
  - **„Bis wohin?“** (25.10.2026): ein getönter Block (`panel-soft`, wie
    ein eingesetzter Block) neben der Serie, nicht ein Fenster — die Frage
    gehört zur Serie, nicht vor sie. Das Ergebnis gross, die Zahlen in der
    Wertschrift und die Wörter in der Grotesk (`Figures`), ganze Sätze in
    Courier lasen sich wie Schreibmaschine. Darunter die Serie als eine
    Linie, je Staffel ein Stück so lang wie ihre Folgen: Gesehenes in
    `ink/30`, was bis zum Ziel zu schauen ist in Tinte, der Rest in
    `panel-strong`, ein Strich am Ziel; eine Staffel ohne Folgenzahl kurz
    und gestrichelt umrandet. Unter dem Ergebnis die Rechnung in einem
    Satz. Pillen im Block stehen auf `raised`, nicht auf der Tönung, auf
    der sie lagen; Sekundärtext dort `prose` (Fallstrick `muted`).
  - **Liste statt Poster**: ein Segment-Schalter mit zwei gezeichneten
    Symbolen neben der Sortierung. Zeilen mit Haarlinie, beim Zeigen
    `panel-soft`, Spalten fest (Poster 44 px, Balken, Rest, Aktionen 76 px),
    damit +1 und ▶ untereinander stehen. Die doppelte Schaltfläche
    „Statistiken“ neben dem Link in der Unterzeile ist weg.
  - **Aus dem Player** (21.10.2026): unter dem Bild eine Zeile „Merkliste
    Frieren · Staffel 1, Folge 13 — wird ab 90 % abgehakt“, danach „—
    abgehakt. Rückgängig“; der Titel ist ein Link zur Serie. Nichts, wenn
    der Dateiname keine Serie der Liste nennt. In der App daneben im
    Filterbereich die Pille „Neue Folgen melden an/aus“ mit Punkt, wie
    Discord.
  - Unter der Liste eine Zeile: „Nur auf diesem Gerät gespeichert.“ mit
    „Exportieren“ und „Aus Datei einlesen“ als Links; nach dem Einlesen ein
    Satz, was neu, neuer, gleich oder hier neuer war, und „Rückgängig“.
  - **Anytype** (nur in der App): ein dritter Link „Mit Anytype verbinden“
    öffnet ein Fenster, das Schritt für Schritt führt — Anytype offen? Code
    anfordern, die vier Ziffern eintippen, Space wählen; liegt dort schon
    eine Merkliste, ist „Aus Anytype laden“ der Knopf und „Nicht laden —
    beide Listen zusammenführen“ der Link daneben, mit einem Satz, was
    ersetzt wird; scheitert ein Schritt, steht der Grund von Anytype klein
    darunter und „Erneut“ daneben —, danach steht in
    der Zeile „Mit Anytype abgeglichen · „Space“ · 14:55“, ein Fehler als
    `Notice` darunter. Im Browser steht statt des Knopfs der Satz „Mit
    Anytype abgleichen geht in der Sondra-App“: dort ginge er nie.
- **Die Galerie zeigt Bilder in ihrer Form** (`#galerie`, `GalleryPanel.tsx`,
  3.12.2026: „verbessere Galerie, ist zu schlecht“). Kopf wie die anderen
  Aufgaben (Bild, `display-md`, ein Satz, die zwei Handlungen, „Mehr“), Ordner
  als Pillen mit Symbol. Die Bilder stehen in **Reihen nach Seitenverhältnis**:
  jede Kachel wächst mit ihrer Breite (`flex-grow` = Breite/Höhe, Höhe der
  Reihe 168 bzw. 260 px, auf dem Handy 112 bzw. 180), die letzte Reihe streckt
  sich nicht — ein Manhwa-Ausschnitt bleibt hoch, ein Panorama breit, statt
  alles auf 3:4 zu schneiden. `rounded-card`, keine Rahmen; der Name liegt erst
  beim Darüberfahren auf einem dunklen Verlauf. Keine Gruppen nach Tag mehr
  (1.3.5). Auswählen: die gemeinsame Leiste (nächster Punkt).
  **Der Betrachter** (`GalleryViewer.tsx`, 28.12.2026: „wenn man in der Galerie
  Sachen öffnet, sollen die Fenster alle schön aussehen im neuen Design und
  responsive“) spricht die Sprache des Lesers: dunkle Bühne in beiden Themen,
  darauf Kapseln in Papier und Tinte mit der einen Schattenstufe. Oben links
  Zurück, Name und „4 von 9 · 1500 × 1000“ in Courier, oben rechts Favorit,
  Diashow, Infos; unten der Bildstreifen (das gezeigte mit Ring in Tinte) und die
  Leiste der Handlungen — ab `lg` Symbol neben Wort, darunter Symbol über Wort,
  auf dem Handy vier (unter 340 px drei) und „Mehr“. Was eine Wahl braucht
  (Verschieben, Löschen), öffnet über der Leiste, nie als Listenfeld des
  Browsers. Das Bild steht im freien Raum zwischen den Leisten, nie darunter; ein
  Tipp ins Bild blendet alles aus, in der Diashow geht es nach 2,6 s von selbst.
  Auf niedrigen Schirmen (≤ 540 px, Handy quer) weicht der Streifen. „Infos“ ist
  am Schreibtisch eine Spalte rechts, am Handy ein Blatt. Fenster, die sich
  darüber öffnen („Als Cover verwenden“, „Text aus dem Bild“), sind gewöhnliche
  Dialoge auf Papier.
- **Mehrere auf einmal: eine Leiste für alle Listen** (`BulkEdit.tsx`, neu am
  28.12.2026; Serien, Lesen, Gemerktes, Kapitel in „Quellen“, Galerie). Gewähltes
  trägt einen Ring in Tinte und das Häkchen in der Blüte
  (`--shape-flower`); solange gewählt wird, zeigt jedes übrige die leere Blüte.
  „Auswählen“ steht als Pille über der Liste, langes Drücken wählt das erste. Die
  Leiste (`dock`): vorn Blüte, Zahl in Courier, Alle/Keine, Umkehren, Fertig;
  dahinter jede Handlung als Knopf mit Symbol — auf dem Handy Kacheln, vier in
  einer Reihe, höchstens zwei Reihen, der Rest hinter „Mehr“. Was eine Wahl
  braucht, öffnet **in** der Leiste (Pillen, Sterne, ein Feld), kein `select`.
  Danach steht dort in einem Satz, was geschah, mit „Rückgängig“. Eine Handlung,
  die nur mit einem Ding geht, ist bei mehreren aus und sagt im Titel warum.
- **Cover suchen und holen** (`CoverSearch.tsx`): Quellen als Pillen, die gefragte
  gefüllt; Treffer als Poster in der Form der Serie, das jetzige mit Ring und
  Blüte; wohin der Titel geht, steht immer in einem Satz auf `panel-cool`.
- **Staffel und Folge stehen nur da, wo die Adresse sie hat**
  (`episodeKindOf`), als **ein** Element (`EpisodePicker`): „‹ Staffel 3 ·
  Folge 5 ›“, die Pfeile gehen eine Folge zurück oder weiter, ein Klick auf
  die Mitte öffnet ein Popover mit den Staffeln, den Folgen als Zahlen (laut
  Merkliste gesehene getönt) und „Die ganze Staffel laden“. Daneben die
  Sprachfassung als Liste. Vorher fünf Bedienelemente in fünf Formen für
  eine Stelle. Bei einer Playlist nur „Nr.“, bei einem einzelnen Video gar
  nicht. Qualität und „Untertitel erstellen" (ein `Toggle`, nicht der Chip
  „Lokale KI") stehen in der Zeile „Was laden". „Merken" steht einmal,
  neben „Nachsehen"; die Einstellungen hinter dem Knopf oben sind Felder
  mit Linie und wiederholen nichts, was schon in der Zeile steht.
- **Mehrere Listen beim Herunterladen** tragen ihren Namen als Überschrift
  und „x von n geladen" in Mono, getrennt durch eine Linie; eingeklappt wird
  auf drei Einträge, „n weitere zeigen" darunter. Kein Kasten je Liste, kein
  Ordner-Emoji, keine Pfeile im Knopf.
- **Jede Ton-Aufgabe hat ihr Symbol** (Startseite, `ACTION_ICONS` in
  `Home.tsx`): 16er-Raster, Strich 1,35, runde Enden, wie die Werkzeug-
  symbole. Dreizehn Kacheln mit derselben Welle lasen sich wie keine.
  Video- und Bildkacheln tragen noch das Symbol ihres Werkzeugs.
- **Mehrere Dateien** (`BatchFiles`): ein Schalter „Mehrere Dateien auf
  einmal“, darunter eine Liste mit Häkchen, getrennt durch Linien, und
  „Weitere Dateien hinzufügen“ als Textlink. Nur Dateien, die das Ziel
  werden können, stehen darin; neu hinzugefügte sind gleich angehakt. Der
  Knopf zählt mit („3 Dateien umwandeln“).
- **Tastenkürzel** hinter `?` und im Fuss: ein `Dialog`, je Werkzeug eine
  Spalte, links was passiert, rechts die Tasten in Mono.
- **Untertitel im Bild:** Public Sans 600, 5,2 % der kurzen Bildseite, weiss
  auf einer dunklen, gerundeten Platte (62 % Deckkraft) je Zeile, höchstens
  zwei Zeilen à rund 42 Zeichen, unten mittig mit 6 % Abstand. Im Browser
  gezeichnet, damit es dieselbe Schrift ist wie auf der Seite.
- **Pegelanzeige** (Mikrofon): flacher Balken ohne Rundung — eine Zeitfläche
  im Sinn der Regel oben —, Tinte auf `panel-soft`, die letzten 6 dB als
  `panel-mid` markiert statt rot, Spitzenhalter als 2-px-Strich, Werte in
  Mono darunter.
- **Auswahlkarten** („Wofür?" beim Mikrofon): Knöpfe mit `role="radio"` im
  Kartenraster, `rounded-card`, gewählt gefüllte Tinte, sonst `panel-soft`.
- **Die Android-Widgets** (1.3.10, `res/layout/widget*.xml`): `panel-soft`, Titel in
  Tinte, Zeile in `prose`, das Poster mit 8 dp Ecke — ohne Schatten, ohne Logo, ohne
  Überschrift, wo nur eine Zeile Platz hat. Sie folgen dem Dunkelmodus des Handys.
- **Keine toten Bedienelemente.** Was ohne Voraussetzung nichts tut, steht
  nicht ausgegraut da, sondern erscheint mit der Voraussetzung: die Schnitte
  mit einer Auswahl, „Alle Dateien umwandeln" ab der zweiten Datei, „Stille
  entfernen" wenn Stille gefunden wurde.

### Kleine Bildschirme

Das Gegenstück zur Breite: auf dem Handy ist nicht die Fläche knapp, sondern
die Höhe, und sie ging ans Rahmenwerk. Gemessen bei 390 × 844: Kopfzeile
110 px, Sitzungsleiste 105 px, Reiter 44 px — zusammen 320 px, also 38 % des
Schirms, bevor das Werkzeug seine Überschrift zeigte. Jetzt 211 px (25 %).

Die Kopfzeile brach um, weil Wortmarke (101 px) und Bedienelemente (243 px)
mit Abstand und Rand auf 410 px kamen. Enger gesetzte Abstände, ein knapperer
Themenschalter und ein kürzerer Knopf bringen sie auf eine Zeile.

**Gekürzt wird der Text, nicht die Aussage.** Der Download-Knopf sagt auf dem
Handy „App" statt „App herunterladen". Die Sitzungsleiste sagt „1 Datei · 0.0 MB" statt
„… im Arbeitsspeicher dieses Tabs · nichts davon wurde gesendet": was dort
wegfällt, weiss die Leserin bereits, denn sie sieht genau diesen Tab an. Ab
`sm` steht wieder der volle Wortlaut.

### Grosse Bildschirme

Gemessen statt geschätzt: bei festen 1280 px lagen auf einem 2560er Monitor
50 % der Breite brach, auf einem 3440er 63 %. Die Spalte wuchs danach in
Stufen bis 1840 px; am 2.12.2026 war auch das dem Nutzer zu wenig („auf den
Seiten gibt es so einen grossen Abstand, weil nicht die ganze Breite genutzt
wird“). Seitdem gibt es keine Obergrenze mehr: die Seite füllt das Fenster,
und **die Breite gehört dem Inhalt, der sie tragen kann** — mehr Kacheln je
Reihe, eine zweite Spalte (leere Werkzeuge: Satz links, Ablage rechts),
Kapitel in zwei oder drei Spalten. Herunterladen bleibt seit dem 3.12.2026
eine Spalte („nicht 2 Kacheln und Split“): der Weg der Datei steht als eine
Zeile am Fuss des Adressblocks, Verlauf und weitere Wege darunter. Was eine Grösse hat,
wächst weiter nicht mit: Felder, Formulare, Fliesstext (34em).

Alles hängt an dieser einen Utility — Kopf, Sitzungsleiste, Inhalt, Fuss —,
deshalb bleibt die Seite auf jeder Breite eine bündige Spalte. Fliesstext ist
davon unberührt, den deckelt die 34em-Regel unabhängig.

**Mehr Fläche heisst mehr Kacheln, nicht breitere.** Das Raster geht von 2
über 3, 4 und 5 auf 6 Spalten (ab 1536 px); eine Kachel trägt eine Beschriftung und einen
Hinweis, und auf 500 px gezogen enthält sie vor allem Leere. Felder, die von
Natur aus eine Grösse haben, wachsen gar nicht mit: das Suchfeld ist bei
720 px gedeckelt, die Einstellungen des Konverters bei 860 px — sonst stand
dort ein Auswahlfeld mit dem Inhalt „Wie Quelle" in 550 px Breite.

**Die Editorbühne wächst in die Höhe, nicht in die Breite:**
`clamp(460px, 58vh, 760px)`. Auf einem 1440 px hohen Monitor war sie ein Band
in der Mitte mit 600 px leerer Seite darunter. Der Boden von 460 px hält den
Stand auf einem Laptop unverändert.

### Signature Components

**Das Randzeichen (`Mark`).** Der Zustand eines Wertes als ein Zeichen in der
Randspalte: `—` noch nicht gemessen, `●` gemessen, `!` ausserhalb der Toleranz.
Es ist vor jedem Wort lesbar, und es trägt seinen Klartext in `aria-label` und
`title` mit. Ein Satz, der dasselbe sagt, müsste erst gelesen werden.

**Die Messzeile (`Stat`).** Was gemessen wurde links, was herauskam rechts, die
Einheit in eigener Spalte, Haarlinie oben. Der Wert steht in der Wertschrift und
spielt beim Erscheinen einmal `pop` — eine Zahl, die gerade errechnet wurde,
darf einmal auffallen.

**Der Abschnittskopf (`SectionHead`).** Benennt einen Bereich, den die Leserin sonst
nicht benennen könnte — „Zielwerte", „Ergebnis", „Nächstbeste". Er *ist* die
Überschrift, keine Zeile darüber. Kein Kasten, keine Versalien; die Linie
darüber trennt.

**Die Umwandlungszeile (`Conversion`).** Zwei getönte Blöcke mit einem Pfeil
dazwischen — links, was hereinkommt, rechts in Tinte, was herauskommt. **Der
rechte Block ist das Bedienelement** (`FormatPicker`): antippen öffnet die
Formatliste, und was gewählt wird, steht sofort als grosses Wort im Block.

Zuerst lag dafür ein echtes `<select>` mit Deckkraft 0 über dem Block — das
erhielt den nativen Formatwähler, die Tastatur und die Screenreader-Ansage
geschenkt. Verworfen, weil der eine Teil eines `<select>`, den kein Stylesheet
erreicht, ausgerechnet der aufgeklappte ist, und genau den sieht man beim
Wählen an. Jetzt ist es eine ausgeschriebene Listbox, und alles, was das native
Element umsonst gab, ist absichtlich nachgebaut: `role`,
`aria-activedescendant`, Pfeiltasten, Home/End, Enter, Escape, Tippsuche, Klick
daneben schliesst, Fokus kehrt zum Block zurück. **Wer sie anfasst, fasst all
das mit an.** Die Liste trägt die eine Schattenstufe — sie ist eins der wenigen
Dinge, die wirklich über dem Blatt schweben.

Der markierte Eintrag steht auf `panel-soft`, nicht auf `panel-mid`: dort mass
sich der Hinweistext im dunklen Thema bei APCA Lc 59.3 gegen einen Boden von 60
— das dritte Mal, dass genau dieses Paar in dieser Welt durchgefallen ist. Die
Gruppentitel nehmen dafür `panel-mid`, damit beide unterscheidbar bleiben.

Oben je
das Format als grosses Wort in der Wertschrift, darunter der Dateiname, darunter
die Messwerte. Der Pfeil dreht sich auf dem Handy um 90°, wo die Blöcke stapeln.
Rechts steht erst eine Grösse, wenn wirklich eine Datei entstanden ist: eine
geschätzte Zahl wäre hier die einzige im ganzen Produkt.

Die Meta-Zeile steht in `prose`, nicht in `muted` — auf dieser Tönung mass sich
`muted` im dunklen Thema bei APCA Lc 59.3 gegen einen Boden von 60, derselbe
Fallstrick wie bei den Werkzeugkacheln. Die Trennung von der Zeile darüber
leistet stattdessen die Schrift, und das ist hier die ehrlichere: eine Grösse
und eine Dauer wurden gemessen, die Beschreibung eines Formats nicht.

**Der Vermerk (`Notice`).** Eine Anmerkung zum Befund: Abschnittslinie oben,
Randzeichen, Text. Kein farbiges Feld ringsum — die Seite annotiert, sie
umrandet die Annotation nicht.

**Die Unterklausel (`Reveal`).** Der genaue FFmpeg-Aufruf, das Analysefenster,
die zweitbeste Tonart. Haarlinie oben, `+` / `−` in der Wertschrift. Sichtbar
kostet es alle anderen für die Lebensdauer der App; gefaltet kostet es einen
Klick, einmal.

**Die Werkzeugkachel (`Tool`).** Ein getöntes Feld (`panel-mid`, im Hover
`panel-strong`), gerundet mit `card`, das Symbol neben der Beschriftung,
der Hinweis darunter. Die Tönung gibt der Kachel ihre Kante — kein Rahmen auf
vier Seiten, kein Schatten. Auf der Startseite filtern Pillen (Alle, Ton,
Video, Bilder, Für Musik) statt fünf Abschnitte untereinander. Passt ein Werkzeug nicht zur geöffneten Datei, sagt das allein die
Symbolfarbe (`faint`), und auch das erst, wenn überhaupt etwas geöffnet ist.
Das Feld ist ab der kleinsten Breite zweispaltig und wird ab `lg` dreispaltig;
einspaltig gestapelt ergaben dreissig Kacheln auf dem Handy eine Seite von
4110 px, zweispaltig sind es 2803 px und die ersten Kacheln liegen über der
Falz.
Der Hinweistext steht in `prose` statt `muted`: auf der Tönung der Kachel mass
sich `muted` im dunklen Thema bei APCA Lc 59.3 gegen einen Boden von 60.

**Der Editorrahmen (`EditorShell`).** Feldweiss mit Haarlinien-Ring: Kopfzeile
mit Dateiname und den Aktionen auf das ganze Dokument, dann Schiene · Bühne ·
Inspektor, darunter eine Statuszeile. Die Bühne bewegt sich nie und scrollt
nie; ein Werkzeugwechsel tauscht nur die Spalte rechts und spielt dort `rise`.
Der Schachbrettgrund (`stage-checks`) ist die eine Stelle, an der ein
dekoratives Muster seinen Platz verdient — er ist die einzige Art, „dieses
Pixel ist durchsichtig" von „dieses Pixel ist grau" zu unterscheiden. Der
Ton-Editor hat nichts Durchsichtiges und steht auf glattem Stage-Schwarz,
etwas niedriger (`stageClassName`). Ab `lg` scrollt der Inspektor in sich
selbst, statt die Zeile zu strecken: ein Werkzeug mit vier Blöcken machte
vorher die Bühne so hoch wie die Blöcke und schob den Transport unter die
Falz. Die Schiene läuft über die volle Höhe der Bühne.

**Weitere Wege (Downloader).** Die Wege, die das Feld oben nicht von selbst
nimmt, stehen als drei getönte Kacheln offen auf der Seite — Datei oder
Stream, YouTube in voller Auflösung, Eigener Dienst —, nicht mehr hinter
einer grauen Zeile „Mehr Wege", hinter der sie niemand fand. Im Fenster
„Dienst einrichten" fragt Weg 2 wieder, was schon da ist: womit (yt-dlp,
cobalt mit Node.js, cobalt mit Docker) und ob Node.js (bei cobalt auch Git)
schon installiert ist; die Befehle darunter sind dann genau die für diesen
Rechner. Weg 3 (vorhandenen Dienst verbinden) ist sichtbar, nicht gefaltet.
Dialoge hängen am `body` (Portal): einer in einem zugeklappten Abschnitt
öffnete sich sonst unsichtbar.

**Der Leser (`MangaReader`).** Eigen, nicht nachgebaut (4.12.2026: „übernimm es
nicht von Mihon, komm mit etwas Eigenem“). Die Seiten liegen auf der dunklen
Bühne; was darüber schwebt, ist das Blatt selbst — Kapseln in `canvas`/`ink`,
die dem Thema folgen, `rounded-pill`, die eine Schattenstufe. Oben links der
Name und das Kapitel, oben rechts die Werkzeuge, unten **das Seitenband**: jede
Seite ein Segment, Gelesenes halb, das Gezeigte voll und etwas höher, der Rest
getönt; daneben die Seite in der Wertschrift. Es berichtet, wie weit man ist,
statt einen Regler zu zeigen. Ausgeblendet bleibt es als feine Linie am Fuss.
Ab `sm` hält eine Schiene rechts, wie **diese Serie** gelesen wird (Symbol über
dem Namen, wie die Werkzeugschiene der Studios; oben „Diese Serie“), am Handy ein
Blatt von unten. **Seit 1.3.5 in der Sprache der Sperre und der Einstellungen:**
jede Wahl der Schiene ist ein Squircle, das gewählte füllt sich mit Tinte und
nimmt seine eigene Form an (Streifen `cookie9`, Seite `gem`, Doppelseite
`clover`, Breiten `cookie5`/`flower`/`burst`); die Form gleitet nur beim Wählen
und beim Darüberfahren, nie von selbst. Am Fuss „Mehr“: daneben ein Feld
(`data-reader-panel`, `pop`, schliesst bei Klick daneben und Escape) mit allen
Leseeinstellungen als **Bildkacheln** (`ReadChoices.tsx`, `TileChoice`: ein
kleines SVG auf der Bühne zeigt, wie die Seite dann liegt), in zwei Gruppen mit
Formzeichen — „Nur diese Serie“ und „Auf diesem Gerät, für alle Serien“ (wo das
Band steht, Vollbild beim Öffnen). Am Handy ist dasselbe Feld das Blatt.
Dieselben Kacheln stehen unter Einstellungen → Lesen, die Vorgaben je Art dort
als einklappbare Zeilen mit Vorschau (`KindPreset`). Die Bilder sind statisch
(kein Laden, keine Bewegung), das Feld wird erst beim Öffnen gezeichnet. Die Kapseln sind deckend: über einer
hellen Seite wurde `canvas/95` mit Unschärfe milchig. Das Band nennt die Seite
rechts neben sich, ohne das Wort „Seite“ darüber. Hier liegt — als
bewusste Ausnahme von der Umwandlungszeile — ein `<select>` mit Deckkraft 0 über
dem Kapitelnamen: eine lange Kapitelliste ist im nativen Wähler (am Handy das
Rad des Systems) besser aufgehoben als in einer nachgebauten.

### Motion

Bewegung sagt, woher etwas kommt und dass etwas geschehen ist — nie Schmuck.
Bis zum 29.10.2026 waren es vier Bewegungen; „es hat überall viel zu wenig
Animationen“ war der Befund, und die Antwort ist nicht mehr Wackeln, sondern
mehr Herkunft. Jede Bewegung hat genau eine Bedeutung:

- `rise` — etwas Neues ist da: ein Ergebnis, ein Hinweis, eine Zeile.
- `rise-list` — eine Liste kommt als Liste: Kacheln, Poster, Zeilen folgen
  einander, 30 ms auseinander, nie mehr als 240 ms im Ganzen (Startseite,
  Merkliste, Staffeln, Ordner, Geräte, Übertragungen).
- **Werkzeugwechsel** — das Werkzeug kommt von der Seite, auf der sein Reiter
  steht (±20 px, `--enter-x`), und der Strich unter den Reitern gleitet in
  `--dur-slow` vom alten zum neuen: beide sagen, wohin es ging. Ein Element,
  aus einem Pixel skaliert — nie eine Breite, die neu gesetzt wird. Der Strich steht unter dem Knopf der Gruppe, die das Werkzeug enthält
  („Ton · Mischen“); die Gruppen öffnen ihr Menü mit `drop`.
- `drop` — ein Menü klappt aus dem Knopf, der es rief (von oben verankert).
- `dock` — was am unteren Rand schwebt (Leisten, Annahme-Karte,
  Auswahlleiste), kommt von diesem Rand.
- `sheet` — auf dem Handy fährt ein Blatt von unten herein; daneben, ab `sm`,
  springt es auf wie `pop`.
- **Dialoge** — kommen aus einer leichten Stauchung über einem sich
  abdunkelnden Raum und gehen schneller, als sie kamen (`dialog`,
  `@starting-style`, `overlay`/`display` diskret). Kein Dialog trägt dazu
  eine eigene Animation: deren Füllung hielt sonst Deckkraft und Transform
  fest.
- `pop` — eine gerade errechnete Zahl oder die Ankunftsmarke einer
  Übertragung landet einmal. `pulse-dot` — etwas läuft wirklich gerade
  (eine Übertragung wartet auf Antwort). `press` — ein Bedienelement
  antwortet dem Zeiger. `sondra-drift` — der unbestimmte Balken.
- **Kleine Rückmeldungen:** das Symbolfeld einer Kachel nimmt beim Zeigen
  Tinte und wächst um 6–8 %; das Plus eines aufklappbaren Abschnitts dreht
  seinen Strich zum Minus, statt das Zeichen zu tauschen; ein Wechsel hell/
  dunkel blendet die ganze Seite über (View Transition), statt jede Farbe auf
  einmal umzuwerfen.

- **Das Muster der Sperre** (1.3.9, `PatternPad`) — neun Punkte, die Linie folgt dem Finger; sie zeigt, wo er war,
  und verschwindet nach dem Prüfen. Unter `tabs` steht dieselbe Sperre im Reiter statt vor der ganzen Seite.
- **Die Sperre auf jeder Grösse** (27.12.2026, 1.3.16: „die Lockscreens sind nicht überall responsive“): Tasten,
  Punkte und Felder messen sich an Breite **und** Höhe (`--lock-*` in `theme.css`), nie an einer allein; quer und niedrig
  steht das Feld neben dem Text; nichts rollt aus dem Bild oder unter eine Aussparung, und kein Ziel ist kleiner als
  40 px. Szenario „sperre-groessen“ misst das von 320 × 480 bis 2560 × 1440.
- **Die Sperre** (1.3.0) — die eine Stelle mit Feder (`--ease-spring`):
  eine Form wird zur anderen (`shape-morph`), eine Ziffer dreht sich an ihren
  Platz (`pin-in`), ein falscher PIN schüttelt die Reihe (`pin-shake`), der
  richtige dreht die Formen auf (`pin-open`) und hebt die Sperre weg
  (`lock-away`), erst dann lädt Sondra (650 ms, ohne Bewegung sofort).

**Fluid** (31.12.2026, 1.3.18: „lass alles fluid sein von Animationen her“) — nichts springt mehr, wo sich etwas auf der
Seite verändert:

- **Abschied** (`lib/exits.ts`) — was schwebt, geht, wie es kam, nur schneller (120–220 ms): `drop`, `pop`, `dock`,
  `sheet`. Eine Klasse genügt, kein Bauteil weiss davon. Beim Sperren gibt es keinen Abschied.
- **Reise** (`lib/travel.ts`) — das angetippte Cover wird das Cover im Kopf der Serie, das Bild der Galerie wächst in
  den Betrachter, und beides kehrt an seinen Platz zurück. Die Seite wechselt im selben Augenblick wie der Druck; darüber
  fliegt eine Kopie des einen Bildes (420 ms, `--ease-settle`), nur mit Transform, und landet genau auf dem Platz. Kein
  Foto der ganzen Seite durch den Browser (View Transitions, bis 1.3.18): das hielt jedes Handy erst einmal an.
- **Gleiten** (`Glide.tsx`) — gefiltert, sortiert oder um etwas kürzer: was bleibt, gleitet an seinen neuen Platz.
- **Falten** (`Fold.tsx`, `<details>` in `theme.css`) — der eine Ort, an dem sich eine Höhe bewegt, weil das Darunter
  Platz machen muss. Neues Aufklappbares nimmt `Fold`, nie ein nacktes `{open && …}`.
- **Balken** laufen mit `scaleX`, nicht mit einer Breite.

Drei Dauern (`--dur-fast` 130 ms Rückmeldung, `--dur-base` 240 ms Zustand,
`--dur-slow` 420 ms Weg) und zwei Kurven (`--ease-out`, `--ease-settle`), kein
Federn — ausser auf der Sperre. Eintritte füllen `backwards`: ist eine Ankunft vorbei, hält sie nichts
mehr fest — sonst schluckte ihre Füllung den `press`-Versatz, und ein
`fixed`-Kind (der fensterfüllende Player) blieb in ihr gefangen. Alles nur
Transform und Deckkraft (ausser beim Falten), und `prefers-reduced-motion` neutralisiert es
vollständig (der Themenwechsel springt dann).

**Seidig heisst: nichts stört** (1.1.2027, 1.3.19: „laggy“, „scrollen ist nicht mehr smooth“). Eine Bewegung ist so gut
wie das, was daneben nicht geschieht:

- **Schmuck ruht, sobald jemand etwas tut** (`lib/pageRest.ts`): während gescrollt wird, hinter allem, was die ganze Seite
  deckt (Leser, Betrachter, Film im Vollbild, Sperre — `useCoversPage`), und im Hintergrund. Er hält genau dort, wo er
  war, und geht von dort weiter. Dekoration bewegt sich nie mit CSS in kurzen Runden, sondern als eine lange Bahn
  (`components/fest/gait.ts`).
- **Was lang ist, bleibt stehen** (`Stays.tsx`): eine Liste mit mehr als 40 Einträgen tritt beiseite, solange einer offen
  ist, statt neu gebaut zu werden. Zurück ist sie im selben Bild wieder da. Neu geöffnet beginnt sie mit dem, was auf den
  Bildschirm passt; der Rest folgt in Stücken, die die Seite freilassen (`useFirstScreen` in `MerkParts.tsx`).
- **Schweres geschieht neben der Seite oder danach:** Cover und die Datenbank entstehen in einem Worker, und solange
  jemand liest, wartet alles, was nicht das Lesen ist (`lib/readingNow.ts`).

## Do's and Don'ts

### Do:

- **Do** die Tinte für genau eine Bedeutung ausgeben: *hier können Sie etwas
  tun.* Höchstens ein Zehntel eines Bildschirms.
- **Do** mit Raum trennen, dann mit einer Tönung, dann mit einer Linie auf
  einer Seite — und einen Umriss nur für eine Fläche mit eigener Mechanik.
- **Do** jede Grösse aus den sechs Typo-Tokens nehmen und jeden Abstand aus dem
  4-px-Raster.
- **Do** Courier Prime nur dort setzen, wo die Maschine etwas eingetragen hat:
  Messwert, Dateiname, Zeitmarke.
- **Do** eine Überschrift so benennen, wie die Leserin die Sache nennt, und
  prüfen, ob das Wort ausserhalb dieses Projekts jemand sagt.
- **Do** Zustand als Zeichen in die Randspalte setzen und den Klartext über
  `aria-label` und `title` mitliefern.
- **Do** Kontraste in beiden Themen rechnen, bevor eine Palettenänderung als
  fertig gilt.
- **Do** jeden Zustand entwerfen: Fehler, leer, lädt, Fokus, deaktiviert.

### Don't:

- **Don't** System-Emojis im Interface oder auf Knöpfen verwenden (kein 🎲, 🖼️, 📋, 🎬, ⭐).
  Emojis sind plattformabhängig, bunt und stören die typografische Ruhe. Nutze
  stets einfarbige SVG-Symbole mit `currentColor`.
- **Don't** dekorative Pill-Indikatoren, Eyebrow-Badges oder Plaketten über Überschriften kleben
  (kein „Schnell & verlustarm im Browser", kein „100% lokal & verlustfrei", keine grünen Statuspunkte über Titeln).
  Das Interface braucht keine Slogan-Banderolen; Überschriften beginnen direkt, aufgeräumt und ruhig.

- **Don't** Dialoge und Lightboxes kantig oder überladen („cluttered") bauen.
  Keine fünf Zeilen Text untereinander stapeln, wo ein Diagramm, ein Verteilungsbalken
  oder eine Infografik den Sachverhalt auf einen Blick klärt.
- **Don't** Fenster unnötig eng halten, wenn der Bildschirm Platz für eine
  aufgeräumte, zwei- oder dreispaltige Visualisierung bietet.
- **Don't** breite Lightboxes mit einspaltigen, schmalen Feldern füllen, sodass riesige
  weiße Leerräume („leere Stellen“) entstehen. Breite muss durch ein ausbalanciertes
  2-Spalten-Layout mit Inhalt, Medien und Struktur effektiv ausgefüllt werden.

- **Don't** eine Karte bauen. Kein weisser Kasten mit Rahmen ringsum und
  Schatten darunter — Weiss markiert ein Feld oder eine Fläche mit eigener
  Mechanik, nicht ein Objekt auf dem Papier.
- **Don't** eine Rundung von Hand setzen. Blöcke nehmen `rounded-card`,
  Bedienelemente `rounded-nav`, Pillen `rounded-pill`; eine vierte Grösse ist
  eine nicht getroffene Entscheidung.
- **Don't** einem Element auf dem Blatt einen Schatten geben. `elevate-lift`
  gehört dem, was wirklich darüber schwebt.
- **Don't** einen Abschnitt nummerieren. 1.1, 1.2.1 und ihresgleichen sind
  gefallen; sie machten eine Werkzeugliste zu einem Rechtstext.
- **Don't** Courier Prime als Kostüm für „technisch" verwenden — nicht für
  Überschriften, Beschriftungen oder Fliesstext.
- **Don't** Cormorant Garamond ausserhalb der Wortmarke einsetzen, und keinen
  Anzeigeschnitt einführen, den ein nüchternes Werkzeug nicht hätte.
- **Don't** Inter, Roboto, system-ui oder eine „sichere Alternative" (Geist,
  Space Grotesk, Poppins) als Fliesstextschrift einsetzen.
- **Don't** eine Pixelgrösse von Hand schreiben, wo ein Typo-Token existiert,
  oder einen Abstand ausserhalb des Rasters.
- **Don't** den dunklen Modus aus dem hellen invertieren, und die Bühne
  überhaupt nicht umfärben.
- **Don't** ein Symbol in ein abgerundetes Quadrat über eine Überschrift
  stapeln, eine versale Beschriftung setzen, die den Reiter darüber wiederholt,
  oder einen pulsierenden Punkt auf eine Angabe legen, die sich nie ändert.
- **Don't** Amtsdeutsch als Sachlichkeit ausgeben. „Prüfgegenstand",
  „Verfügbare Verfahren", „Prüfmittel" — alle drei standen hier einmal und
  sind gefallen. Wenn ein Wort nach Formular klingt, ist es das falsche.
- **Don't** die Startseite mit dem Zustand der leeren Sitzung eröffnen. Sie
  stand einmal als Tabelle aus drei leeren Feldern da; das Erste auf dem
  Schirm ist die nächste Handlung.
