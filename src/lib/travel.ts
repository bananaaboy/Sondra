/**
 * The picture one touched is the picture one gets (1.3.18): a cover grows from its tile into the head of its page, and
 * goes back into its tile; a picture of the gallery grows into the viewer.
 *
 * Since 1.3.19 by hand and no longer with the browser's View Transitions: those photograph the whole page before anything
 * may happen, hold it still meanwhile and give every press to the photograph — on a phone each way began with a pause and
 * dropped its first frames. Here the page changes in the very moment of the tap, and a copy of the one picture flies over
 * it, moved by the compositor alone. Nothing waits for it: a press lands on the page underneath, a scroll ends the flight.
 */
import { flushSync } from 'react-dom'
import { calm } from './motion'
import { onVaultState } from './vault'

const FLIGHT_MS = 420
const LANDING_MS = 130
/** Steps between which the compositor fills in; the picture's own form is corrected at every one. */
const STEPS = 28

let end: (() => void) | null = null
// What goes behind a lock — everything, or one series by itself — is gone at once, and so is its picture on the way.
onVaultState(() => end?.())

const onScreen = (node: Element | null | undefined): node is HTMLElement => {
  if (!(node instanceof HTMLElement) || !node.isConnected) return false
  const box = node.getBoundingClientRect()
  return box.width > 8 && box.height > 8 && box.bottom > 0 && box.top < window.innerHeight && box.right > 0 && box.left < window.innerWidth
}

/** Where the cover of one entry of a list stands, and the one in the head of a series' page. */
export const coverOf = (id: string): Element | null => document.querySelector(`[data-pick="${CSS.escape(id)}"] [data-cover-box]`)
export const headCover = (): Element | null => document.querySelector('[data-cover-box="head"]')
let changing = false
/** While something travels, the new page has to stand complete at once — also where it is scrolled to. */
export const travelling = (): boolean => changing

/** What is new on the page has arrived already: it came with the picture, it does not rise after it. */
const ARRIVALS = new Set(['sondra-rise', 'sondra-enter', 'sondra-pop', 'page-in'])
const settle = () => {
  for (const animation of document.getAnimations()) if (animation instanceof CSSAnimation && ARRIVALS.has(animation.animationName)) animation.finish()
}

/** The curve of `--ease-settle`, worked out: fast away, long and soft to rest. */
function settled(time: number): number {
  // cubic-bezier(0.16, 1, 0.3, 1): x(t) solved by halving, y(t) = 1 − (1 − t)³.
  let low = 0
  let high = 1
  for (let i = 0; i < 18; i += 1) {
    const t = (low + high) / 2
    const x = 3 * (1 - t) ** 2 * t * 0.16 + 3 * (1 - t) * t ** 2 * 0.3 + t ** 3
    if (x < time) low = t
    else high = t
  }
  return 1 - (1 - (low + high) / 2) ** 3
}

/** A copy of what `from` shows: only its picture where it has one, without the marks that lie on it. */
function copyOf(from: HTMLElement): HTMLElement {
  const picture = from.matches('img, canvas') ? from : from.querySelector<HTMLElement>('img[src], canvas')
  let copy: HTMLElement
  if (picture instanceof HTMLCanvasElement) {
    const canvas = document.createElement('canvas')
    canvas.width = picture.width
    canvas.height = picture.height
    canvas.getContext('2d')?.drawImage(picture, 0, 0)
    copy = canvas
  } else if (picture instanceof HTMLImageElement) {
    const image = new Image()
    image.decoding = 'sync'
    image.src = picture.currentSrc || picture.src
    copy = image
  } else {
    copy = from.cloneNode(true) as HTMLElement
    for (const one of [copy, ...copy.querySelectorAll('*')]) for (const { name } of [...one.attributes]) if (name === 'id' || name.startsWith('data-') || name.startsWith('aria-') || name === 'role') one.removeAttribute(name)
  }
  return copy
}

/**
 * Changes the page with `change`, while what `from` shows becomes what `to` shows. `then` runs once the new page stands
 * (`true`) — where nothing travels, right after `change` was asked for (`false`).
 */
export function travel(from: Element | null | undefined, change: () => void, to: () => Element | null | undefined, then?: (stands: boolean) => void): void {
  end?.()
  if (calm() || document.visibilityState === 'hidden' || typeof Element.prototype.animate !== 'function' || !onScreen(from)) {
    change()
    then?.(false)
    return
  }
  const first = from.getBoundingClientRect()
  const radius = getComputedStyle(from).borderRadius
  const copy = copyOf(from)
  const overDialog = from.closest('dialog') !== null
  const root = document.documentElement
  changing = true
  try {
    flushSync(change)
    then?.(true)
  } finally {
    changing = false
  }
  settle()
  // The rest of the page comes over shortly: no photograph of the old one, only the new one getting clear.
  const page = overDialog ? undefined : [...document.querySelectorAll<HTMLElement>('.panel-root')].find((one) => one.clientHeight > 0)
  const clearing = page?.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 260, easing: 'cubic-bezier(0.22, 0.72, 0.28, 1)' })
  const target = to()
  if (!onScreen(target)) return
  // A window that is only just coming stands where it will stand before anything is measured; it still fades in.
  for (const coming of target.closest('dialog')?.getAnimations() ?? []) if (coming instanceof CSSTransition && coming.transitionProperty === 'transform') coming.finish()
  const last = target.getBoundingClientRect()

  const ghost = document.createElement('div')
  const layered = typeof ghost.showPopover === 'function'
  // Over a dialog only the browser's top layer reaches; without it the viewer simply opens.
  if (!layered && target.closest('dialog')) return
  ghost.setAttribute('aria-hidden', 'true')
  ghost.inert = true
  ghost.dataset.flying = ''
  ghost.style.cssText = `position:fixed;inset:auto;left:${first.left}px;top:${first.top}px;width:${first.width}px;height:${first.height}px;margin:0;padding:0;border:0;max-width:none;max-height:none;background:none;overflow:hidden;pointer-events:none;z-index:70;transform-origin:0 0;border-radius:${radius}`
  copy.style.cssText += ';position:absolute;inset:0;width:100%;height:100%;max-width:none;object-fit:cover;transform-origin:50% 50%;opacity:1;transition:none'
  ghost.append(copy)
  document.body.append(ghost)
  if (layered) {
    ghost.popover = 'manual'
    ghost.showPopover()
  }

  // The frame goes from one form to the other; the picture in it keeps its own, so a 2:3 tile and a 4:5 one meet without
  // being squeezed.
  const frame: Keyframe[] = []
  const inner: Keyframe[] = []
  for (let i = 0; i <= STEPS; i += 1) {
    const at = settled(i / STEPS)
    const width = first.width + (last.width - first.width) * at
    const height = first.height + (last.height - first.height) * at
    const sx = width / first.width
    const sy = height / first.height
    const even = Math.max(sx, sy)
    frame.push({ transform: `translate3d(${(last.left - first.left) * at}px, ${(last.top - first.top) * at}px, 0) scale(${sx}, ${sy})` })
    inner.push({ transform: `scale(${even / sx}, ${even / sy})` })
  }
  const flight = ghost.animate(frame, { duration: FLIGHT_MS, fill: 'forwards' })
  copy.animate(inner, { duration: FLIGHT_MS, fill: 'forwards' })
  // The place it flies to stays empty until it is there.
  const empty = target.animate([{ opacity: 0 }, { opacity: 0 }], { duration: FLIGHT_MS * 4 })
  root.dataset.travel = ''

  const stood = { x: window.scrollX, y: window.scrollY }
  const scrolled = () => {
    if (Math.abs(window.scrollY - stood.y) > 2 || Math.abs(window.scrollX - stood.x) > 2) end?.()
  }
  const over = () => {
    if (end !== over) return
    end = null
    empty.cancel()
    clearing?.cancel()
    flight.cancel()
    ghost.remove()
    window.removeEventListener('scroll', scrolled, { capture: true })
    window.removeEventListener('resize', over)
    delete root.dataset.travel
  }
  end = over
  window.addEventListener('scroll', scrolled, { capture: true, passive: true })
  window.addEventListener('resize', over)
  // Taken off the page meanwhile (removed, hidden): there is nothing to arrive at.
  const watch = () => {
    if (end !== over) return
    if (target.isConnected) requestAnimationFrame(watch)
    else over()
  }
  requestAnimationFrame(watch)
  flight.onfinish = () => {
    if (end !== over) return
    // It has landed: the place shows its own picture, sharper perhaps, and the copy lets go of it softly.
    empty.cancel()
    ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: LANDING_MS, easing: 'ease-out', fill: 'forwards' }).onfinish = over
    delete root.dataset.travel
  }
}
