/** The parts of Sondra the lock can cover, in the words of the settings and of the lock itself (1.3.10). */
import type { VaultArea } from './vault'

export interface AreaWords {
  /** On its switch. */
  label: string
  /** What the lock does with it, under the switch. */
  hint: string
  /** The beginning of „… ist gesperrt.“ */
  what: string
  /** What is true while it is locked, for the lock's picture side. */
  state: string
}

export const AREA_WORDS: Record<VaultArea, AreaWords> = {
  lists: { label: 'Merkliste, Kalender und „Lesen“', hint: 'Verschlüsselt, samt Titelbildern und Kapitelnamen.', what: 'Die Merkliste', state: 'Merkliste, „Lesen“ und Kalender liegen verschlüsselt auf diesem Gerät.' },
  gallery: { label: 'Galerie', hint: 'Bilder, Vorschauen und Ordnernamen verschlüsselt. Ordner dieses Geräts werden nur ausgeblendet.', what: 'Die Galerie', state: 'Ihre Bilder liegen verschlüsselt auf diesem Gerät.' },
  folder: { label: 'Ordner', hint: 'Die Seite ist zu, auch „Zuletzt geöffnet“ und der Papierkorb. Die Dateien selbst bleiben im Dateimanager des Geräts sichtbar.', what: 'Der Ordner', state: 'Sondra zeigt nicht, welche Ordner Sie geöffnet haben und was darin liegt.' },
  devices: { label: 'Geräte', hint: 'Die Seite ist zu; eine Anfrage nennt weder Absender noch Dateien.', what: 'Die Seite „Geräte“', state: 'Sondra zeigt nicht, welche Geräte verbunden sind und was sie schicken.' },
  player: { label: 'Abspielen', hint: 'Liste, „Weiter bei“ und Lesezeichen. Was läuft, läuft weiter, ohne Titel.', what: 'Der Player', state: 'Stellen und Lesezeichen liegen verschlüsselt auf diesem Gerät.' },
  downloads: { label: 'Herunterladen: Verlauf', hint: '„Zuletzt geladen“ ist zu; laufende Downloads gehen weiter.', what: '„Zuletzt geladen“', state: 'Der Verlauf liegt verschlüsselt auf diesem Gerät.' },
  session: { label: 'Letzte Sitzung', hint: 'Wird erst nach dem Entsperren angeboten. Ihre Dateien sind dabei mit dem Schlüssel dieses Geräts verschlüsselt, nicht mit Ihrer Eingabe.', what: 'Die letzte Sitzung', state: 'Sondra zeigt nicht, welche Dateien Sie zuletzt offen hatten.' },
  phone: { label: 'Handy spiegeln', hint: 'Die Seite ist zu; eine laufende Übertragung endet.', what: '„Handy spiegeln“', state: 'Zuerst entsperren, dann lässt sich das Handy spiegeln.' },
}
