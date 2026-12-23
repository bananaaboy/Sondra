/**
 * Locking at once (1.3.10): the lock in the header, Strg + Umschalt + L, and — where the person chose it — the phone
 * laid on its face. What plays stops first, then everything the lock covers goes behind it (`lockAtOnce`).
 */
import { lockAtOnce, onArmedChange, onLockAtOnce, vaultSettings, vaultState } from './vault'
import { pauseEverything } from './pauseOnMinimize'

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)
export const LOCK_SHORTCUT = MAC ? '⌘⇧L' : 'Strg+Umschalt+L'

type Asks = { requestPermission?: () => Promise<'granted' | 'denied'> }
const motion = (): (typeof DeviceMotionEvent & Asks) | null => (typeof DeviceMotionEvent === 'undefined' ? null : (DeviceMotionEvent as typeof DeviceMotionEvent & Asks))
/** A device held in the hand that says how it lies. */
export const flipOffered = (): boolean => motion() !== null && typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
/** iPhones ask once, from a click; the others just tell. */
export async function requestFlip(): Promise<boolean> {
  const event = motion()
  if (!event) return false
  if (!event.requestPermission) return true
  return (await event.requestPermission().catch(() => 'denied')) === 'granted'
}

/** iPhones count gravity the other way round. */
const APPLE = typeof navigator !== 'undefined' && (/iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1))
/** Down on its face: gravity comes nearly straight out of the back. */
export const onItsFace = (z: number | null | undefined, apple = APPLE): boolean => typeof z === 'number' && (apple ? z : -z) > 8.4
/** How long it must lie so: a phone only turned in the hand passes through quicker. */
const LIES_MS = 500

let watching = false
export function watchLockNow(): void {
  if (watching || typeof window === 'undefined') return
  watching = true
  onLockAtOnce(() => {
    pauseEverything()
    // Nothing locked may stay open above the page.
    for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) dialog.close()
  })
  window.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || !event.shiftKey || event.altKey || event.key.toLowerCase() !== 'l') return
    if (!vaultSettings()) return
    event.preventDefault()
    lockAtOnce()
  })

  let since = 0
  const moved = (event: DeviceMotionEvent) => {
    if (!onItsFace(event.accelerationIncludingGravity?.z)) {
      since = 0
      return
    }
    since ||= event.timeStamp
    if (event.timeStamp - since < LIES_MS) return
    since = 0
    lockAtOnce()
  }
  let listening = false
  // Listened to only while there is something to lock: the sensor costs power.
  const follow = () => {
    const want = Boolean(vaultSettings()?.flip) && document.visibilityState === 'visible' && !vaultState().locked
    if (want === listening) return
    listening = want
    since = 0
    if (want) window.addEventListener('devicemotion', moved)
    else window.removeEventListener('devicemotion', moved)
  }
  onArmedChange(() => window.setTimeout(follow, 0))
  document.addEventListener('visibilitychange', follow)
  follow()
}
