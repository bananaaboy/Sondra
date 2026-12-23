/**
 * The Tresor (1.3.10, `lib/tresor.ts`): a folder whose files lie encrypted in Sondra. Put in by choosing, dropping or
 * from „Ordner“; films and music play straight out of it, pictures open here, everything can be taken out again. It
 * asks for the lock's secret of its own; without a lock there is nothing to encrypt for, so the page leads there first.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { sendToPlayer, playerKind, type RemoteMedia } from '../../lib/player'
import { openSafe, putInSafe, removeFromSafe, renameInSafe, safeBlob, saveFromSafe, stopPutting, takeWaiting, useSafe, type SafeFile } from '../../lib/tresor'
import { formatBytes, formatDuration } from '../../lib/format'
import { useVault } from '../../lib/useVault'
import { closePrivate } from '../../lib/vault'
import { useSession } from '../../state/store'
import { Feature, Features, ToolHead } from '../PageHead'
import { ToolIcon } from '../panelMeta'
import { openSettings } from '../Settings'
import { PrivateEntry } from '../VaultGate'
import { Button, Dialog, Notice, Progress, TextInput } from '../ui/primitives'

type Sort = 'added' | 'name' | 'size'
const SORTS: [Sort, string][] = [['added', 'Zuletzt hineingelegt'], ['name', 'Name'], ['size', 'Grösse']]
const kindOf = (file: SafeFile) => (file.type.startsWith('image/') ? 'image' : playerKind(file))
const extension = (name: string) => (/\.([a-z0-9]{1,5})$/i.exec(name)?.[1] ?? 'Datei').toUpperCase()

export function SafePanel() {
  const { set, privateHidden } = useVault()
  return (
    <div className="flex flex-col gap-[24px]">
      {!set ? <NoLock /> : privateHidden ? <Shut /> : <Open />}
    </div>
  )
}

const LINE = 'Ein Ordner, dessen Dateien wirklich verschlüsselt sind — ohne Ihre Sperre öffnet sie niemand, auch nicht mit einer Kopie der Browserdaten.'

function NoLock() {
  return (
    <>
      <ToolHead
        panel="safe"
        title="Tresor"
        line={LINE}
        actions={<Button onClick={() => openSettings('pin')}>Sperre einrichten …</Button>}
      />
      <Features>
        <Feature index={0} title="Verschlüsselt, nicht nur versteckt" icon={<ToolIcon><path d="M3 7h10v7H3zM5.4 7V5.2a2.6 2.6 0 0 1 5.2 0V7" /></ToolIcon>}>
          Dateien, Namen und Vorschauen liegen mit einem Schlüssel verschlossen, den nur Muster, PIN oder Passwort herausgibt. Deshalb braucht es zuerst eine Sperre.
        </Feature>
        <Feature index={1} title="Ansehen ohne herauszunehmen" icon={<ToolIcon><path d="M2 3.4h12v9.2H2zM6.6 5.8l3.6 2.2-3.6 2.2z" /></ToolIcon>}>
          Filme, Musik und Bilder öffnen direkt aus dem Tresor; entschlüsselt wird nur, was gerade gebraucht wird.
        </Feature>
        <Feature index={2} title="Nur auf diesem Gerät" icon={<ToolIcon><path d="M2.5 3h11v7.5h-11zM5.5 13h5M8 10.5V13" /></ToolIcon>}>
          Der Tresor ist keine Sicherung. Wer die Sperre vergisst oder die Browserdaten löscht, verliert ihn.
        </Feature>
      </Features>
    </>
  )
}

function Shut() {
  return (
    <>
      <ToolHead panel="safe" title="Tresor" line="Der Tresor fragt immer selbst, auch wenn Sondra sonst offen ist." />
      <PrivateEntry text="Danach bleibt er offen, bis Sie Sondra sperren, neu laden oder „Schliessen“ drücken." />
    </>
  )
}

function Open() {
  const { files, busy, problem } = useSafe()
  const setPanel = useSession((state) => state.setPanel)
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('added')
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set())
  const [viewing, setViewing] = useState<SafeFile | null>(null)
  const [renaming, setRenaming] = useState<SafeFile | null>(null)
  const [removing, setRemoving] = useState(false)
  const [note, setNote] = useState<{ text: string; failed?: boolean } | null>(null)
  const [saving, setSaving] = useState<{ name: string; value: number } | null>(null)
  const [dragging, setDragging] = useState(false)

  const put = useCallback(async (list: File[]) => {
    if (list.length === 0) return
    setNote(null)
    const count = await putInSafe(list)
    if (count > 0) setNote({ text: `${count === 1 ? `„${list[0].name}“ liegt` : `${count} Dateien liegen`} jetzt im Tresor. Das Original ist noch dort, wo es war — löschen Sie es selbst, wenn es nur noch hier liegen soll.` })
  }, [])
  useEffect(() => {
    void openSafe()
      .then(() => put(takeWaiting()))
      .catch((error) => setNote({ text: error instanceof Error ? error.message : 'Der Tresor liess sich nicht öffnen.', failed: true }))
  }, [put])

  const shown = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('de')
    return [...(files ?? [])]
      .filter((file) => !needle || file.name.toLocaleLowerCase('de').includes(needle))
      .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name, 'de', { numeric: true }) : sort === 'size' ? b.size - a.size : b.added - a.added))
  }, [files, query, sort])
  const picked = shown.filter((file) => chosen.has(file.id))
  const total = (files ?? []).reduce((sum, file) => sum + file.size, 0)

  const toggle = (id: string) =>
    setChosen((now) => {
      const next = new Set(now)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const remote = (file: SafeFile): RemoteMedia => ({ kind: 'safe', id: file.id, name: file.name, size: file.size, type: file.type })
  const open = (file: SafeFile) => {
    const kind = kindOf(file)
    if (kind === 'image') return setViewing(file)
    if (kind) {
      sendToPlayer([remote(file)], true)
      setPanel('player')
      return
    }
    void takeOut([file])
  }
  const takeOut = async (list: SafeFile[]) => {
    setNote(null)
    try {
      let count = 0
      for (const file of list) {
        setSaving({ name: file.name, value: 0 })
        if (!(await saveFromSafe(file, (done) => setSaving({ name: file.name, value: file.size ? done / file.size : 1 })))) break
        count += 1
      }
      if (count > 0) setNote({ text: `${count === 1 ? `„${list[0].name}“ ist` : `${count} Dateien sind`} gespeichert — unverschlüsselt. Im Tresor bleibt die Datei, bis Sie sie dort löschen.` })
    } catch (error) {
      setNote({ text: error instanceof Error ? error.message : 'Das liess sich nicht speichern.', failed: true })
    } finally {
      setSaving(null)
    }
  }

  return (
    <div
      className={`flex flex-col gap-[20px] rounded-card ${dragging ? 'ring-2 ring-ink ring-offset-8 ring-offset-canvas' : ''}`}
      data-safe
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        setDragging(true)
      }}
      onDragLeave={(event) => event.currentTarget.contains(event.relatedTarget as Node | null) || setDragging(false)}
      onDrop={(event) => {
        event.preventDefault()
        event.stopPropagation()
        setDragging(false)
        void put([...event.dataTransfer.files])
      }}
    >
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          void put([...(event.target.files ?? [])])
          event.target.value = ''
        }}
      />
      <ToolHead
        panel="safe"
        title="Tresor"
        line="Offen. Was hier liegt, ist auf diesem Gerät verschlüsselt; sperren oder neu laden schliesst ihn."
        facts={files && files.length > 0 ? [{ value: String(files.length), label: files.length === 1 ? 'Datei' : 'Dateien' }, { value: formatBytes(total), label: 'verschlüsselt' }] : undefined}
        actions={
          <>
            <Button onClick={() => input.current?.click()} disabled={busy !== null}>
              Dateien hineinlegen …
            </Button>
            <Button variant="quiet" onClick={closePrivate}>
              Schliessen
            </Button>
          </>
        }
      />
      {busy ? (
        <div className="flex flex-col gap-[8px]" role="status" data-safe-busy>
          <Progress value={busy.of > 0 ? busy.done / busy.of : 0} label={`Verschlüsselt „${busy.name}“${busy.count > 1 ? ` (${busy.index} von ${busy.count})` : ''}`} />
          <Button size="sm" variant="quiet" className="self-start" onClick={stopPutting}>
            Abbrechen
          </Button>
        </div>
      ) : null}
      {saving ? <Progress value={saving.value} label={`Nimmt „${saving.name}“ heraus`} /> : null}
      {problem ? <Notice tone="error">{problem}</Notice> : null}
      {note ? <Notice tone={note.failed ? 'error' : 'info'}>{note.text}</Notice> : null}

      {files === null ? (
        <p role="status" className="m-0 text-small text-prose">Öffnet den Tresor …</p>
      ) : files.length === 0 ? (
        busy ? null : (
          <div className="flex flex-col items-start gap-[10px] rounded-card bg-panel-soft p-[24px]">
            <p className="m-0 text-body font-semibold text-ink">Noch leer.</p>
            <p className="m-0 max-w-[60ch] text-small text-prose">
              Ziehen Sie Dateien hierher, wählen Sie welche aus oder schicken Sie sie aus dem Reiter „Ordner“. Der Tresor liegt nur auf diesem Gerät und ist keine Sicherung: Wer die Sperre vergisst oder die Browserdaten löscht, verliert ihn.
            </p>
          </div>
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-[10px]">
            {files.length > 5 ? <TextInput type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Im Tresor suchen" aria-label="Im Tresor suchen" className="max-w-[260px] font-sans" /> : null}
            <div role="group" aria-label="Ordnung" className="flex flex-wrap gap-[6px]">
              {SORTS.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={sort === value}
                  onClick={() => setSort(value)}
                  className={`press rounded-pill px-[12px] py-[6px] text-small ${sort === value ? 'bg-ink font-semibold text-on-ink' : 'text-prose ring-1 ring-inset ring-line hover:bg-panel-soft hover:text-ink'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {shown.length === 0 ? <p className="m-0 text-small text-prose">Keine Datei heisst so.</p> : null}
          <ul className="rise-list m-0 grid list-none grid-cols-2 gap-[12px] p-0 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6" data-safe-files>
            {shown.map((file) => (
              <li key={file.id} className="cv-tile relative max-w-none">
                <button
                  type="button"
                  onClick={() => open(file)}
                  className={`press group flex w-full flex-col gap-[8px] rounded-card p-[8px] text-left hover:bg-panel-soft ${chosen.has(file.id) ? 'bg-panel-mid' : ''}`}
                  title={kindOf(file) ? `„${file.name}“ öffnen` : `„${file.name}“ herausnehmen`}
                >
                  <span className="grid aspect-[4/3] w-full place-items-center overflow-hidden rounded-card bg-panel-mid">
                    {file.thumb ? <img src={file.thumb} alt="" className="size-full object-cover" /> : <span className="value text-small text-ink">{extension(file.name)}</span>}
                  </span>
                  <span className="min-w-0">
                    <span className="line-clamp-2 text-small font-medium text-ink [overflow-wrap:anywhere]">{file.name}</span>
                    <span className="value block text-small text-prose">
                      {formatBytes(file.size)}
                      {file.duration ? ` · ${formatDuration(file.duration)}` : ''}
                    </span>
                  </span>
                </button>
                <label className="absolute left-[14px] top-[14px] grid size-[28px] cursor-pointer place-items-center rounded-nav bg-canvas">
                  <input type="checkbox" className="size-[16px] accent-ink" checked={chosen.has(file.id)} onChange={() => toggle(file.id)} aria-label={`„${file.name}“ auswählen`} />
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      {picked.length > 0 ? (
        <div role="region" aria-label="Auswahl" className="dock elevate-lift sticky bottom-[calc(12px+var(--edge-bottom))] z-20 flex flex-wrap items-center gap-[8px] rounded-card bg-raised px-[14px] py-[10px] ring-1 ring-inset ring-rule">
          <span className="mr-auto text-small text-ink">
            <strong>{picked.length} ausgewählt</strong> · <span className="value">{formatBytes(picked.reduce((sum, file) => sum + file.size, 0))}</span>
          </span>
          {picked.some((file) => playerKind(file)) ? (
            <Button
              size="sm"
              onClick={() => {
                sendToPlayer(picked.filter((file) => playerKind(file)).map(remote), true)
                setPanel('player')
              }}
            >
              Abspielen
            </Button>
          ) : null}
          <Button size="sm" variant="quiet" disabled={saving !== null} onClick={() => void takeOut(picked)}>
            Herausnehmen …
          </Button>
          {picked.length === 1 ? (
            <Button size="sm" variant="quiet" onClick={() => setRenaming(picked[0])}>
              Umbenennen …
            </Button>
          ) : null}
          <Button size="sm" variant="quiet" onClick={() => setRemoving(true)}>
            Löschen …
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setChosen(new Set())}>
            Auswahl aufheben
          </Button>
        </div>
      ) : null}

      <Dialog open={removing} onClose={() => setRemoving(false)} title="Aus dem Tresor löschen" size="md">
        <div className="flex flex-col gap-[16px]">
          <p className="m-0 text-body text-prose">
            {picked.length === 1 ? `„${picked[0]?.name}“ wird` : `${picked.length} Dateien werden`} endgültig gelöscht. Einen Papierkorb hat der Tresor nicht.
          </p>
          <div className="flex gap-[10px]">
            <Button
              onClick={() => {
                const ids = picked.map((file) => file.id)
                setRemoving(false)
                setChosen(new Set())
                void removeFromSafe(ids).catch((error) => setNote({ text: error instanceof Error ? error.message : 'Das liess sich nicht löschen.', failed: true }))
              }}
            >
              Endgültig löschen
            </Button>
            <Button variant="quiet" onClick={() => setRemoving(false)}>
              Abbrechen
            </Button>
          </div>
        </div>
      </Dialog>
      <Dialog open={renaming !== null} onClose={() => setRenaming(null)} title="Umbenennen" size="md">
        {renaming ? (
          <form
            className="flex flex-col gap-[14px]"
            onSubmit={(event) => {
              event.preventDefault()
              const name = String(new FormData(event.currentTarget).get('name') ?? '')
              void renameInSafe(renaming.id, name).then(() => setRenaming(null))
            }}
          >
            <TextInput name="name" defaultValue={renaming.name} aria-label="Neuer Name" autoFocus />
            <Button type="submit" className="self-start">
              Übernehmen
            </Button>
          </form>
        ) : null}
      </Dialog>
      <Viewer file={viewing} all={shown.filter((file) => kindOf(file) === 'image')} onShow={setViewing} onClose={() => setViewing(null)} />
    </div>
  )
}

/** A picture out of the Tresor, opened only for as long as it is looked at. */
function Viewer({ file, all, onShow, onClose }: { file: SafeFile | null; all: SafeFile[]; onShow: (file: SafeFile) => void; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setUrl(null)
    setFailed(false)
    if (!file) return undefined
    let made: string | null = null
    let live = true
    safeBlob(file.id).then(
      (blob) => {
        if (!live) return
        made = URL.createObjectURL(blob)
        setUrl(made)
      },
      () => live && setFailed(true),
    )
    return () => {
      live = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [file])
  const at = file ? all.findIndex((entry) => entry.id === file.id) : -1
  const go = (by: number) => all[at + by] && onShow(all[at + by])
  return (
    <Dialog open={file !== null} onClose={onClose} title={file?.name ?? 'Bild'} size="xl">
      <div
        className="flex flex-col gap-[12px]"
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') go(-1)
          if (event.key === 'ArrowRight') go(1)
        }}
      >
        <div className="grid min-h-[240px] place-items-center rounded-card bg-stage">
          {url && !failed ? (
            <img src={url} alt={file?.name ?? ''} className="max-h-[68vh] max-w-full object-contain" onError={() => setFailed(true)} />
          ) : (
            <p role="status" className="m-0 text-small text-stage-ink">{failed ? 'Dieses Bild zeigt der Browser nicht.' : 'Entschlüsselt …'}</p>
          )}
        </div>
        {all.length > 1 ? (
          <div className="flex items-center justify-between gap-[10px]">
            <Button size="sm" variant="quiet" disabled={at <= 0} onClick={() => go(-1)}>
              Zurück
            </Button>
            <span className="value text-small text-prose">
              {at + 1} / {all.length}
            </span>
            <Button size="sm" variant="quiet" disabled={at >= all.length - 1} onClick={() => go(1)}>
              Weiter
            </Button>
          </div>
        ) : null}
      </div>
    </Dialog>
  )
}
