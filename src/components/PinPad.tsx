/**
 * Entering a PIN as on a phone's lock (1.2.22: „besser designed, so wie bei Anytype PIN lock“): a row of dots, one
 * per digit, and a round number pad — the fingerprint at the lower left, „löschen“ at the lower right. A known length
 * submits by itself at the last digit; without one (setting a PIN) the lower-left key is „Weiter“. The keyboard works
 * too: digits, Backspace, Enter.
 */
import { useEffect, useRef } from 'react'
import { haptic } from '../lib/haptics'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9']

export function PinPad({
  value,
  onChange,
  onSubmit,
  length,
  disabled,
  wrong,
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
  /** The last try was wrong: the dots say so until the next digit. */
  wrong?: boolean
  /** The lower-left key, when a finger can open. */
  fingerprint?: { onPress: () => void; busy?: boolean } | null
  /** What is being entered, for screen readers. */
  label: string
  min?: number
  max?: number
}) {
  const valueRef = useRef(value)
  valueRef.current = value

  const press = (digit: string) => {
    if (disabled) return
    const current = valueRef.current
    if (current.length >= (length ?? max)) return
    const next = current + digit
    haptic('tap')
    onChange(next)
    if (length !== null && next.length === length) window.setTimeout(() => onSubmit(next), 120)
  }
  const back = () => {
    if (disabled || !valueRef.current) return
    haptic('tick')
    onChange(valueRef.current.slice(0, -1))
  }
  const done = () => !disabled && valueRef.current.length >= min && onSubmit(valueRef.current)

  // The keyboard as well — only while nothing else that takes text has the focus.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && /^(input|textarea|select)$/i.test(target.tagName)) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      // Enter on another button (Abbrechen, a dialog's close) is that button's; on a key of the pad it is „Weiter“.
      if (event.key === 'Enter' && target?.closest('button, a') && !target.closest('[data-pin-pad]')) return
      if (/^\d$/.test(event.key)) (event.preventDefault(), press(event.key))
      else if (event.key === 'Backspace') (event.preventDefault(), back())
      else if (event.key === 'Enter' && length === null) (event.preventDefault(), done())
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const dots = length ?? Math.max(min, value.length)
  const key = 'press grid size-[72px] place-items-center rounded-pill text-[28px] font-light leading-none text-ink transition-colors disabled:opacity-40 sm:size-[68px]'
  return (
    <div className="flex flex-col items-center gap-[28px]" data-pin-pad>
      <div role="status" aria-live="polite" aria-label={`${label}: ${value.length} von ${length ?? 'mindestens ' + min} Ziffern`} className="flex h-[16px] items-center gap-[14px]">
        {Array.from({ length: dots }, (_, index) => (
          <span
            key={index}
            aria-hidden
            className={`size-[14px] rounded-pill transition-[background-color,transform] duration-[var(--dur-fast)] ${
              wrong && value.length === 0 ? 'bg-transparent ring-2 ring-inset ring-ink' : index < value.length ? 'scale-110 bg-ink' : 'bg-transparent ring-2 ring-inset ring-rule'
            }`}
          />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-x-[22px] gap-y-[14px]" role="group" aria-label="Zifferntasten">
        {KEYS.map((digit) => (
          <button key={digit} type="button" disabled={disabled} onClick={() => press(digit)} aria-label={digit} className={`${key} bg-panel-soft hover:bg-panel-mid`}>
            {digit}
          </button>
        ))}
        {length === null ? (
          <button type="button" disabled={disabled || value.length < min} onClick={done} className={`${key} text-small! font-semibold!`} aria-label="Weiter">
            Weiter
          </button>
        ) : fingerprint ? (
          <button type="button" disabled={disabled || fingerprint.busy} onClick={() => (haptic('tap'), fingerprint.onPress())} aria-label="Mit Fingerabdruck entsperren" title="Mit Fingerabdruck entsperren" className={`${key} hover:bg-panel-soft`}>
            <FingerprintIcon />
          </button>
        ) : (
          <span aria-hidden />
        )}
        <button type="button" disabled={disabled} onClick={() => press('0')} aria-label="0" className={`${key} bg-panel-soft hover:bg-panel-mid`}>
          0
        </button>
        <button type="button" disabled={disabled || value.length === 0} onClick={back} aria-label="Letzte Ziffer löschen" title="Löschen" className={`${key} hover:bg-panel-soft`}>
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7 6-7z" />
            <path d="M12.5 9.5l5 5M17.5 9.5l-5 5" />
          </svg>
        </button>
      </div>
    </div>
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
