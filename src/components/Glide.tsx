/**
 * A list that changes instead of jumping (1.3.18): filtered, sorted, or with something taken out, what stays glides from
 * where it was to where it is now, and what is new comes in. Around any list whose items carry `data-pick`.
 *
 * A class, because only a class is asked for its picture right before React changes the page (`getSnapshotBeforeUpdate`).
 * Only what is on the screen before or after moves — measuring three hundred places is cheap, animating them is not —,
 * and nothing is measured unless `watch` changed.
 */
import { Component, createRef, type ReactNode } from 'react'
import { calm } from '../lib/motion'

type Places = Map<string, { x: number; y: number }>
const MOST = 80

export class Glide extends Component<{ watch: string; children: ReactNode; className?: string }> {
  private box = createRef<HTMLDivElement>()

  private items(): HTMLElement[] {
    return [...(this.box.current?.querySelectorAll<HTMLElement>('[data-pick]') ?? [])]
  }

  getSnapshotBeforeUpdate(was: Readonly<{ watch: string }>): Places | null {
    if (was.watch === this.props.watch || calm() || document.visibilityState === 'hidden') return null
    const places: Places = new Map()
    for (const node of this.items()) {
      const box = node.getBoundingClientRect()
      // Out of sight while an entry was open (`Stays.tsx`): nothing stood anywhere, so nothing glides.
      if (box.width === 0 && box.height === 0) return null
      places.set(node.dataset.pick ?? '', { x: box.x, y: box.y })
    }
    return places
  }

  componentDidUpdate(_: unknown, __: unknown, places: Places | null): void {
    if (!places) return
    const height = window.innerHeight
    const seen = (y: number, tall: number) => y + tall > -40 && y < height + 40
    const moves: { node: HTMLElement; dx: number; dy: number }[] = []
    const fresh: HTMLElement[] = []
    for (const node of this.items()) {
      const box = node.getBoundingClientRect()
      const old = places.get(node.dataset.pick ?? '')
      if (!old) {
        if (seen(box.y, box.height)) fresh.push(node)
        continue
      }
      const dx = old.x - box.x
      const dy = old.y - box.y
      if ((dx === 0 && dy === 0) || (!seen(box.y, box.height) && !seen(old.y, box.height))) continue
      // From far away it would fly across everything: it comes in like something new.
      if (Math.abs(dy) > height) fresh.push(node)
      else moves.push({ node, dx, dy })
    }
    // A group that is new brings its items in by itself (`rise-list`); one that only moved over is not new.
    for (const { node } of moves) for (const running of node.getAnimations()) if (running instanceof CSSAnimation) running.finish()
    // `translate` and not `transform`: a tile that is pressed or pointed at keeps its own.
    for (const { node, dx, dy } of moves.slice(0, MOST)) node.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration: 340, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' })
    for (const node of fresh.slice(0, MOST)) node.animate([{ opacity: 0, scale: 0.97 }, { opacity: 1, scale: 1 }], { duration: 240, easing: 'cubic-bezier(0.22, 0.72, 0.28, 1)' })
  }

  render() {
    return (
      <div ref={this.box} className={this.props.className ?? 'contents'} data-glide>
        {this.props.children}
      </div>
    )
  }
}
