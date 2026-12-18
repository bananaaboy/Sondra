/**
 * „Sondra unterstützen“ in the settings: a donation, voluntary, unlocking nothing (src/lib/donate.ts). The amounts
 * carry Sondra's own names (Ein Kaffee … Das ganze Studio), and one tile takes an amount of one's own.
 * In the Microsoft Store build the amounts are the Store's add-ons and the Store's own dialog takes the money; an
 * amount of one's own is made of those, one confirmation each. Elsewhere a button opens the donation page set at
 * build time — with the amount, when its address has `{betrag}` in it. Where neither exists the part is not listed.
 */

import { useCallback, useEffect, useId, useState } from 'react'
import {
  donationProblem,
  formatLike,
  giveDonation,
  LINK_AMOUNTS,
  linkFor,
  loadDonations,
  MAX_OWN_AMOUNT,
  nameAmounts,
  planDonation,
  priceValue,
  readAmount,
  type Donation,
  type DonationRoute,
} from '../lib/donate'
import { haptic } from '../lib/haptics'
import type { ShapeName } from '../lib/shapes'
import { ShapeMark } from './ShapeArt'
import { Button, Notice } from './ui/primitives'

const TILE_SHAPES: ShapeName[] = ['cookie9', 'clover', 'flower', 'burst', 'cookie5', 'gem', 'cookie4']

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

const plus = (
  <svg viewBox="0 0 24 24" className="size-[16px] text-ink" aria-hidden>
    <path d="M12 6.5v11M6.5 12h11" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
)

const GRID = 'm-0 grid list-none grid-cols-1 gap-[10px] p-0 min-[420px]:grid-cols-2 lg:grid-cols-3'
const TILE =
  'press hover-still flex h-full w-full flex-col items-start gap-[8px] rounded-card bg-panel-soft p-[14px] text-left transition-colors duration-200 hover:bg-panel-mid disabled:cursor-not-allowed disabled:opacity-60'

/** One named amount. */
function AmountTile({
  name,
  line,
  price,
  shape,
  busy,
  disabled,
  onGive,
  data,
}: {
  name: string
  line: string
  price: string
  shape: ShapeName
  busy?: boolean
  disabled?: boolean
  onGive: () => void
  data: Record<string, string>
}) {
  return (
    <li className="max-w-none">
      <button type="button" disabled={disabled} onClick={onGive} aria-label={`${name} spenden, ${price}`} className={TILE} {...data}>
        <span className="flex w-full items-center justify-between gap-[10px]">
          <ShapeMark shape={shape} tint="bg-raised" className="size-[34px]">
            {heart}
          </ShapeMark>
          <span className="font-mono text-body text-ink">{price}</span>
        </span>
        <span className="font-semibold text-ink" data-donate-name>
          {name}
        </span>
        <span className="text-small text-prose">{line}</span>
        <span className="mt-auto pt-[2px] text-small text-ink" aria-live="polite">
          {busy ? 'Fenster des Stores ist offen …' : 'Spenden'}
        </span>
      </button>
    </li>
  )
}

/** The tile for an amount of one's own: a field, what it comes to, and the button. */
function OwnAmount({
  currency,
  hint,
  action,
  disabled,
  onGive,
}: {
  /** Shown before the field: „CHF“, „€“. */
  currency: string
  /** What the typed amount comes to, or why it does not work; null while nothing is typed. */
  hint: (value: number) => { text: string; ok: boolean; label?: string }
  action: string
  disabled?: boolean
  onGive: (value: number) => void
}) {
  const id = useId()
  const [text, setText] = useState('')
  const value = readAmount(text)
  const typed = text.trim() !== ''
  const said = typed && Number.isFinite(value) ? hint(value) : null
  const wrong = typed && !Number.isFinite(value)
  return (
    <li className="max-w-none" data-donate-own>
      <form
        className="flex h-full flex-col items-start gap-[8px] rounded-card bg-panel-soft p-[14px]"
        onSubmit={(event) => {
          event.preventDefault()
          if (said?.ok && !disabled) onGive(value)
        }}
      >
        <span className="flex w-full items-center justify-between gap-[10px]">
          <ShapeMark shape="squircle" tint="bg-raised" className="size-[34px]">
            {plus}
          </ShapeMark>
        </span>
        <label htmlFor={id} className="font-semibold text-ink">
          Eigener Betrag
        </label>
        <span className="flex w-full items-center gap-[8px] rounded-nav bg-raised px-[12px] py-[8px] ring-1 ring-inset ring-rule focus-within:ring-2 focus-within:ring-ink">
          <span className="font-mono text-small text-prose">{currency}</span>
          <input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            placeholder="z. B. 7"
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-invalid={wrong || (said ? !said.ok : undefined)}
            aria-describedby={`${id}-hint`}
            className="min-w-0 flex-1 bg-transparent font-mono text-body text-ink outline-none placeholder:text-faint"
            data-donate-own-input
            data-own-focus
          />
        </span>
        <span id={`${id}-hint`} className="text-small text-prose" aria-live="polite" data-donate-own-hint>
          {wrong
            ? `Bitte einen Betrag bis ${MAX_OWN_AMOUNT} eingeben, zum Beispiel 7 oder 7.50.`
            : said
              ? said.text
              : 'So viel, wie Sie möchten.'}
        </span>
        <Button type="submit" size="sm" className="mt-auto" disabled={disabled || !said?.ok} data-donate-own-give>
          {said?.ok && said.label ? said.label : action}
        </Button>
      </form>
    </li>
  )
}

export function DonatePart({ route }: { route: DonationRoute }) {
  return (
    <div className="flex flex-col gap-[16px]" data-donate>
      <p className="m-0 max-w-[34em] text-body text-prose">
        Sondra bleibt quelloffen und ohne Werbung, und jede Funktion bleibt für alle frei. Wer möchte, hilft mit einer Spende, dass
        es so weitergeht. Sie schaltet nichts frei und ändert nichts an der App.
      </p>
      {route?.kind === 'store' ? <StoreDonations /> : null}
      {route?.kind === 'link' && route.amounts ? <LinkDonations template={route.url} currency={route.currency} /> : null}
      {route?.kind === 'link' && !route.amounts ? (
        <div className="flex flex-wrap items-center gap-[12px]">
          <Button data-donate-link onClick={() => window.open(route.url, '_blank', 'noopener,noreferrer')}>
            Spenden
          </Button>
          <span className="text-small text-prose">Öffnet die Spendenseite im Browser; den Betrag wählen Sie dort.</span>
        </div>
      ) : null}
      {route ? null : <p className="m-0 text-small text-prose">Lädt …</p>}
    </div>
  )
}

/** A donation page that takes the amount in its address: the named amounts and one's own. */
function LinkDonations({ template, currency }: { template: string; currency: string }) {
  const names = nameAmounts(LINK_AMOUNTS)
  const open = (value: number) => window.open(linkFor(template, value), '_blank', 'noopener,noreferrer')
  const money = (value: number) => `${currency} ${Number.isInteger(value) ? value : value.toFixed(2)}`
  return (
    <div className="flex flex-col gap-[14px]">
      <ul className={GRID} data-donate-list>
        {LINK_AMOUNTS.map((value, index) => (
          <AmountTile
            key={value}
            name={names[index].name}
            line={names[index].line}
            price={money(value)}
            shape={TILE_SHAPES[index % TILE_SHAPES.length]}
            onGive={() => open(value)}
            data={{ 'data-donate-amount': String(value) }}
          />
        ))}
        <OwnAmount
          currency={currency}
          action="Spenden"
          hint={(value) => ({ ok: true, text: 'Öffnet die Spendenseite mit diesem Betrag.', label: `${money(value)} spenden` })}
          onGive={open}
        />
      </ul>
      <p className="m-0 text-small text-prose">Öffnet die Spendenseite im Browser. Sondra sieht keine Zahlungsdaten.</p>
    </div>
  )
}

type ListState = { kind: 'loading' } | { kind: 'ready'; items: Donation[] } | { kind: 'failed'; reason: string }
type GiveState =
  | { kind: 'idle' }
  | { kind: 'buying'; id: string; step: number; of: number }
  | { kind: 'thanks'; amount: string | null }
  | { kind: 'partly'; given: string }
  | { kind: 'failed'; reason: string }

function StoreDonations() {
  const [list, setList] = useState<ListState>({ kind: 'loading' })
  const [give, setGive] = useState<GiveState>({ kind: 'idle' })

  const load = useCallback(() => {
    setList({ kind: 'loading' })
    void loadDonations().then((answer) => setList(answer.ok ? { kind: 'ready', items: answer.items } : { kind: 'failed', reason: answer.reason }))
  }, [])
  useEffect(load, [load])

  /** One purchase after the other; a cancelled or failed one ends the row. */
  const buy = async (steps: Donation[], amount: string | null) => {
    if (give.kind === 'buying' || !steps.length) return
    let given = 0
    for (let index = 0; index < steps.length; index += 1) {
      setGive({ kind: 'buying', id: steps[index].id, step: index + 1, of: steps.length })
      const result = await giveDonation(steps[index].id)
      if (result.status === 'done') {
        given += priceValue(steps[index].price)
        continue
      }
      if (given > 0) {
        haptic('success')
        setGive({ kind: 'partly', given: formatLike(steps[0].price, given) })
      } else if (result.status === 'cancelled') {
        setGive({ kind: 'idle' })
      } else {
        haptic('error')
        setGive({ kind: 'failed', reason: result.reason })
      }
      return
    }
    haptic('success')
    setGive({ kind: 'thanks', amount })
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
  const items = list.items
  const names = nameAmounts(items.map((item) => priceValue(item.price)))
  const busy = give.kind === 'buying'
  const sample = items[0].price
  const currency = sample.replace(/\d[\d.,’' ]*/, '').trim() || ' '
  return (
    <div className="flex flex-col gap-[14px]">
      <ul className={GRID} data-donate-list>
        {items.map((item, index) => (
          <AmountTile
            key={item.id}
            name={names[index].name}
            line={names[index].line}
            price={item.price}
            shape={TILE_SHAPES[index % TILE_SHAPES.length]}
            busy={give.kind === 'buying' && give.of === 1 && give.id === item.id}
            disabled={busy}
            onGive={() => void buy([item], item.price)}
            data={{ 'data-donate-item': item.id }}
          />
        ))}
        <OwnAmount
          currency={currency}
          action="Spenden"
          disabled={busy}
          hint={(value) => {
            const plan = planDonation(items, value)
            if (!plan) return { ok: false, text: `Kleiner als ${sample} geht im Store nicht.` }
            const total = formatLike(sample, plan.total)
            const steps = plan.steps.map((step) => step.price).join(' + ')
            const head = plan.exact ? '' : `Genau ${formatLike(sample, value)} geht im Store nicht — am nächsten: ${total}. `
            const confirm = plan.steps.length === 1 ? 'Eine Bestätigung im Fenster des Stores.' : `${plan.steps.length} Bestätigungen im Fenster des Stores: ${steps}.`
            return { ok: true, text: head + confirm, label: `${total} spenden` }
          }}
          onGive={(value) => {
            const plan = planDonation(items, value)
            if (plan) void buy(plan.steps, formatLike(sample, plan.total))
          }}
        />
      </ul>
      {give.kind === 'buying' && give.of > 1 ? (
        <p className="m-0 text-small text-ink" aria-live="polite" data-donate-step>
          Schritt {give.step} von {give.of} — das Fenster des Stores ist offen …
        </p>
      ) : null}
      {give.kind === 'thanks' ? (
        <Notice title="Danke!">
          {give.amount ? `${give.amount} sind angekommen.` : 'Ihre Spende ist angekommen.'} Sie hilft, dass Sondra frei bleibt.
        </Notice>
      ) : null}
      {give.kind === 'partly' ? (
        <Notice title="Danke!">{give.given} sind angekommen; den Rest haben Sie im Store abgebrochen.</Notice>
      ) : null}
      {give.kind === 'failed' ? <Notice tone="warn">{donationProblem(give.reason)}</Notice> : null}
      <p className="m-0 text-small text-prose">Bezahlt wird im Fenster des Microsoft Store. Sondra sieht keine Zahlungsdaten.</p>
    </div>
  )
}
