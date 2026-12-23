/**
 * What was on the screen stays unseen when Sondra comes back after a while (1.3.9: „wenn man das Fenster minimiert hat
 * und nach einer Weile wieder öffnet, sieht man für eine Sekunde, was man gemacht hat, bevor der Lockscreen kommt“).
 *
 * The lock used to come only once the page was back — its old picture stood there until it had started again. Now an
 * opaque sheet goes up as the page is hidden, whenever minutes for locking are set (`armed`). Back in time, it goes at
 * once; back too late, it stays until the lock is drawn underneath. The page draws nothing while it is hidden, so the
 * window's very last picture is the system's: the Windows app keeps its window transparent, the Android app keeps a
 * sheet of its own above the page, both until the page says its picture is good again (`painted`).
 */
import { ANDROID_BRIDGE, sendToApp } from './android'
import { APP_BRIDGE } from './desktop'
import { armed, gateTabs, lockNow, onArmedChange, vaultSettings } from './vault'


let sheet: HTMLElement | null = null

function cover(): void {
  if (sheet) return
  const element = document.createElement('div')
  element.setAttribute('data-privacy-cover', '')
  element.setAttribute('aria-hidden', 'true')
  element.style.cssText =
    'position:fixed;inset:0;width:auto;height:auto;max-width:none;max-height:none;margin:0;padding:0;border:0;z-index:2147483647;display:grid;place-items:center;background:var(--color-canvas);color:var(--color-ink)'
  const name = document.createElement('span')
  name.className = 'font-wordmark'
  name.style.fontSize = '40px'
  name.textContent = 'Sondra'
  element.append(name)
  // Above open dialogs and a full screen too: both live in the browser's top layer, where only a popover joins them.
  const host = document.fullscreenElement && !/^(video|canvas|iframe)$/i.test(document.fullscreenElement.tagName) ? document.fullscreenElement : document.body
  host.append(element)
  try {
    element.popover = 'manual'
    element.showPopover()
  } catch {
    element.removeAttribute('popover')
  }
  sheet = element
}
function uncover(): void {
  sheet?.remove()
  sheet = null
}

/** After the next picture is on the screen. */
const drawn = (then: () => void) => void requestAnimationFrame(() => requestAnimationFrame(then))
/** Tells the app its window may show again. */
export const painted = (): void =>
  drawn(() => {
    APP_BRIDGE?.privacy?.('painted')
    if (ANDROID_BRIDGE) sendToApp({ type: 'privacy', painted: true })
  })

let watching = false
/** From the start of the page on: the sheet, and the locking after the chosen minutes in the background. */
export function watchCover(): void {
  if (watching || typeof document === 'undefined') return
  watching = true
  let since: number | null = null
  let timer: number | undefined

  const tell = () => {
    const on = armed()
    APP_BRIDGE?.privacy?.('armed', on)
    if (ANDROID_BRIDGE) sendToApp({ type: 'privacy', armed: on })
  }
  onArmedChange(tell)
  tell()

  const minutes = () => vaultSettings()?.idle ?? 0
  const away = () => {
    if (since !== null) return
    since = Date.now()
    if (!armed()) return
    cover()
    window.clearTimeout(timer)
    // The tabs lock while nobody looks; all of Sondra only on coming back — starting again would end what still plays.
    if (vaultSettings()?.scope === 'tabs') timer = window.setTimeout(gateTabs, minutes() * 60_000)
  }
  const back = () => {
    if (document.visibilityState === 'hidden') return
    window.clearTimeout(timer)
    const late = since !== null && armed() && Date.now() - since >= minutes() * 60_000
    since = null
    if (late && vaultSettings()?.scope === 'all') {
      // The sheet stays: the page that follows draws the lock first.
      cover()
      return lockNow()
    }
    if (late) gateTabs()
    if (sheet) {
      if (late) drawn(uncover)
      else uncover()
    }
    painted()
  }
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? away() : back()))
  // The Windows app says it itself, a moment before the page is hidden: minimised, or closed while Sondra goes on.
  APP_BRIDGE?.onWindowState?.((state) => (state === 'restored' ? back() : away()))
  // A page put aside whole and brought back (phones do it): the same.
  window.addEventListener('pageshow', (event) => event.persisted && back())
}
