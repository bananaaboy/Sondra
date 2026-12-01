/**
 * The gallery of „Lesen“ (`lib/gallery.ts`): folders as tabs, the pictures of
 * the chosen one as a grid, a viewer for one picture. „Screenshots“ is always
 * the first tab — it is where the reader puts what it captures.
 */

import { useCallback, useEffect, useRef, useState } from 'react'

import {
  addDeviceFolder,
  createFolder,
  folderReadable,
  listFolders,
  listItems,
  moveImage,
  removeFolder,
  removeImage,
  renameFolder,
  SCREENSHOTS,
  type FileSystemDirectoryHandleLike,
  type GalleryFolder,
  type GalleryItem,
} from '../../../lib/gallery'
import { saveBytes } from '../../../lib/download'
import { saveResultToDrive } from '../../../lib/googleDrive'
import { Button, Card, Dialog, TextInput } from '../../ui/primitives'
import { MenuItem, MoreMenu } from '../../MerkParts'

type PickerWindow = Window & { showDirectoryPicker?: (options?: { mode?: 'read' }) => Promise<FileSystemDirectoryHandleLike> }
const canPick = typeof window !== 'undefined' && typeof (window as PickerWindow).showDirectoryPicker === 'function'

const mimeOf = (name: string) => (/\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : /\.gif$/i.test(name) ? 'image/gif' : 'image/jpeg')
const fileName = (item: GalleryItem) => (/\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(item.name) ? item.name : `${item.name}.png`)

/** A picture's address for as long as it is shown. */
function useObjectUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!blob) {
      setUrl(null)
      return undefined
    }
    const made = URL.createObjectURL(blob)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [blob])
  return url
}

function Thumb({ item, onOpen }: { item: GalleryItem; onOpen: () => void }) {
  const [full, setFull] = useState<Blob | null>(null)
  // A device folder has no stored preview: the file itself is read when the tile is made.
  useEffect(() => {
    if (item.thumb) return
    let live = true
    void item
      .blob()
      .then((blob) => live && setFull(blob))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [item])
  const url = useObjectUrl(item.thumb ?? full)
  return (
    <button type="button" onClick={onOpen} className="press group flex min-w-0 flex-col gap-[6px] text-left" aria-label={`${item.name} ansehen`}>
      <span className="cv-tile block aspect-[3/4] w-full overflow-hidden rounded-card bg-panel-soft">
        {url ? <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" /> : null}
      </span>
      <span className="truncate text-small text-prose group-hover:text-ink">{item.name}</span>
    </button>
  )
}

function Viewer({
  items,
  index,
  folders,
  folder,
  onIndex,
  onClose,
  onChanged,
  onNote,
}: {
  items: GalleryItem[]
  index: number
  folders: GalleryFolder[]
  folder: GalleryFolder
  onIndex: (index: number) => void
  onClose: () => void
  onChanged: () => void
  onNote: (text: string) => void
}) {
  const item = items[index]
  const [blob, setBlob] = useState<Blob | null>(null)
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    let live = true
    setBlob(null)
    void item?.blob().then((value) => live && setBlob(value))
    return () => {
      live = false
    }
  }, [item])
  const url = useObjectUrl(blob)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => root.current?.focus(), [])

  if (!item) return null
  const go = (step: number) => onIndex(Math.min(items.length - 1, Math.max(0, index + step)))
  const editable = folder.kind === 'app'
  const targets = folders.filter((other) => other.kind === 'app' && other.id !== folder.id)
  const remove = async () => {
    await removeImage(item.id)
    setAsking(false)
    onChanged()
    if (items.length <= 1) onClose()
    else onIndex(Math.min(index, items.length - 2))
  }
  const btn = 'press rounded-nav bg-white/10 px-[10px] py-[6px] hover:bg-white/20'
  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label="Bild ansehen"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
        else if (event.key === 'ArrowLeft') go(-1)
        else if (event.key === 'ArrowRight') go(1)
      }}
      className="fixed inset-0 z-50 flex flex-col bg-stage text-stage-ink outline-none"
    >
      <div className="flex flex-wrap items-center gap-[8px] border-b border-white/10 px-[max(12px,env(safe-area-inset-left))] pb-[8px] pt-[max(8px,env(safe-area-inset-top))] text-small">
        <button type="button" onClick={onClose} className={btn}>
          Schließen
        </button>
        <span className="min-w-0 flex-1 truncate" title={item.name}>
          {item.name}
          <span className="opacity-70">
            {' · '}
            {index + 1} von {items.length}
            {item.width && item.height ? ` · ${item.width} × ${item.height}` : ''}
          </span>
        </span>
        <button type="button" disabled={index === 0} onClick={() => go(-1)} className={`${btn} disabled:opacity-40`} aria-label="Voriges Bild">
          ‹
        </button>
        <button type="button" disabled={index >= items.length - 1} onClick={() => go(1)} className={`${btn} disabled:opacity-40`} aria-label="Nächstes Bild">
          ›
        </button>
        <button
          type="button"
          disabled={!blob}
          onClick={() => {
            if (blob) saveBytes(blob, fileName(item), blob.type || mimeOf(item.name))
          }}
          className={`${btn} disabled:opacity-40`}
        >
          Auf Gerät speichern
        </button>
        <button
          type="button"
          disabled={!blob}
          onClick={() => {
            if (!blob) return
            saveResultToDrive({ name: fileName(item), bytes: blob, mime: blob.type || mimeOf(item.name), folder: 'images' })
            onNote('Geht nach Drive (Sondra/Dateien/Bilder).')
          }}
          className={`${btn} disabled:opacity-40`}
        >
          In Drive
        </button>
        {editable && targets.length > 0 ? (
          <select
            aria-label="In einen anderen Ordner verschieben"
            value=""
            onChange={async (event) => {
              const target = event.target.value
              if (!target) return
              await moveImage(item.id, target)
              onChanged()
              if (items.length <= 1) onClose()
              else onIndex(Math.min(index, items.length - 2))
            }}
            className="press rounded-nav bg-white/10 px-[10px] py-[6px] text-stage-ink"
          >
            <option value="">Verschieben …</option>
            {targets.map((target) => (
              <option key={target.id} value={target.id} className="text-black">
                {target.name}
              </option>
            ))}
          </select>
        ) : null}
        {editable ? (
          asking ? (
            <>
              <button type="button" onClick={() => void remove()} className="press rounded-nav bg-stage-ink px-[10px] py-[6px] font-semibold text-stage">
                Wirklich löschen
              </button>
              <button type="button" onClick={() => setAsking(false)} className={btn}>
                Behalten
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setAsking(true)} className={btn}>
              Löschen
            </button>
          )
        ) : null}
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-[12px]">{url ? <img src={url} alt={item.name} className="max-h-full max-w-full object-contain" /> : null}</div>
    </div>
  )
}

export function Gallery({ onBack }: { onBack: () => void }) {
  const [folders, setFolders] = useState<GalleryFolder[]>([])
  const [current, setCurrent] = useState<string>(SCREENSHOTS)
  const [items, setItems] = useState<GalleryItem[] | null>(null)
  const [viewing, setViewing] = useState<number | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'new' | 'rename' | 'remove' | null>(null)
  const [name, setName] = useState('')
  const [locked, setLocked] = useState(false)

  const folder = folders.find((entry) => entry.id === current) ?? folders[0] ?? null

  const reloadFolders = useCallback(async () => setFolders(await listFolders()), [])
  useEffect(() => {
    void reloadFolders()
  }, [reloadFolders])

  const reloadItems = useCallback(async () => {
    if (!folder) return
    setLocked(false)
    if (folder.kind === 'device' && !(await folderReadable(folder, false))) {
      setLocked(true)
      setItems([])
      return
    }
    try {
      setItems(await listItems(folder))
    } catch {
      setItems([])
    }
  }, [folder])
  useEffect(() => {
    setItems(null)
    setViewing(null)
    void reloadItems()
  }, [reloadItems])

  useEffect(() => {
    if (!note) return undefined
    const timer = window.setTimeout(() => setNote(null), 6000)
    return () => window.clearTimeout(timer)
  }, [note])

  const addFromDevice = async () => {
    try {
      const handle = await (window as PickerWindow).showDirectoryPicker!({ mode: 'read' })
      const made = await addDeviceFolder(handle)
      await reloadFolders()
      setCurrent(made.id)
    } catch {
      // Cancelled.
    }
  }
  const confirmName = async () => {
    const value = name.trim()
    if (!value) return
    if (dialog === 'new') {
      const made = await createFolder(value)
      await reloadFolders()
      setCurrent(made.id)
    } else if (dialog === 'rename' && folder) {
      await renameFolder(folder.id, value)
      await reloadFolders()
    }
    setDialog(null)
  }
  const dropFolder = async () => {
    if (!folder) return
    await removeFolder(folder.id)
    setCurrent(SCREENSHOTS)
    await reloadFolders()
    setDialog(null)
  }

  return (
    <div className="flex flex-col gap-[24px]">
      <Card tone="cream">
        <div className="mt-[8px] flex flex-wrap items-end justify-between gap-x-[16px] gap-y-[12px]">
          <div className="min-w-0">
            <h2 className="display-md">Galerie</h2>
            <p className="mt-[4px] text-body text-prose">Bilder aus dem Leser und eigene Ordner — jeder Ordner ein Reiter.</p>
          </div>
          <div className="flex flex-wrap items-center gap-[8px]">
            <Button size="sm" variant="quiet" onClick={onBack}>
              Zurück zu Lesen
            </Button>
            <MoreMenu>
              <MenuItem
                onClick={() => {
                  setName('')
                  setDialog('new')
                }}
              >
                Neuer Ordner …
              </MenuItem>
              {canPick ? <MenuItem onClick={() => void addFromDevice()}>Ordner dieses Geräts hinzufügen …</MenuItem> : null}
              {folder && folder.id !== SCREENSHOTS ? (
                <div className="mt-[4px] flex flex-col gap-[2px] border-t border-line pt-[6px]">
                  {folder.kind === 'app' ? (
                    <MenuItem
                      onClick={() => {
                        setName(folder.name)
                        setDialog('rename')
                      }}
                    >
                      Ordner umbenennen …
                    </MenuItem>
                  ) : null}
                  <MenuItem onClick={() => setDialog('remove')}>{folder.kind === 'device' ? 'Reiter entfernen …' : 'Ordner löschen …'}</MenuItem>
                </div>
              ) : null}
            </MoreMenu>
          </div>
        </div>
      </Card>

      <div role="tablist" aria-label="Ordner der Galerie" className="flex flex-wrap gap-[8px]">
        {folders.map((entry) => {
          const active = entry.id === folder?.id
          return (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setCurrent(entry.id)}
              className={`press rounded-pill px-[12px] py-[6px] text-small ${active ? 'bg-ink font-semibold text-on-ink' : 'text-prose ring-1 ring-inset ring-line hover:bg-panel-soft hover:text-ink'}`}
            >
              {entry.name}
            </button>
          )
        })}
      </div>

      {note ? (
        <p role="status" className="m-0 text-small text-prose">
          {note}
        </p>
      ) : null}

      {locked && folder ? (
        <div className="flex flex-col items-start gap-[8px]">
          <p className="m-0 text-body text-prose">Der Browser hat die Erlaubnis für „{folder.name}“ vergessen.</p>
          <Button
            size="sm"
            onClick={async () => {
              if (await folderReadable(folder, true)) void reloadItems()
            }}
          >
            „{folder.name}“ wieder öffnen
          </Button>
        </div>
      ) : items === null ? (
        <p role="status" className="m-0 text-small text-prose">
          Lädt …
        </p>
      ) : items.length === 0 ? (
        <p className="m-0 max-w-[48ch] text-body text-prose">
          {folder?.id === SCREENSHOTS
            ? 'Noch nichts aufgenommen. Im Leser nimmt „Bild“ einen Ausschnitt auf, „Ganze Seite“ die ganze Seite — beides landet hier.'
            : folder?.kind === 'device'
              ? 'In diesem Ordner liegen keine Bilder.'
              : 'Dieser Ordner ist leer. Bilder lassen sich aus dem Betrachter hierher verschieben.'}
        </p>
      ) : (
        <ul className="m-0 grid list-none grid-cols-2 gap-x-[12px] gap-y-[16px] p-0 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {items.map((item, index) => (
            <li key={item.id} className="min-w-0 max-w-none">
              <Thumb item={item} onOpen={() => setViewing(index)} />
            </li>
          ))}
        </ul>
      )}

      {viewing !== null && items && folder ? (
        <Viewer
          items={items}
          index={Math.min(viewing, items.length - 1)}
          folders={folders}
          folder={folder}
          onIndex={setViewing}
          onClose={() => setViewing(null)}
          onChanged={() => void reloadItems()}
          onNote={setNote}
        />
      ) : null}

      <Dialog open={dialog === 'new' || dialog === 'rename'} onClose={() => setDialog(null)} title={dialog === 'rename' ? 'Ordner umbenennen' : 'Neuer Ordner'} size="md">
        <form
          className="flex flex-col gap-[16px]"
          onSubmit={(event) => {
            event.preventDefault()
            void confirmName()
          }}
        >
          <TextInput value={name} onChange={(event) => setName(event.target.value)} aria-label="Name des Ordners" placeholder="Name" maxLength={60} autoFocus className="font-sans" />
          <div className="flex gap-[8px]">
            <Button type="submit" disabled={!name.trim()}>
              {dialog === 'rename' ? 'Umbenennen' : 'Anlegen'}
            </Button>
            <Button type="button" variant="quiet" onClick={() => setDialog(null)}>
              Abbrechen
            </Button>
          </div>
        </form>
      </Dialog>
      <Dialog open={dialog === 'remove'} onClose={() => setDialog(null)} title={folder?.kind === 'device' ? 'Reiter entfernen' : 'Ordner löschen'} size="md">
        <div className="flex flex-col gap-[16px]">
          <p className="m-0 text-body text-prose">
            {folder?.kind === 'device'
              ? `Der Reiter „${folder?.name}“ verschwindet. Die Dateien im Ordner auf dem Gerät bleiben, wo sie sind.`
              : `Der Ordner „${folder?.name}“ und alle Bilder darin werden gelöscht. Das lässt sich nicht zurücknehmen.`}
          </p>
          <div className="flex gap-[8px]">
            <Button onClick={() => void dropFolder()}>{folder?.kind === 'device' ? 'Reiter entfernen' : 'Endgültig löschen'}</Button>
            <Button variant="quiet" onClick={() => setDialog(null)}>
              Behalten
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  )
}
