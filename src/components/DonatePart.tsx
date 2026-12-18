/**
 * „Sondra unterstützen“ in the settings: a donation, voluntary, unlocking nothing (src/lib/donate.ts). Every way opens
 * the donation page set at build time in the browser — Stripe, PayPal or whatever it is; Sondra sees no payment data.
 * The amounts carry Sondra's own names (Ein Kaffee … Das ganze Studio), and one tile is an amount of one's own: typed
 * here when the address takes it (`{betrag}`), chosen on the page when it is a list with `frei=`.
 * Where no page is set the part is not listed.
 */

import { useId, useState } from 'react'
import { LINK_AMOUNTS, linkFor, MAX_OWN_AMOUNT, money, nameAmounts, readAmount, type DonationRoute } from '../lib/donate'
import type { ShapeName } from '../lib/shapes'
import { ShapeMark } from './ShapeArt'
import { Button } from './ui/primitives'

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
  onGive,
  data,
}: {
  name: string
  line: string
  price: string
  shape: ShapeName
  onGive: () => void
  data: Record<string, string>
}) {
  return (
    <li className="max-w-none">
      <button type="button" onClick={onGive} aria-label={`${name} spenden, ${price}`} className={TILE} {...data}>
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
        <span className="mt-auto pt-[2px] text-small text-ink">Spenden</span>
      </button>
    </li>
  )
}

/** The tile for an amount of one's own: a field, what it comes to, and the button. */
function OwnAmount({
  currency,
  onGive,
}: {
  /** Shown before the field: „CHF“, „€“. */
  currency: string
  onGive: (value: number) => void
}) {
  const id = useId()
  const [text, setText] = useState('')
  const value = readAmount(text)
  const typed = text.trim() !== ''
  const ok = typed && Number.isFinite(value)
  const wrong = typed && !ok
  return (
    <li className="max-w-none" data-donate-own>
      <form
        className="flex h-full flex-col items-start gap-[8px] rounded-card bg-panel-soft p-[14px]"
        onSubmit={(event) => {
          event.preventDefault()
          if (ok) onGive(value)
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
            aria-invalid={wrong || undefined}
            aria-describedby={`${id}-hint`}
            className="min-w-0 flex-1 bg-transparent font-mono text-body text-ink outline-none placeholder:text-faint"
            data-donate-own-input
            data-own-focus
          />
        </span>
        <span id={`${id}-hint`} className="text-small text-prose" aria-live="polite" data-donate-own-hint>
          {wrong
            ? `Bitte einen Betrag bis ${MAX_OWN_AMOUNT} eingeben, zum Beispiel 7 oder 7.50.`
            : ok
              ? 'Öffnet die Spendenseite mit diesem Betrag.'
              : 'So viel, wie Sie möchten.'}
        </span>
        <Button type="submit" size="sm" className="mt-auto" disabled={!ok} data-donate-own-give>
          {ok ? `${money(currency, value)} spenden` : 'Spenden'}
        </Button>
      </form>
    </li>
  )
}

const openPage = (url: string) => window.open(url, '_blank', 'noopener,noreferrer')

export function DonatePart({ route }: { route: DonationRoute }) {
  return (
    <div className="flex flex-col gap-[16px]" data-donate>
      <p className="m-0 max-w-[34em] text-body text-prose">
        Sondra bleibt quelloffen und ohne Werbung, und jede Funktion bleibt für alle frei. Wer möchte, hilft mit einer Spende, dass
        es so weitergeht. Sie schaltet nichts frei und ändert nichts an der App.
      </p>
      {route?.kind === 'template' ? <TemplateDonations template={route.url} currency={route.currency} /> : null}
      {route?.kind === 'links' ? <ListDonations amounts={route.amounts} free={route.free} currency={route.currency} /> : null}
      {route?.kind === 'page' ? (
        <div className="flex flex-wrap items-center gap-[12px]">
          <Button data-donate-link onClick={() => openPage(route.url)}>
            Spenden
          </Button>
          <span className="text-small text-prose">Öffnet die Spendenseite im Browser; den Betrag wählen Sie dort.</span>
        </div>
      ) : null}
      {route ? <p className="m-0 text-small text-prose">Bezahlt wird auf der Spendenseite. Sondra sieht keine Zahlungsdaten.</p> : null}
    </div>
  )
}

/** A donation page that takes the amount in its address: the named amounts and one's own. */
function TemplateDonations({ template, currency }: { template: string; currency: string }) {
  const names = nameAmounts(LINK_AMOUNTS)
  return (
    <ul className={GRID} data-donate-list>
      {LINK_AMOUNTS.map((value, index) => (
        <AmountTile
          key={value}
          name={names[index].name}
          line={names[index].line}
          price={money(currency, value)}
          shape={TILE_SHAPES[index % TILE_SHAPES.length]}
          onGive={() => openPage(linkFor(template, value))}
          data={{ 'data-donate-amount': String(value) }}
        />
      ))}
      <OwnAmount currency={currency} onGive={(value) => openPage(linkFor(template, value))} />
    </ul>
  )
}

/** One page per amount (Stripe Payment Links), and one where the amount is chosen there. */
function ListDonations({ amounts, free, currency }: { amounts: { value: number; url: string }[]; free: string | null; currency: string }) {
  const names = nameAmounts(amounts.map((entry) => entry.value))
  return (
    <ul className={GRID} data-donate-list>
      {amounts.map((entry, index) => (
        <AmountTile
          key={entry.value}
          name={names[index].name}
          line={names[index].line}
          price={money(currency, entry.value)}
          shape={TILE_SHAPES[index % TILE_SHAPES.length]}
          onGive={() => openPage(entry.url)}
          data={{ 'data-donate-amount': String(entry.value) }}
        />
      ))}
      {free ? (
        <li className="max-w-none" data-donate-own>
          <button type="button" onClick={() => openPage(free)} className={TILE} data-donate-free>
            <ShapeMark shape="squircle" tint="bg-raised" className="size-[34px]">
              {plus}
            </ShapeMark>
            <span className="font-semibold text-ink">Eigener Betrag</span>
            <span className="text-small text-prose">So viel, wie Sie möchten — den Betrag wählen Sie auf der Spendenseite.</span>
            <span className="mt-auto pt-[2px] text-small text-ink">Spenden</span>
          </button>
        </li>
      ) : null}
    </ul>
  )
}
