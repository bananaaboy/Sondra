/**
 * The two widgets of the Android app (1.3.10): „Weiter: Folge 5“ and „Neue Kapitel“ on the home screen. The page
 * says what stands in them (`widgetState`) whenever it changes; the app keeps that and draws it, also while Sondra is
 * closed. It is as new as the last time Sondra was open: nothing looks for chapters in between.
 *
 * A home screen is seen by whoever holds the phone, so a lock counts here even while it is open: where it covers
 * Merkliste and „Lesen“, no title goes out at all, and a series locked by itself never does.
 */
import { ANDROID_BRIDGE } from './android'
import { onLesenChange } from './lesenStore'
import { readStands, seriesKey } from './manga'
import { useSeriesPrefs } from './mangaSeries'
import { positionLabel, watchingNow } from './merkRows'
import { onMerkliste, seasonsOf, type SavedLinkItem } from './merkliste'
import { splitNew, useNewChapters, type NewChapter } from './newChapters'
import { activeProfile, lesenShown, merkView, useProfiles } from './profiles'
import { coverOfItem, thumbOf } from './shareCover'
import { lesenReady } from './sondraDb'
import { onVaultState, seals } from './vault'
import { setCanPin } from './widgetPin'

const ROWS = 4

export interface WidgetRow {
  title: string
  line: string
  /** Where a tap leads (`lib/openPart.ts`). */
  hash: string
  /** A picture, Base64 (WebP or JPEG). */
  cover?: string
}
export interface WidgetState {
  locked: boolean
  next: WidgetRow[]
  fresh: { count: number; rows: WidgetRow[] }
}

/** „Weiter: Folge 5“, with the season only where there is more than one. */
export function nextLine(item: SavedLinkItem): string {
  const place = positionLabel(item.season, item.episode)
  return `Weiter: ${seasonsOf(item).length < 2 && item.season === 1 ? place.replace('Staffel 1, ', '') : place}`
}

/** The chapters of one series on one line: „Kapitel 12“, „Kapitel 12–14“, „3 Kapitel, zuletzt 14“. */
export function chaptersLine(entries: Pick<NewChapter, 'chapter' | 'number'>[]): string {
  const number = (value: number) => value.toLocaleString('de-CH', { useGrouping: false, maximumFractionDigits: 2 })
  const numbers = entries.flatMap((entry) => (entry.number === null ? [] : [entry.number])).sort((a, b) => a - b)
  if (entries.length === 1) return numbers.length ? `Kapitel ${number(numbers[0])}` : entries[0].chapter
  if (numbers.length < entries.length) return `${entries.length} Kapitel`
  const last = numbers[numbers.length - 1]
  const inOneRun = numbers.every((value, index) => index === 0 || value - numbers[index - 1] === 1)
  return inOneRun ? `Kapitel ${number(numbers[0])}–${number(last)}` : `${entries.length} Kapitel, zuletzt ${number(last)}`
}

/** What the widgets say now, and the series behind the first rows (for their pictures). */
export function widgetState(): { state: WidgetState; items: SavedLinkItem[] } {
  if (seals('lists')) return { state: { locked: true, next: [], fresh: { count: 0, rows: [] } }, items: [] }
  const items = watchingNow(merkView().filter((item) => !item.locked)).slice(0, ROWS)

  const prefs = useSeriesPrefs.getState().map
  const { list, settings } = useNewChapters.getState()
  const stands = readStands()
  const wanted = list.filter((entry) => {
    const key = seriesKey(entry.series)
    if (!lesenShown(key) || prefs[key]?.locked) return false
    return !settings.onlyFollowed || (prefs[key]?.status !== 'done' && prefs[key]?.status !== 'dropped')
  })
  // Downloaded or not does not matter here: both are there to be read.
  const fresh = splitNew(wanted, stands, () => false).fresh.filter((entry) => !entry.seen)
  const bySeries = new Map<string, NewChapter[]>()
  for (const entry of fresh) bySeries.set(entry.series, [...(bySeries.get(entry.series) ?? []), entry])

  return {
    state: {
      locked: false,
      next: items.map((item) => ({ title: item.title, line: nextLine(item), hash: `#merkliste/${encodeURIComponent(item.id)}` })),
      fresh: { count: fresh.length, rows: [...bySeries].slice(0, ROWS).map(([series, entries]) => ({ title: series, line: chaptersLine(entries), hash: '#lesen/neu' })) },
    },
    items,
  }
}

const base64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
/** Pictures made once per cover and crop: a „+1“ changes the line, not the poster. */
const pictures = new Map<string, Promise<string | null>>()
function pictureOf(item: SavedLinkItem): Promise<string | null> {
  const cover = coverOfItem(item)
  if (!cover) return Promise.resolve(null)
  const key = `${item.tileFormat ?? 'poster'} ${JSON.stringify(cover.frame ?? null)} ${cover.src}`
  let made = pictures.get(key)
  if (!made) {
    if (pictures.size > 12) pictures.clear()
    // The first byte only says which kind of picture it is.
    made = thumbOf(cover, item.tileFormat ?? 'poster', 'widget').then((bytes) => (bytes ? base64(bytes.subarray(1)) : null), () => null)
    pictures.set(key, made)
  }
  return made
}

/** Started once in the Android app: tells it what the widgets say, now and after every change. */
export function watchWidgets(): () => void {
  const bridge = ANDROID_BRIDGE
  if (!bridge) return () => {}
  let last = ''
  let timer: number | undefined
  let stopped = false
  const send = async () => {
    window.clearTimeout(timer)
    timer = undefined
    const { state, items } = widgetState()
    // The covers of a profile that hides them stay away from the home screen too.
    const covers = !state.locked && activeProfile().covers
    const key = JSON.stringify([state, covers && items.map((item) => coverOfItem(item))])
    if (stopped || key === last) return
    last = key
    // A lock goes out at once; pictures may take a moment.
    if (covers) {
      const made = await Promise.all(items.map(pictureOf))
      made.forEach((cover, index) => cover && (state.next[index].cover = cover))
      if (stopped || last !== key) return
    }
    const answer = await bridge.widgets(state).catch(() => ({ ok: false, pin: false }))
    if (!answer.ok) {
      // An app before 1.3.10 has no widgets: said once is enough.
      stop()
      return
    }
    setCanPin(answer.pin === true)
  }
  const soon = () => {
    if (timer === undefined) timer = window.setTimeout(() => void send(), 1200)
  }
  const now = () => void send()
  const hidden = () => {
    if (document.visibilityState === 'hidden') now()
  }
  const stops = [onMerkliste(soon), useProfiles.subscribe(soon), useNewChapters.subscribe(soon), useSeriesPrefs.subscribe(soon), onLesenChange(soon), onVaultState(now)]
  document.addEventListener('visibilitychange', hidden)
  const stop = () => {
    stopped = true
    window.clearTimeout(timer)
    document.removeEventListener('visibilitychange', hidden)
    for (const off of stops) off()
  }
  void lesenReady().then(() => !stopped && soon(), () => !stopped && soon())
  return stop
}
