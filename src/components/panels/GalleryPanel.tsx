/**
 * „Galerie“ (`#galerie`, `lib/gallery.ts`): pictures in folders that show as
 * tabs. „Screenshots“ is always the first — the reader puts what it captures
 * there. Others are made here, or are folders of this device added to read
 * from (as many as one likes, each a tab, its subfolders included): kept and
 * offered again where the browser can keep a folder (Edge, Chrome, the Windows
 * app), copied in once where it cannot (Firefox, Safari, the Android app).
 *
 * A picture opens in a viewer: through the folder with the arrows, saved to
 * the device or to Drive, moved, deleted — and „Als Cover verwenden“ for a
 * series of „Lesen“ or an entry of the Merkliste.
 */

import { useCallback, useEffect, useRef, useState } from 'react'

import {
  addDeviceFolder,
  createFolder,
  folderReadable,
  importImages,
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
} from '../../lib/gallery'
import { saveBytes } from '../../lib/download'
import { saveResultToDrive } from '../../lib/googleDrive'
import { CoverTarget } from '../GalleryPicker'
import { GalleryThumb, useObjectUrl } from '../GalleryThumb'
import { MenuItem, MoreMenu } from '../MerkParts'
import { Button, Card, Dialog, TextInput } from '../ui/primitives'

type PickerWindow = Window & { showDirectoryPicker?: (options?: { mode?: 'read' }) => Promise<FileSystemDirectoryHandleLike> }
const canPick = typeof window !== 'undefined' && typeof (window as PickerWindow).showDirectoryPicker === 'function'

const mimeOf = (name: string) => (/\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : /\.gif$/i.test(name) ? 'image/gif' : 'image/jpeg')
const fileName = (item: GalleryItem) => {
  const base = item.name.split('/').pop() ?? item.name
  return /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(base) ? base : `${base}.png`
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
  const [covering, setCovering] = useState(false)
  /** What „Als Cover verwenden“ did, said in the viewer itself. */
  const [said, setSaid] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setBlob(null)
    setAsking(false)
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
  const after = () => {
    onChanged()
    if (items.length <= 1) onClose()
    else onIndex(Math.min(index, items.length - 2))
  }
  const btn = 'press rounded-nav bg-white/10 px-[10px] py-[6px] hover:bg-white/20 disabled:opacity-40'
  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label="Bild ansehen"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (covering) return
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
        <button type="button" disabled={index === 0} onClick={() => go(-1)} className={btn} aria-label="Voriges Bild">
          ‹
        </button>
        <button type="button" disabled={index >= items.length - 1} onClick={() => go(1)} className={btn} aria-label="Nächstes Bild">
          ›
        </button>
        <button type="button" disabled={!blob} onClick={() => setCovering(true)} className={`${btn} font-semibold`}>
          Als Cover verwenden …
        </button>
        <button type="button" disabled={!blob} onClick={() => blob && saveBytes(blob, fileName(item), blob.type || mimeOf(item.name))} className={btn}>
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
          className={btn}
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
              after()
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
              <button
                type="button"
                onClick={async () => {
                  await removeImage(item.id)
                  after()
                }}
                className="press rounded-nav bg-stage-ink px-[10px] py-[6px] font-semibold text-stage"
              >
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
      {said ? (
        <p role="status" className="m-0 px-[max(12px,env(safe-area-inset-left))] pt-[8px] text-small">
          {said}
        </p>
      ) : null}
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-[12px]">{url ? <img src={url} alt={item.name} className="max-h-full max-w-full object-contain" /> : null}</div>
      {covering ? (
        <CoverTarget
          item={item}
          open
          onClose={() => (setCovering(false), window.setTimeout(() => root.current?.focus(), 0))}
          onDone={(text) => (setSaid(text), onNote(text))}
        />
      ) : null}
    </div>
  )
}

export function GalleryPanel() {
  const [folders, setFolders] = useState<GalleryFolder[]>([])
  const [current, setCurrent] = useState<string>(SCREENSHOTS)
  const [items, setItems] = useState<GalleryItem[] | null>(null)
  const [viewing, setViewing] = useState<number | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'new' | 'rename' | 'remove' | null>(null)
  const [name, setName] = useState('')
  const [locked, setLocked] = useState(false)
  const filesInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)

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
    const timer = window.setTimeout(() => setNote(null), 7000)
    return () => window.clearTimeout(timer)
  }, [note])

  /** A folder of this device to read from: kept where the browser can keep one, copied in where it cannot. */
  const addFolder = async () => {
    if (!canPick) {
      folderInput.current?.click()
      return
    }
    try {
      const handle = await (window as PickerWindow).showDirectoryPicker!({ mode: 'read' })
      const made = await addDeviceFolder(handle)
      await reloadFolders()
      setCurrent(made.id)
      setNote(`„${made.name}“ ist jetzt ein Reiter — mit allen Bildern darin, auch in Unterordnern.`)
    } catch {
      // Cancelled.
    }
  }
  const takeFolderFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return
    const first = (list[0] as File & { webkitRelativePath?: string }).webkitRelativePath ?? ''
    const made = await createFolder(first.split('/')[0] || 'Ordner')
    setBusy('Bilder werden übernommen …')
    try {
      const count = await importImages(made.id, Array.from(list), (done) => setBusy(`Bilder werden übernommen … ${done}`))
      await reloadFolders()
      setCurrent(made.id)
      setNote(count > 0 ? `${count} Bilder aus „${made.name}“ übernommen.` : `In „${made.name}“ lagen keine Bilder.`)
    } finally {
      setBusy(null)
    }
  }
  const takeFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return
    const target = folder && folder.kind === 'app' ? folder : (folders[0] ?? null)
    if (!target) return
    setBusy('Bilder werden übernommen …')
    try {
      const count = await importImages(target.id, Array.from(list))
      if (target.id !== folder?.id) setCurrent(target.id)
      else await reloadItems()
      setNote(count > 0 ? `${count} ${count === 1 ? 'Bild' : 'Bilder'} in „${target.name}“.` : 'Das waren keine Bilder.')
    } finally {
      setBusy(null)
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
  const deviceCount = folders.filter((entry) => entry.kind === 'device').length

  return (
    <div className="flex flex-col gap-[24px]">
      <input ref={filesInput} type="file" accept="image/*" multiple className="hidden" aria-hidden tabIndex={-1} onChange={(event) => (void takeFiles(event.target.files), (event.target.value = ''))} />
      <input
        ref={folderInput}
        type="file"
        multiple
        className="hidden"
        aria-hidden
        tabIndex={-1}
        {...({ webkitdirectory: '' } as object)}
        onChange={(event) => (void takeFolderFiles(event.target.files), (event.target.value = ''))}
      />
      <Card tone="cream">
        <div className="mt-[8px] flex flex-wrap items-end justify-between gap-x-[16px] gap-y-[12px]">
          <div className="min-w-0">
            <h2 className="display-md">Galerie</h2>
            <p className="mt-[4px] text-body text-prose">
              Bilder aus dem Leser und aus Ordnern dieses Geräts — jeder Ordner ein Reiter.
              {deviceCount > 0 ? <span className="text-muted"> · {deviceCount === 1 ? 'ein Ordner' : `${deviceCount} Ordner`} vom Gerät</span> : null}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-[8px]">
            <Button size="sm" onClick={() => void addFolder()}>
              Ordner hinzufügen
            </Button>
            <Button size="sm" variant="quiet" onClick={() => filesInput.current?.click()}>
              Bilder hinzufügen
            </Button>
            <MoreMenu>
              <MenuItem
                onClick={() => {
                  setName('')
                  setDialog('new')
                }}
              >
                Neuer leerer Ordner …
              </MenuItem>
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
              title={entry.kind === 'device' ? 'Ordner auf diesem Gerät' : undefined}
              className={`press rounded-pill px-[12px] py-[6px] text-small ${active ? 'bg-ink font-semibold text-on-ink' : 'text-prose ring-1 ring-inset ring-line hover:bg-panel-soft hover:text-ink'}`}
            >
              {entry.name}
              {entry.kind === 'device' ? <span className={active ? 'opacity-80' : 'text-muted'}> · Gerät</span> : null}
            </button>
          )
        })}
      </div>

      {busy || note ? (
        <p role="status" className="m-0 text-small text-prose">
          {busy ?? note}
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
        <p className="m-0 max-w-[52ch] text-body text-prose">
          {folder?.id === SCREENSHOTS
            ? 'Noch nichts aufgenommen. Im Leser nimmt „Bild“ einen Ausschnitt auf, „Ganze Seite“ die ganze Seite — beides landet hier. Mit „Ordner hinzufügen“ liest die Galerie auch Ordner dieses Geräts.'
            : folder?.kind === 'device'
              ? 'In diesem Ordner liegen keine Bilder.'
              : 'Dieser Ordner ist leer. „Bilder hinzufügen“ legt Bilder hier hinein, und aus dem Betrachter lassen sich Bilder hierher verschieben.'}
        </p>
      ) : (
        <>
          <p className="m-0 text-small text-muted">
            {items.length.toLocaleString('de-DE')} {items.length === 1 ? 'Bild' : 'Bilder'}
          </p>
          <ul className="m-0 grid list-none grid-cols-2 gap-x-[12px] gap-y-[16px] p-0 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
            {items.map((item, index) => (
              <li key={item.id} className="cv-tile min-w-0 max-w-none">
                <GalleryThumb item={item} onOpen={() => setViewing(index)} />
              </li>
            ))}
          </ul>
        </>
      )}

      {viewing !== null && items && folder ? (
        <Viewer items={items} index={Math.min(viewing, items.length - 1)} folders={folders} folder={folder} onIndex={setViewing} onClose={() => setViewing(null)} onChanged={() => void reloadItems()} onNote={setNote} />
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
