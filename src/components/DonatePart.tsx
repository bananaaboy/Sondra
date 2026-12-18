/**
 * „Sondra unterstützen“ in the settings: a donation, voluntary, unlocking nothing (src/lib/donate.ts). In the
 * Microsoft Store build the amounts are the Store's add-ons and the Store's own dialog takes the money; elsewhere one
 * button opens the donation page set at build time. Where neither exists the part is not listed at all.
 */

import { useCallback, useEffect, useState } from 'react'
import { donationProblem, giveDonation, loadDonations, type Donation, type DonationRoute } from '../lib/donate'
import { haptic } from '../lib/haptics'
import type { ShapeName } from '../lib/shapes'
import { ShapeMark } from './ShapeArt'
import { Button, Notice } from './ui/primitives'

const TILE_SHAPES: ShapeName[] = ['cookie9', 'clover', 'flower', 'burst', 'cookie5', 'gem']

const heart = (
  <svg viewBox="0 0 24 24" className="size-[16px] text-ink" aria-hidden>
    <path
      d="M12 19.5s-7-4.3-7-9.4A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.1c0 5.1-7 9.4-7 9.4z"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
  </svg>
)

export function DonatePart({ route }: { route: DonationRoute }) {
  return (
    <div className="flex flex-col gap-[16px]" data-donate>
      <p className="m-0 max-w-[34em] text-body text-prose">
        Sondra bleibt quelloffen und ohne Werbung, und jede Funktion bleibt für alle frei. Wer möchte, hilft mit einer Spende, dass
        es so weitergeht. Sie schaltet nichts frei und ändert nichts an der App.
      </p>
      {route?.kind === 'store' ? <StoreDonations /> : null}
      {route?.kind === 'link' ? (
        <div className="flex flex-wrap items-center gap-[12px]">
          <Button data-donate-link onClick={() => window.open(route.url, '_blank', 'noopener,noreferrer')}>
            Spenden
          </Button>
          <span className="text-small text-prose">Öffnet die Spendenseite im Browser.</span>
        </div>
      ) : null}
      {route ? null : <p className="m-0 text-small text-prose">Lädt …</p>}
    </div>
  )
}

type ListState = { kind: 'loading' } | { kind: 'ready'; items: Donation[] } | { kind: 'failed'; reason: string }
type GiveState = { kind: 'idle' } | { kind: 'buying'; id: string } | { kind: 'thanks' } | { kind: 'failed'; reason: string }

function StoreDonations() {
  const [list, setList] = useState<ListState>({ kind: 'loading' })
  const [give, setGive] = useState<GiveState>({ kind: 'idle' })

  const load = useCallback(() => {
    setList({ kind: 'loading' })
    void loadDonations().then((answer) => setList(answer.ok ? { kind: 'ready', items: answer.items } : { kind: 'failed', reason: answer.reason }))
  }, [])
  useEffect(load, [load])

  const buy = async (item: Donation) => {
    if (give.kind === 'buying') return
    setGive({ kind: 'buying', id: item.id })
    const result = await giveDonation(item.id)
    if (result.status === 'done') {
      haptic('success')
      setGive({ kind: 'thanks' })
    } else if (result.status === 'cancelled') {
      setGive({ kind: 'idle' })
    } else {
      haptic('error')
      setGive({ kind: 'failed', reason: result.reason })
    }
  }

  if (list.kind === 'loading') {
    return (
      <p className="m-0 text-small text-prose" aria-live="polite" data-donate-state="loading">
        Die Beträge kommen aus dem Microsoft Store …
      </p>
    )
  }
  if (list.kind === 'failed') {
    return (
      <div className="flex flex-wrap items-center gap-[12px]" data-donate-state="failed">
        <p className="m-0 text-small text-prose">Der Microsoft Store antwortet gerade nicht.</p>
        <Button size="sm" variant="quiet" onClick={load}>
          Erneut versuchen
        </Button>
      </div>
    )
  }
  if (!list.items.length) {
    return (
      <p className="m-0 text-small text-prose" data-donate-state="empty">
        Im Microsoft Store ist gerade keine Spende eingerichtet.
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-[14px]">
      <ul className="m-0 grid list-none grid-cols-1 gap-[10px] p-0 min-[420px]:grid-cols-2 lg:grid-cols-3" data-donate-list>
        {list.items.map((item, index) => {
          const buying = give.kind === 'buying' && give.id === item.id
          return (
            <li key={item.id} className="max-w-none">
              <button
                type="button"
                disabled={give.kind === 'buying'}
                onClick={() => void buy(item)}
                data-donate-item={item.id}
                aria-label={`${item.title} spenden, ${item.price}`}
                className="press hover-still group flex h-full w-full flex-col items-start gap-[8px] rounded-card bg-panel-soft p-[14px] text-left transition-colors duration-200 hover:bg-panel-mid disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="flex w-full items-center justify-between gap-[10px]">
                  <ShapeMark shape={TILE_SHAPES[index % TILE_SHAPES.length]} tint="bg-raised" className="size-[34px]">
                    {heart}
                  </ShapeMark>
                  <span className="font-mono text-body text-ink">{item.price}</span>
                </span>
                <span className="font-semibold text-ink">{item.title}</span>
                {item.description ? <span className="line-clamp-2 text-small text-prose">{item.description}</span> : null}
                <span className="mt-auto pt-[2px] text-small text-ink" aria-live="polite">
                  {buying ? 'Fenster des Stores ist offen …' : 'Spenden'}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {give.kind === 'thanks' ? (
        <Notice title="Danke!">Ihre Spende ist angekommen. Sie hilft, dass Sondra frei bleibt.</Notice>
      ) : null}
      {give.kind === 'failed' ? <Notice tone="warn">{donationProblem(give.reason)}</Notice> : null}
      <p className="m-0 text-small text-prose">Bezahlt wird im Fenster des Microsoft Store. Sondra sieht keine Zahlungsdaten.</p>
    </div>
  )
}
