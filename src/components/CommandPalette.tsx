/**
 * Global quick search across everything Sondra holds (`Strg+K` / `⌘K` and the
 * search button in the header): Merkliste, Lesen, Galerie folders, Settings,
 * open session files and all tools.
 *
 * Styled in Sondra's shape language (`ShapeArt` / `shapes.ts`): calm tinted
 * surfaces, no backdrop blur, compositor-only transitions and generous touch
 * targets on small screens.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import {
  collectLesenItems,
  OPEN_GALERIE_EVENT,
  OPEN_GALERIE_STORAGE_KEY,
  OPEN_LESEN_EVENT,
  OPEN_LESEN_STORAGE_KEY,
  OPEN_PALETTE_EVENT,
  openCommandPalette,
  searchGlobal,
  type GalerieSearchFolder,
  type GlobalSearchOutput,
  type GlobalSearchResult,
  type LesenScanSeriesLike,
  type LesenStandLike,
  type SettingsPartId,
} from '../lib/globalSearch'
import { haptic } from '../lib/haptics'
import { requestOpenSeries } from '../lib/merkliste'
import { lesenTitles, useSeriesPrefs } from '../lib/mangaSeries'
import { standPrefix, useLesenShown, useMerkView } from '../lib/profiles'
import { useSession, type PanelId } from '../state/store'
import { ACTION_ICONS, PANELS, ToolIcon } from './panelMeta'
import { openSettings } from './Settings'
import { PAGE_GLYPHS, ShapeMark } from './ShapeArt'
import { useVault } from '../lib/useVault'

export { OPEN_PALETTE_EVENT, openCommandPalette }

const SUGGESTIONS = ['Festtage', 'Sicherung', 'Screenshots', 'mp3', 'Video schneiden', 'Tonart'] as const
const FALLBACK_FOLDERS: GalerieSearchFolder[] = [{ id: 'screenshots', name: 'Screenshots', kind: 'app' }]
const EMPTY_SEARCH_OUTPUT: GlobalSearchOutput = { query: '', isQuickPick: true, groups: [], flat: [] }

/** Cached parsed scan series keyed by `<scanKey>@<timestamp>` so reopening is instant. */
let cachedScanResult: { stamp: string; series: LesenScanSeriesLike[] } | null = null

async function loadCachedLesenScan(): Promise<LesenScanSeriesLike[]> {
  try {
    const [{ keptScan, scanKey }, { readLastSource, rememberedMangaFolder }, { rememberedDriveFolder }, { buildLibrary }] =
      await Promise.all([
        import('../lib/mangaCache'),
        import('../lib/mangaMemory'),
        import('../lib/driveRead'),
        import('../lib/manga'),
      ])

    const lastSource = readLastSource()
    const candidates: string[] = []
    const driveFolder = rememberedDriveFolder()
    const deviceFolder = await rememberedMangaFolder().catch(() => null)

    if (lastSource === 'device' && deviceFolder?.name) candidates.push(scanKey('device', deviceFolder.name))
    if (lastSource === 'drive' && driveFolder?.id) candidates.push(scanKey('drive', driveFolder.id))
    if (lastSource === 'mihon') candidates.push(scanKey('drive', 'sondra-lesen'))

    // Fallback order if no last source was recorded yet.
    if (deviceFolder?.name) {
      const k = scanKey('device', deviceFolder.name)
      if (!candidates.includes(k)) candidates.push(k)
    }
    if (driveFolder?.id) {
      const k = scanKey('drive', driveFolder.id)
      if (!candidates.includes(k)) candidates.push(k)
    }
    const mihonKey = scanKey('drive', 'sondra-lesen')
    if (!candidates.includes(mihonKey)) candidates.push(mihonKey)

    for (const key of candidates) {
      const scan = await keptScan(key)
      if (!scan || scan.paths.length === 0) continue
      const stamp = `${key}@${scan.at}`
      if (cachedScanResult?.stamp === stamp) return cachedScanResult.series
      const built = buildLibrary(scan.paths)
      const series: LesenScanSeriesLike[] = built.series.map((entry) => ({
        id: entry.id,
        title: entry.title,
        chapterTitles: entry.chapters.map((chapter) => chapter.title),
        source: entry.source,
      }))
      cachedScanResult = { stamp, series }
      return series
    }
  } catch {
    // IndexedDB unavailable or empty: fall back to remembered titles and stands.
  }
  return []
}

async function readStandsSnapshot(): Promise<Record<string, LesenStandLike>> {
  try {
    const { readStands } = await import('../lib/manga')
    return readStands()
  } catch {
    return {}
  }
}

/* -------------------------------------------------------------------------- */
/* Category and item glyphs                                                    */
/* -------------------------------------------------------------------------- */

const PANEL_ICONS: Record<PanelId, ReactNode> = Object.fromEntries(
  PANELS.map((panel) => [panel.id, panel.icon]),
) as Record<PanelId, ReactNode>

const stroke24 = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.9,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const

function settingsGlyph(part: SettingsPartId): ReactNode {
  switch (part) {
    case 'darstellung':
      return <path d="M12 4v1.5M12 18.5V20M4 12h1.5M18.5 12H20M6.3 6.3l1 1M16.7 16.7l1 1M6.3 17.7l1-1M16.7 7.3l1-1M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" {...stroke24} />
    case 'drive':
      return <path d="M7 18h10.5a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.7-1.3A4 4 0 0 0 7 18z" {...stroke24} />
    case 'profile':
      return (
        <g {...stroke24}>
          <circle cx="9.5" cy="9" r="3" />
          <path d="M4.2 19a5.3 5.3 0 0 1 10.6 0M15.8 6.5a2.8 2.8 0 0 1 0 5.2M17.6 14.8a4.5 4.5 0 0 1 2.4 4.2" />
        </g>
      )
    case 'pin':
      return (
        <g {...stroke24}>
          <rect x="5" y="10.5" width="14" height="9.5" rx="2.8" />
          <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
        </g>
      )
    case 'geraete':
      return (
        <g {...stroke24}>
          <rect x="3.5" y="5" width="12" height="9" rx="2" />
          <rect x="14" y="9" width="6.5" height="10.5" rx="1.6" />
          <path d="M6 18h6" />
        </g>
      )
    case 'lesen':
      return <g {...stroke24}>{PAGE_GLYPHS.lesen}</g>
    case 'abspielen':
      return <path d="M9 7.5v9l7.5-4.5z" {...stroke24} />
    case 'ueber':
      return <path d="M12 11v5.5M12 7.6v.2M12 3.8a8.2 8.2 0 1 0 0 16.4 8.2 8.2 0 0 0 0-16.4z" {...stroke24} />
  }
}

function ResultGlyph({ item, selected }: { item: GlobalSearchResult; selected: boolean }) {
  const tone = selected ? 'text-on-ink' : 'text-ink'
  const { action } = item
  if (action.kind === 'merkliste') {
    return (
      <svg viewBox="0 0 24 24" className={`size-[15px] ${tone}`} {...stroke24} aria-hidden>
        {PAGE_GLYPHS.merkliste}
      </svg>
    )
  }
  if (action.kind === 'lesen') {
    return (
      <svg viewBox="0 0 24 24" className={`size-[15px] ${tone}`} {...stroke24} aria-hidden>
        {PAGE_GLYPHS.lesen}
      </svg>
    )
  }
  if (action.kind === 'galerie') {
    return (
      <span className={tone}>
        <ToolIcon>{PANEL_ICONS.gallery}</ToolIcon>
      </span>
    )
  }
  if (action.kind === 'einstellungen') {
    return (
      <svg viewBox="0 0 24 24" className={`size-[15px] ${tone}`} aria-hidden>
        {settingsGlyph(action.part)}
      </svg>
    )
  }
  if (action.kind === 'datei') {
    return (
      <svg viewBox="0 0 16 16" className={`size-[14px] ${tone}`} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden>
        <path d="M4 1.8h5.2L12.5 5v9.2H4z M9 1.8V5h3.5" />
      </svg>
    )
  }
  const icon = ACTION_ICONS[action.actionId] ?? PANEL_ICONS[action.panel]
  return (
    <span className={tone}>
      <ToolIcon>{icon}</ToolIcon>
    </span>
  )
}

/* -------------------------------------------------------------------------- */
/* Component                                                                   */
/* -------------------------------------------------------------------------- */

export function CommandPalette() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const [folders, setFolders] = useState<GalerieSearchFolder[]>(FALLBACK_FOLDERS)
  const [scanSeries, setScanSeries] = useState<LesenScanSeriesLike[]>([])
  const [stands, setStands] = useState<Record<string, LesenStandLike>>({})
  const [rememberedTitles, setRememberedTitles] = useState<string[]>([])

  const inputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const activeRowRef = useRef<HTMLButtonElement>(null)

  const assets = useSession((state) => state.assets)
  const activeId = useSession((state) => state.activeAssetId)
  const setPanel = useSession((state) => state.setPanel)
  const setActiveAsset = useSession((state) => state.setActiveAsset)
  const activeAsset = assets.find((asset) => asset.id === activeId) ?? null

  const merkliste = useMerkView()
  const lesenShows = useLesenShown()
  const prefsMap = useSeriesPrefs((state) => state.map)
  /** Behind the lock no title is found: neither of „Lesen“ (its cached names lie open) nor of the Merkliste. */
  const { hidden, closed, privateHidden } = useVault()
  const noGallery = closed.has('gallery')
  const noSession = closed.has('session')

  /* -- Global shortcut & open event ----------------------------------------- */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen((value) => !value)
      }
    }
    const onOpen = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener(OPEN_PALETTE_EVENT, onOpen)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener(OPEN_PALETTE_EVENT, onOpen)
    }
  }, [])

  /* -- Dialog lifecycle & lightweight offline refresh on open --------------- */
  useEffect(() => {
    const node = dialogRef.current
    if (!node) return
    if (open && !node.open) {
      node.showModal()
      setQuery('')
      setCursor(0)
      requestAnimationFrame(() => inputRef.current?.focus())
    }
    if (!open && node.open) node.close()
  }, [open])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setRememberedTitles(lesenTitles())

    void Promise.all([
      import('../lib/gallery')
        .then((mod) => mod.listFolders())
        .catch(() => FALLBACK_FOLDERS),
      readStandsSnapshot(),
      loadCachedLesenScan(),
    ]).then(([nextFolders, nextStands, nextScan]) => {
      if (cancelled) return
      setFolders(nextFolders.length > 0 ? nextFolders : FALLBACK_FOLDERS)
      setStands(nextStands)
      setScanSeries(nextScan)
    })

    return () => {
      cancelled = true
    }
  }, [open, noGallery, privateHidden])

  /* -- Build searchable Lesen list & run ranked global search --------------- */
  const lesenItems = useMemo(
    () =>
      open && !hidden
        ? collectLesenItems({
            scanSeries,
            titles: rememberedTitles,
            prefsMap,
            stands,
            standPrefix: standPrefix(),
            isVisible: lesenShows,
          })
        : [],
    [open, hidden, scanSeries, rememberedTitles, prefsMap, stands, lesenShows],
  )

  const output = useMemo(
    () =>
      open
        ? searchGlobal(query, {
            merkliste,
            lesen: lesenItems,
            galerie: noGallery ? [] : folders.filter((folder) => !(folder as { closed?: boolean }).closed),
            files: noSession ? [] : assets,
            activeFileId: activeId,
            activeFileKind: activeAsset?.kind ?? null,
          })
        : EMPTY_SEARCH_OUTPUT,
    [open, query, merkliste, lesenItems, folders, assets, activeId, activeAsset, noGallery, noSession],
  )

  useEffect(() => {
    setCursor(0)
  }, [query])

  const safeCursor = output.flat.length > 0 ? Math.min(cursor, output.flat.length - 1) : 0
  const activeOptionId = output.flat[safeCursor] ? `sondra-search-opt-${safeCursor}` : undefined

  useEffect(() => {
    if (!open) return
    activeRowRef.current?.scrollIntoView({ block: 'nearest' })
  }, [open, safeCursor])

  const closePalette = () => {
    dialogRef.current?.close()
    setOpen(false)
    setQuery('')
    setCursor(0)
  }

  const choose = (index: number) => {
    const item = output.flat[index]
    if (!item) return
    haptic('tick')
    // Close this dialog before opening another modal (Settings or ShortcutHelp) so top-layer focus stays clean.
    closePalette()

    const { action } = item
    switch (action.kind) {
      case 'merkliste':
        requestOpenSeries(action.itemId)
        setPanel('merkliste')
        break
      case 'lesen': {
        const detail = { title: action.title, seriesId: action.seriesId }
        try {
          sessionStorage.setItem(OPEN_LESEN_STORAGE_KEY, JSON.stringify(detail))
        } catch {
          // Storage blocked: the custom event still reaches an already mounted LesenPanel.
        }
        setPanel('reader')
        window.dispatchEvent(new CustomEvent(OPEN_LESEN_EVENT, { detail }))
        break
      }
      case 'galerie': {
        try {
          sessionStorage.setItem(OPEN_GALERIE_STORAGE_KEY, action.folderId)
        } catch {
          // Storage blocked: the custom event still reaches an already mounted GalleryPanel.
        }
        setPanel('gallery')
        window.dispatchEvent(new CustomEvent(OPEN_GALERIE_EVENT, { detail: { folderId: action.folderId } }))
        break
      }
      case 'einstellungen':
        openSettings(action.part)
        break
      case 'datei':
        setActiveAsset(action.assetId)
        break
      case 'werkzeug':
        if (action.actionId === 'shortcuts') {
          window.dispatchEvent(new Event('sondra:tastenkuerzel'))
        } else {
          setPanel(action.panel)
        }
        break
    }
  }

  // Track flat index while iterating groups so keyboard and click indices match `output.flat`.
  let runningIndex = 0

  return (
    <dialog
      ref={dialogRef}
      data-command-palette
      data-open={open ? 'true' : 'false'}
      aria-label="Schnellsuche"
      onClose={() => {
        setOpen(false)
        setQuery('')
        setCursor(0)
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) closePalette()
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown') {
          event.preventDefault()
          if (output.flat.length > 0) setCursor((value) => Math.min(output.flat.length - 1, value + 1))
        } else if (event.key === 'ArrowUp') {
          event.preventDefault()
          if (output.flat.length > 0) setCursor((value) => Math.max(0, value - 1))
        } else if (event.key === 'Home') {
          if (output.flat.length > 0 && document.activeElement !== inputRef.current) {
            event.preventDefault()
            setCursor(0)
          }
        } else if (event.key === 'End') {
          if (output.flat.length > 0 && document.activeElement !== inputRef.current) {
            event.preventDefault()
            setCursor(output.flat.length - 1)
          }
        } else if (event.key === 'Enter') {
          if (output.flat.length > 0) {
            event.preventDefault()
            choose(safeCursor)
          }
        } else if (event.key === 'Escape') {
          event.preventDefault()
          closePalette()
        }
      }}
      className="m-auto w-[min(680px,calc(100vw-20px))] overflow-hidden rounded-card bg-canvas p-0 text-prose ring-1 ring-line backdrop:bg-ink/45"
    >
      {open ? (
        <div className="part-in flex max-h-[min(80dvh,640px)] flex-col">
        {/* Search header */}
        <div className="flex items-center gap-[10px] border-b border-line bg-panel-soft/60 px-[14px] py-[12px] sm:gap-[12px] sm:px-[18px] sm:py-[14px]">
          <ShapeMark shape="squircle" tint="bg-panel-mid" className="size-[34px]">
            <svg
              viewBox="0 0 16 16"
              className="size-[16px] text-ink"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              aria-hidden
            >
              <circle cx="7" cy="7" r="4.4" />
              <path d="M10.4 10.4L14 14" />
            </svg>
          </ShapeMark>
          <input
            ref={inputRef}
            type="search"
            data-search-input
            role="combobox"
            aria-expanded={open}
            aria-controls="sondra-search-list"
            aria-activedescendant={activeOptionId}
            aria-autocomplete="list"
            aria-label="In Sondra suchen"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Serien, Manga, Galerie, Einstellungen oder Werkzeuge …"
            className="min-w-0 flex-1 border-0 bg-transparent text-body text-ink outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
          />
          {query.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setQuery('')
                inputRef.current?.focus()
              }}
              aria-label="Suche leeren"
              className="press flex h-[32px] shrink-0 items-center justify-center rounded-pill bg-canvas px-[10px] text-small text-prose hover:bg-panel-mid hover:text-ink"
            >
              Leeren
            </button>
          ) : null}
          <button
            type="button"
            onClick={closePalette}
            aria-label="Schliessen"
            className="press flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-nav bg-canvas text-ink hover:bg-panel-mid sm:h-[28px] sm:w-auto sm:rounded-pill sm:px-[10px]"
          >
            <span className="hidden font-mono text-micro text-muted sm:inline">Esc</span>
            <svg viewBox="0 0 16 16" className="size-[15px] sm:hidden" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>

        {/* Results */}
        <div
          id="sondra-search-list"
          role="listbox"
          aria-label="Suchergebnisse"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-[10px] py-[10px] pb-[max(12px,var(--edge-bottom))] sm:px-[14px]"
        >
          {output.flat.length === 0 ? (
            <div data-search-empty className="flex flex-col gap-[12px] rounded-card bg-panel-soft p-[16px]">
              <div className="flex items-start gap-[10px]">
                <ShapeMark shape="gem" tint="bg-panel-mid" className="mt-[2px] size-[26px]">
                  <span className="value text-micro font-semibold text-ink">?</span>
                </ShapeMark>
                <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
                  <p className="m-0 text-small font-semibold text-ink">
                    Nichts gefunden für „{query.trim()}“
                  </p>
                  <p className="m-0 text-small text-prose">
                    Suchen Sie nach einem Titel, einem Galerie-Ordner, einer Einstellung oder dem gewünschten Ergebnis:
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-[6px]">
                {SUGGESTIONS.map((example) => (
                  <button
                    key={example}
                    type="button"
                    onClick={() => {
                      setQuery(example)
                      inputRef.current?.focus()
                    }}
                    className="press rounded-pill bg-canvas px-[11px] py-[5px] text-small text-ink hover:bg-panel-mid"
                  >
                    {example}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-[10px]">
              {output.groups.map((group) => (
                <section key={group.category} data-search-group={group.category} aria-label={group.label}>
                  <div className="flex items-center gap-[8px] px-[10px] pb-[5px] pt-[4px]">
                    <ShapeMark shape={group.shape} tint="bg-ink" className="size-[10px]" />
                    <span className="text-micro font-semibold uppercase tracking-[0.06em] text-muted">
                      {group.label}
                    </span>
                    {!output.isQuickPick ? (
                      <span className="value text-micro text-muted">{group.items.length}</span>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-[2px]">
                    {group.items.map((item) => {
                      const index = runningIndex++
                      const selected = index === safeCursor
                      return (
                        <button
                          key={item.id}
                          id={`sondra-search-opt-${index}`}
                          ref={selected ? activeRowRef : undefined}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          data-search-result={item.id}
                          data-search-category={item.category}
                          onPointerMove={(event) => {
                            if (event.pointerType === 'mouse' && safeCursor !== index) setCursor(index)
                          }}
                          onClick={() => choose(index)}
                          className={`press group flex min-h-[46px] w-full items-center gap-[12px] rounded-card px-[10px] py-[8px] text-left transition-colors duration-[var(--dur-fast)] motion-reduce:transition-none ${
                            selected ? 'bg-ink text-on-ink' : 'text-ink hover:bg-panel-soft'
                          } ${item.dimmed && !selected ? 'opacity-60' : ''}`}
                        >
                          <ShapeMark
                            shape={item.shape}
                            tint={selected ? 'bg-on-ink/18' : 'bg-panel-soft group-hover:bg-panel-mid'}
                            className="size-[32px]"
                          >
                            <ResultGlyph item={item} selected={selected} />
                          </ShapeMark>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-small font-semibold leading-[1.3]">
                              {item.title}
                            </span>
                            <span
                              className={`block truncate text-small leading-[1.35] ${
                                selected ? 'text-on-ink/80' : 'text-prose'
                              }`}
                            >
                              {item.subtitle}
                            </span>
                          </span>
                          {item.badge ? (
                            <span
                              className={`value shrink-0 rounded-pill px-[8px] py-[2px] text-micro ${
                                selected ? 'bg-on-ink/18 text-on-ink' : 'bg-panel-soft text-prose'
                              }`}
                            >
                              {item.badge}
                            </span>
                          ) : null}
                          {selected ? (
                            <span
                              aria-hidden
                              className="hidden shrink-0 rounded-pill bg-on-ink/20 px-[7px] py-[2px] font-mono text-micro text-on-ink sm:inline-flex"
                            >
                              ↵
                            </span>
                          ) : null}
                        </button>
                      )
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>

        {/* Keyboard legend on desktop */}
        <div className="hidden items-center justify-between gap-[12px] border-t border-line bg-panel-soft/45 px-[18px] py-[9px] text-micro text-muted sm:flex">
          <span className="flex items-center gap-[12px]">
            <span>
              <kbd className="rounded-pill bg-canvas px-[6px] py-[1px] font-mono text-ink">↑↓</kbd> Auswählen
            </span>
            <span>
              <kbd className="rounded-pill bg-canvas px-[6px] py-[1px] font-mono text-ink">↵</kbd> Öffnen
            </span>
            <span>
              <kbd className="rounded-pill bg-canvas px-[6px] py-[1px] font-mono text-ink">Esc</kbd> Schliessen
            </span>
          </span>
          <span className="value">
            {output.isQuickPick ? 'Schnellauswahl' : `${output.flat.length} Treffer`}
          </span>
        </div>
        </div>
      ) : null}
    </dialog>
  )
}
