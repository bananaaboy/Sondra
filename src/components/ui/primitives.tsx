/**
 * The component vocabulary, as the parts of a printed form.
 *
 * Every element here answers one question: is this something the form says,
 * or something the machine found? The form is set in Public Sans on paper and
 * ruled with hairlines. What the machine found is set in Courier Prime,
 * right-aligned, with its unit in its own column — the way a value typed into
 * a certificate sits apart from the field it was typed into.
 *
 * Two rules hold the system together, and both are refusals:
 *
 * Nothing is a card. A certificate has no boxes; it has rules. A section is
 * separated from the one above it by a line and by space, never by a border
 * on four sides, and because nothing lies on top of the sheet, nothing casts
 * a shadow onto it. The two shadow levels belong to the editor stage, which
 * is a plate mounted over the page rather than part of it.
 *
 * Ink is spent, not spread. Forest Ink marks rules, headings and the
 * single action a section is asking for. Everywhere else the page is paper
 * and graphite.
 */

import { isValidElement, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ButtonHTMLAttributes, ChangeEvent, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'
import { haptic } from '../../lib/haptics'
import { useCoversPage } from '../../lib/pageRest'
import { shapeFor, shapePath, type ShapeName } from '../../lib/shapes'
import { ShapeLoader, ShapeMark } from '../ShapeArt'

type Tone = 'cream' | 'keylime' | 'sheet' | 'mint' | 'sage' | 'slate'

/**
 * A region of the sheet.
 *
 * `cream` and `keylime` are top-level sections: a rule across the full width,
 * then air, then the content. No fill, no border, no shadow — the rule and the
 * space are the whole separation. The other three are blocks set *into* a
 * section, which take a tint so the eye reads them as inset rather than as
 * another object stacked on the page. `sheet` is a top-level section that opens with a
 * tinted page head (1.3.7) — the head is its own edge, so no rule above it.
 */
const TONE_CLASS: Record<Tone, string> = {
  cream: 'border-t-2 border-rule pt-[20px]',
  keylime: 'border-t-2 border-rule pt-[20px]',
  sheet: '',
  mint: 'rounded-card bg-panel-soft ring-1 ring-inset ring-line/70',
  sage: 'rounded-card bg-panel-mid ring-1 ring-inset ring-line/70',
  slate: 'rounded-card bg-panel-cool ring-1 ring-inset ring-line/70',
}

export function Card({
  tone = 'keylime',
  padded = true,
  size = 'default',
  className = '',
  children,
}: {
  tone?: Tone
  padded?: boolean
  size?: 'default' | 'compact'
  className?: string
  children: ReactNode
}) {
  const inset = tone === 'mint' || tone === 'sage' || tone === 'slate'
  const padding = !padded
    ? ''
    : inset
      ? size === 'compact'
        ? 'p-[12px]'
        : 'p-[16px]'
      : size === 'compact'
        ? 'pb-[16px]'
        : 'pb-[24px]'
  return <div className={`${TONE_CLASS[tone]} ${padding} ${className}`}>{children}</div>
}

/**
 * The head of a section.
 *
 * Not a kicker: there is no heading underneath repeating it. It names a region
 * the reader could not otherwise name — "Zielwerte", "Ergebnis", "Nächstbeste"
 * — and it is therefore the heading itself, set as one. The rule above it does
 * the separating, which is why it needs neither a box nor capital letters.
 */
/** The shape of a heading, from its words (numbers in it aside: „Melodie · 12 Noten“ keeps its mark). */
function shapeOfWords(words: ReactNode): ShapeName {
  const read = (node: ReactNode): string =>
    typeof node === 'string' || typeof node === 'number' ? String(node).replace(/\d/g, '') : Array.isArray(node) ? node.map(read).join('') : isValidElement<{ children?: ReactNode }>(node) ? read(node.props.children) : ''
  return shapeFor(read(words))
}

export function SectionHead({
  children,
  className = '',
  rule = true,
  shape,
}: {
  children: ReactNode
  className?: string
  shape?: ShapeName
  /** Off where the caller already drew a rule. */
  rule?: boolean
}) {
  return (
    <p
      className={`flex items-center gap-[9px] text-small font-semibold tracking-[-0.005em] text-ink ${
        rule ? 'border-t border-line pt-[8px]' : ''
      } ${className}`}
    >
      <ShapeMark shape={shape ?? shapeOfWords(children)} tint="bg-ink" className="size-[12px]" />
      <span className="min-w-0">{children}</span>
    </p>
  )
}

/**
 * The state of a value, as a mark in the margin.
 *
 * Readable before anything is read, which is the point: an em dash is a field
 * nobody has filled in, a filled dot is a value that was measured, an
 * exclamation is one that came back outside its tolerance. A sentence saying
 * the same thing would have to be read first.
 */
export function Mark({ state }: { state: 'blank' | 'measured' | 'warn' }) {
  const glyph = state === 'blank' ? '—' : state === 'measured' ? '●' : '!'
  const tone = state === 'warn' ? 'text-ink' : state === 'measured' ? 'text-ink/70' : 'text-muted'
  const label =
    state === 'blank' ? 'noch nicht gemessen' : state === 'measured' ? 'gemessen' : 'außerhalb der Toleranz'
  return (
    <span className={`mark ${tone}`} title={label} aria-label={label} role="img">
      {glyph}
    </span>
  )
}

/**
 * Where one entry of a queue stands, in its margin (shapes since 1.3.16): a small squircle while it waits, the turning
 * shape while it runs, a flower with a tick when it is done, a burst with `!` when it failed.
 * Drawn, not typed — the tick and cross characters came out as emoji on some
 * systems, and the app has none.
 */
export function RowMark({ state }: { state: 'pending' | 'running' | 'done' | 'error' }) {
  return (
    <span aria-hidden className="inline-flex w-[18px] shrink-0 items-center justify-center self-center">
      {state === 'done' ? (
        <ShapeMark shape="flower" tint="bg-ink" className="size-[18px] text-on-ink">
          <svg viewBox="0 0 12 12" className="size-[9px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2.5 6.4 5 8.8l4.5-5.6" />
          </svg>
        </ShapeMark>
      ) : state === 'error' ? (
        <ShapeMark shape="burst" tint="bg-ink" className="size-[18px] text-on-ink">
          <span className="value text-micro font-bold leading-none">!</span>
        </ShapeMark>
      ) : state === 'running' ? (
        <ShapeLoader size={16} />
      ) : (
        <ShapeMark shape="squircle" tint="bg-faint" className="size-[8px]" />
      )}
    </span>
  )
}

/** A quarter turn, for the rotate buttons; mirrored for the left one. */
export function RotateIcon({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className={`size-[16px] shrink-0 ${direction === 'left' ? '-scale-x-100' : ''}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12.6 9.2A5 5 0 1 1 11 4.3" />
      <path d="M11.4 1.6 11.2 4.6 8.2 4.4" />
    </svg>
  )
}

/** A stamped field: a value the form carries rather than one it was given. */
export function Badge({
  children,
  tone = 'cream',
  className = '',
}: {
  children: ReactNode
  tone?: 'cream' | 'forest'
  className?: string
}) {
  const styles = tone === 'forest' ? 'bg-ink text-on-ink' : 'text-ink ring-1 ring-inset ring-rule'
  return (
    <span
      className={`inline-flex items-center gap-[6px] px-[8px] py-[3px] text-micro uppercase tracking-[0.08em] leading-none ${styles} ${className}`}
    >
      {children}
    </span>
  )
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'quiet' | 'ghost'
  size?: 'sm' | 'md'
}

/**
 * What the section is asking for.
 *
 * Square, unshadowed, and filled with ink only for the one action that
 * completes a section — there is one place to act. `quiet` is a ruled
 * field you may also press; `ghost` is a word in the running text.
 */
export function Button({ variant = 'primary', size = 'md', className = '', ...props }: ButtonProps) {
  const base =
    'press inline-flex items-center justify-center gap-[8px] rounded-nav font-sans font-medium transition-[border-radius,background-color,transform] duration-[var(--dur-fast)] active:rounded-[18px] disabled:cursor-not-allowed disabled:opacity-40'
  const sizes = size === 'sm' ? 'px-[12px] py-[8px] text-small' : 'px-[16px] py-[12px] text-body'
  const variants = {
    primary: 'bg-ink text-on-ink hover:bg-ink-hover',
    quiet: 'bg-raised text-ink ring-1 ring-inset ring-rule hover:bg-panel-soft',
    ghost: 'bg-transparent text-ink underline decoration-rule hover:decoration-ink',
  }[variant]

  return <button className={`${base} ${sizes} ${variants} ${className}`} {...props} />
}

/**
 * A line of the form: what is being asked on the left, the field on the right.
 *
 * Below `sm` the two stack, because a German label and a control side by side
 * in 340 pixels leaves room for neither.
 */
export function Field({
  label,
  hint,
  children,
  className = '',
}: {
  label: string
  hint?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <label className={`flex flex-col gap-[4px] border-t border-line pt-[8px] ${className}`}>
      <span className="text-small text-prose">{label}</span>
      {children}
      {hint ? <span className="text-small leading-[1.45] text-muted">{hint}</span> : null}
    </label>
  )
}

const CONTROL =
  'w-full rounded-nav border-0 bg-raised px-[12px] py-[8px] text-small text-prose outline-none ring-1 ring-inset ring-line focus:ring-ink'

/**
 * A choice off a printed list, so it keeps the form's own face. The native
 * arrow goes with the native look, so it draws its own (`sondra-select`) —
 * without one a list read as a text field.
 */
export function Select({ className = '', ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`${CONTROL} sondra-select cursor-pointer appearance-none pr-[32px] ${className}`} {...props} />
}

/**
 * Something typed in, so it is set in the face of things typed in. Its edge
 * is a step darker than a list's and it shows the caret on hover: with the
 * same hairline as `Select`, a field to type in read as one more drop-down.
 */
const FIELD = `${CONTROL.replace('ring-line', 'ring-rule hover:ring-muted')} cursor-text`

export function TextInput({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${FIELD} value ${className}`} {...props} />
}

type DraftProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>

/**
 * A field for something that must never be empty: a name with a default, a number with a range. What is typed stands in
 * the field as it is typed, also nothing at all; what is kept follows as soon as it makes sense, and leaving the field
 * shows what is kept. Bound straight to the kept value, such a field could not be emptied: the old name came back with
 * the last letter deleted (1.3.16).
 */
function useDraft<T>(value: T, onValue: (next: T) => void, read: (text: string) => T | null, settle: (text: string) => T | null) {
  const [text, setText] = useState<string | null>(null)
  return {
    value: text ?? String(value),
    onChange: (event: ChangeEvent<HTMLInputElement>) => {
      setText(event.target.value)
      const next = read(event.target.value)
      if (next !== null && next !== value) onValue(next)
    },
    onBlur: () => {
      const next = text === null ? null : settle(text)
      if (next !== null && next !== value) onValue(next)
      setText(null)
    },
  }
}

export function NameInput({ value, onValue, className = '', ...props }: DraftProps & { value: string; onValue: (name: string) => void }) {
  const read = (text: string) => text.trim() || null
  const draft = useDraft(value, onValue, read, read)
  return (
    <input
      className={`${FIELD} font-sans ${className}`}
      placeholder={value}
      {...props}
      {...draft}
      onKeyDown={(event) => {
        props.onKeyDown?.(event)
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
    />
  )
}

/** `bare`: only the behaviour, the look is the caller's. */
export function NumberInput({ value, onValue, min, max, whole = false, bare = false, className = '', ...props }: DraftProps & { value: number; onValue: (value: number) => void; min: number; max: number; whole?: boolean; bare?: boolean }) {
  const parse = (text: string) => {
    if (!text.trim()) return null
    const number = Number(text.replace(',', '.'))
    return Number.isFinite(number) ? (whole ? Math.round(number) : number) : null
  }
  // A „1“ on the way to „120“ is not a number to keep yet; on leaving, the nearest allowed one is.
  const draft = useDraft(
    value,
    onValue,
    (text) => {
      const number = parse(text)
      return number !== null && number >= min && number <= max ? number : null
    },
    (text) => {
      const number = parse(text)
      return number === null ? null : Math.min(max, Math.max(min, number))
    },
  )
  return <input type="number" min={min} max={max} className={bare ? className : `${FIELD} value ${className}`} {...props} {...draft} />
}

export function Slider({
  label,
  value,
  display,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; display: string }) {
  return (
    <div className="flex flex-col gap-[4px]">
      <div className="flex items-baseline justify-between gap-[12px]">
        <span className="text-small text-prose">{label}</span>
        <span className="value text-small text-ink">{display}</span>
      </div>
      {/* `value` was taken off for nothing and never reached the input: every
          slider in the app started in the middle and showed its own drag, not
          the setting — a preset, a loaded project or a reset never moved it. */}
      <input type="range" value={value} aria-label={label} {...props} />
    </div>
  )
}

export function Toggle({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string
  hint?: string
  checked: boolean
  onChange: (value: boolean) => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => {
        haptic(checked ? 'toggle-off' : 'toggle-on')
        onChange(!checked)
      }}
      className="press group flex w-full items-start gap-[12px] text-left disabled:opacity-40"
    >
      <span
        className={`flex h-[20px] w-[34px] shrink-0 items-center rounded-pill p-[3px] transition-colors duration-[var(--dur-fast)] ${
          checked ? 'bg-ink' : 'bg-transparent ring-1 ring-inset ring-rule group-hover:ring-ink/60'
        }`}
      >
        {/* Off a squircle, on a flower that turned as it rolled over (1.3.16). */}
        <span
          className={`shape-morph size-[14px] ${checked ? 'translate-x-[14px] rotate-[120deg] bg-on-ink' : 'translate-x-0 scale-[0.86] bg-ink/55'}`}
          style={{ clipPath: shapePath(checked ? 'flower' : 'squircle') }}
        />
      </span>
      <span className="flex flex-col gap-[2px]">
        <span className="text-small text-prose">{label}</span>
        {hint ? <span className="text-small leading-[1.45] text-muted">{hint}</span> : null}
      </span>
    </button>
  )
}

export function Progress({ value, label }: { value: number | null; label?: string }) {
  const percent = value === null ? null : Math.round(Math.max(0, Math.min(1, value)) * 100)
  return (
    <div className="flex flex-col gap-[4px]">
      {label ? (
        <div className="flex items-baseline justify-between gap-[12px]">
          <span className="text-small text-muted">{label}</span>
          {percent !== null ? <span className="value text-small text-ink">{percent} %</span> : null}
        </div>
      ) : null}
      <div
        className={`relative h-[6px] w-full rounded-pill bg-ink/12 ${percent === null ? 'overflow-hidden' : 'my-[4px]'}`}
        role="progressbar"
        aria-valuenow={percent ?? undefined}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        {percent === null ? (
          <div className="sondra-drift relative h-full w-1/3 rounded-pill bg-ink" />
        ) : (
          <>
            {/* Pushed along, not widened: nothing is laid out again while it moves. */}
            <span className="absolute inset-0 overflow-hidden rounded-pill">
              <span className="block h-full rounded-pill bg-ink transition-transform duration-[var(--dur-base)] ease-[var(--ease-out)]" style={{ transform: `translateX(${percent - 100}%)` }} />
            </span>
            {/* The head of the bar rolls along with it: a cookie on the way, a flower when it is there (1.3.16). */}
            <span aria-hidden className="pointer-events-none absolute inset-0 transition-transform duration-[var(--dur-base)] ease-[var(--ease-out)]" style={{ transform: `translateX(${percent}%)` }}>
              <span
                className="shape-morph absolute left-[-13px] top-1/2 mt-[-8px] size-[16px] bg-ink"
                style={{ clipPath: shapePath(percent >= 100 ? 'flower' : 'cookie9'), rotate: `${percent * 7.2}deg`, translate: percent < 8 ? `${13 - percent * 1.6}px 0` : undefined }}
              />
            </span>
          </>
        )}
      </div>
    </div>
  )
}

/**
 * One measured result: what was measured, what came out, in what unit.
 *
 * The value is right-aligned in the typewriter face so a column of them lines
 * up and can be read down — which is the only reason a certificate is shaped
 * like a table in the first place.
 */
export function Stat({
  label,
  value,
  note,
  unit,
  emphasis = false,
}: {
  label: string
  value: string
  note?: string
  /** Split out so the figures still align when the units differ. */
  unit?: string
  emphasis?: boolean
}) {
  return (
    <div className="flex items-baseline justify-between gap-[12px] border-t border-line py-[8px]">
      <div className="flex min-w-0 flex-col">
        <span className="text-small text-prose">{label}</span>
        {note ? <span className="text-small leading-[1.4] text-muted">{note}</span> : null}
      </div>
      <span className="flex shrink-0 items-baseline gap-[4px]">
        <span className={`value pop text-ink ${emphasis ? 'text-subheading' : 'text-small'}`}>{value}</span>
        {unit ? <span className="w-[4ch] text-left text-small text-muted">{unit}</span> : null}
      </span>
    </div>
  )
}

/**
 * A remark on the finding.
 *
 * Marked in the margin rather than boxed: a certificate annotates, it does not
 * put a coloured panel around the annotation.
 */
export function Notice({
  tone = 'info',
  title,
  children,
}: {
  tone?: 'info' | 'warn' | 'error'
  title?: string
  children: ReactNode
}) {
  return (
    <div className="rise flex gap-[12px] border-t-2 border-rule pt-[12px] text-small leading-[1.55]">
      <span role="img" aria-label={tone === 'info' ? 'Hinweis' : 'Achtung'} className="shrink-0">
        {tone === 'info' ? (
          <ShapeMark shape="cookie9" className="mt-[-1px] size-[24px] text-ink">
            <span className="text-small font-bold leading-none">i</span>
          </ShapeMark>
        ) : (
          <ShapeMark shape="burst" tint="bg-ink" className="mt-[-1px] size-[24px] text-on-ink">
            <span className="text-small font-bold leading-none">!</span>
          </ShapeMark>
        )}
      </span>
      <div className="min-w-0 flex-1">
        {title ? <p className="mb-[4px] font-semibold text-ink">{title}</p> : null}
        <div className="text-prose">{children}</div>
      </div>
    </div>
  )
}

/**
 * A subsection, folded away.
 *
 * Every tool here has a layer underneath it that the person who knows what
 * they are doing will want — the exact FFmpeg command, the analysis window,
 * the runner-up key. Showing it by default taxes everyone else for the whole
 * life of the app; folding it costs one click, once.
 */
export function Reveal({
  label,
  children,
  className = '',
  defaultOpen = false,
}: {
  label: string
  children: ReactNode
  className?: string
  /** Open on first show — when what is inside is needed now. Taken once. */
  defaultOpen?: boolean
}) {
  // Read once: a prop that flipped later would fold the section away under
  // the hand that is filling it in.
  const [initiallyOpen] = useState(defaultOpen)
  return (
    <details open={initiallyOpen || undefined} className={`group border-t border-line ${className}`}>
      <summary className="press inline-flex cursor-pointer list-none items-center gap-[8px] py-[8px] text-small text-muted hover:text-ink">
        {/* A plus whose upright turns down into the bar: open is the same
            mark, folded, rather than a different glyph swapped in. */}
        <span aria-hidden className="relative grid size-[22px] shrink-0 place-items-center">
        <span className="shape-morph absolute inset-0 bg-panel-mid [clip-path:var(--shape-squircle)] group-open:rotate-90 group-open:[clip-path:var(--shape-flower)]" />
        <svg viewBox="0 0 12 12" className="relative h-[10px] w-[10px] text-ink" fill="none" aria-hidden>
          <path d="M1.5 6h9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <path
            d="M6 1.5v9"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            className="origin-center transition-transform duration-[var(--dur-base)] ease-[var(--ease-settle)] [transform-box:fill-box] group-open:rotate-90"
          />
        </svg>
        </span>
        {label}
      </summary>
      <div className="rise pb-[8px]">{children}</div>
    </details>
  )
}

export function ArrowRight({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={`h-[14px] w-[14px] ${className}`} fill="none">
      <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/**
 * A modal built on the platform's own `<dialog>`.
 *
 * Setup belongs behind a door rather than inline: it is read once, and leaving
 * it on the page pushed everything that gets used daily below the fold. The
 * native element brings the focus trap, the Escape key and the backdrop with
 * it, so none of that has to be reimplemented badly here.
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  size = 'lg',
  shape,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  /** `md` for a short form, `lg` for a standard sheet, `xl` for widescreen dashboards. */
  size?: 'md' | 'lg' | 'xl'
  /** The shape before the title; without one the title picks its own, always the same. */
  shape?: ShapeName
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // On a phone it is all one sees.
  useCoversPage(open && typeof matchMedia === 'function' && matchMedia('(max-width: 639.98px)').matches)

  useEffect(() => {
    const node = ref.current
    if (!node) return
    if (open && !node.open) node.showModal()
    if (!open && node.open) node.close()
  }, [open])

  // Portalled to the body: a modal dialog still renders nothing while any
  // ancestor is hidden, and the one in the downloader lives in a section that
  // is folded away until someone opens it — the button outside that asked
  // for the dialog then opened an invisible one.
  return createPortal(
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose()
      }}
      className={`m-auto ${
        size === 'md'
          ? 'w-[min(740px,calc(100vw-28px))]'
          : size === 'xl'
          ? 'w-[min(1080px,calc(100vw-36px))]'
          : 'w-[min(960px,calc(100vw-28px))]'
      } rounded-[20px] overflow-hidden bg-canvas p-0 text-prose shadow-2xl ring-1 ring-rule/70 backdrop:bg-veil`}
    >
      <div className="flex max-h-[min(88dvh,900px)] flex-col [@media(max-height:540px)]:max-h-[calc(100dvh-16px)]">
        <div className="flex items-center justify-between gap-[12px] border-b border-rule/60 px-[clamp(16px,5vw,26px)] py-[18px] [@media(max-height:540px)]:py-[9px]">
          <p className="display-sm flex min-w-0 items-center gap-[12px]">
            <ShapeMark shape={shape ?? shapeOfWords(title)} tint="bg-ink" className="size-[18px]" />
            <span className="min-w-0">{title}</span>
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Schließen"
            className="press icon-shape grid size-[32px] shrink-0 place-items-center text-muted transition-colors hover:text-ink"
          >
            <svg viewBox="0 0 16 16" className="h-[16px] w-[16px]" fill="none" aria-hidden>
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-[clamp(14px,4.6vw,24px)] py-[20px]">{children}</div>
      </div>
    </dialog>,
    document.body,
  )
}
