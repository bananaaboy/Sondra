/**
 * „Archiv …“ in Merkliste and „Lesen“ (1.3.3): when a series goes to the archive by itself, on this device. Three
 * rules as rows of pills; what is archived now stands as a number, and the archive itself is a pill of the page.
 */

import { DONE_CHOICES, IDLE_CHOICES, rulesOn, setArchiveRules, useArchiveRules, type ArchivePart, type ArchiveRules } from '../lib/archive'
import { pillClass } from './MerkParts'

function RuleRow({ label, hint, value, choices, onChange }: { label: string; hint: string; value: number | null; choices: { value: number | null; label: string }[]; onChange: (value: number | null) => void }) {
  return (
    <div className="flex flex-col gap-[8px] border-t border-line pt-[14px] first:border-t-0 first:pt-0">
      <div className="flex flex-col gap-[2px]">
        <span className="text-body font-semibold text-ink">{label}</span>
        <span className="text-small text-prose">{hint}</span>
      </div>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-[6px]">
        {choices.map((choice) => (
          <button key={String(choice.value)} type="button" role="radio" aria-checked={value === choice.value} onClick={() => onChange(choice.value)} className={pillClass(value === choice.value)}>
            {choice.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function ArchiveRulesPanel({ part, archived, onShow }: { part: ArchivePart; archived: number; onShow?: () => void }) {
  const rules = useArchiveRules((state) => state[part])
  const set = (patch: Partial<ArchiveRules>) => setArchiveRules(part, patch)
  const words = part === 'merk' ? { done: 'Fertig geschaut', idle: 'Nicht geschaut seit', thing: 'geschaut' } : { done: 'Fertig gelesen', idle: 'Nicht gelesen seit', thing: 'gelesen' }
  return (
    <div className="flex flex-col gap-[16px]" data-archive-rules={part}>
      <p className="m-0 max-w-[56ch] text-small text-prose">
        Archivierte Serien verschwinden nicht: sie stehen unter der Pille „Archiv“, mit allem, was sie hatten. Holen Sie eine von Hand zurück, bleibt sie draussen, bis wieder etwas mit ihr
        passiert. Die Regeln gelten auf diesem Gerät.
      </p>
      <RuleRow label={words.done} hint={`Eine Serie, die fertig ${words.thing} ist, geht ins Archiv …`} value={rules.done} choices={DONE_CHOICES} onChange={(done) => set({ done })} />
      <RuleRow label="Abgebrochen" hint="Eine abgebrochene Serie geht ins Archiv …" value={rules.dropped} choices={DONE_CHOICES} onChange={(dropped) => set({ dropped })} />
      <RuleRow label={words.idle} hint={`Jede Serie, mit der so lange nichts passiert ist — nichts ${words.thing}, nichts geändert.`} value={rules.idle} choices={IDLE_CHOICES} onChange={(idle) => set({ idle })} />
      <p className="m-0 flex flex-wrap items-center gap-x-[10px] border-t border-line pt-[14px] text-small text-prose" data-archive-count>
        {archived === 0 ? (rulesOn(rules) ? 'Im Moment ist nichts im Archiv.' : 'Keine Regel an — archiviert wird nur von Hand.') : `${archived === 1 ? '1 Serie' : `${archived} Serien`} im Archiv.`}
        {archived > 0 && onShow ? (
          <button type="button" onClick={onShow} className="press font-semibold text-ink underline underline-offset-[3px]">
            Archiv zeigen
          </button>
        ) : null}
      </p>
    </div>
  )
}
