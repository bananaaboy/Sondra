/**
 * The picture one touched is the picture one gets (1.3.18): a cover grows from its tile into the head of its page, and
 * goes back into its tile; a picture of the gallery grows into the viewer. With the browser's own View Transitions —
 * without them, or with less motion asked for, the page simply changes.
 *
 * Only one thing travels at a time; everything else fades over shortly (`theme.css`, `data-travel`).
 */
import { flushSync } from 'react-dom'
import { calm } from './motion'
import { onVaultState, vaultState } from './vault'

let running: ViewTransition | null = null
// What goes behind the lock is gone at once, not faded over.
onVaultState(() => vaultState().locked && running?.skipTransition())

const onScreen = (node: Element | null | undefined): node is HTMLElement => {
  if (!(node instanceof HTMLElement) || !node.isConnected) return false
  const box = node.getBoundingClientRect()
  return box.width > 8 && box.height > 8 && box.bottom > 0 && box.top < window.innerHeight && box.right > 0 && box.left < window.innerWidth
}

/** Where the cover of one entry of a list stands, and the one in the head of a series' page. */
export const coverOf = (id: string): Element | null => document.querySelector(`[data-pick="${CSS.escape(id)}"] [data-cover-box]`)
export const headCover = (): Element | null => document.querySelector('[data-cover-box="head"]')
/** While something travels, the new page has to stand complete at once — also where it is scrolled to. */
export const travelling = (): boolean => document.documentElement.dataset.travel !== undefined

/** What is new on the page has arrived already: it came with the picture, it does not rise after it. */
const ARRIVALS = new Set(['sondra-rise', 'sondra-enter', 'sondra-pop', 'page-in'])
const settle = () => {
  for (const animation of document.getAnimations()) if (animation instanceof CSSAnimation && ARRIVALS.has(animation.animationName)) animation.finish()
}

/**
 * Changes the page with `change`, while what `from` shows becomes what `to` shows. `then` runs once the new page stands
 * (`true`) — where nothing travels, right after `change` was asked for (`false`).
 */
export function travel(from: Element | null | undefined, change: () => void, to: () => Element | null | undefined, then?: (stands: boolean) => void): void {
  if (calm() || typeof document.startViewTransition !== 'function' || document.visibilityState === 'hidden' || !onScreen(from)) {
    change()
    then?.(false)
    return
  }
  running?.skipTransition()
  const root = document.documentElement
  const named: HTMLElement[] = []
  const name = (node: HTMLElement) => {
    node.style.viewTransitionName = 'sondra-travel'
    named.push(node)
  }
  name(from)
  root.dataset.travel = ''
  let changed = false
  const once = () => {
    if (changed) return
    changed = true
    flushSync(change)
    then?.(true)
  }
  const transition = document.startViewTransition(() => {
    once()
    from.style.viewTransitionName = ''
    settle()
    const target = to()
    if (onScreen(target)) name(target)
  })
  running = transition
  // A browser that calls it off must still have changed the page.
  transition.ready.catch(() => undefined)
  transition.updateCallbackDone.catch(once)
  void transition.finished
    .catch(() => undefined)
    .then(() => {
      for (const node of named) node.style.viewTransitionName = ''
      if (running !== transition) return
      running = null
      delete root.dataset.travel
    })
}
