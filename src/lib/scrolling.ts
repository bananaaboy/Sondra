/**
 * „Gerade wird gescrollt“ (1.3.7): while any scroll moves, `<html data-scrolling>` stands, and the shapes of the new
 * design hold still — a tile sliding under a resting pointer no longer starts its hover (a `clip-path` morph over
 * 420 ms that repaints every frame; on the start page that made a scroll eight times dearer: 1.45 s against 0.19 s
 * of main thread at 4× CPU throttle). The rules live in `theme.css` (`.hover-still`, `.shape-morph`); they name
 * classes, so setting the attribute invalidates only those elements, not the whole page.
 */
const QUIET_MS = 160

export function watchScrolling(): void {
  if (typeof window === 'undefined') return
  // Only where something can hover. Under a finger nothing does, and there the mark only did harm (1.3.9): it had the
  // tiles let go of the pointer for 160 ms after every scroll, so a tap right after one went through them.
  if (!window.matchMedia?.('(hover: hover)').matches) return
  const root = document.documentElement
  let timer = 0
  let on = false
  const settle = () => {
    on = false
    delete root.dataset.scrolling
  }
  const moved = () => {
    if (!on) {
      on = true
      root.dataset.scrolling = ''
    }
    window.clearTimeout(timer)
    timer = window.setTimeout(settle, QUIET_MS)
  }
  // Capture: nested scrollers (lists, the reader's strip) count too.
  window.addEventListener('scroll', moved, { passive: true, capture: true })

  // A press in those 160 ms is meant for the tile under it and went through it: a quick hand on the wheel and the
  // button pressed a tile that did nothing (1.3.15). The tile is looked up again and gets the click.
  let through: HTMLElement | null = null
  window.addEventListener(
    'pointerdown',
    (event) => {
      through = null
      if (!on || event.button !== 0) return
      window.clearTimeout(timer)
      settle()
      const under = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('button, a[href]')
      if (under?.closest('.hover-still') && !under.contains(event.target as Node | null)) through = under
    },
    { passive: true, capture: true },
  )
  window.addEventListener(
    'click',
    (event) => {
      const tile = through
      through = null
      if (!tile || !event.isTrusted || tile.contains(event.target as Node | null)) return
      const box = tile.getBoundingClientRect()
      // Let go somewhere else: as with any button, nothing is pressed.
      if (event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom) tile.click()
    },
    { capture: true },
  )
}
