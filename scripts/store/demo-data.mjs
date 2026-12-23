/** What stands in the store's screenshots: invented series, manga and dates (see demo-art.mjs for the pictures). */
import fs from 'node:fs'
import path from 'node:path'

const face = (family, file, weight) => `@font-face{font-family:'${family}';src:url(data:font/woff2;base64,${fs.readFileSync(path.resolve('public/fonts', file)).toString('base64')}) format('woff2');font-weight:${weight}}`
export const FONTS = face('Public Sans', 'public-sans-latin.woff2', '100 900') + face('Cormorant', 'cormorant-garamond-latin.woff2', '300 700')

export const COVERS = [
  { title: 'Stern\nküste', seed: 3, palette: 'dawn', feature: 'boat' },
  { title: 'Die letzte\nStation', seed: 8, palette: 'night', feature: 'train', stars: true, moon: true },
  { title: 'Das Haus\nam Fluss', seed: 5, palette: 'forest', feature: 'house', serif: true, trees: 6 },
  { title: 'Papier\ndrachen', seed: 12, palette: 'sea', feature: 'kite' },
  { title: 'Rote Wüste', seed: 21, palette: 'ember', feature: 'walker' },
  { title: 'Winter\ngarten', seed: 17, palette: 'frost', feature: 'house', serif: true, trees: 8 },
  { title: 'Leuchtturm\nNeun', seed: 26, palette: 'plum', feature: 'tower', stars: true, moon: true },
  { title: 'Der\nKartograf', seed: 31, palette: 'sand', feature: 'walker', serif: true },
  { title: 'Unter\nder Eiche', seed: 40, palette: 'dawn', feature: 'oak', serif: true },
  { title: 'Nordlicht', seed: 44, palette: 'night', feature: 'none', trees: 9, stars: true, moon: true },
  { title: 'Café\nMitternacht', seed: 52, palette: 'ember', feature: 'house', stars: true, moon: true },
  { title: 'Kleine\nMonde', seed: 57, palette: 'plum', feature: 'oak', stars: true, moon: true, serif: true },
]

const manga = { w: 600, h: 840 }
export const BOOKS = [
  { title: 'Regen\nläufer', seed: 61, palette: 'sea', feature: 'walker', ...manga },
  { title: 'Turm der\n100 Türen', seed: 66, palette: 'plum', feature: 'tower', stars: true, moon: true, ...manga },
  { title: 'Mond\ngärtner', seed: 71, palette: 'forest', feature: 'oak', serif: true, ...manga },
  { title: 'Klingen\nwind', seed: 75, palette: 'ember', feature: 'walker', ...manga },
  { title: 'Die Fuchs\nschule', seed: 83, palette: 'sand', feature: 'house', trees: 7, ...manga },
  { title: 'Gleis 0', seed: 88, palette: 'night', feature: 'train', stars: true, moon: true, ...manga },
  { title: 'Salz und\nSegel', seed: 91, palette: 'dawn', feature: 'boat', serif: true, ...manga },
  { title: 'Drachen\npost', seed: 97, palette: 'sea', feature: 'kite', ...manga },
]

export const PAGES = [
  { seed: 4, says: ['Da vorne muss\nes sein.', 'Bist du sicher?', '', 'Der Turm steht\nnoch.'] },
  { seed: 5, says: ['Der letzte Zug\nfährt um neun.', '', 'Dann gehen\nwir zu Fuss.', ''] },
  { seed: 6, says: ['Es hat aufgehört\nzu regnen.', '', 'Endlich.', 'Komm, bevor es\ndunkel wird!'] },
  { seed: 7, says: ['', 'Wer wohnt\nhier?', 'Niemand mehr.', 'Oder doch?'] },
]

/** The Merkliste, in the order of `COVERS`. Weekdays as in `lib/merkliste.ts`: 0 is Monday. */
export const SERIES = [
  { title: 'Sternküste', seen: 7, episodes: 12, status: 'watching', rating: 5, tags: ['Abenteuer'], airing: { weekday: 4, time: '18:00', remind: 10 } },
  { title: 'Die letzte Station', seen: 10, episodes: 24, status: 'watching', rating: 4, tags: ['Mystery'], airing: { weekday: 1, time: '20:15' } },
  { title: 'Das Haus am Fluss', seen: 3, episodes: 10, status: 'watching', rating: 4, tags: ['Alltag'], airing: { weekday: 6, time: '17:30' } },
  { title: 'Papierdrachen', seen: 5, episodes: 13, status: 'watching', rating: 5, tags: ['Alltag'], airing: { weekday: 2, time: '19:00', remind: 30 } },
  { title: 'Rote Wüste', seen: 16, episodes: 26, status: 'watching', rating: 3, tags: ['Abenteuer'] },
  { title: 'Wintergarten', seen: 1, episodes: 8, status: 'watching', rating: 4, tags: ['Alltag'], airing: { weekday: 5, time: '16:00' } },
  { title: 'Leuchtturm Neun', seen: 11, episodes: 12, status: 'watching', rating: 5, tags: ['Mystery'] },
  { title: 'Der Kartograf', seen: 0, episodes: 12, status: 'later', tags: ['Abenteuer'] },
  { title: 'Unter der Eiche', seen: 0, episodes: 10, status: 'later', tags: ['Alltag'] },
  { title: 'Nordlicht', seen: 12, episodes: 12, status: 'done', rating: 5, tags: ['Mystery'] },
  { title: 'Café Mitternacht', seen: 24, episodes: 24, status: 'done', rating: 4, tags: ['Alltag'] },
  { title: 'Kleine Monde', seen: 6, episodes: 6, status: 'done', rating: 5, tags: ['Alltag'] },
]

/** The shelf of „Lesen“, in the order of `BOOKS`. */
export const SHELF = [
  { title: 'Regenläufer', chapters: 14, read: 6, rating: 5 },
  { title: 'Turm der 100 Türen', chapters: 32, read: 21, rating: 5 },
  { title: 'Mondgärtner', chapters: 9, read: 4, rating: 4 },
  { title: 'Klingenwind', chapters: 40, read: 12, rating: 4 },
  { title: 'Die Fuchsschule', chapters: 18, read: 17, rating: 5 },
  { title: 'Gleis 0', chapters: 11, read: 2, rating: 3 },
  { title: 'Salz und Segel', chapters: 7, read: 0 },
  { title: 'Drachenpost', chapters: 12, read: 12, rating: 4 },
]

export const PHOTO = { w: 2400, h: 1600, seed: 14, palette: 'forest', feature: 'house', trees: 11 }

const pad = (n) => String(n).padStart(2, '0')
const ymd = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
/** Entries of one's own, in the week that is shown. */
export const EVENTS = (now) => {
  const monday = new Date(now)
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  const on = (offset) => {
    const date = new Date(monday)
    date.setDate(monday.getDate() + offset)
    return ymd(date)
  }
  const entry = (id, title, offset, time, endTime, more = {}) => ({ id, title, date: on(offset), time, ...(endTime ? { endTime } : {}), repeat: 'none', updatedAt: now, ...more })
  return [
    entry('e1', 'Schnitt fertig machen', 0, '10:00', '11:30'),
    entry('e2', 'Filmabend mit Mia', 4, '20:00', undefined, { note: 'Sternküste, Folge 8 bis 10' }),
    entry('e3', 'Podcast aufnehmen', 2, '14:00', '15:00', { repeat: 'weekly' }),
    entry('e4', 'Fotos vom Waldhaus sortieren', 5, '11:00'),
    entry('e5', 'Musik abmischen', 1, '16:00', '18:00'),
    entry('e6', 'Untertitel prüfen', 3, '09:00', '09:45'),
    entry('e7', 'Wochenrückblick', 6, '19:30', undefined, { repeat: 'weekly', remind: 10 }),
  ]
}

export const SUBTITLES = [
  ['de', '1\n00:00:01,000 --> 00:00:14,000\nEs ist noch früh.\n\n2\n00:00:15,000 --> 00:00:22,000\nHinter dem Kap wird das Wasser ruhig.\n\n3\n00:00:23,000 --> 00:00:40,000\nDann segeln wir weiter.\n'],
  ['en', '1\n00:00:01,000 --> 00:00:14,000\nIt is still early.\n\n2\n00:00:15,000 --> 00:00:22,000\nPast the cape the water turns calm.\n\n3\n00:00:23,000 --> 00:00:40,000\nThen we sail on.\n'],
]
