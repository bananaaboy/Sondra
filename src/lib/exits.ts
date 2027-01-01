/**
 * What floats leaves as it came (1.3.18: „lass alles fluid sein von Animationen her“). Menus, sheets, docks and the small
 * plates over a picture had an entrance (`drop`, `sheet`, `dock`, `pop`), but went from one frame to the next: React
 * takes a node out at once. One observer for the whole page puts such a node back where it stood — React is done with it —,
 * lets it go in a moment, and takes it out for good. No component has to know.
 *
 * What is leaving is no longer there for anybody else: `inert`, hidden from readers, takes no pointer, and has lost
 * the attributes others look for. Only what floats (`fixed`, `absolute`, `sticky`) — in the flow it would hold its room.
 */
import { calm } from './motion'
import { vaultState } from './vault'

type Exit = { frames: Keyframe[]; ms: number }
const SMALL = '(max-width: 639.98px)'
const EXITS: Record<string, () => Exit> = {
  drop: () => ({ frames: [{ opacity: 1 }, { opacity: 0, transform: 'translateY(-4px) scale(0.98)' }], ms: 120 }),
  pop: () => ({ frames: [{ opacity: 1 }, { opacity: 0, scale: 0.96 }], ms: 120 }),
  dock: () => ({ frames: [{ opacity: 1 }, { opacity: 0, transform: 'translateY(16px)' }], ms: 170 }),
  sheet: () => (window.matchMedia(SMALL).matches ? { frames: [{ transform: 'none' }, { transform: 'translateY(100%)' }], ms: 220 } : { frames: [{ opacity: 1 }, { opacity: 0, transform: 'scale(0.97)' }], ms: 120 }),
}
const KINDS = Object.keys(EXITS)
const kindOf = (node: Element) => KINDS.find((kind) => node.classList.contains(kind))
/** A plate, not a page: what holds more than this goes at once — putting it back would cost more than its leaving is worth. */
const MOST = 600
const SELECTOR = KINDS.map((kind) => `:scope > .${kind}`).join(', ')

/** Nobody finds it any more — neither a script by its name nor a reader. */
function strip(node: Element): void {
  for (const one of [node, ...node.querySelectorAll('*')]) {
    for (const { name } of [...one.attributes]) if (name === 'id' || name === 'name' || name.startsWith('data-') || name.startsWith('aria-') || name === 'role' || name === 'title') one.removeAttribute(name)
  }
  node.setAttribute('aria-hidden', 'true')
  node.setAttribute('data-leaving', '')
  if (node instanceof HTMLElement) {
    node.inert = true
    node.style.pointerEvents = 'none'
  }
}

function leave(node: HTMLElement, parent: Node, before: Node | null): void {
  // The thing itself, or what lies directly in a wrapper with it (a sheet and the veil behind it go together).
  const own = kindOf(node)
  const parts = own ? [node] : [...node.querySelectorAll<HTMLElement>(SELECTOR)]
  if (!parts.length || !parent.isConnected || node.isConnected || node.getElementsByTagName('*').length > MOST) return
  parent.insertBefore(node, before && before.parentNode === parent ? before : null)
  const place = getComputedStyle(node).position
  if (place !== 'fixed' && place !== 'absolute' && place !== 'sticky') {
    node.remove()
    return
  }
  strip(node)
  let ms = 0
  for (const part of parts) {
    const kind = own ?? kindOf(part)
    if (!kind) continue
    const exit = EXITS[kind]()
    ms = Math.max(ms, exit.ms)
    part.animate(exit.frames, { duration: exit.ms, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' })
  }
  if (!own) node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'ease-in', fill: 'forwards' })
  setTimeout(() => node.remove(), ms)
}

export function watchExits(): void {
  if (typeof MutationObserver === 'undefined' || typeof Element.prototype.animate !== 'function') return
  const watcher = new MutationObserver((records) => {
    let quiet: boolean | undefined
    for (const record of records) {
      for (const node of record.removedNodes) {
        if (!(node instanceof HTMLElement) || node.hasAttribute('data-leaving')) continue
        if (!kindOf(node) && (!node.firstElementChild || !node.querySelector(SELECTOR))) continue
        // Asked only when something is leaving; a page nobody sees needs no farewell, and what goes behind the lock goes
        // at once.
        quiet ??= calm() || document.visibilityState === 'hidden' || vaultState().locked
        if (!quiet) leave(node, record.target, record.nextSibling)
      }
    }
    // What was put back and taken out again just now was done here. Seen as news, a node that stands in the flow went in
    // and out for ever, and the page stood still.
    watcher.takeRecords()
  })
  watcher.observe(document.body, { childList: true, subtree: true })
}
