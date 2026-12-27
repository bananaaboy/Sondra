/**
 * The frame around the tools: a header bar and a footer, nothing else.
 *
 * There is no landing page. Someone who opens this has a file to deal with, and
 * making them scroll past a pitch first would be rude. What the header owes them
 * instead is the two things they need in the first three seconds: a way to open
 * a file, and the claim that the file is not going anywhere.
 */


import { useEffect, useState } from 'react'

import { useFilePicker } from '../hooks/useIngest'
import { IN_ANDROID_APP, IN_DESKTOP_APP } from '../lib/desktop'
import { driveLinked, openDriveDialog, useDrive } from '../lib/googleDrive'
import { onFfmpegStatus, type FfmpegStatus } from '../lib/ffmpegClient'
import { haptic } from '../lib/haptics'
import { LOCK_SHORTCUT } from '../lib/lockNow'
import { lockAtOnce } from '../lib/vault'
import { useVault } from '../lib/useVault'
import { openCommandPalette } from '../lib/globalSearch'
import { APP_VERSION } from '../lib/version'
import type { ThemeChoice } from '../lib/theme'
import { SessionMenu } from './AssetList'
import { AppUpdateButton } from './AppUpdate'
import { GetAppButton, openGetAppDialog } from './GetApp'
import { openWhatsNew } from './WhatsNew'
import { DriveButton } from './GoogleDrive'
import { PanelTabs } from './PanelTabs'
import { openSettings, SettingsButton } from './Settings'
import { ThemeToggle } from './ThemeToggle'
import { ShapeArt, ShapeMark } from './ShapeArt'
import { Button } from './ui/primitives'

/**
 * The mark: one sound, sliced into layers that no longer line up.
 *
 * The bars follow the chords of a circle, so the silhouette is round, and the
 * middle ones are pushed sideways — the shape of something taken apart, which
 * is what every tool here does. Deliberately not a signal-strength fan or a
 * play triangle: this app never reaches for a network, and it is not a player.
 */
export function Mark({ className = 'h-[26px] w-[26px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={`shrink-0 fill-current ${className}`} aria-hidden>
      <rect x="9" y="5.35" width="13.99" height="3.3" rx="1.65" />
      <rect x="7.73" y="9.85" width="20.95" height="3.3" rx="1.65" />
      <rect x="4.6" y="14.35" width="22.8" height="3.3" rx="1.65" />
      <rect x="3.33" y="18.85" width="20.95" height="3.3" rx="1.65" />
      <rect x="9" y="23.35" width="13.99" height="3.3" rx="1.65" />
    </svg>
  )
}

/**
 * The document's title, and therefore its `h1`.
 *
 * A world built as a printed record shipped with no document heading at all:
 * the heading hierarchy started at `h2` and the name of the thing was a span.
 * `as` exists because the footer and the loading screen show the same mark
 * where an `h1` would be a second one on the page.
 */
export function Logo({ as = 'h1' }: { as?: 'h1' | 'span' }) {
  const Tag = as
  return (
    <Tag className="m-0 flex shrink-0 items-center gap-[5px] text-ink min-[380px]:gap-[6px] sm:gap-[8px]">
      <Mark className="h-[20px] w-[20px] min-[380px]:h-[22px] min-[380px]:w-[22px] sm:h-[26px] sm:w-[26px]" />
      <span className="font-wordmark text-[20px] font-light tracking-[-0.01em] min-[380px]:text-[22px] sm:text-[25px]">Sondra</span>
      {/* On a phone it gives way to the buttons; the footer still names the version. */}
      {IN_DESKTOP_APP ? null : (
        <button
          type="button"
          onClick={openWhatsNew}
          title="Was ist neu in dieser Version"
          className="press value rounded-pill border border-line bg-panel-soft px-[7px] py-[1.5px] text-[11px] font-medium tracking-normal text-muted hover:border-rule hover:text-ink max-[419px]:hidden"
        >
          v{APP_VERSION}
        </button>
      )}
      <span className="sr-only"> — Ton, Video und Bilder bearbeiten</span>
    </Tag>
  )
}

/** Opens the system file picker. Rendered wherever a file can be started from. */
export function OpenFileButton({
  variant = 'primary',
  size = 'sm',
  label = 'Datei öffnen',
  /** Drops the label below `sm`, where the header has no room for it. */
  collapse = false,
  className = '',
}: {
  variant?: 'primary' | 'quiet' | 'ghost'
  size?: 'sm' | 'md'
  label?: string
  collapse?: boolean
  className?: string
}) {
  const { input, open, busy } = useFilePicker('geöffnet')
  return (
    <>
      {input}
      <Button
        variant={variant}
        size={size}
        onClick={open}
        disabled={busy}
        aria-label={label}
        className={className}
      >
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden>
          <path
            d="M2 5.2c0-.9.7-1.6 1.6-1.6h2.2L7.2 5h5.2c.9 0 1.6.7 1.6 1.6v4.6c0 .9-.7 1.6-1.6 1.6H3.6c-.9 0-1.6-.7-1.6-1.6z"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
        </svg>
        <span className={collapse ? 'hidden sm:inline' : undefined}>
          {busy ? 'Wird gelesen…' : label}
        </span>
      </Button>
    </>
  )
}

const SEARCH_SHORTCUT =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)
    ? '⌘K'
    : 'Strg+K'

/** Compact global search trigger in the header: icon on phones, pill with shortcut hint on desktop. */
function SearchButton() {
  return (
    <button
      type="button"
      onClick={openCommandPalette}
      title={`Schnellsuche (${SEARCH_SHORTCUT})`}
      aria-label="Schnellsuche"
      aria-haspopup="dialog"
      data-open-search
      className="press flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-nav text-ink hover:bg-panel-soft sm:w-auto sm:gap-[6px] sm:rounded-pill sm:bg-panel-soft sm:px-[10px] sm:hover:bg-panel-mid"
    >
      <svg
        viewBox="0 0 16 16"
        className="h-[15px] w-[15px] shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        aria-hidden
      >
        <circle cx="7" cy="7" r="4.4" />
        <path d="M10.4 10.4L14 14" />
      </svg>
      <span className="hidden text-small text-prose md:inline">Suche</span>
      <kbd className="hidden rounded-pill bg-canvas px-[6px] py-[1px] font-mono text-micro text-muted sm:inline">
        {SEARCH_SHORTCUT}
      </kbd>
    </button>
  )
}

/** Everything the lock covers behind it at once (1.3.10); only there while there is something open to lock. */
function LockButton() {
  const { locked, set } = useVault()
  if (locked || !set) return null
  return (
    <button
      type="button"
      onClick={() => (haptic('toggle-on'), lockAtOnce())}
      title={`Jetzt sperren (${LOCK_SHORTCUT})`}
      aria-label="Jetzt sperren"
      data-lock-now
      className="press icon-shape grid h-[32px] w-[32px] shrink-0 place-items-center rounded-nav text-ink"
    >
      <svg viewBox="0 0 16 16" className="h-[16px] w-[16px]" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="3" y="7" width="10" height="7" rx="2" />
        <path d="M5.4 7V5.2a2.6 2.6 0 0 1 5.2 0V7" />
      </svg>
    </button>
  )
}

/**
 * The one band of chrome above a tool.
 *
 * It was three: this header with five controls, a tinted session strip under
 * it, and a boxed tab bar under that — measured on a laptop, 176px of frame
 * before a tool said anything, most of it saying the same things twice. Now
 * the controls are one quiet row, the file being worked on is named in it (the
 * session lives behind that name), and the tabs are its second line, resting
 * on its bottom rule. On the start screen of a phone the tabs stay away: the
 * tiles right below are the same menu, and there it would be a cut-off copy.
 *
 * „Installieren" and the search button are gone from here on request. The
 * browser still offers installation in its own menu; the search lives on the
 * start page, and Strg/Cmd + K still opens the command palette anywhere.
 *
 * The privacy chip („Lokal · 1 Ausnahme") went the same way: that everything is
 * local is the premise by now, and the exception is said where it happens. Its
 * place is the app download, which inside the app itself is not shown.
 */
export function Header({
  themeChoice,
  onThemeChange,
}: {
  themeChoice: ThemeChoice
  onThemeChange: (choice: ThemeChoice) => void
}) {
  return (
    <header className="sticky top-0 z-30 border-b-2 border-rule bg-canvas">
      <div className="shell flex items-center justify-between gap-[4px] pt-[10px] min-[380px]:gap-[8px] sm:gap-[24px] sm:pt-[12px]">
        <Logo />
        <div className="flex min-w-0 items-center gap-[2px] min-[380px]:gap-[4px] sm:gap-[8px]">
          <SessionMenu />
          {/* Right of the file menu: its arrival note opens to the left. */}
          <DriveButton />
          <GetAppButton />
          <AppUpdateButton />
          <div className="flex shrink-0 items-center gap-[1px] min-[380px]:gap-[2px] sm:gap-[8px] max-sm:[&>button]:h-[32px] max-sm:[&>button]:w-[32px]">
            <SearchButton />
            <LockButton />
            <ThemeToggle choice={themeChoice} onChange={onThemeChange} />
            <SettingsButton themeChoice={themeChoice} onThemeChange={onThemeChange} />
          </div>
        </div>
      </div>
      {/* On every page, the start included: on a phone it was hidden there
          (the tiles say the same), and the way to the tools was missing —
          „im Startmenü kann man die Navbar nicht sehen“. What does not fit
          stands behind „Mehr“. */}
      <nav aria-label="Werkzeuge" className="shell mt-[8px] sm:mt-[12px]">
        <PanelTabs />
      </nav>
    </header>
  )
}

/** Shown while a file is being dragged over the window. */
export function DropOverlay({ visible }: { visible: boolean }) {
  if (!visible) return null
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-canvas/85 backdrop-blur-sm"
    >
      <div className="pop elevate-lift rounded-card bg-raised px-[48px] py-[40px] text-center ring-2 ring-inset ring-ink">
        <span className="mx-auto mb-[16px] block w-max">
          <ShapeArt shapes={['cookie9', 'squircle', 'flower']} className="size-[112px]" glyph={<path d="M12 15.5V4.5M7.5 9L12 4.5 16.5 9M4.5 15v3a2 2 0 002 2h11a2 2 0 002-2v-3" />} />
        </span>
        <p className="display-sm">Loslassen zum Öffnen</p>
        <p className="mt-[8px] text-small text-muted">Die Datei bleibt auf diesem Gerät.</p>
      </div>
    </div>
  )
}

/** Live reminder of what is currently held in memory, with a way to drop it. */

/** The page ends as it began: Sondra's mark in its shape, and the family beside it. */
function FooterShapes() {
  return (
    <span aria-hidden className="flex shrink-0 items-center gap-[4px]">
      <ShapeMark shape="cookie9" tint="bg-ink" className="size-[34px] text-on-ink">
        <Mark className="size-[16px]" />
      </ShapeMark>
      <span className="hidden items-center gap-[4px] sm:flex">
        <ShapeMark shape="clover" tint="bg-panel-strong" className="size-[20px]" />
        <ShapeMark shape="gem" tint="bg-panel-strong" className="size-[20px]" />
        <ShapeMark shape="flower" tint="bg-panel-strong" className="size-[20px]" />
      </span>
    </span>
  )
}

const footerLink = 'text-ink underline underline-offset-[3px] hover:no-underline'

export function Footer() {
  const driveConfigured = useDrive((state) => state.configured)
  const drive = useDrive((state) => driveLinked(state))
  const [ffmpeg, setFfmpeg] = useState<FfmpegStatus>({ loaded: false, multiThreaded: false, threads: 1 })
  useEffect(() => onFfmpegStatus(setFfmpeg), [])

  const ffmpegComponentLabel = ffmpeg.native
    ? 'FFmpeg (Nativ · System)'
    : ffmpeg.loaded
      ? ffmpeg.multiThreaded
        ? `FFmpeg (WebAssembly · ${ffmpeg.threads} Threads)`
        : 'FFmpeg (WebAssembly · 1 Thread)'
      : 'FFmpeg (WebAssembly)'

  const ffmpegStatusBadge = ffmpeg.native
    ? 'FFmpeg: Nativ'
    : ffmpeg.loaded
      ? ffmpeg.multiThreaded
        ? `FFmpeg: WASM (${ffmpeg.threads} Threads)`
        : 'FFmpeg: WASM (1 Thread)'
      : 'FFmpeg: WASM'

  return (
    <footer className="shell mt-[36px] flex flex-col gap-[12px] border-t border-line py-[24px] text-small text-muted">
      <div className="flex flex-wrap items-center justify-between gap-[16px]">
        <p className="flex max-w-[64ch] items-center gap-[14px] leading-[1.6]">
          <FooterShapes />
          <span>
          Statisch ausgeliefert, lokal gerechnet. Quelloffene Bausteine: {ffmpegComponentLabel}, ONNX
          Runtime Web, Wavesurfer, Tone.js.
          </span>
        </p>
        <p>
          v{APP_VERSION} · {ffmpegStatusBadge} · {drive ? 'Uploads nur in Ihr Google Drive' : 'Keine Uploads'} · keine Cookies · kein
          Tracking
        </p>
      </div>
      <p className="flex flex-wrap gap-x-[16px] gap-y-[4px]">
        {IN_DESKTOP_APP || IN_ANDROID_APP ? null : (
          <button type="button" className={footerLink} onClick={openGetAppDialog}>
            Sondra für Windows und Android
          </button>
        )}
        <button type="button" className={footerLink} onClick={() => openSettings()}>
          Einstellungen
        </button>
        <button type="button" className={footerLink} onClick={openWhatsNew}>
          Was ist neu in {APP_VERSION}
        </button>
        {driveConfigured ? (
          <button type="button" className={footerLink} onClick={openDriveDialog}>
            Google Drive
          </button>
        ) : null}
        <a className={footerLink} href="./datenschutz.html">
          Datenschutz
        </a>
        <a className={footerLink} href="./lizenz.html">
          Lizenz
        </a>
        <button type="button" className={footerLink} onClick={() => window.dispatchEvent(new Event('sondra:tastenkuerzel'))}>
          Tastenkürzel <span className="value">?</span>
        </button>
      </p>
    </footer>
  )
}
