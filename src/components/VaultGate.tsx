/**
 * The lock in front of a part of Sondra (1.3.9 for „Merkliste“, Kalender and „Lesen“; since 1.3.10 for every part
 * with a switch, `lib/vaultAreas.ts`): with a PIN, a password or a pattern set, the tab shows the lock instead of its
 * content until it is opened — the rest of Sondra goes on beside it. Nothing of the panel is mounted meanwhile.
 * Without a secret there is nothing to lock with, so the tab says once where to set one.
 *
 * `PrivateDialog`: the same secret once more for one series or one folder that is locked by itself.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { useVault } from '../lib/useVault'
import { closePrivate, openPrivate, openPrivateWithFinger, scopeNews, scopeNewsSeen, setVaultScope, vaultSet, vaultSettings, waitBeforeTry, bioName, type VaultArea } from '../lib/vault'
import { AREA_WORDS } from '../lib/vaultAreas'
import { haptic } from '../lib/haptics'
import { SecretEntry } from './SecretEntry'
import { MenuItem } from './MerkParts'
import { BULK_GLYPHS, BulkChoices, type BulkAction, type BulkDone } from './BulkEdit'
import { openSettings } from './Settings'
import { Button, Dialog } from './ui/primitives'
import { later } from '../lib/later'

const LockScreen = later(() => import('./LockScreen').then((module) => module.LockScreen))

/** The lock in the place of something that names locked titles: a dialog, a part of the settings. */
export function Locked({ what, area = 'lists', ask = false }: { what?: string; area?: VaultArea; ask?: boolean }) {
  return (
    <LockScreen
      waiting={<div className="min-h-[360px]" role="status" aria-label="Sperre wird geladen" />}
      inline what={what ?? AREA_WORDS[area].what} state={AREA_WORDS[area].state} ask={ask}
    />
  )
}

const HINT = 'sondra:sperre-hinweis'
const hintSeen = () => {
  try {
    return localStorage.getItem(HINT) === '1'
  } catch {
    return true
  }
}

export function VaultGate({ what, area = 'lists', children }: { what?: string; area?: VaultArea; children: ReactNode }) {
  const hidden = useVault().closed.has(area)
  // The lock lifts away before what it covered comes in (`LockScreen`, 650 ms).
  const [locked, setLocked] = useState(hidden)
  if (hidden && !locked) setLocked(true)
  useEffect(() => {
    if (hidden || !locked) return undefined
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(() => setLocked(false), still ? 0 : 650)
    return () => window.clearTimeout(timer)
  }, [hidden, locked])
  if (hidden || locked) return <Locked what={what} area={area} ask />
  return (
    <>
      <GateLine area={area} />
      {children}
    </>
  )
}

function GateLine({ area }: { area: VaultArea }) {
  const [news, setNews] = useState(scopeNews)
  const [hint, setHint] = useState(() => area === 'lists' && !vaultSet() && !hintSeen())
  const link = 'press text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink'
  if (news) {
    const seen = () => (scopeNewsSeen(), setNews(false))
    return (
      <p role="status" className="m-0 flex max-w-none flex-wrap items-center gap-x-[14px] gap-y-[4px] text-small text-prose" data-vault-news>
        <span className="min-w-0">
          <strong className="text-ink">Neu:</strong> Mit „Serien“, Kalender und „Lesen“ sind jetzt auch Galerie, Ordner und Geräte gesperrt.
        </span>
        <button type="button" className={link} onClick={() => (seen(), openSettings('pin'))}>
          Auswählen, was gesperrt ist
        </button>
        <button type="button" className={link} onClick={() => (void setVaultScope('all'), seen())}>
          Alles sperren
        </button>
        <button type="button" className={link} onClick={seen}>
          Verstanden
        </button>
      </p>
    )
  }
  if (!hint) return null
  const away = () => {
    try {
      localStorage.setItem(HINT, '1')
    } catch {
      /* only for this visit */
    }
    setHint(false)
  }
  return (
    <p className="m-0 flex max-w-none flex-wrap items-center gap-x-[14px] gap-y-[4px] text-small text-prose" data-vault-hint>
      <span className="min-w-0">„Serien“, „Lesen“, Galerie und mehr lassen sich sperren — mit Muster, PIN oder Passwort.</span>
      <button type="button" className={link} onClick={() => openSettings('pin')}>
        Sperre einrichten …
      </button>
      <button type="button" className={link} onClick={away}>
        Nicht nötig
      </button>
    </p>
  )
}

/** Asks for the secret, then what is locked by itself shows until Sondra is locked or closed. */
export function PrivateDialog({ open, onClose, onOpened }: { open: boolean; onClose: () => void; onOpened?: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Einzeln Gesperrtes zeigen" size="md">
      {open ? <PrivateEntry onOpened={() => (onOpened?.(), onClose())} /> : null}
    </Dialog>
  )
}
export function PrivateEntry({ onOpened, text = 'Bis Sie Sondra sperren oder neu öffnen, ist es dann sichtbar.' }: { onOpened?: () => void; text?: string }) {
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState(false)
  const [wait, setWait] = useState(() => waitBeforeTry())
  useEffect(() => {
    if (wait <= 0) return undefined
    const timer = window.setInterval(() => setWait(waitBeforeTry()), 1000)
    return () => window.clearInterval(timer)
  }, [wait])
  const done = (ok: boolean) => {
    setBusy(false)
    haptic(ok ? 'success' : 'error')
    if (ok) return onOpened?.()
    setWrong(true)
    setWait(waitBeforeTry())
  }
  const bio = vaultSettings()?.bio
  return (
    <div className="flex flex-col items-center gap-[14px] py-[6px]" data-private-entry>
      <SecretEntry
        busy={busy || wait > 0}
        wrong={wrong}
        onChange={() => setWrong(false)}
        onSubmit={(secret) => {
          setBusy(true)
          void openPrivate(secret).then(done)
        }}
      />
      {wait > 0 ? <p className="m-0 text-small text-prose">Nächster Versuch in {Math.ceil(wait / 1000)} s.</p> : null}
      {bio ? (
        <Button
          size="sm"
          variant="quiet"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            void openPrivateWithFinger().then((answer) => (answer.ok || answer.problem !== 'cancelled' ? done(answer.ok) : setBusy(false)))
          }}
        >
          {bioName().with} zeigen
        </Button>
      ) : null}
      <p className="m-0 text-small text-prose">{text}</p>
    </div>
  )
}

/** „2 Serien einzeln gesperrt · Zeigen“ under a list; nothing where there are none. */
export function PrivateLine({ count, one, many }: { count: number; one: string; many: string }) {
  const { privateHidden } = useVault()
  const [open, setOpen] = useState(false)
  if (!privateHidden || count === 0) return null
  return (
    <p className="m-0 flex flex-wrap items-center gap-x-[10px] text-small text-prose" data-private-line>
      {count === 1 ? one : `${count} ${many}`}
      <button type="button" className="press font-semibold text-ink underline underline-offset-[3px]" onClick={() => setOpen(true)}>
        Zeigen …
      </button>
      <PrivateDialog open={open} onClose={() => setOpen(false)} />
    </p>
  )
}

const setLockFirst = () => openSettings('pin')

/** „Einzeln sperren“ in the „Mehr“ of one series; without a lock it leads to setting one. */
export function LockItem({ locked, onChange }: { locked: boolean; onChange: (locked: boolean) => void }) {
  return (
    <MenuItem
      onClick={() => {
        if (!locked && !vaultSet()) return setLockFirst()
        haptic(locked ? 'toggle-off' : 'toggle-on')
        onChange(!locked)
        // What was just locked goes at once: that is what the click asked for.
        if (!locked) closePrivate()
      }}
    >
      {locked ? 'Nicht mehr einzeln sperren' : 'Einzeln sperren'}
    </MenuItem>
  )
}

/** The same for many at once, in the dock of `BulkEdit`; `onLock` answers what it did. */
export function lockAction(onLock: (locked: boolean) => BulkDone | null | void): BulkAction {
  const base = { id: 'lock', label: 'Sperren', title: 'Einzeln sperren', glyph: BULK_GLYPHS.lock }
  if (!vaultSet()) return { ...base, run: () => setLockFirst() }
  return {
    ...base,
    panel: (done) => (
      <div className="flex flex-col gap-[12px]">
        <p className="m-0 max-w-[62ch] text-small text-prose">Einzeln Gesperrtes fragt noch einmal nach der Sperre, auch wenn alles andere offen ist. Es verschwindet sofort aus der Liste.</p>
        <BulkChoices
          options={[
            { value: 'on', label: 'Einzeln sperren', shape: 'squircle' },
            { value: 'off', label: 'Nicht mehr einzeln sperren', shape: 'clover' },
          ]}
          onPick={(value) => {
            done(onLock(value === 'on'))
            if (value === 'on') closePrivate()
          }}
        />
      </div>
    ),
  }
}

export function LockGlyph({ label, className = 'size-[13px]' }: { label: string; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" role="img" aria-label={label} className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="7" width="10" height="7" rx="2" />
      <path d="M5.4 7V5.2a2.6 2.6 0 0 1 5.2 0V7" />
    </svg>
  )
}
