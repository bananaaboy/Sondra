/**
 * The Windows app writes the browser's small storage anew, so that nothing from before the sealing stays in its files
 * (`desktop/storage.mjs` says why, `sweep.ts` what the other browsers get). Once after an update, and after the lock
 * was changed; before anything is on the screen, for a few hundred milliseconds.
 */
import { DEVICE_RECORD } from './deviceKey'

export interface StorageDoor {
  (action: 'state'): Promise<{ able: boolean; due: boolean; kept: [string, string][] | null; back: boolean }>
  (action: 'rewrite', entries: [string, string][]): Promise<boolean>
  (action: 'back' | 'clean' | 'again'): Promise<boolean>
}
/** `localStorage` past the shim (`vault.ts`). */
export interface RawValues {
  get(key: string): string | null
  set(key: string, value: string): void
  remove(key: string): void
  keys(): string[]
}
const door = (): StorageDoor | null => (typeof window === 'undefined' ? null : ((window.sondraApp as { storage?: StorageDoor } | undefined)?.storage ?? null))
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Nothing old lies in there since this start: it was written anew, or is new. */
let clean = false
export const smallStorageClean = () => clean
/** At the next start, then. False where nobody can: the noise of `sweep.ts` has to do. */
export const rewriteAtNextStart = async (): Promise<boolean> => (await door()?.('again').catch(() => false)) ?? false

/** First of all, before the device's key is looked for: it is one of the values. */
export async function putValuesBack(store: RawValues): Promise<void> {
  clean = false
  const ask = door()
  const state = await ask?.('state').catch(() => null)
  if (!ask || !state) return
  if (state.kept) {
    // Put back once already, and the browser kept them: only the file is still there.
    if (!state.back || store.get(DEVICE_RECORD) === null) {
      for (let tries = 0; tries < 5; tries += 1) {
        const missing = state.kept.filter(([key, value]) => store.get(key) !== value)
        if (tries > 0 && missing.length === 0) break
        for (const [key, value] of tries === 0 ? state.kept : missing) {
          // Taken out first: a value the page still believes to be there would not be written again.
          store.remove(key)
          store.set(key, value)
        }
        await wait(60)
      }
    }
    await ask('back')
  } else if (store.keys().length === 0) await ask('clean')
  clean = state.able && (!state.due || (!state.kept && store.keys().length === 0))
}

/** Once every value is sealed. True: the page is about to load again and must not go on. */
export async function rewriteIfDue(store: RawValues, sealed: (key: string, value: string) => boolean): Promise<boolean> {
  const ask = door()
  if (clean || !ask) return false
  const state = await ask('state').catch(() => null)
  if (!state?.due || state.kept) return false
  const entries = store.keys().map((key): [string, string] => [key, store.get(key) ?? ''])
  if (entries.length === 0 || !entries.every(([key, value]) => sealed(key, value))) return false
  if (!(await ask('rewrite', entries).catch(() => false))) return false
  // The page hears a moment later that its storage is empty; what it wrote before that could go with the rest.
  for (let i = 0; i < 40 && store.keys().length > 0; i += 1) await wait(50)
  location.reload()
  return true
}
