/**
 * The lock in front of „Merkliste“, Kalender and „Lesen“ (1.3.9: „die Tabs Merkliste und Lesen standardmässig
 * gesperrt“): with a PIN, a password or a pattern set, the tab shows the lock instead of its content until it is
 * opened — the rest of Sondra goes on beside it. Nothing of the panel is mounted meanwhile. Without a secret there is
 * nothing to lock with, so the tab says once where to set one.
 */
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { useVault } from '../lib/useVault'
import { scopeNews, scopeNewsSeen, setVaultScope, vaultSet } from '../lib/vault'
import { openSettings } from './Settings'

const LockScreen = lazy(() => import('./LockScreen').then((module) => ({ default: module.LockScreen })))

/** The lock in the place of something that names locked titles: a dialog, a part of the settings. */
export function Locked({ what, ask = false }: { what: string; ask?: boolean }) {
  return (
    <Suspense fallback={<div className="min-h-[360px]" role="status" aria-label="Sperre wird geladen" />}>
      <LockScreen inline what={what} ask={ask} />
    </Suspense>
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

export function VaultGate({ what, children }: { what: string; children: ReactNode }) {
  const { hidden } = useVault()
  // The lock lifts away before what it covered comes in (`LockScreen`, 650 ms).
  const [locked, setLocked] = useState(hidden)
  if (hidden && !locked) setLocked(true)
  useEffect(() => {
    if (hidden || !locked) return undefined
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(() => setLocked(false), still ? 0 : 650)
    return () => window.clearTimeout(timer)
  }, [hidden, locked])
  if (hidden || locked) return <Locked what={what} ask />
  return (
    <>
      <GateLine />
      {children}
    </>
  )
}

function GateLine() {
  const [news, setNews] = useState(scopeNews)
  const [hint, setHint] = useState(() => !vaultSet() && !hintSeen())
  const link = 'press text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink'
  if (news) {
    const seen = () => (scopeNewsSeen(), setNews(false))
    return (
      <p role="status" className="m-0 flex flex-wrap items-center gap-x-[14px] gap-y-[4px] text-small text-prose" data-vault-news>
        <span className="min-w-0 flex-1 basis-[280px]">
          <strong className="text-ink">Neu:</strong> Gesperrt sind jetzt nur noch Merkliste, Kalender und „Lesen“ — der Rest von Sondra öffnet ohne Eingabe.
        </span>
        <button type="button" className={link} onClick={() => (setVaultScope('all'), seen())}>
          Wieder alles sperren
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
    <p className="m-0 flex flex-wrap items-center gap-x-[14px] gap-y-[4px] text-small text-prose" data-vault-hint>
      <span className="min-w-0 flex-1 basis-[280px]">Merkliste, Kalender und „Lesen“ lassen sich sperren — mit Muster, PIN oder Passwort.</span>
      <button type="button" className={link} onClick={() => openSettings('pin')}>
        Sperre einrichten …
      </button>
      <button type="button" className={link} onClick={away}>
        Nicht nötig
      </button>
    </p>
  )
}
