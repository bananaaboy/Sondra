/**
 * The same on every device (1.3.8): the Kalender's own entries, „Weiter bei“ of the player and Wrapped's journal,
 * each as one small file below „Sondra“ in Drive, each with its own switch in the Drive settings (on by default).
 * The rounds are `sharedRound.ts`; this module gives them Drive and runs them: at the start, when Drive is signed in
 * or a switch turned on, a moment after a change here, every 20 minutes, on coming back to the window — and at once
 * when the window goes to the background, so what was just done is in Drive before the other device is picked up.
 *
 * Places change every few seconds while a film plays: they go at most every 30 s (and on pause or leaving, through
 * the background round), not after every write. One round at a time, for all three files, so two never make the
 * folder „Sondra“ twice.
 */
import { create } from 'zustand'

import { applyCalendar, localCalendar, mergeCalendars, readCalendarFile, useCalendar, type CalendarFile } from './calendar'
import { useCalendarFeeds } from './calendarFeeds'
import { DriveSealed, fromDrive, liesWrong, noteShut, toDrive } from './driveSeal'
import { driveReadable, putIntoSondra, readDriveFile, readDriveTree, useDrive } from './googleDrive'
import { cleanPlaces, mergePlaces, onPlacesChanged, readPlaces, writePlaces, type Place } from './player'
import { sharedRound, type SharedDoc, type SharedId, type SharedIo } from './sharedRound'
import { applyJournal, localJournal, mergeJournals, readJournalFile, useWrappedLog, type Journal } from './wrappedLog'
import { whenNotReading } from './readingNow'
import { onVaultOpen, vaultOpen, vaultSettings, vaultWritable } from './vault'
import { useWeekGoal } from './weekGoal'

interface PlacesFile {
  v: 1
  kind: 'sondra-weiter'
  places: Record<string, Place>
}

let applying = false
const applied = (put: () => void) => {
  applying = true
  try {
    put()
  } finally {
    applying = false
  }
}

const journalDoc: SharedDoc<Journal> = {
  id: 'tagebuch',
  path: ['Wrapped'],
  file: 'Sondra-Tagebuch.json',
  local: localJournal,
  check: readJournalFile,
  merge: mergeJournals,
  apply: (journal) => applied(() => applyJournal(journal)),
  empty: (journal) => !journal.cleared && Object.values(journal.years).every((acts) => acts.length === 0),
}

const calendarDoc: SharedDoc<CalendarFile> = {
  id: 'kalender',
  path: ['Kalender'],
  file: 'Sondra-Kalender.json',
  local: localCalendar,
  check: readCalendarFile,
  merge: mergeCalendars,
  apply: (file) => applied(() => applyCalendar(file)),
  empty: (file) =>
    file.events.length === 0 &&
    Object.keys(file.removed).length === 0 &&
    !file.goal &&
    !(file.feeds && file.feeds.length > 0) &&
    !(file.feedsRemoved && Object.keys(file.feedsRemoved).length > 0),
}

const placesDoc: SharedDoc<PlacesFile> = {
  id: 'weiter',
  path: ['Abspielen'],
  file: 'Sondra-Weiter.json',
  local: () => ({ v: 1, kind: 'sondra-weiter', places: readPlaces() }),
  check: (raw) => {
    const file = raw as Partial<PlacesFile> | null
    return file && file.v === 1 && file.kind === 'sondra-weiter' ? { v: 1, kind: 'sondra-weiter', places: cleanPlaces(file.places) } : null
  },
  merge: (a, b) => ({ v: 1, kind: 'sondra-weiter', places: mergePlaces(a.places, b.places) }),
  apply: (file) => applied(() => writePlaces(file.places)),
  empty: (file) => !Object.values(file.places).some((place) => place.s > 0),
}

const DOCS: Record<SharedId, SharedDoc<never>> = {
  tagebuch: journalDoc as SharedDoc<never>,
  kalender: calendarDoc as SharedDoc<never>,
  weiter: placesDoc as SharedDoc<never>,
}

/** The key the file read last was sealed with (one round at a time). */
let sealedBy: string | null = null
const driveIo: SharedIo = {
  async read(path, file) {
    const { files } = await readDriveTree({ under: path, make: false, limit: 20 })
    const found = files.find((entry) => entry.path === file)
    if (!found) return null
    const { plain, by } = await fromDrive(await readDriveFile(found.id))
    sealedBy = by
    return new TextDecoder().decode(plain)
  },
  liesWrong: () => liesWrong(sealedBy),
  async write(path, file, text) {
    await putIntoSondra(path, file, new Blob([await toDrive(new TextEncoder().encode(text))], { type: 'application/json' }), 'application/json', 'replace')
  },
}

export interface SharedState {
  /** When the last round of each went through on this visit. */
  at: Partial<Record<SharedId, number>>
  problem: Partial<Record<SharedId, string>>
}

export const useShared = create<SharedState>(() => ({ at: {}, problem: {} }))

/** Whether a round of this file may run now: its switch on, Drive readable without a click — and, for the journal, noting on. */
function allowed(id: SharedId): boolean {
  const { settings } = useDrive.getState()
  if (!settings[id] || !driveReadable()) return false
  // Locked: the Kalender and the journal were not read. The places of the player lie open unless all is locked.
  if (!vaultWritable() && (id !== 'weiter' || vaultSettings()?.scope === 'all')) return false
  // A lock for all devices seals the file itself: shut, it can be neither read nor written.
  if (vaultSettings()?.shared && !vaultOpen()) return false
  return id !== 'tagebuch' || useWrappedLog.getState().on
}

const wanted = new Set<SharedId>()
let running: Promise<void> | null = null

async function drain(): Promise<void> {
  while (wanted.size) {
    const id = wanted.values().next().value as SharedId
    wanted.delete(id)
    if (!allowed(id)) continue
    try {
      await sharedRound(DOCS[id], driveIo)
      noteShut(id, false)
      useShared.setState((state) => ({ at: { ...state.at, [id]: Date.now() }, problem: { ...state.problem, [id]: undefined } }))
    } catch (error) {
      if (error instanceof DriveSealed) noteShut(id, true)
      const text = error instanceof Error ? error.message : String(error)
      useShared.setState((state) => ({ problem: { ...state.problem, [id]: text } }))
    }
  }
}

/** Rounds of these files, one after the other; a call during a round is taken up after it. */
export function syncShared(ids: SharedId[] = ['kalender', 'weiter', 'tagebuch']): Promise<void> {
  for (const id of ids) wanted.add(id)
  if (!running) running = drain().finally(() => (running = null))
  return running
}

const timers: Partial<Record<SharedId, number>> = {}

/** After a change here: the journal and the Kalender a moment after the last change, places at most every 30 s. */
function changed(id: SharedId, wait: number, throttle: boolean): void {
  if (applying || !allowed(id)) return
  if (timers[id] !== undefined) {
    if (throttle) return
    window.clearTimeout(timers[id])
  }
  timers[id] = window.setTimeout(() => {
    timers[id] = undefined
    whenNotReading(`shared-${id}`, () => void syncShared([id]))
  }, wait)
}

let watching = false

export function watchShared(): void {
  if (watching || typeof window === 'undefined') return
  watching = true
  useWrappedLog.subscribe((state, before) => {
    if (state.version !== before.version) changed('tagebuch', 2500, false)
    if (state.on && !before.on) void syncShared(['tagebuch'])
  })
  useCalendar.subscribe((state, before) => {
    if (state.events !== before.events) changed('kalender', 2500, false)
  })
  useCalendarFeeds.subscribe((state, before) => {
    if (state.feeds !== before.feeds) changed('kalender', 2500, false)
  })
  useWeekGoal.subscribe(() => changed('kalender', 2500, false))
  onPlacesChanged(() => changed('weiter', 30_000, true))
  useDrive.subscribe((state, before) => {
    if (state.connected && !before.connected) void syncShared()
    const on = (['kalender', 'weiter', 'tagebuch'] as const).filter((id) => state.settings[id] && !before.settings[id])
    if (on.length) void syncShared([...on])
  })
  void syncShared()
  onVaultOpen(() => window.setTimeout(() => void syncShared(), 0))
  window.setInterval(() => whenNotReading('shared', () => void syncShared()), 20 * 60_000)
  let last = 0
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      // What was just done goes now: the next device may be picked up in a moment.
      const pending = (Object.keys(timers) as SharedId[]).filter((id) => timers[id] !== undefined)
      for (const id of pending) {
        window.clearTimeout(timers[id])
        timers[id] = undefined
      }
      if (pending.length) void syncShared(pending)
      return
    }
    // Back: what the other devices did meanwhile (places want it soonest — the film is about to be opened).
    if (Date.now() - last < 15_000) return
    last = Date.now()
    whenNotReading('shared', () => void syncShared())
  })
}
