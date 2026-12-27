/**
 * The lock's secret once more, inside a dialog (switching a guarded profile, an early look): whichever it is — the PIN
 * on its pad, the pattern on its dots, a password in a field (1.3.9).
 */
import { useState } from 'react'
import { LOCK_WORDS } from '../lib/lockWords'
import { vaultSettings } from '../lib/vault'
import { PatternPad } from './PatternPad'
import { PinPad } from './PinPad'
import { Button, TextInput } from './ui/primitives'

export function SecretEntry({ busy, wrong, onChange, onSubmit, submitLabel = 'Weiter' }: { busy?: boolean; wrong: boolean; onChange?: () => void; onSubmit: (secret: string) => void; submitLabel?: string }) {
  const settings = vaultSettings()
  const method = settings?.method ?? 'pin'
  const words = LOCK_WORDS[method]
  const [value, setValue] = useState('')
  const change = (next: string) => {
    setValue(next)
    if (next) onChange?.()
  }
  const submit = (secret: string) => {
    if (busy || !secret) return
    setValue('')
    onSubmit(secret)
  }
  return (
    <div className="flex w-full flex-col items-center gap-[12px]" data-secret-entry={method}>
      <p className="m-0 text-small font-semibold text-ink">{words.enter}</p>
      {method === 'pattern' ? (
        <PatternPad value={value} onChange={change} onSubmit={submit} disabled={busy} wrong={wrong} label="Muster" />
      ) : method === 'pin' ? (
        <PinPad value={value} onChange={change} onSubmit={submit} length={settings?.length ?? null} disabled={busy} wrong={wrong} label="PIN" />
      ) : (
        <form
          className="flex w-full max-w-[320px] gap-[8px]"
          onSubmit={(event) => {
            event.preventDefault()
            submit(value)
          }}
        >
          <TextInput type="password" autoFocus autoComplete="off" value={value} onChange={(event) => change(event.target.value)} aria-label="Passwort" className="flex-1" />
          <Button size="sm" type="submit" disabled={!value || busy}>
            {submitLabel}
          </Button>
        </form>
      )}
      {wrong ? (
        <p className="m-0 text-small text-ink" role="alert">
          ! {words.wrong}
        </p>
      ) : null}
    </div>
  )
}
