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
import { useEffect, useMemo, useState } from 'react'

import '../lib/galleryDrive'
import { listFolders, listItems, SCREENSHOTS, type GalleryFolder, type GalleryItem } from '../lib/gallery'
import { coverFromFile, updateMerkItem } from '../lib/merkliste'
import { displayName, lesenTitles, prefsOf, setSeriesPrefs, useSeriesPrefs } from '../lib/mangaSeries'
import { seriesKey } from '../lib/manga'
import { GalleryThumb } from './GalleryThumb'
import { Button, Dialog, TextInput } from './ui/primitives'
import { useVault } from '../lib/useVault'
import { Locked } from './VaultGate'

/** A gallery picture as a cover: made small like a cover from a file. */
export async function coverFromGallery(item: GalleryItem): Promise<string> {
  const blob = await item.blob()
  return coverFromFile(new File([blob], item.name.split('/').pop() ?? 'Bild', { type: blob.type || 'image/png' }))
}

export function GalleryPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (cover: string) => void }) {
  const { closed, privateHidden } = useVault()
  const shut = closed.has('gallery')
  const [folders, setFolders] = useState<GalleryFolder[]>([])
  const [current, setCurrent] = useState(SCREENSHOTS)
  const [items, setItems] = useState<GalleryItem[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open || shut) return
    void listFolders().then((list) => setFolders(list.filter((folder) => !folder.closed)))
  }, [open, shut, privateHidden])
  const folder = folders.find((entry) => entry.id === current) ?? folders[0] ?? null
  useEffect(() => {
    if (!open || !folder) return
    let live = true
    setItems(null)
    void listItems(folder)
      .then((list) => live && setItems(list))
      .catch(() => live && setItems([]))
    return () => {
      live = false
    }
  }, [open, folder])

  const pick = async (item: GalleryItem) => {
    setBusy(true)
    setProblem(null)
    try {
      onPick(await coverFromGallery(item))
      onClose()
    } catch {
      setProblem('Dieses Bild liess sich nicht lesen.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Cover aus der Galerie" size="lg">
      <div className="flex flex-col gap-[16px]">
        {shut ? <Locked area="gallery" ask /> : null}
        <div hidden={shut} role="tablist" aria-label="Ordner der Galerie" className="flex flex-wrap gap-[8px]">
          {folders.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={entry.id === folder?.id}
              onClick={() => setCurrent(entry.id)}
              className={`press rounded-pill px-[12px] py-[6px] text-small ${entry.id === folder?.id ? 'bg-ink font-semibold text-on-ink' : 'text-prose ring-1 ring-inset ring-line hover:bg-panel-soft hover:text-ink'}`}
            >
              {entry.name}
            </button>
          ))}
        </div>
        {problem ? (
          <p role="alert" className="m-0 text-small font-medium text-ink">
            ! {problem}
          </p>
        ) : null}
        {busy ? (
          <p role="status" className="m-0 text-small text-prose">
            Wird als Cover übernommen …
          </p>
        ) : null}
        {shut ? null : items === null ? (
          <p role="status" className="m-0 text-small text-prose">
            Lädt …
          </p>
        ) : items.length === 0 ? (
          <p className="m-0 text-body text-prose">In diesem Ordner liegen keine Bilder. Im Reiter „Galerie“ lassen sich Bilder und Ordner hinzufügen.</p>
        ) : (
          <ul className="m-0 grid max-h-[60vh] list-none grid-cols-3 gap-x-[10px] gap-y-[14px] overflow-y-auto p-0 sm:grid-cols-4 lg:grid-cols-5">
            {items.map((item) => (
              <li key={item.id} className="min-w-0 max-w-none">
                <GalleryThumb item={item} label={`${item.name} als Cover nehmen`} onOpen={() => void pick(item)} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  )
}

/** Where a picture of the gallery can become the cover: a series of „Lesen“ or an entry of the Merkliste. */
export function CoverTarget({ item, open, onClose, onDone }: { item: GalleryItem; open: boolean; onClose: () => void; onDone: (text: string) => void }) {
  const merk = useMerkView()
  const { hidden } = useVault()
  const prefsMap = useSeriesPrefs((state) => state.map)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  // The series of the library (remembered by name) and any that has settings; the one the picture came from first.
  const fromTitle = item.from?.split(' · ')[0]?.trim() ?? ''
  const lesen = useMemo(() => {
    const known = new Map<string, string>()
    for (const title of lesenTitles()) known.set(seriesKey(title), title)
    for (const [key, prefs] of Object.entries(prefsMap)) if (!known.has(key) && prefs.name) known.set(key, prefs.name)
    const list = [...known.values()].map((title) => ({ title, name: displayName(title, prefsOf(title, prefsMap)) }))
    return list.sort((a, b) => (seriesKey(a.title) === seriesKey(fromTitle) ? -1 : seriesKey(b.title) === seriesKey(fromTitle) ? 1 : a.name.localeCompare(b.name, 'de')))
  }, [prefsMap, fromTitle])
  const needle = query.trim().toLowerCase()
  const lesenShown = lesen.filter((entry) => !needle || entry.name.toLowerCase().includes(needle)).slice(0, 60)
  const merkShown = merk.filter((entry) => !needle || (entry.title || '').toLowerCase().includes(needle)).slice(0, 60)

  const use = async (target: { kind: 'lesen'; title: string; name: string } | { kind: 'merk'; id: string; name: string }) => {
    setBusy(true)
    setProblem(null)
    try {
      const cover = await coverFromGallery(item)
      if (target.kind === 'lesen') setSeriesPrefs(target.title, { cover, coverFrame: undefined })
      else updateMerkItem(target.id, { cover, coverFrame: undefined })
      onDone(`Ist jetzt das Cover von „${target.name}“ (${target.kind === 'lesen' ? 'Lesen' : 'Merkliste'}).`)
      onClose()
    } catch {
      setProblem('Dieses Bild liess sich nicht als Cover übernehmen.')
    } finally {
      setBusy(false)
    }
  }

  const row = 'press flex w-full items-center justify-between gap-[12px] rounded-nav px-[10px] py-[8px] text-left text-small text-ink hover:bg-panel-soft disabled:opacity-40'
  return (
    <Dialog open={open} onClose={onClose} title="Als Cover verwenden" size="md">
      {hidden ? <Locked what="Diese Auswahl" /> : (
      <div className="flex flex-col gap-[14px]">
        <TextInput type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Serie suchen" aria-label="Serie suchen" className="font-sans" />
        {problem ? (
          <p role="alert" className="m-0 text-small font-medium text-ink">
            ! {problem}
          </p>
        ) : null}
        <section aria-label="Lesen" className="flex flex-col gap-[4px]">
          <h3 className="m-0 text-small font-semibold text-prose">Lesen</h3>
          {lesenShown.length === 0 ? (
            <p className="m-0 text-small text-prose">{lesen.length === 0 ? 'Noch keine Serie — öffnen Sie einmal „Lesen“ mit Ihrem Ordner.' : 'Nichts gefunden.'}</p>
          ) : (
            <ul className="m-0 flex max-h-[30vh] list-none flex-col overflow-y-auto p-0">
              {lesenShown.map((entry) => (
                <li key={entry.title} className="max-w-none">
                  <button type="button" disabled={busy} className={row} onClick={() => void use({ kind: 'lesen', title: entry.title, name: entry.name })}>
                    <span className="truncate">{entry.name}</span>
                    {seriesKey(entry.title) === seriesKey(fromTitle) ? <span className="shrink-0 text-micro text-prose">Bild stammt von hier</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-label="Merkliste" className="flex flex-col gap-[4px] border-t border-line pt-[10px]">
          <h3 className="m-0 text-small font-semibold text-prose">Merkliste</h3>
          {merkShown.length === 0 ? (
            <p className="m-0 text-small text-prose">{merk.length === 0 ? 'Die Merkliste ist leer.' : 'Nichts gefunden.'}</p>
          ) : (
            <ul className="m-0 flex max-h-[30vh] list-none flex-col overflow-y-auto p-0">
              {merkShown.map((entry) => (
                <li key={entry.id} className="max-w-none">
                  <button type="button" disabled={busy} className={row} onClick={() => void use({ kind: 'merk', id: entry.id, name: entry.title || 'Ohne Namen' })}>
                    <span className="truncate">{entry.title || 'Ohne Namen'}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="flex justify-end">
          <Button variant="quiet" size="sm" onClick={onClose}>
            Abbrechen
          </Button>
        </div>
      </div>
      )}
    </Dialog>
  )
}
