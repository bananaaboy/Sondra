/**
 * The way into „Einstellungen“ (1.2.23): the gear in the header, which holds the window, and `openSettings()` for the
 * footer and anyone else. The window itself (`SettingsDialog.tsx`) is fetched and mounted only at the first opening —
 * the first visit of a phone does not pay for it — and stays mounted after, so it can leave as it came.
 */
import { lazy, Suspense, useEffect, useState } from 'react'
import type { ThemeChoice } from '../lib/theme'

const SettingsDialog = lazy(() => import('./SettingsDialog'))

export const OPEN_SETTINGS_EVENT = 'sondra:einstellungen'

/** Opens „Einstellungen“ from anywhere, at one of its parts if named; the gear in the header holds the window. */
export function openSettings(part?: string): void {
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: part ?? null }))
}

/** The gear in the header; it holds the window, so the footer and others open it by event. */
export function SettingsButton({ themeChoice, onThemeChange }: { themeChoice: ThemeChoice; onThemeChange: (choice: ThemeChoice) => void }) {
  const [open, setOpen] = useState(false)
  const [ever, setEver] = useState(false)
  const [part, setPart] = useState<string | null>(null)
  useEffect(() => {
    if (open) setEver(true)
  }, [open])
  useEffect(() => {
    const onOpen = (event: Event) => {
      setPart((event as CustomEvent<string | null>).detail ?? null)
      setOpen(true)
    }
    window.addEventListener(OPEN_SETTINGS_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen)
  }, [])
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setPart(null)
          setOpen(true)
        }}
        title="Einstellungen"
        aria-label="Einstellungen"
        aria-haspopup="dialog"
        data-settings-button
        className="press flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-nav text-ink hover:bg-panel-soft sm:h-[32px] sm:w-[32px]"
      >
        <svg viewBox="0 0 24 24" className="h-[17px] w-[17px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z" />
          <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.1-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.56-1.1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.56 1.03z" />
        </svg>
      </button>
      {ever || open ? (
        <Suspense fallback={null}>
          <SettingsDialog open={open} part={part} onClose={() => setOpen(false)} themeChoice={themeChoice} onThemeChange={onThemeChange} />
        </Suspense>
      ) : null}
    </>
  )
}
