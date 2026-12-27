/**
 * Entering a PIN (1.2.22 „wie bei Anytype“; 1.3.0 „auf Desktop nicht wie auf dem Handy … nicht so basic, sondern
 * speziell … Formen wie Squircles … animiert, so dass es satisfying ist“).
 *
 * Two shapes of the same thing, chosen by the hand that holds it — a fine pointer on a screen wider than a phone
 * (`usePinDesk`), not the width alone:
 * - **On a phone** a pad of squircle keys. A touched key turns into a shape of its own (a cookie, a clover, a gem …)
 *   and fills with ink; every digit lands in the row above as a shape that spins into place.
 * - **At a desk** typing is the way in: one large squircle slot per digit, a caret in the next one, and two slim rows of
 *   keys beneath for the mouse, which bounce as the keyboard types.
 *
 * Shapes come from `lib/shapes.ts` (polygons with the same points, so they morph); the motion is in `theme.css`
 * („the lock's shapes“) and stops under `prefers-reduced-motion`. Sizes are `--pin-*` there (1.3.16): every row is a grid
 * whose cells give way, so twelve digits, a small phone and a narrow dialog all fit. A known length submits by itself at the last digit;
 * without one (setting a PIN) there is „Weiter“. Digits, Backspace and Enter work from the keyboard in both.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { haptic } from '../lib/haptics'
import { KEY_SHAPES, filledShape, shapePath, type ShapeName } from '../lib/shapes'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
const DESK = '(pointer: fine) and (min-width: 640px)'

/** A desk: a mouse or a trackpad, and room for a row of slots. A tablet with a pen or a finger keeps the pad. */
export function usePinDesk(): boolean {
  const [desk, setDesk] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(DESK).matches)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia(DESK)
    const change = () => setDesk(query.matches)
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [])
  return desk
}

export function PinPad({
  value,
  onChange,
  onSubmit,
  length,
  disabled,
  wrong,
  opening,
  fingerprint,
  label,
  min = 4,
  max = 12,
}: {
  value: string
  onChange: (next: string) => void
  onSubmit: (pin: string) => void
  /** Submit by itself at this many digits; null shows „Weiter“ instead. */
  length: number | null
  disabled?: boolean
  /** The last try was wrong: the row shakes, and the slots say so until the next digit. */
  wrong?: boolean
  /** The PIN was right: the shapes spin open. */
  opening?: boolean
  /** The fingerprint key, when a finger can open. */
  fingerprint?: { onPress: () => void; busy?: boolean; label: string; face?: boolean } | null
  /** What is being entered, for screen readers. */
  label: string
  min?: number
  max?: number
}) {
  const desk = usePinDesk()
  const valueRef = useRef(value)
  valueRef.current = value
  // The key the keyboard just typed, so it moves as if pressed.
  const [flash, setFlash] = useState<{ key: string; at: number } | null>(null)
  const flashTimer = useRef<number | undefined>(undefined)
  const pulse = (key: string) => {
    window.clearTimeout(flashTimer.current)
    setFlash({ key, at: Date.now() })
    flashTimer.current = window.setTimeout(() => setFlash(null), 170)
  }
  useEffect(() => () => window.clearTimeout(flashTimer.current), [])
  // Every wrong try shakes again — a counter, so the animation restarts.
  const [shakes, setShakes] = useState(0)
  useEffect(() => {
    if (wrong) setShakes((count) => count + 1)
  }, [wrong])

  const press = (digit: string, fromKeyboard = false) => {
    if (disabled || opening) return
    const current = valueRef.current
    if (current.length >= (length ?? max)) return
    const next = current + digit
    haptic('tap')
    if (fromKeyboard) pulse(digit)
    onChange(next)
    if (length !== null && next.length === length) window.setTimeout(() => onSubmit(next), 160)
  }
  const back = (fromKeyboard = false) => {
    if (disabled || opening || !valueRef.current) return
    haptic('tick')
    if (fromKeyboard) pulse('back')
    onChange(valueRef.current.slice(0, -1))
  }
  const done = () => !disabled && !opening && valueRef.current.length >= min && onSubmit(valueRef.current)

  // The keyboard as well — only while nothing else that takes text has the focus.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && /^(input|textarea|select)$/i.test(target.tagName)) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      // Enter on another button (Abbrechen, a dialog's close) is that button's; on a key of the pad it is „Weiter“.
      if (event.key === 'Enter' && target?.closest('button, a') && !target.closest('[data-pin-pad]')) return
      if (/^\d$/.test(event.key)) (event.preventDefault(), press(event.key, true))
      else if (event.key === 'Backspace') (event.preventDefault(), back(true))
      else if (event.key === 'Enter' && length === null) (event.preventDefault(), done())
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const count = length ?? Math.max(min, value.length)
  const status = (
    <Slots
      count={count}
      filled={value.length}
      wrong={Boolean(wrong) && value.length === 0}
      opening={Boolean(opening)}
      tiles={desk}
      caret={desk && !disabled && !opening && value.length < count}
      shakes={shakes}
      label={`${label}: ${value.length} von ${length ?? 'mindestens ' + min} Ziffern`}
    />
  )
  const off = Boolean(disabled || opening)
  const flashed = (key: string) => flash?.key === key

  if (desk) {
    return (
      <div className="pin-pad flex w-full flex-col items-center" data-pin-pad data-pin-desk>
        {status}
        <div className="flex w-full flex-col items-center gap-[12px]">
          <div className="pin-rail" role="group" aria-label="Zifferntasten">
            {['1', '2', '3', '4', '5'].map((digit) => (
              <ShapeKey key={digit} size="rail" label={digit} own={KEY_SHAPES[digit]} disabled={off} pressed={flashed(digit)} onPress={() => press(digit)}>
                {digit}
              </ShapeKey>
            ))}
            <ShapeKey size="rail" label="Letzte Ziffer löschen" own="cookie7" quiet disabled={off || value.length === 0} pressed={flashed('back')} onPress={() => back()}>
              <BackIcon size={20} />
            </ShapeKey>
            {['6', '7', '8', '9', '0'].map((digit) => (
              <ShapeKey key={digit} size="rail" label={digit} own={KEY_SHAPES[digit]} disabled={off} pressed={flashed(digit)} onPress={() => press(digit)}>
                {digit}
              </ShapeKey>
            ))}
            {fingerprint && length !== null ? (
              <ShapeKey size="rail" label={fingerprint.label} own="burst" quiet disabled={off || fingerprint.busy} onPress={() => (haptic('tap'), fingerprint.onPress())}>
                <BioIcon face={fingerprint.face} size={20} />
              </ShapeKey>
            ) : (
              <span aria-hidden />
            )}
          </div>
          {length === null ? (
            <button
              type="button"
              disabled={off || value.length < min}
              onClick={done}
              className="press rounded-nav bg-ink px-[22px] py-[10px] text-small font-semibold text-on-ink hover:bg-ink-hover disabled:opacity-40"
            >
              Weiter
            </button>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <div className="pin-pad flex w-full flex-col items-center" data-pin-pad>
      {status}
      <div className="pin-keys" role="group" aria-label="Zifferntasten">
        {KEYS.map((digit) => (
          <ShapeKey key={digit} size="pad" label={digit} own={KEY_SHAPES[digit]} disabled={off} pressed={flashed(digit)} onPress={() => press(digit)}>
            {digit}
          </ShapeKey>
        ))}
        {length === null ? (
          <ShapeKey size="pad" label="Weiter" own="cookie9" quiet disabled={off || value.length < min} onPress={done}>
            <span className="text-small font-semibold">Weiter</span>
          </ShapeKey>
        ) : fingerprint ? (
          <ShapeKey size="pad" label={fingerprint.label} own="burst" quiet disabled={off || fingerprint.busy} onPress={() => (haptic('tap'), fingerprint.onPress())}>
            <BioIcon face={fingerprint.face} />
          </ShapeKey>
        ) : (
          <span aria-hidden />
        )}
        <ShapeKey size="pad" label="0" own={KEY_SHAPES['0']} disabled={off} pressed={flashed('0')} onPress={() => press('0')}>
          0
        </ShapeKey>
        <ShapeKey size="pad" label="Letzte Ziffer löschen" own="cookie7" quiet disabled={off || value.length === 0} pressed={flashed('back')} onPress={() => back()}>
          <BackIcon size={26} />
        </ShapeKey>
      </div>
    </div>
  )
}

/**
 * The row that says how far the PIN is: on a phone small shapes, at a desk a large squircle slot per digit. Each
 * entered digit lands as a shape of its own and spins into place; a wrong try shakes the row; the right one spins the
 * shapes open.
 */
function Slots({
  count,
  filled,
  wrong,
  opening,
  tiles,
  caret,
  shakes,
  label,
}: {
  count: number
  filled: number
  wrong: boolean
  opening: boolean
  tiles: boolean
  caret: boolean
  shakes: number
  label: string
}) {
  const share = count <= 6 ? 1 : count <= 8 ? 0.82 : 0.68
  return (
    <div
      key={shakes}
      role="status"
      aria-live="polite"
      aria-label={label}
      data-pin-slots
      className={`grid w-full items-center justify-center ${shakes > 0 ? 'pin-shake' : ''} ${tiles ? (count <= 6 ? 'gap-[12px]' : 'gap-[6px]') : count <= 8 ? 'h-[22px] gap-[14px]' : 'h-[22px] gap-[8px]'}`}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, ${tiles ? `calc(var(--pin-tile) * ${share})` : '22px'}))` }}
    >
      {Array.from({ length: count }, (_, index) => {
        const done = index < filled
        if (tiles) {
          return (
            <span
              key={index}
              aria-hidden
              className={`shape-morph relative grid aspect-[7/8] w-full place-items-center ${wrong ? 'bg-rule' : caret && index === filled ? 'bg-ink' : 'bg-line'}`}
              style={{ clipPath: shapePath('squircle') }}
            >
              {/* The edge is the line around it (APCA ≥ 15 against the page in both themes; a tint alone measured 0 in the
                  dark one), the next slot's edge is ink. */}
              <span
                className={`shape-morph absolute inset-[1.5px] ${done ? 'bg-panel-mid' : wrong ? 'bg-panel-strong' : 'bg-panel-soft'}`}
                style={{ clipPath: shapePath('squircle') }}
              />
              {done ? (
                <span
                  key={`f${index}`}
                  className={`shape-morph relative block aspect-square w-[46%] bg-ink ${opening ? 'pin-open' : 'pin-in'}`}
                  style={{ clipPath: shapePath(filledShape(index)), '--delay': `${index * 45}ms` } as CSSProperties}
                />
              ) : caret && index === filled ? (
                <span className="pin-caret relative block h-[40%] w-[2px] rounded-pill bg-ink" />
              ) : null}
            </span>
          )
        }
        return (
          <span key={index} aria-hidden className="grid aspect-square w-full place-items-center">
            {done ? (
              <span
                key={`f${index}`}
                className={`shape-morph block size-[90%] bg-ink ${opening ? 'pin-open' : 'pin-in'}`}
                style={{ clipPath: shapePath(filledShape(index)), '--delay': `${index * 45}ms` } as CSSProperties}
              />
            ) : (
              <span className={`shape-morph block size-[55%] ${wrong ? 'bg-ink' : 'bg-rule'}`} style={{ clipPath: shapePath(wrong ? 'gem' : 'squircle') }} />
            )}
          </span>
        )
      })}
    </div>
  )
}

/**
 * A key: a squircle at rest; pointed at or pressed it turns into a shape of its own and turns a little, and pressed
 * it fills with ink. The shape lives on a span inside, so the focus ring of the button is not clipped with it.
 */
function ShapeKey({
  label,
  own,
  size,
  quiet,
  disabled,
  pressed,
  onPress,
  children,
}: {
  label: string
  own: ShapeName
  size: 'pad' | 'rail'
  /** Delete, fingerprint, „Weiter“: no tint at rest. */
  quiet?: boolean
  disabled?: boolean
  /** Pressed from the keyboard. */
  pressed?: boolean
  onPress: () => void
  children: ReactNode
}) {
  const box = size === 'pad' ? 'text-[length:calc(var(--pin-key)*0.38)]' : 'text-[length:calc(var(--pin-rail)*0.385)]'
  const vars = { '--rest': shapePath('squircle'), '--own': shapePath(own) } as CSSProperties
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onPress}
      aria-label={label}
      title={/^\d$/.test(label) ? undefined : label}
      data-pressed={pressed ? '' : undefined}
      className={`group relative grid aspect-square w-full min-w-0 place-items-center rounded-[34%] font-light leading-none text-ink transition-colors duration-[var(--dur-fast)] disabled:opacity-40 ${box}`}
      style={vars}
    >
      <span
        aria-hidden
        className={`shape-morph absolute inset-0 [clip-path:var(--rest)] group-enabled:group-hover:rotate-[10deg] group-enabled:group-hover:[clip-path:var(--own)] group-enabled:group-active:scale-[0.86] group-enabled:group-active:rotate-[24deg] group-enabled:group-active:bg-ink group-enabled:group-active:[clip-path:var(--own)] group-data-pressed:scale-[0.86] group-data-pressed:rotate-[24deg] group-data-pressed:bg-ink group-data-pressed:[clip-path:var(--own)] ${
          quiet ? 'bg-transparent group-enabled:group-hover:bg-panel-soft' : 'bg-panel-soft group-enabled:group-hover:bg-panel-mid'
        }`}
      />
      <span className="relative transition-colors duration-[var(--dur-fast)] group-enabled:group-active:text-on-ink group-data-pressed:text-on-ink">{children}</span>
    </button>
  )
}

function BackIcon({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7 6-7z" />
      <path d="M12.5 9.5l5 5M17.5 9.5l-5 5" />
    </svg>
  )
}

/** The finger, or a face where the device knows people by theirs. */
export function BioIcon({ face, size = 28 }: { face?: boolean; size?: number }) {
  if (!face) return <FingerprintIcon size={size} />
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" />
      <path d="M9 9.5v1M15 9.5v1M12 9.5v3.2h-.9M9 15.2c1.8 1.3 4.2 1.3 6 0" />
    </svg>
  )
}

export function FingerprintIcon({ size = 28 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <path d="M6.5 6.2A8 8 0 0 1 20 12v1.5" />
      <path d="M4 10.5A8 8 0 0 1 5 8" />
      <path d="M8.5 20a14 14 0 0 1-1-4.5V12a4.5 4.5 0 0 1 9 0v1.5" />
      <path d="M12 12v3.5a10 10 0 0 0 1.8 5.5" />
      <path d="M16.5 16.5a13 13 0 0 1-.3 3" />
      <path d="M4.2 14.5c.1 1.6.5 3 1.1 4.3" />
    </svg>
  )
}
