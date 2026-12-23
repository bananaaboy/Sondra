/**
 * Profiles for the Merkliste and „Lesen“ (1.3.2: „Profile … jedes Profil kann beliebig angepasst werden und braucht
 * kein Login, weil es in Google Drive gespeichert wird … verschiedene Profile [können] andere Sachen zeigen, zum
 * Beispiel falls du Mangas hast, die du in der Schule nicht lesen kannst … es gibt ein Main, das nie gelöscht werden
 * kann … die anderen können vom Main direkt Sachen herkopieren … separater Lesezustand oder gleich wie Main“).
 *
 * A profile is a VIEW, never a second list. The Merkliste (`lib/merkliste.ts`) and the reading stands (`lib/manga.ts`)
 * stay one list each; whatever syncs them — Drive, Anytype, SQLite, an export — reads and writes the raw list, so a
 * series hidden in a profile is never lost or duplicated. What a profile changes:
 *
 * - What shows: per part (Merkliste, Lesen) `all` (like the main), `only` (what was picked, „vom Main kopieren“) or
 *   `except` (everything but what was hidden). Hidden means hidden everywhere the profile reaches: the tiles, the start
 *   page, the calendar and its reminders, the player's tick, history, statistics, new chapters, notifications.
 * - Whose progress: `main` (the same as the main profile) or `own`. Own progress of the Merkliste is an overlay per
 *   profile and series (`Overlay`: seen episodes per season, where one is, state, stars, history); `updateMerkItem`
 *   routes progress into it (`progressRouter`), so the tiles, +1 and the player write there without knowing. Own
 *   progress in „Lesen“ is the stand map under a key of the profile's own (`standKey`).
 * - How it looks: a name, a shape, whether covers show (a quiet profile for in public).
 *
 * The main profile (`main`) shows everything, keeps the shared progress, cannot be deleted and cannot stop being the
 * main. Which profile is in use belongs to the device (`sondra:profil:aktiv`), not to the account: the school laptop
 * stays on „Schule“. The list (with the overlays) is one key under the PIN and one file in Drive
 * (`Sondra/Profile/Sondra-Profile.json`), merged per profile and per overlay entry, the later change winning, removals
 * kept as tombstones — like `Sondra-Sperre.json`.
 */

import { useCallback, useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { merkItems, onMerkliste, setItemView, setProgressRouter, type MerkSeason, type SavedLinkItem, type WatchHistoryEntry } from './merkliste'
import { readStands, saveStands, setStandPrefix, type ReadStand } from './manga'
import type { ShapeName } from './shapes'
import { onVaultOpen, onVaultState, privateHidden, tabsHidden } from './vault'
import { useSeriesPrefs } from './mangaSeries'
import { useVault } from './useVault'

export const MAIN = 'main'
const KEY = 'sondra:profile'
const ACTIVE_KEY = 'sondra:profil:aktiv'
const PATH = ['Profile']
const FILE = 'Sondra-Profile.json'

export type ScopeMode = 'all' | 'only' | 'except'
export type StateMode = 'main' | 'own'
export type ProfilePart = 'merk' | 'lesen'

export interface Scope {
  mode: ScopeMode
  /** Merkliste: item ids. Lesen: `seriesKey`s. Picked for `only`, hidden for `except`. */
  ids: string[]
  state: StateMode
}

export interface Profile {
  id: string
  name: string
  shape: ShapeName
  merk: Scope
  lesen: Scope
  /** Covers on tiles and pages; off, the title stands on a plain shape. */
  covers: boolean
  /** Only for the main: switching to it asks for the PIN (when one is set). */
  guarded?: boolean
  updatedAt: number
}

/** Own Merkliste progress of a profile for one series. */
export interface Overlay {
  /** Seen episodes per season number. */
  watched: Record<string, number[]>
  season: number
  episode: number
  status?: SavedLinkItem['status']
  rating?: number
  history?: WatchHistoryEntry[]
  at: number
}

export interface ProfileFile {
  v: 1
  profiles: Profile[]
  /** id → when it was deleted. */
  removed: Record<string, number>
  /** profile id → item id → own progress. */
  overlay: Record<string, Record<string, Overlay>>
}

export const PROFILE_SHAPES: ShapeName[] = ['squircle', 'flower', 'cookie9', 'gem', 'clover', 'cookie4', 'burst', 'cookie7', 'cookie5']

const allScope = (): Scope => ({ mode: 'all', ids: [], state: 'main' })

export function mainProfile(at = 0): Profile {
  return { id: MAIN, name: 'Hauptprofil', shape: 'squircle', merk: allScope(), lesen: allScope(), covers: true, updatedAt: at }
}

/* -- Reading and keeping ---------------------------------------------------------------------------------------- */

const SCOPES: ScopeMode[] = ['all', 'only', 'except']

function cleanScope(raw: unknown, main: boolean): Scope {
  if (main) return allScope()
  const value = (raw ?? {}) as Partial<Scope>
  return {
    mode: SCOPES.includes(value.mode as ScopeMode) ? (value.mode as ScopeMode) : 'only',
    ids: Array.isArray(value.ids) ? [...new Set(value.ids.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length < 400))].slice(0, 5000) : [],
    state: value.state === 'own' ? 'own' : 'main',
  }
}

function cleanProfile(raw: unknown): Profile | null {
  const value = (raw ?? {}) as Partial<Profile>
  if (typeof value.id !== 'string' || !value.id || value.id.length > 64) return null
  const main = value.id === MAIN
  const name = typeof value.name === 'string' ? value.name.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) : ''
  return {
    id: value.id,
    name: name || (main ? 'Hauptprofil' : 'Profil'),
    shape: PROFILE_SHAPES.includes(value.shape as ShapeName) ? (value.shape as ShapeName) : main ? 'squircle' : 'flower',
    merk: cleanScope(value.merk, main),
    lesen: cleanScope(value.lesen, main),
    covers: value.covers !== false,
    ...(main && value.guarded ? { guarded: true } : {}),
    updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : 0,
  }
}

function cleanOverlay(raw: unknown): Overlay | null {
  const value = (raw ?? {}) as Partial<Overlay>
  if (typeof value.at !== 'number') return null
  const watched: Record<string, number[]> = {}
  for (const [season, list] of Object.entries(value.watched ?? {})) {
    if (Array.isArray(list)) watched[season] = [...new Set(list.filter((n): n is number => Number.isInteger(n) && n > 0))].sort((a, b) => a - b)
  }
  return {
    watched,
    season: Number.isInteger(value.season) && (value.season as number) >= 0 ? (value.season as number) : 1,
    episode: Number.isInteger(value.episode) && (value.episode as number) > 0 ? (value.episode as number) : 1,
    ...(value.status ? { status: value.status } : {}),
    ...(typeof value.rating === 'number' ? { rating: value.rating } : {}),
    ...(Array.isArray(value.history) ? { history: value.history.slice(-400) } : {}),
    at: value.at,
  }
}

/** A file or stored value as a clean `ProfileFile`; the main profile is always there. */
export function readProfileFile(raw: unknown): ProfileFile {
  const value = (raw ?? {}) as Partial<ProfileFile>
  const profiles = (Array.isArray(value.profiles) ? value.profiles : []).map(cleanProfile).filter((p): p is Profile => p !== null)
  const seen = new Set<string>()
  const unique = profiles.filter((profile) => !seen.has(profile.id) && seen.add(profile.id))
  if (!unique.some((profile) => profile.id === MAIN)) unique.unshift(mainProfile())
  const removed: Record<string, number> = {}
  for (const [id, at] of Object.entries(value.removed ?? {})) if (id !== MAIN && typeof at === 'number') removed[id] = at
  const overlay: Record<string, Record<string, Overlay>> = {}
  for (const [profile, entries] of Object.entries(value.overlay ?? {})) {
    if (profile === MAIN || typeof entries !== 'object' || !entries) continue
    for (const [item, entry] of Object.entries(entries)) {
      const clean = cleanOverlay(entry)
      if (clean) (overlay[profile] ??= {})[item] = clean
    }
  }
  return {
    v: 1,
    profiles: unique.filter((profile) => profile.id === MAIN || !(removed[profile.id] >= profile.updatedAt)).sort((a, b) => (a.id === MAIN ? -1 : b.id === MAIN ? 1 : 0)),
    removed,
    overlay,
  }
}

/**
 * Two copies as one: per profile and per overlay entry the later change wins; a deletion wins over every older
 * change of that profile; the main can never be deleted.
 */
export function mergeProfileFiles(a: ProfileFile, b: ProfileFile): ProfileFile {
  const removed: Record<string, number> = { ...a.removed }
  for (const [id, at] of Object.entries(b.removed)) removed[id] = Math.max(removed[id] ?? 0, at)
  const byId = new Map<string, Profile>()
  for (const profile of [...a.profiles, ...b.profiles]) {
    const had = byId.get(profile.id)
    if (!had || profile.updatedAt > had.updatedAt) byId.set(profile.id, profile)
  }
  const overlay: Record<string, Record<string, Overlay>> = {}
  for (const source of [a.overlay, b.overlay]) {
    for (const [profile, entries] of Object.entries(source)) {
      for (const [item, entry] of Object.entries(entries)) {
        const had = overlay[profile]?.[item]
        if (!had || entry.at > had.at) (overlay[profile] ??= {})[item] = entry
      }
    }
  }
  const profiles = [...byId.values()]
  for (const id of Object.keys(overlay)) if (!profiles.some((profile) => profile.id === id) || removed[id]) delete overlay[id]
  return readProfileFile({ v: 1, profiles, removed, overlay })
}

function load(): ProfileFile {
  try {
    return readProfileFile(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return readProfileFile(null)
  }
}

function loadActive(file: ProfileFile): string {
  try {
    const id = localStorage.getItem(ACTIVE_KEY)
    return id && file.profiles.some((profile) => profile.id === id) ? id : MAIN
  } catch {
    return MAIN
  }
}

interface ProfileState {
  file: ProfileFile
  active: string
  /** Drive: when it was last in step, and what went wrong. */
  syncedAt: number | null
  problem: string | null
}

const first = load()
export const useProfiles = create<ProfileState>(() => ({ file: first, active: loadActive(first), syncedAt: null, problem: null }))

onVaultOpen(() => {
  const file = load()
  useProfiles.setState({ file, active: loadActive(file) })
})

/** For a change that a sync round made itself: no new round for it. */
let applying = false

function store(file: ProfileFile): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(file))
  } catch {
    /* the session keeps it */
  }
  const active = file.profiles.some((profile) => profile.id === useProfiles.getState().active) ? useProfiles.getState().active : MAIN
  useProfiles.setState({ file, active })
  if (!applying) scheduleRound()
}

export const profiles = (): Profile[] => useProfiles.getState().file.profiles
export const activeProfile = (): Profile => profiles().find((profile) => profile.id === useProfiles.getState().active) ?? mainProfile()
export const useActiveProfile = (): Profile => useProfiles((state) => state.file.profiles.find((profile) => profile.id === state.active) ?? state.file.profiles[0])

/* -- Changing ---------------------------------------------------------------------------------------------------- */

const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

export function createProfile(fields: Partial<Pick<Profile, 'name' | 'shape' | 'covers'>> & { merk?: Partial<Scope>; lesen?: Partial<Scope> } = {}): Profile {
  const file = useProfiles.getState().file
  const used = new Set(file.profiles.map((profile) => profile.shape))
  const profile: Profile = {
    id: newId(),
    name: (fields.name ?? '').trim().slice(0, 40) || `Profil ${file.profiles.length + 1}`,
    shape: fields.shape ?? PROFILE_SHAPES.find((shape) => !used.has(shape)) ?? 'flower',
    merk: { mode: 'only', ids: [], state: 'main', ...fields.merk },
    lesen: { mode: 'only', ids: [], state: 'main', ...fields.lesen },
    covers: fields.covers ?? true,
    updatedAt: Date.now(),
  }
  store({ ...file, profiles: [...file.profiles, profile] })
  return profile
}

export function updateProfile(id: string, change: Partial<Omit<Profile, 'id' | 'updatedAt'>> | ((profile: Profile) => Partial<Omit<Profile, 'id' | 'updatedAt'>>)): void {
  const file = useProfiles.getState().file
  store({
    ...file,
    profiles: file.profiles.map((profile) => {
      if (profile.id !== id) return profile
      const patch = typeof change === 'function' ? change(profile) : change
      const next = cleanProfile({ ...profile, ...patch, updatedAt: Date.now() }) ?? profile
      return next
    }),
  })
}

/** Deletes a profile (never the main). The series stay; only the view and its own progress go. */
export function deleteProfile(id: string): boolean {
  if (id === MAIN) return false
  const file = useProfiles.getState().file
  if (!file.profiles.some((profile) => profile.id === id)) return false
  const overlay = { ...file.overlay }
  delete overlay[id]
  if (useProfiles.getState().active === id) switchProfile(MAIN)
  store({ ...file, profiles: file.profiles.filter((profile) => profile.id !== id), removed: { ...file.removed, [id]: Date.now() }, overlay })
  return true
}

export function switchProfile(id: string): void {
  const exists = profiles().some((profile) => profile.id === id)
  const next = exists ? id : MAIN
  try {
    if (next === MAIN) localStorage.removeItem(ACTIVE_KEY)
    else localStorage.setItem(ACTIVE_KEY, next)
  } catch {
    /* for this visit */
  }
  useProfiles.setState({ active: next })
  window.dispatchEvent(new CustomEvent('sondra:profil', { detail: next }))
}

/* -- What a profile shows ---------------------------------------------------------------------------------------- */

export function shows(scope: Scope, id: string): boolean {
  if (scope.mode === 'all') return true
  const listed = scope.ids.includes(id)
  return scope.mode === 'only' ? listed : !listed
}

/** Puts ids into the profile's view (`add`) or takes them out — whatever its mode, that is what one sees. */
export function setShown(profileId: string, part: ProfilePart, ids: string[], shown: boolean, copyProgress = true): void {
  if (profileId === MAIN || !ids.length) return
  const profile = profiles().find((entry) => entry.id === profileId)
  if (!profile) return
  const scope = profile[part]
  const set = new Set(scope.ids)
  const listWants = scope.mode === 'except' ? !shown : shown
  for (const id of ids) {
    if (listWants) set.add(id)
    else set.delete(id)
  }
  const mode: ScopeMode = scope.mode === 'all' && !shown ? 'except' : scope.mode
  const listed = scope.mode === 'all' && !shown ? ids : [...set]
  updateProfile(profileId, { [part]: { ...scope, mode, ids: listed } })
  if (shown && copyProgress && scope.state === 'own') {
    if (part === 'merk') copyMerkProgress(profileId, ids)
    else lesenCopy(profileId, ids)
  }
}

/** The ids of the Merkliste this profile does not show. */
export const hiddenIn = (profile: Profile, part: ProfilePart, all: string[]): string[] => all.filter((id) => !shows(profile[part], id))

/* -- The Merkliste through a profile ----------------------------------------------------------------------------- */

const PROGRESS_KEYS = ['seasons', 'season', 'episode', 'status', 'rating', 'history'] as const

function overlayOf(item: SavedLinkItem): Overlay {
  const watched: Record<string, number[]> = {}
  for (const season of item.seasons ?? []) if (season.watched.length) watched[String(season.number)] = [...season.watched]
  return {
    watched,
    season: item.season ?? 1,
    episode: item.episode ?? 1,
    ...(item.status ? { status: item.status } : {}),
    ...(typeof item.rating === 'number' ? { rating: item.rating } : {}),
    ...(item.history?.length ? { history: item.history } : {}),
    at: Date.now(),
  }
}

/** The fresh start of a series in a profile of its own progress: nothing seen. */
const freshOverlay = (): Overlay => ({ watched: {}, season: 1, episode: 1, status: 'later', at: 0 })

function withOverlay(item: SavedLinkItem, overlay: Overlay): SavedLinkItem {
  const seasons: MerkSeason[] | undefined = item.seasons?.map((season) => ({ ...season, watched: overlay.watched[String(season.number)] ?? [] }))
  return {
    ...item,
    ...(seasons ? { seasons } : {}),
    season: overlay.season,
    episode: overlay.episode,
    status: overlay.status ?? 'later',
    rating: overlay.rating,
    history: overlay.history ?? [],
  }
}

/** Copies the main's progress of these series into a profile of its own progress. */
export function copyMerkProgress(profileId: string, ids: string[]): void {
  const file = useProfiles.getState().file
  const mine = { ...(file.overlay[profileId] ?? {}) }
  const byId = new Map(merkItems().map((item) => [item.id, item]))
  for (const id of ids) {
    const item = byId.get(id)
    if (item) mine[id] = overlayOf(item)
  }
  store({ ...file, overlay: { ...file.overlay, [profileId]: mine } })
}

const NOTHING: SavedLinkItem[] = []
let viewCache: { items: SavedLinkItem[]; file: ProfileFile; active: string; shut: boolean; view: SavedLinkItem[] } | null = null

/** The Merkliste as the active profile sees it: hidden series gone, own progress laid over. Same array while nothing changed. */
export function merkView(): SavedLinkItem[] {
  // Behind the lock (1.3.9): nothing of the list shows anywhere — not on the start page, in the search or the player.
  if (tabsHidden()) return NOTHING
  const items = merkItems()
  const { file, active } = useProfiles.getState()
  const shut = privateHidden()
  if (viewCache && viewCache.items === items && viewCache.file === file && viewCache.active === active && viewCache.shut === shut) return viewCache.view
  const profile = file.profiles.find((entry) => entry.id === active)
  let view = items
  if (profile && profile.id !== MAIN) {
    const scope = profile.merk
    view = items.filter((item) => shows(scope, item.id))
    if (scope.state === 'own') {
      const mine = file.overlay[profile.id] ?? {}
      view = view.map((item) => withOverlay(item, mine[item.id] ?? freshOverlay()))
    }
  }
  // Locked one by one (1.3.10): there for nobody until the secret was asked once more.
  if (shut && view.some((item) => item.locked)) view = view.filter((item) => !item.locked)
  viewCache = { items, file, active, shut, view }
  return view
}

function subscribeView(listener: () => void): () => void {
  const stopList = onMerkliste(listener)
  const stopProfiles = useProfiles.subscribe(listener)
  const stopVault = onVaultState(listener)
  return () => {
    stopVault()
    stopList()
    stopProfiles()
  }
}

/** `merkView()`, kept current in a component: the Merkliste as the person sees it now. */
export function useMerkView(): SavedLinkItem[] {
  return useSyncExternalStore(subscribeView, merkView, merkView)
}

/** Whether a series of the Merkliste shows in the active profile. */
export const merkShown = (id: string): boolean => shows(activeProfile().merk, id)

setItemView((item) => {
  const profile = activeProfile()
  if (profile.id === MAIN || profile.merk.state !== 'own') return item
  return withOverlay(item, useProfiles.getState().file.overlay[profile.id]?.[item.id] ?? freshOverlay())
})

// Progress written while a profile of its own progress is in use goes into its overlay; the rest of a change (a new
// season, a cover, a title) goes to the list as always.
setProgressRouter((id, item, patch) => {
  const profile = activeProfile()
  if (profile.id === MAIN || profile.merk.state !== 'own') return patch
  if (!PROGRESS_KEYS.some((key) => key in patch)) return patch
  const file = useProfiles.getState().file
  const before = file.overlay[profile.id]?.[id] ?? freshOverlay()
  const shown = withOverlay(item, before)
  const next = { ...shown, ...patch } as SavedLinkItem
  const overlay = overlayOf(next)
  store({ ...file, overlay: { ...file.overlay, [profile.id]: { ...(file.overlay[profile.id] ?? {}), [id]: overlay } } })
  const rest: Partial<SavedLinkItem> = { ...patch }
  for (const key of PROGRESS_KEYS) delete rest[key]
  // A change of the seasons themselves (a count, a part) still reaches the list — with the list's own seen episodes.
  if (patch.seasons) {
    const base = new Map((item.seasons ?? []).map((season) => [season.number, season.watched]))
    rest.seasons = patch.seasons.map((season) => ({ ...season, watched: base.get(season.number) ?? [] }))
  }
  return rest
})

/* -- „Lesen“ through a profile ------------------------------------------------------------------------------------ */

/** The prefix of the stand keys of a profile with its own progress in „Lesen“, or '' for the shared stands. */
export function standPrefix(): string {
  const profile = activeProfile()
  return profile.id !== MAIN && profile.lesen.state === 'own' ? `@${profile.id}@` : ''
}

/** Whether a series (`seriesKey`) of „Lesen“ shows in the active profile. */
export const lesenShown = (key: string): boolean => shows(activeProfile().lesen, key) && !(privateHidden() && useSeriesPrefs.getState().map[key]?.locked)

/** `lesenShown`, kept current in a component: the profile in use, and what is locked by itself. */
export function useLesenShown(): (key: string) => boolean {
  const { lesen } = useActiveProfile()
  const { privateHidden: shut } = useVault()
  const map = useSeriesPrefs((state) => state.map)
  return useCallback((key: string) => shows(lesen, key) && !(shut && map[key]?.locked), [lesen, shut, map])
}

/** Series locked by themselves that the profile in use would show, for „2 Serien einzeln gesperrt · Zeigen …“. */
export function useLockedCount(part: ProfilePart, lesenKeys?: string[]): number {
  const profile = useActiveProfile()
  const items = useSyncExternalStore(onMerkliste, merkItems, merkItems)
  const map = useSeriesPrefs((state) => state.map)
  if (part === 'merk') return items.filter((item) => item.locked && shows(profile.merk, item.id)).length
  return (lesenKeys ?? Object.keys(map)).filter((key) => map[key]?.locked && shows(profile.lesen, key)).length
}

setStandPrefix(standPrefix)

/** Copies the shared stands of these series (`seriesKey`s; null = all) to a profile of its own progress in „Lesen“. */
function lesenCopy(profileId: string, keys: string[] | null): void {
  if (keys && !keys.length) return
  const wanted = new Set(keys ?? [])
  const prefix = `@${profileId}@`
  const all = readStands()
  const batch: Record<string, ReadStand> = {}
  for (const [key, stand] of Object.entries(all)) {
    if (key.startsWith('@')) continue
    const title = key.slice(0, key.indexOf('|'))
    if (keys && !wanted.has(title)) continue
    if (!all[prefix + key]) batch[prefix + key] = { ...stand, mt: Date.now() }
  }
  if (Object.keys(batch).length) saveStands(batch)
}

/** A profile switches from shared to its own progress: it starts where the main is, nothing appears lost. */
export function setStateMode(profileId: string, part: ProfilePart, state: StateMode): void {
  const profile = profiles().find((entry) => entry.id === profileId)
  if (!profile || profileId === MAIN || profile[part].state === state) return
  updateProfile(profileId, { [part]: { ...profile[part], state } })
  if (state !== 'own') return
  if (part === 'merk') {
    const ids = merkItems().map((item) => item.id).filter((id) => shows(profile.merk, id))
    const have = useProfiles.getState().file.overlay[profileId] ?? {}
    copyMerkProgress(profileId, ids.filter((id) => !have[id]))
  } else {
    lesenCopy(profileId, profile.lesen.mode === 'only' ? profile.lesen.ids : null)
  }
}

/* -- New series follow the profile they were added in ------------------------------------------------------------ */

if (typeof window !== 'undefined') {
  window.addEventListener('sondra:merk-hinzu', (event) => {
    const ids = (event as CustomEvent<string[]>).detail ?? []
    const profile = activeProfile()
    if (profile.id === MAIN || !ids.length) return
    if (profile.merk.mode === 'only') setShown(profile.id, 'merk', ids, true, false)
    if (profile.merk.state === 'own') {
      const file = useProfiles.getState().file
      const byId = new Map(merkItems().map((item) => [item.id, item]))
      const mine = { ...(file.overlay[profile.id] ?? {}) }
      for (const id of ids) {
        const item = byId.get(id)
        if (item && !mine[id]) mine[id] = overlayOf(item)
      }
      store({ ...file, overlay: { ...file.overlay, [profile.id]: mine } })
    }
  })
  // Another window of the app changed the profiles.
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY) return
    applying = true
    try {
      const file = load()
      useProfiles.setState({ file, active: loadActive(file) })
    } finally {
      applying = false
    }
  })
  // The view of the Merkliste is cached by identity of the list; a change of it reaches every reader through the list.
  onMerkliste(() => {
    viewCache = null
  })
}

/* -- Drive (the rounds live in `profilesDrive.ts`, so this module stays free of Drive and runs under Node) ------- */

let onChange: (() => void) | null = null
/** Called by the Drive half: what to do 2.5 s after a change made here. */
export function onProfilesChanged(hook: () => void): void {
  onChange = hook
}
function scheduleRound(): void {
  onChange?.()
}
/** Put what a Drive round merged into place without starting another round. */
export function applyProfileFile(file: ProfileFile): void {
  applying = true
  try {
    store(file)
  } finally {
    applying = false
  }
}
export { FILE as PROFILE_FILE, PATH as PROFILE_PATH }

/** Whether the profile in use shows covers (a hook: tiles redraw when it changes). */
export const useCoversShown = (): boolean => useActiveProfile().covers
