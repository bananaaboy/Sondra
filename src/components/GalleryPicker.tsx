/**
 * Gallery pictures as covers.
 *
 * `GalleryPicker`: the gallery in a dialog — folders as pills, the pictures as
 * tiles — for „Aus der Galerie“ in a cover field (Merkliste and „Lesen“).
 * `CoverTarget`: the other way round, from a picture in the gallery — „Als
 * Cover verwenden“ for a series of „Lesen“ or an entry of the Merkliste.
 *
 * Either way the picture is made small as a cover from a file always is
 * (`coverFromFile`) and stored with the series; nothing points back into the
 * gallery, so deleting the picture there leaves the cover, and the cover
 * travels with the list and through Drive like any other.
 */

import { useMerkView } from '../lib/profiles'
import { useEffect, useMemo, useState, type ReactNode } from 'react'

import '../lib/galleryDrive'
import { COMICK_SOURCE } from '../lib/bookList'
import { listFolders, listItems, SCREENSHOTS, type GalleryFolder, type GalleryItem } from '../lib/gallery'
import { haptic } from '../lib/haptics'
import { coverFromFile, updateMerkItem, type CoverFrame, type TileFormat } from '../lib/merkliste'
import { displayName, lesenTitles, prefsOf, setSeriesPrefs, useSeriesPrefs } from '../lib/mangaSeries'
import { seriesKey } from '../lib/manga'
import { useBooks } from '../lib/quellenLibrary'
import { shapeFor } from '../lib/shapes'
import { useVault } from '../lib/useVault'
import type { BulkDone } from './BulkEdit'
import { ratioOf as tileRatio } from './CoverField'
import { CoverImage } from './CoverImage'
import { GalleryThumb, ratioOf, useObjectUrl } from './GalleryThumb'
import { NamePoster } from './MerkParts'
import { EmptyState } from './PageHead'
import { Loading, ShapeLoader, ShapeMark } from './ShapeArt'
import { Button, Dialog, TextInput } from './ui/primitives'
import { Locked } from './VaultGate'

const PICTURE_GLYPH = <path d="M4.5 17.5l4.5-5 3.5 3.5 2.5-2.5 4.5 4M5.5 5.5h13a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1zM15 9.5h.1" />

/** One of a few places to look in; the one shown is filled. */
function Place({ chosen, label, count, onPick, tab = false }: { chosen: boolean; label: string; count?: number; onPick: () => void; tab?: boolean }) {
  return (
    <button
      type="button"
      {...(tab ? { role: 'tab', 'aria-selected': chosen } : { 'aria-pressed': chosen })}
      onClick={onPick}
      className={`press inline-flex min-h-[40px] max-w-full items-center gap-[9px] rounded-pill px-[16px] text-small ${chosen ? 'bg-ink font-semibold text-on-ink' : 'text-ink ring-1 ring-inset ring-rule hover:bg-panel-soft'}`}
    >
      <ShapeMark shape={shapeFor(label)} tint={chosen ? 'bg-on-ink' : 'bg-ink'} className="size-[11px]" />
      <span className="truncate">{label}</span>
      {count === undefined ? null : <span className={`value ${chosen ? '' : 'text-prose'}`}>{count}</span>}
    </button>
  )
}

function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="m-0 text-small font-medium text-ink">
      <span aria-hidden className="mr-[8px] inline-block size-[8px] rounded-pill align-middle ring-2 ring-inset ring-ink" />
      {children}
    </p>
  )
}

/** Over the tile that was pressed, until the picture is made small. */
const Working = () => (
  <span role="status" aria-label="Wird als Cover übernommen …" className="absolute inset-0 z-[2] grid place-items-center rounded-card bg-canvas/80">
    <ShapeLoader size={36} />
  </span>
)

/** A gallery picture as a cover: made small like a cover from a file. */
export async function coverFromGallery(item: GalleryItem): Promise<string> {
  const blob = await item.blob()
  return coverFromFile(new File([blob], item.name.split('/').pop() ?? 'Bild', { type: blob.type || 'image/png' }))
}

/** Pictures drawn at once. */
const PICTURES = 120

export function GalleryPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (cover: string) => void }) {
  const { closed, privateHidden } = useVault()
  const shut = closed.has('gallery')
  const [folders, setFolders] = useState<GalleryFolder[]>([])
  const [current, setCurrent] = useState(SCREENSHOTS)
  const [items, setItems] = useState<GalleryItem[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PICTURES)
  const [, measured] = useState(0)

  useEffect(() => {
    if (!open || shut) return
    void listFolders().then((list) => setFolders(list.filter((folder) => !folder.closed)))
  }, [open, shut, privateHidden])
  const folder = folders.find((entry) => entry.id === current) ?? folders[0] ?? null
  useEffect(() => {
    if (!open || !folder) return
    let live = true
    setItems(null)
    setQuery('')
    setLimit(PICTURES)
    void listItems(folder)
      .then((list) => live && setItems(list))
      .catch(() => live && setItems([]))
    return () => {
      live = false
    }
  }, [open, folder])

  const pick = async (item: GalleryItem) => {
    setBusy(item.id)
    setProblem(null)
    try {
      onPick(await coverFromGallery(item))
      haptic('success')
      onClose()
    } catch {
      setProblem(item.remote ? 'Dieses Bild liegt in Google Drive und liess sich gerade nicht holen.' : 'Dieses Bild liess sich nicht lesen.')
    } finally {
      setBusy(null)
    }
  }

  const needle = query.trim().toLowerCase()
  const shown = (items ?? []).filter((item) => !needle || item.name.toLowerCase().includes(needle) || (item.from ?? '').toLowerCase().includes(needle))
  return (
    <Dialog open={open} onClose={onClose} title="Cover aus der Galerie" size="lg">
      {shut ? (
        <Locked area="gallery" ask />
      ) : (
        <div className="flex flex-col gap-[18px]" data-gallery-picker>
          <div className="flex flex-wrap items-center gap-[8px]">
            <div role="tablist" aria-label="Ordner der Galerie" className="flex min-w-0 flex-wrap gap-[8px]">
              {folders.map((entry) => (
                <Place key={entry.id} tab chosen={entry.id === folder?.id} label={entry.name} onPick={() => setCurrent(entry.id)} />
              ))}
            </div>
            {(items?.length ?? 0) > 12 ? (
              <TextInput type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Bild suchen" aria-label="Bild suchen" className="w-full font-sans sm:ml-auto sm:w-[220px]" />
            ) : null}
          </div>
          {problem ? <Problem>{problem}</Problem> : null}
          {items === null ? (
            <Loading>Lädt die Bilder …</Loading>
          ) : items.length === 0 ? (
            <EmptyState shapes={['clover', 'gem', 'cookie5']} glyph={PICTURE_GLYPH} title="In diesem Ordner liegen keine Bilder.">
              <p className="m-0">Im Reiter „Galerie“ lassen sich Bilder und Ordner hinzufügen.</p>
            </EmptyState>
          ) : shown.length === 0 ? (
            <p className="m-0 text-body text-prose">Kein Bild heisst so.</p>
          ) : (
            // As in the gallery: each picture in its own form, the last row does not stretch.
            <ul className="m-0 flex max-w-none list-none flex-wrap gap-[8px] p-0">
              {shown.slice(0, limit).map((item) => {
                const ratio = Math.min(2.2, Math.max(0.5, ratioOf(item) ?? 0.75))
                return (
                  <li key={item.id} className="relative h-[132px] min-w-0 max-w-none sm:h-[168px]" style={{ flexGrow: ratio, flexBasis: `${Math.round(ratio * 132)}px` }}>
                    <GalleryThumb item={item} flow label={`${item.name} als Cover nehmen`} onRatio={() => measured((count) => count + 1)} onOpen={() => busy === null && void pick(item)} />
                    {busy === item.id ? <Working /> : null}
                  </li>
                )
              })}
              <li aria-hidden className="max-w-none" style={{ flexGrow: 1000, flexBasis: 0, height: 0 }} />
            </ul>
          )}
          {shown.length > limit ? (
            <Button size="sm" variant="quiet" className="self-center" onClick={() => setLimit((count) => count + PICTURES)}>
              Weitere {Math.min(PICTURES, shown.length - limit)} zeigen
            </Button>
          ) : null}
        </div>
      )}
    </Dialog>
  )
}

interface Target {
  key: string
  kind: 'lesen' | 'merk'
  /** The title it is filed under in „Lesen“, the id in „Serien“. */
  id: string
  name: string
  cover?: string
  frame?: CoverFrame
  format?: TileFormat
  origin?: boolean
}
/** Series drawn at once; the search finds the rest. */
const SERIES = 60

/** Where a picture of the gallery can become the cover: a series of „Lesen“ or an entry of the Merkliste. */
export function CoverTarget({ item, open, onClose, onDone }: { item: GalleryItem; open: boolean; onClose: () => void; onDone: (done: BulkDone) => void }) {
  const merk = useMerkView()
  const { hidden, privateHidden } = useVault()
  const prefsMap = useSeriesPrefs((state) => state.map)
  const books = useBooks((state) => state.books)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [limit, setLimit] = useState(SERIES)
  const [picture, setPicture] = useState<Blob | null>(item.thumb)
  useEffect(() => {
    if (item.thumb) return undefined
    let live = true
    item.blob().then(
      (blob) => live && setPicture(blob),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [item])
  const url = useObjectUrl(picture)

  // The series of the library (remembered by name) and any that has settings; the one the picture came from first.
  const fromKey = seriesKey(item.from?.split(' · ')[0]?.trim() ?? '')
  const lesen = useMemo((): Target[] => {
    const known = new Map<string, string>()
    for (const title of lesenTitles()) known.set(seriesKey(title), title)
    for (const [key, prefs] of Object.entries(prefsMap)) if (!known.has(key) && prefs.name) known.set(key, prefs.name)
    // What was copied from Comick has its cover there; another source's picture only the app could fetch.
    const kept = new Map<string, string>()
    for (const book of books) {
      if (!known.has(seriesKey(book.title))) known.set(seriesKey(book.title), book.title)
      if (book.source === COMICK_SOURCE && book.thumbnail) kept.set(seriesKey(book.title), book.thumbnail)
    }
    return [...known.entries()]
      // Locked by itself, a series is named nowhere until it is shown again.
      .filter(([key]) => !(privateHidden && prefsMap[key]?.locked))
      .map(([key, title]): Target => {
        const prefs = prefsOf(title, prefsMap)
        return { key: `lesen:${key}`, kind: 'lesen', id: title, name: displayName(title, prefs), cover: prefs.cover ?? kept.get(key), frame: prefs.cover ? prefs.coverFrame : undefined, format: prefs.format ?? 'manga', origin: Boolean(fromKey) && key === fromKey }
      })
      .sort((a, b) => Number(b.origin) - Number(a.origin) || a.name.localeCompare(b.name, 'de'))
  }, [prefsMap, fromKey, books, privateHidden])
  const serien = useMemo(
    (): Target[] =>
      merk
        .map((entry): Target => ({ key: `merk:${entry.id}`, kind: 'merk', id: entry.id, name: entry.title || 'Ohne Namen', cover: entry.cover, frame: entry.coverFrame, format: entry.tileFormat, origin: Boolean(fromKey) && seriesKey(entry.title) === fromKey }))
        .sort((a, b) => Number(b.origin) - Number(a.origin)),
    [merk, fromKey],
  )
  // Where the picture came from decides: a film's opens at „Serien“ (1.3.18).
  const [where, setWhere] = useState<'lesen' | 'merk'>(() => (serien[0]?.origin && !lesen[0]?.origin ? 'merk' : lesen.length > 0 || serien.length === 0 ? 'lesen' : 'merk'))
  const needle = query.trim().toLowerCase()
  const fits = (entry: Target) => !needle || entry.name.toLowerCase().includes(needle)
  const found = { lesen: lesen.filter(fits), merk: serien.filter(fits) }
  const shown = found[where]

  const use = async (target: Target) => {
    setBusy(target.key)
    setProblem(null)
    try {
      const cover = await coverFromGallery(item)
      const set = (value: { cover?: string; coverFrame?: CoverFrame }) => (target.kind === 'lesen' ? setSeriesPrefs(target.id, value) : updateMerkItem(target.id, value))
      const before = target.kind === 'lesen' ? prefsOf(target.id, prefsMap) : (merk.find((entry) => entry.id === target.id) ?? {})
      set({ cover, coverFrame: undefined })
      haptic('success')
      onDone({ said: `Ist jetzt das Cover von „${target.name}“ (${target.kind === 'lesen' ? 'Lesen' : 'Serien'}).`, undo: () => set({ cover: before.cover, coverFrame: before.coverFrame }) })
      onClose()
    } catch {
      setProblem('Dieses Bild liess sich nicht als Cover übernehmen.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Als Cover verwenden" size="lg">
      {hidden ? (
        <Locked what="Diese Auswahl" />
      ) : (
        <div className="flex flex-col gap-[18px]" data-cover-target>
          <div className="flex items-center gap-[16px]">
            <span className="block aspect-[2/3] w-[64px] shrink-0 overflow-hidden rounded-nav bg-panel-mid sm:w-[84px]">{url ? <img src={url} alt="" className="size-full object-cover" /> : null}</span>
            <div className="flex min-w-0 flex-1 flex-col gap-[12px]">
              <p className="m-0 max-w-[60ch] text-small text-prose sm:text-body">Welche Serie bekommt dieses Bild? In der Galerie bleibt es liegen; den Ausschnitt stellen Sie bei der Serie ein.</p>
              <TextInput type="search" value={query} onChange={(event) => (setQuery(event.target.value), setLimit(SERIES))} placeholder="Serie suchen" aria-label="Serie suchen" className="w-full max-w-[420px] font-sans" enterKeyHint="search" />
            </div>
          </div>
          <div role="group" aria-label="Wo die Serie steht" className="flex flex-wrap gap-[8px]">
            <Place chosen={where === 'lesen'} label="Lesen" count={found.lesen.length} onPick={() => (setWhere('lesen'), setLimit(SERIES))} />
            <Place chosen={where === 'merk'} label="Serien" count={found.merk.length} onPick={() => (setWhere('merk'), setLimit(SERIES))} />
          </div>
          {problem ? <Problem>{problem}</Problem> : null}
          <section aria-label={where === 'lesen' ? 'Lesen' : 'Serien'} className="flex flex-col gap-[14px]">
            {shown.length === 0 ? (
              needle ? (
                <p className="m-0 text-body text-prose">
                  Nichts gefunden.{' '}
                  {found[where === 'lesen' ? 'merk' : 'lesen'].length > 0 ? `Unter „${where === 'lesen' ? 'Serien' : 'Lesen'}“ gibt es Treffer.` : ''}
                </p>
              ) : (
                <EmptyState shapes={['squircle', 'gem', 'cookie7']} glyph={PICTURE_GLYPH} title="Noch keine Serie.">
                  <p className="m-0">{where === 'lesen' ? 'Öffnen Sie einmal „Lesen“ mit Ihrem Ordner, dann stehen Ihre Serien hier.' : 'Was Sie unter „Serien“ hinzufügen, steht hier.'}</p>
                </EmptyState>
              )
            ) : (
              <ul className="m-0 grid max-w-none list-none grid-cols-3 gap-x-[10px] gap-y-[16px] p-0 min-[460px]:grid-cols-4 sm:gap-x-[14px] md:grid-cols-6">
                {shown.slice(0, limit).map((entry) => (
                  <li key={entry.key} className="min-w-0 max-w-none">
                    <button type="button" disabled={busy !== null} onClick={() => void use(entry)} className="press group flex w-full min-w-0 flex-col gap-[6px] text-left" title={entry.name}>
                      <span className="relative block w-full overflow-hidden rounded-card bg-panel-mid group-hover:ring-2 group-hover:ring-ink" style={{ aspectRatio: tileRatio(entry.format) }}>
                        {entry.cover ? <CoverImage src={entry.cover} frame={entry.frame} /> : <NamePoster title={entry.name} />}
                        {busy === entry.key ? <Working /> : null}
                      </span>
                      <span className="line-clamp-2 text-small font-medium leading-snug text-ink">{entry.name}</span>
                      {entry.origin ? <span className="-mt-[3px] text-micro text-prose">Bild stammt von hier</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {shown.length > limit ? (
              <Button size="sm" variant="quiet" className="self-center" onClick={() => setLimit((count) => count + SERIES)}>
                Weitere {Math.min(SERIES, shown.length - limit)} zeigen
              </Button>
            ) : null}
          </section>
        </div>
      )}
    </Dialog>
  )
}
