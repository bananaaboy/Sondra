/** What the parts of „Einstellungen“ share: a choice as pills, and a group with a heading. */
import { type ReactNode } from 'react'
import { haptic } from '../../lib/haptics'

/** A few choices of which one holds, as pills. */
export function Choice<T extends string>({ label, value, options, onChange, disabled, onTint }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; disabled?: boolean; onTint?: boolean }) {
  return (
    <div className="flex flex-col gap-[8px]">
      <span className="text-small text-prose">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-[6px]">
        {options.map((option) => {
          const on = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled}
              onClick={() => {
                if (!on) haptic('tick')
                onChange(option.value)
              }}
              className={`press rounded-pill px-[14px] py-[6px] text-small transition-colors disabled:opacity-50 ${on ? 'bg-ink font-semibold text-on-ink' : onTint ? 'bg-canvas text-ink hover:bg-panel-mid' : 'bg-panel-soft text-ink hover:bg-panel-mid'}`}
            >
              {option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** A group inside a part: a heading of its own and air above; a line only between groups. */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-[12px] border-t border-rule/60 pt-[16px] first:border-t-0 first:pt-0">
      {title ? <h4 className="m-0 text-small font-semibold text-ink">{title}</h4> : null}
      {children}
    </div>
  )
}

export type PartId = 'darstellung' | 'drive' | 'profile' | 'pin' | 'geraete' | 'lesen' | 'abspielen' | 'speicher' | 'ueber' | 'spenden'
