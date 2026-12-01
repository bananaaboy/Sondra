/**
 * „Lesen“: manga, manhwa and comics from a folder on this device — .cbz files
 * or folders of page images, such as the downloads Mihon keeps. Nothing is
 * built in and nothing is fetched: the library is whatever lies in the folder
 * that was chosen, and empty until one is.
 *
 * The folder is read for names; pages are opened one chapter at a time
 * (`lib/manga.ts`). The reader itself is `reader/MangaReader.tsx`.
 */

import { useEffect, useMemo, useRef, useState } from 'react'

import { allowed, canPickFolder, type DirectoryHandle } from '../../lib/folder'
import { buildLibrary, mangaFromFileList, readStands, scanMangaFolder, standKey, markChapters, seriesKey, unreadCount, type Chapter, type MangaRoot, type Series } from '../../lib/manga'
import { displayName, useSeriesPrefs } from '../../lib/mangaSeries'
import { readProblem, reconnectRead, refreshReadStatus, rememberDriveFolder, rememberedDriveFolder, scanDriveFolder, useDriveRead, type DriveFolderChoice } from '../../lib/driveRead'
import { readLastSource, readView, rememberLastSource, rememberMangaFolder, rememberedMangaFolder, saveView, type LibraryFilter, type LibrarySort } from '../../lib/mangaMemory'
import { MenuItem, MoreMenu } from '../MerkParts'
import { Button, Card, Dialog, Select, TextInput } from '../ui/primitives'
import { ComickAccount } from './reader/ComickTracking'
import { DriveSource } from './reader/DriveSource'
import { MihonImport } from './reader/MihonImport'
import { MangaReader } from './reader/MangaReader'
import { SeriesPage, SeriesTile } from './reader/SeriesParts'

export function LesenPanel() {
  const [root, setRoot] = useState<MangaRoot | null>(null)
  /** Where the library was read from: this device or Drive. */
  const [source, setSource] = useState<'device' | 'drive'>('device')
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [remembered, setRemembered] = useState<DirectoryHandle | null>(null)
  const [query, setQuery] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [reading, setReading] = useState<{
    series: Series
    start: number
  } | null>(null)
  const [stands, setStands] = useState(readStands)
  const [view, setView] = useState(readView)
  /** Opening the folder from last time: until that is settled the empty page would flash. */
  const [starting, setStarting] = useState(true)
  const prefsMap = useSeriesPrefs((state) => state.map)
  const [dialog, setDialog] = useState<'drive' | 'mihon' | 'comick' | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const changeView = (next: Partial<typeof view>) => {
    const merged = { ...view, ...next }
    setView(merged)
    saveView(merged)
  }

  useEffect(() => {
    void rememberedMangaFolder().then(setRemembered)
  }, [])
  // After reading, the places have moved.
  useEffect(() => {
    if (!reading) setStands(readStands())
  }, [reading])

  const library = useMemo(() => (root ? buildLibrary(root.paths, root.name) : null), [root])

  const read = async (handle: DirectoryHandle) => {
    setProblem(null)
    setBusy('Liest den Ordner …')
    try {
      if (!(await allowed(handle, 'read', true))) {
        setProblem('Ohne Erlaubnis kann Sondra den Ordner nicht lesen.')
        return
      }
      const scanned = await scanMangaFolder(handle, {
        onProgress: (names) => setBusy(`Liest den Ordner … ${names.toLocaleString('de-DE')} Dateien`),
      })
      setRoot(scanned)
      setSource('device')
      setOpenId(null)
      rememberLastSource('device')
      void rememberMangaFolder(handle)
      setRemembered(handle)
    } catch (failure) {
      setProblem(failure instanceof DOMException && failure.name === 'AbortError' ? null : 'Der Ordner liess sich nicht lesen.')
    } finally {
      setBusy(null)
    }
  }

  const readDrive = async (folder: DriveFolderChoice) => {
    setProblem(null)
    setBusy('Liest den Ordner in Drive …')
    try {
      const scanned = await scanDriveFolder(folder, {
        onProgress: (names) => setBusy(`Liest den Ordner in Drive … ${names.toLocaleString('de-DE')} Dateien`),
      })
      setRoot(scanned)
      setSource('drive')
      setOpenId(null)
      rememberLastSource('drive')
      rememberDriveFolder(folder)
    } catch (failure) {
      setProblem(failure instanceof DOMException && failure.name === 'AbortError' ? null : readProblem(failure))
    } finally {
      setBusy(null)
    }
  }

  const choose = async () => {
    if (!canPickFolder) return picker.current?.click()
    try {
      const handle = await (
        window as unknown as {
          showDirectoryPicker: (options: { id: string; mode: 'read' }) => Promise<DirectoryHandle>
        }
      ).showDirectoryPicker({ id: 'sondra-lesen', mode: 'read' })
      await read(handle)
    } catch (failure) {
      if (!(failure instanceof DOMException && failure.name === 'AbortError')) setProblem('Der Ordner liess sich nicht öffnen.')
    }
  }

  const fromList = (list: FileList | null) => {
    if (!list || list.length === 0) return
    setProblem(null)
    setRoot(mangaFromFileList(list))
    setSource('device')
    setOpenId(null)
  }

  // Once a folder has been chosen, the page opens it by itself every time: Drive when that was the last
  // source and its sign-in holds (the app, or a lasting one), a folder on this device when the browser
  // still holds its permission. Where the browser asks again (after a restart), one click does it —
  // a permission can only be requested from a click.
  const autoTried = useRef(false)
  useEffect(() => {
    if (autoTried.current) return
    autoTried.current = true
    void (async () => {
      try {
        const handle = await rememberedMangaFolder()
        setRemembered(handle)
        const folder = rememberedDriveFolder()
        const wantsDrive = folder !== null && (readLastSource() === 'drive' || handle === null)
        if (wantsDrive && folder) {
          await refreshReadStatus()
          if (useDriveRead.getState().linked && (await reconnectRead())) await readDrive(folder)
          return
        }
        if (handle && (await allowed(handle, 'read', false))) await read(handle)
      } finally {
        setStarting(false)
      }
    })()
    // Once, when the page opens; `read` and `readDrive` are this render's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const opened = library?.series.find((series) => series.id === openId) ?? null
  const needle = query.trim().toLowerCase()
  const lastAt = (series: Series) => Math.max(0, ...series.chapters.map((chapter) => stands[standKey(series.title, chapter.title)]?.at ?? 0))
  const named = (series: Series) => displayName(series.title, prefsMap[seriesKey(series.title)] ?? {})
  /** Where a series stands: being read, not begun, or read to the end. */
  const stateOf = (series: Series): 'reading' | 'new' | 'done' => {
    const unread = unreadCount(series, stands)
    if (unread === 0) return 'done'
    return unread < series.chapters.length || series.chapters.some((chapter) => stands[standKey(series.title, chapter.title)]) ? 'reading' : 'new'
  }
  const ordered = (list: Series[]) =>
    [...list].sort((a, b) => {
      if (view.sort === 'name') return named(a).localeCompare(named(b), 'de', { numeric: true, sensitivity: 'base' })
      if (view.sort === 'unread') return unreadCount(b, stands) - unreadCount(a, stands) || named(a).localeCompare(named(b), 'de', { numeric: true })
      // Last read first, then the ones never read by name.
      return lastAt(b) - lastAt(a) || named(a).localeCompare(named(b), 'de', { numeric: true, sensitivity: 'base' })
    })
  const all = library ? library.series : []
  const matching = all.filter((series) => !needle || `${named(series)} ${series.title} ${series.source}`.toLowerCase().includes(needle))
  const counts = {
    all: matching.length,
    reading: matching.filter((series) => stateOf(series) === 'reading').length,
    new: matching.filter((series) => stateOf(series) === 'new').length,
    done: matching.filter((series) => stateOf(series) === 'done').length,
    favorite: matching.filter((series) => prefsMap[seriesKey(series.title)]?.favorite).length,
  }
  const GROUPS: { id: 'reading' | 'new' | 'done'; label: string }[] = [
    { id: 'reading', label: 'Am Lesen' },
    { id: 'new', label: 'Neu' },
    { id: 'done', label: 'Gelesen' },
  ]
  const groups = GROUPS.map((group) => ({
    ...group,
    entries: ordered(
      matching.filter((series) => stateOf(series) === group.id && (view.filter === 'all' || view.filter === group.id || (view.filter === 'favorite' && prefsMap[seriesKey(series.title)]?.favorite))),
    ),
  })).filter((group) => group.entries.length > 0)
  const chaptersRead = all.reduce((sum, series) => sum + (series.chapters.length - unreadCount(series, stands)), 0)
  const markNext = (series: Series, chapter: Chapter) => {
    markChapters(series, [chapter], true)
    setStands(readStands())
  }
  const choosing = !root && !busy && !starting

  const folderButtons = (
    <>
      <Button size="sm" disabled={busy !== null} onClick={() => (source === 'drive' ? setRoot(null) : void choose())}>
        {root ? (source === 'drive' ? 'Anderer Ordner' : 'Anderer Ordner') : 'Ordner wählen'}
      </Button>
    </>
  )

  return (
    <div className="flex flex-col gap-[32px]">
      <input
        ref={picker}
        type="file"
        className="hidden"
        multiple
        {...({ webkitdirectory: '' } as object)}
        onChange={(event) => (fromList(event.target.files), (event.target.value = ''))}
        aria-hidden
        tabIndex={-1}
      />
      {reading && root ? <MangaReader root={root} series={reading.series} chapters={reading.series.chapters} start={reading.start} onClose={() => setReading(null)} /> : null}

      {opened && root ? (
        <SeriesPage root={root} series={opened} stands={stands} onStands={() => setStands(readStands())} onBack={() => setOpenId(null)} onRead={(start) => setReading({ series: opened, start })} />
      ) : (
        <>
          <Card tone="cream">
            <div className="mt-[8px] flex flex-wrap items-end justify-between gap-x-[16px] gap-y-[12px]">
              <div className="min-w-0">
                <h2 className="display-md">Lesen</h2>
                {root && library && library.series.length > 0 ? (
                  <p className="mt-[4px] flex flex-wrap items-center gap-x-[8px] gap-y-[4px] text-body text-prose">
                    <span className="font-semibold text-ink">{counts.reading} am Lesen</span>
                    {counts.new > 0 ? <span className="text-muted">· {counts.new} neu</span> : null}
                    <span>
                      · {chaptersRead.toLocaleString('de-DE')} {chaptersRead === 1 ? 'Kapitel' : 'Kapitel'} gelesen
                    </span>
                    <span className="text-muted">
                      · {source === 'drive' ? 'Drive · ' : ''}
                      {root.name}
                    </span>
                  </p>
                ) : (
                  <p className="mt-[4px] text-body text-prose">Manga, Manhwa und Comics aus einem Ordner — mit dem, was Sie schon gelesen haben.</p>
                )}
              </div>
              <div className="flex w-full flex-wrap items-center gap-[8px] sm:w-auto">
                {all.length > 5 ? (
                  <TextInput
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Suchen"
                    aria-label="In der Bibliothek suchen"
                    className="min-w-0 flex-1 font-sans sm:w-[220px] sm:flex-none"
                  />
                ) : null}
                {root ? folderButtons : null}
                <MoreMenu>
                  <MenuItem onClick={() => setDialog('drive')}>Aus Google Drive lesen …</MenuItem>
                  {root && library ? <MenuItem onClick={() => setDialog('mihon')}>Aus Mihon übernehmen …</MenuItem> : null}
                  <MenuItem onClick={() => setDialog('comick')}>Comick …</MenuItem>
                  {all.length > 1 ? (
                    <div className="mt-[4px] flex flex-col items-start gap-[8px] border-t border-line px-[10px] pb-[6px] pt-[10px]">
                      <span className="text-micro font-semibold text-prose">Ordnung</span>
                      <Select value={view.sort} onChange={(event) => changeView({ sort: event.target.value as LibrarySort })} aria-label="Bibliothek ordnen" className="w-full! font-sans text-small">
                        <option value="recent">Zuletzt gelesen</option>
                        <option value="name">Name</option>
                        <option value="unread">Meiste ungelesen</option>
                      </Select>
                    </div>
                  ) : null}
                </MoreMenu>
              </div>
            </div>
          </Card>

          {busy ? (
            <p role="status" className="m-0 text-small text-prose">
              {busy}
            </p>
          ) : null}
          {problem ? (
            <p role="alert" className="m-0 text-small font-medium text-ink">
              <span aria-hidden className="mr-[8px] inline-block size-[8px] rounded-pill align-middle ring-2 ring-inset ring-ink" />
              {problem}
            </p>
          ) : null}

          {choosing ? (
            <div className="grid gap-[24px] border-t border-line pt-[20px] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div className="flex flex-col gap-[12px]">
                <p className="text-subheading text-ink">Welche Mangas lesen Sie?</p>
                <p className="max-w-[60ch] text-small leading-[1.55] text-prose">
                  Wählen Sie den Ordner mit Ihren Kapiteln — CBZ-Dateien oder Ordner voller Bilder, etwa die Downloads von Mihon. Sondra öffnet ihn danach jedes Mal von selbst und merkt sich, was Sie
                  gelesen haben. Es gibt keine eingebauten Quellen, und nichts wird hochgeladen.
                </p>
                <div className="flex flex-wrap items-center gap-[8px]">
                  <Button onClick={() => void choose()}>Ordner wählen</Button>
                  {remembered ? (
                    <Button variant="quiet" onClick={() => void read(remembered)}>
                      „{remembered.name}“ wieder öffnen
                    </Button>
                  ) : null}
                  <Button variant="quiet" onClick={() => setDialog('drive')}>
                    Aus Google Drive …
                  </Button>
                </div>
                <p className="text-micro leading-[1.5] text-muted">CBR (RAR) und PDF liest Sondra noch nicht.</p>
              </div>
            </div>
          ) : null}

          {root && library && library.series.length === 0 && !busy ? (
            <div className="flex max-w-[34em] flex-col gap-[8px] border-t border-line pt-[20px]">
              <p className="text-subheading text-ink">In „{root.name}“ liegen keine Kapitel.</p>
              <p className="text-small leading-[1.55] text-prose">
                Gesucht werden .cbz- und .zip-Dateien und Ordner mit Bildern. Bei Mihon wählen Sie den Ordner, der `downloads` und `local` enthält — oder einen dieser beiden selbst.
              </p>
              {library.unsupported > 0 ? (
                <p className="text-small text-prose">
                  {library.unsupported} {library.unsupported === 1 ? 'Datei' : 'Dateien'} im Format CBR oder PDF liest Sondra noch nicht.
                </p>
              ) : null}
            </div>
          ) : null}

          {root && library && library.series.length > 0 ? (
            <>
              <div className="-mt-[12px] flex flex-col gap-[10px]">
                <div className="flex flex-wrap items-center justify-between gap-x-[16px] gap-y-[8px] border-b border-line pb-[10px] text-small">
                  <div role="radiogroup" aria-label="Stand" className="flex flex-wrap items-center gap-[6px]">
                    {([{ id: 'all', label: 'Alle' }, ...GROUPS, { id: 'favorite', label: 'Favoriten' }] as { id: LibraryFilter; label: string }[]).map((tab) => {
                      const active = view.filter === tab.id
                      const count = counts[tab.id]
                      // A state nobody is in is no filter worth a pill.
                      if (!count && !active) return null
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => changeView({ filter: tab.id })}
                          className={`press flex items-center gap-[6px] rounded-pill px-[12px] py-[5px] text-small font-medium ${
                            active ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-prose ring-1 ring-inset ring-line hover:bg-panel-mid hover:text-ink'
                          }`}
                        >
                          <span>{tab.label}</span>
                          <span className={`value text-micro ${active ? 'text-on-ink/75' : 'text-muted'}`}>{count}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>

              {groups.length === 0 ? (
                <p className="text-small text-prose">{needle ? `Keine Serie passt zu „${query}“.` : 'Keine Serie passt zu dieser Auswahl.'}</p>
              ) : (
                groups.map((group) => (
                  <section key={group.id} aria-label={group.label} className="flex flex-col gap-[14px]">
                    <h3 className="flex items-baseline gap-[10px] border-b border-line pb-[10px] text-subheading text-ink">
                      {group.label}
                      <span className="value text-small text-muted">{group.entries.length}</span>
                    </h3>
                    <div className="rise-list grid grid-cols-[repeat(auto-fill,minmax(136px,1fr))] items-end gap-x-[14px] gap-y-[24px] sm:grid-cols-[repeat(auto-fill,minmax(156px,1fr))] sm:gap-x-[18px]">
                      {group.entries.map((series) => (
                        <SeriesTile key={series.id} root={root} series={series} stands={stands} onOpen={() => setOpenId(series.id)} onMark={(chapter) => markNext(series, chapter)} />
                      ))}
                    </div>
                  </section>
                ))
              )}
              {library.unsupported > 0 ? (
                <p className="m-0 text-small text-muted">
                  {library.unsupported} {library.unsupported === 1 ? 'Datei' : 'Dateien'} (CBR, PDF …) liest Sondra noch nicht.
                </p>
              ) : null}
              {root.truncated ? <p className="m-0 text-small text-muted">Der Ordner ist sehr gross, es sind nicht alle Dateien erfasst.</p> : null}
            </>
          ) : null}
        </>
      )}

      <Dialog open={dialog === 'drive'} onClose={() => setDialog(null)} title="Aus Google Drive lesen" size="md">
        {dialog === 'drive' ? (
          <DriveSource
            busy={busy !== null}
            onPick={(folder) => {
              setDialog(null)
              void readDrive(folder)
            }}
          />
        ) : null}
      </Dialog>
      <Dialog open={dialog === 'mihon'} onClose={() => setDialog(null)} title="Aus Mihon übernehmen" size="md">
        {dialog === 'mihon' && root && library ? <MihonImport root={root} library={library} onDone={() => setStands(readStands())} /> : null}
      </Dialog>
      <Dialog open={dialog === 'comick'} onClose={() => setDialog(null)} title="Comick" size="md">
        {dialog === 'comick' ? <ComickAccount /> : null}
      </Dialog>
    </div>
  )
}
