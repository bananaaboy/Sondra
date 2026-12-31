/**
 * Seasonal decorations („Festtage“) and their calendar rules: seven annual occasions with fixed or movable dates,
 * priority resolution when two overlap (e.g. Christmas or New Year's over December snow), mutually exclusive
 * „Immer“ mode, and migration from the legacy `sondra:schnee` key. Pure rules and state here; rendering lives in
 * `components/Festtage.tsx` and settings UI in `components/settings/LookPart.tsx`.
 */
import { create } from 'zustand'
import type { ShapeName } from './shapes'

export type FesttagId = 'neujahr' | 'valentin' | 'ostern' | 'bundesfeier' | 'halloween' | 'schnee' | 'weihnachten'
export type FesttagMode = 'season' | 'always' | 'off'
export type FesttageMap = Record<FesttagId, FesttagMode>

export interface FesttagMeta {
  id: FesttagId
  title: string
  period: string
  summary: string
  shape: ShapeName
  priority: number
}

export const FESTTAGE_STORAGE_KEY = 'sondra:festtage'
const LEGACY_SNOW_KEY = 'sondra:schnee'
const DAY_MS = 86_400_000

const MONTH_NAMES = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
] as const

export const FESTTAG_IDS: readonly FesttagId[] = [
  'neujahr',
  'valentin',
  'ostern',
  'bundesfeier',
  'halloween',
  'schnee',
  'weihnachten',
]

export const FESTTAGE: readonly FesttagMeta[] = [
  {
    id: 'neujahr',
    title: 'Silvester & Neujahr',
    period: '31. Dez. – 2. Jan.',
    priority: 2,
    shape: 'burst',
    summary: 'Wimpel mit der Jahreszahl, Raketen und Konfetti',
  },
  {
    id: 'valentin',
    title: 'Valentinstag',
    period: '14. Februar',
    priority: 2,
    shape: 'clover',
    summary: 'Eine Herzgirlande, Ballons und aufsteigende Herzchen',
  },
  {
    id: 'ostern',
    title: 'Ostern',
    period: 'Karfreitag – Ostermontag',
    priority: 2,
    shape: 'flower',
    summary: 'Ein Blütenzweig mit Eiern, und unten wartet der Hase',
  },
  {
    id: 'bundesfeier',
    title: '1. August',
    period: '1. August',
    priority: 2,
    shape: 'cookie4',
    summary: 'Lampions, Höhenfeuer und Funken in der Luft',
  },
  {
    id: 'halloween',
    title: 'Halloween',
    period: '29.–31. Oktober',
    priority: 2,
    shape: 'cookie7',
    summary: 'Kürbisse, Geister, Spinnweben und fliegende Fledermäuse',
  },
  {
    id: 'schnee',
    title: 'Schnee',
    period: '1.–31. Dezember',
    priority: 1,
    shape: 'cookie9',
    summary: 'Schnee auf der Kopfzeile, Kristalle und ein Schneemann',
  },
  {
    id: 'weihnachten',
    title: 'Weihnachten',
    period: '24.–26. Dezember',
    priority: 2,
    shape: 'gem',
    summary: 'Eine Tannengirlande mit Lichtern, der Baum und leiser Schnee',
  },
]

const META_BY_ID: Record<FesttagId, FesttagMeta> = Object.fromEntries(
  FESTTAGE.map((entry) => [entry.id, entry]),
) as Record<FesttagId, FesttagMeta>

/**
 * Gregorian Easter Sunday via the Anonymous Gregorian (Gauss/Meeus/Butcher) algorithm.
 * Returns a 1-based month (3 = March, 4 = April) and 1-based day.
 */
export function easterSunday(year: number): { month: number; day: number } {
  const y = Math.trunc(year)
  const a = y % 19
  const b = Math.floor(y / 100)
  const c = y % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return { month, day }
}

/** Human-readable date range label for a festtag, resolving the movable Easter window for `year`. */
export function festtagPeriodLabel(id: FesttagId, year = new Date().getFullYear()): string {
  const meta = META_BY_ID[id]
  if (id !== 'ostern') return meta.period

  const sunday = easterSunday(year)
  const sundayUtc = Date.UTC(year, sunday.month - 1, sunday.day)
  const friday = new Date(sundayUtc - 2 * DAY_MS)
  const monday = new Date(sundayUtc + 1 * DAY_MS)

  const fridayMonth = friday.getUTCMonth() + 1
  const fridayDay = friday.getUTCDate()
  const mondayMonth = monday.getUTCMonth() + 1
  const mondayDay = monday.getUTCDate()

  if (fridayMonth === mondayMonth) {
    return `${meta.period} (${fridayDay}.–${mondayDay}. ${MONTH_NAMES[mondayMonth - 1]})`
  }
  return `${meta.period} (${fridayDay}. ${MONTH_NAMES[fridayMonth - 1]} – ${mondayDay}. ${MONTH_NAMES[mondayMonth - 1]})`
}

/** Whether `id` falls into its calendar window on the local calendar date of `now`. */
export function isFesttagInSeason(id: FesttagId, now = new Date()): boolean {
  const year = now.getFullYear()
  const month = now.getMonth() + 1
  const day = now.getDate()

  switch (id) {
    case 'neujahr':
      return (month === 12 && day === 31) || (month === 1 && day >= 1 && day <= 2)
    case 'valentin':
      return month === 2 && day === 14
    case 'ostern': {
      const sunday = easterSunday(year)
      const targetUtc = Date.UTC(year, month - 1, day)
      const sundayUtc = Date.UTC(year, sunday.month - 1, sunday.day)
      const diff = Math.round((targetUtc - sundayUtc) / DAY_MS)
      return diff >= -2 && diff <= 1
    }
    case 'bundesfeier':
      return month === 8 && day === 1
    case 'halloween':
      return month === 10 && day >= 29 && day <= 31
    case 'schnee':
      return month === 12
    case 'weihnachten':
      return month === 12 && day >= 24 && day <= 26
  }
}

/** All festtage whose calendar window covers `now`, ordered by descending priority. */
export function inSeasonFesttage(now = new Date()): FesttagId[] {
  return FESTTAGE.filter((entry) => isFesttagInSeason(entry.id, now))
    .sort((a, b) => b.priority - a.priority)
    .map((entry) => entry.id)
}

export function defaultFesttageMap(): FesttageMap {
  return {
    neujahr: 'season',
    valentin: 'season',
    ostern: 'season',
    bundesfeier: 'season',
    halloween: 'season',
    schnee: 'season',
    weihnachten: 'season',
  }
}

/**
 * Coerces arbitrary parsed storage data into a valid `FesttageMap`: unknown entries become `'season'`,
 * and if one or more entries are `'always'`, only the first in `FESTTAG_IDS` order remains `'always'`
 * while all six others are switched to `'off'`.
 */
export function normalizeFesttageMap(raw: unknown): FesttageMap {
  const map = defaultFesttageMap()
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return map

  const record = raw as Record<string, unknown>
  for (const id of FESTTAG_IDS) {
    const mode = record[id]
    map[id] = mode === 'season' || mode === 'always' || mode === 'off' ? mode : 'season'
  }

  const firstAlways = FESTTAG_IDS.find((id) => map[id] === 'always')
  if (firstAlways !== undefined) {
    for (const id of FESTTAG_IDS) {
      map[id] = id === firstAlways ? 'always' : 'off'
    }
  }

  return map
}

/**
 * Pure state transition for a single festtag mode change:
 * - `'always'`: sets `id` to `'always'` and all other six to `'off'`.
 * - `'season'`: sets `id` to `'season'` and demotes any other festtag currently on `'always'` to `'season'`.
 * - `'off'`: sets `id` to `'off'`, leaving all others untouched.
 */
export function applyFesttagChoice(current: FesttageMap, id: FesttagId, mode: FesttagMode): FesttageMap {
  if (mode === 'always') {
    const next = defaultFesttageMap()
    for (const key of FESTTAG_IDS) {
      next[key] = key === id ? 'always' : 'off'
    }
    return next
  }

  const next: FesttageMap = { ...current, [id]: mode }
  if (mode === 'season') {
    for (const key of FESTTAG_IDS) {
      if (key !== id && next[key] === 'always') {
        next[key] = 'season'
      }
    }
  }
  return next
}

/** Resolves the single active festtag for `choices` at `now`, preferring `'always'`, then seasonal priority. */
export function activeFesttag(choices: FesttageMap, now = new Date()): FesttagId | null {
  for (const id of FESTTAG_IDS) {
    if (choices[id] === 'always') return id
  }
  for (const id of inSeasonFesttage(now)) {
    if (choices[id] === 'season') return id
  }
  return null
}

export function allFesttageSeasonal(choices: FesttageMap): boolean {
  return FESTTAG_IDS.every((id) => choices[id] === 'season')
}

export function allFesttageOff(choices: FesttageMap): boolean {
  return FESTTAG_IDS.every((id) => choices[id] === 'off')
}

function readLegacySnow(): FesttageMap {
  const legacy = localStorage.getItem(LEGACY_SNOW_KEY)
  if (legacy === 'always') return applyFesttagChoice(defaultFesttageMap(), 'schnee', 'always')
  if (legacy === 'off') return { ...defaultFesttageMap(), schnee: 'off' }
  return defaultFesttageMap()
}

function readChoices(): FesttageMap {
  try {
    const raw = localStorage.getItem(FESTTAGE_STORAGE_KEY)
    if (raw !== null) {
      try {
        return normalizeFesttageMap(JSON.parse(raw))
      } catch {
        return readLegacySnow()
      }
    }
    return readLegacySnow()
  } catch {
    return defaultFesttageMap()
  }
}

function writeChoices(next: FesttageMap): void {
  try {
    if (allFesttageSeasonal(next)) {
      localStorage.removeItem(FESTTAGE_STORAGE_KEY)
      localStorage.removeItem(LEGACY_SNOW_KEY)
      return
    }
    localStorage.setItem(FESTTAGE_STORAGE_KEY, JSON.stringify(next))
    if (next.schnee === 'always' || next.schnee === 'off') {
      localStorage.setItem(LEGACY_SNOW_KEY, next.schnee)
    } else {
      localStorage.removeItem(LEGACY_SNOW_KEY)
    }
  } catch {
    /* for this visit */
  }
}

export const useFesttage = create<{ choices: FesttageMap }>(() => ({ choices: readChoices() }))

export function setFesttagChoice(id: FesttagId, mode: FesttagMode): void {
  const next = applyFesttagChoice(useFesttage.getState().choices, id, mode)
  writeChoices(next)
  useFesttage.setState({ choices: next })
}

export function setAllFesttage(mode: 'season' | 'off'): void {
  const next = defaultFesttageMap()
  if (mode === 'off') {
    for (const id of FESTTAG_IDS) {
      next[id] = 'off'
    }
  }
  writeChoices(next)
  useFesttage.setState({ choices: next })
}

/** The seam for the browser scenario: every Festtag in turn, without a reload and without storing anything. */
Object.assign(globalThis, { __sondraFesttag: (choices: unknown) => useFesttage.setState({ choices: normalizeFesttageMap(choices) }) })
