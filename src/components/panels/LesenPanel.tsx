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
import { buildLibrary, isFinished, mangaFromFileList, nextChapter, openChapter, readStands, scanMangaFolder, standKey, type MangaRoot, type Series } from '../../lib/manga'
import { readProblem, rememberDriveFolder, scanDriveFolder, type DriveFolderChoice } from '../../lib/driveRead'
import { rememberMangaFolder, rememberedMangaFolder } from '../../lib/mangaMemory'
import { Button, TextInput } from '../ui/primitives'
import { ComickAccount, ComickSeries } from './reader/ComickTracking'
import { DriveSource } from './reader/DriveSource'
import { MihonImport } from './reader/MihonImport'
import { MangaReader } from './reader/MangaReader'

/** Covers are made two at a time, and only for tiles that are on the screen. */
let coverQueue: Promise<unknown> = Promise.resolve()
let coverRunning = 0
async function limited<T>(job: () => Promise<T>): Promise<T> {
  while (coverRunning >= 2) await coverQueue.catch(() => undefined).then(() => new Promise((resolve) => setTimeout(resolve, 60)))
  coverRunning += 1
  const run = job()
  coverQueue = run.catch(() => undefined)
  try {
    return await run
  } finally {
    coverRunning -= 1
  }
}

function useCover(root: MangaRoot, series: Series): [React.RefObject<HTMLDivElement | null>, string | null] {
  const holder = useRef<HTMLDivElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    const node = holder.current
    if (!node) return
    let live = true
    let made: string | null = null
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        observer.disconnect()
        void limited(async () => {
          try {
            const blob = series.cover ? await root.blob(series.cover) : await (await openChapter(root, series.chapters[0])).load(0)
            if (!live) return
            made = URL.createObjectURL(blob)
            setUrl(made)
          } catch {
            // No picture: the tile keeps its plain face.
          }
        })
      },
      { rootMargin: '300px' },
    )
    observer.observe(node)
    return () => {
      live = false
      observer.disconnect()
      if (made) URL.revokeObjectURL(made)
    }
  }, [root, series])
  return [holder, url]
}

function SeriesTile({ root, series, stands, onOpen }: { root: MangaRoot; series: Series; stands: ReturnType<typeof readStands>; onOpen: () => void }) {
  const [holder, cover] = useCover(root, series)
  const next = nextChapter(series, stands)
  const stand = next ? stands[standKey(series.title, next.title)] : undefined
  const read = series.chapters.filter((chapter) => isFinished(stands[standKey(series.title, chapter.title)])).length
  const sub = stand && !isFinished(stand) ? `${next?.title} · Seite ${stand.page + 1}` : read > 0 ? `${read} von ${series.chapters.length} gelesen` : `${series.chapters.length} Kapitel`
  return (
    <button type="button" onClick={onOpen} className="press group flex min-w-0 flex-col gap-[8px] text-left">
      <div
        ref={holder}
        className="relative aspect-[5/7] w-full overflow-hidden rounded-card bg-panel-soft ring-1 ring-inset ring-line transition-colors duration-[var(--dur-fast)] group-hover:ring-ink"
      >
        {cover ? (
          <img src={cover} alt="" draggable={false} className="size-full object-cover" />
        ) : (
          <span className="absolute inset-0 grid place-items-center px-[10px] text-center text-small text-muted">{series.title}</span>
        )}
        {read > 0 ? (
          <span className="absolute inset-x-0 bottom-0 h-[3px] bg-line">
            <span className="block h-full bg-ink" style={{ width: `${(read / series.chapters.length) * 100}%` }} />
          </span>
        ) : null}
      </div>
      <span className="flex min-w-0 flex-col">
        <span className="line-clamp-2 text-small font-semibold leading-[1.3] text-ink" title={series.title}>
          {series.title}
        </span>
        <span className="truncate text-micro text-prose" title={sub}>
          {sub}
        </span>
        {series.source ? <span className="truncate text-micro text-muted">{series.source}</span> : null}
      </span>
    </button>
  )
}

function SeriesPage({ root, series, onBack, onRead }: { root: MangaRoot; series: Series; onBack: () => void; onRead: (index: number) => void }) {
  const stands = readStands()
  const [holder, cover] = useCover(root, series)
  const next = nextChapter(series, stands)
  const nextIndex = next ? series.chapters.indexOf(next) : 0
  const stand = next ? stands[standKey(series.title, next.title)] : undefined
  return (
    <div className="flex flex-col gap-[20px]">
      <button type="button" onClick={onBack} className="press inline-flex items-center gap-[6px] self-start rounded-nav text-small text-ink hover:underline">
        <svg viewBox="0 0 16 16" aria-hidden className="size-[14px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 3.4L5.4 8 10 12.6" />
        </svg>
        Bibliothek
      </button>
      <div className="flex flex-wrap items-start gap-[20px]">
        <div ref={holder} className="aspect-[5/7] w-[140px] shrink-0 overflow-hidden rounded-card bg-panel-soft ring-1 ring-inset ring-line">
          {cover ? <img src={cover} alt="" draggable={false} className="size-full object-cover" /> : null}
        </div>
        <div className="flex min-w-0 flex-1 basis-[240px] flex-col gap-[8px]">
          <h2 className="m-0 text-subheading font-semibold text-ink">{series.title}</h2>
          <p className="m-0 text-small text-prose">
            {series.chapters.length} Kapitel
            {series.source ? ` · ${series.source}` : ''}
          </p>
          {next ? (
            <div>
              <Button onClick={() => onRead(nextIndex)}>{stand && !isFinished(stand) ? `Weiterlesen: ${next.title}, Seite ${stand.page + 1}` : `Lesen: ${next.title}`}</Button>
            </div>
          ) : null}
        </div>
      </div>
      <ComickSeries series={series} />
      <ol className="m-0 flex max-w-none list-none flex-col border-t border-line p-0">
        {series.chapters.map((chapter, index) => {
          const chapterStand = stands[standKey(series.title, chapter.title)]
          const finished = isFinished(chapterStand)
          return (
            <li key={chapter.id} className="max-w-none border-b border-line">
              <button type="button" onClick={() => onRead(index)} className="press flex w-full min-w-0 items-center gap-[12px] px-[4px] py-[10px] text-left hover:bg-panel-soft">
                <span className={`size-[8px] shrink-0 rounded-pill ${finished ? 'bg-ink' : chapterStand ? 'ring-2 ring-inset ring-ink' : 'ring-1 ring-inset ring-rule'}`} aria-hidden />
                <span className={`min-w-0 flex-1 truncate text-small ${finished ? 'text-muted' : 'text-ink'}`}>{chapter.title}</span>
                <span className="value shrink-0 text-micro text-muted">
                  {finished ? 'gelesen' : chapterStand ? `Seite ${chapterStand.page + 1} von ${chapterStand.total}` : chapter.type === 'cbz' ? 'CBZ' : 'Ordner'}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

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
  const picker = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void rememberedMangaFolder().then(setRemembered)
  }, [])
  // After reading, the places have moved.
  useEffect(() => {
    if (!reading) setStands(readStands())
  }, [reading])

  const library = useMemo(() => (root ? buildLibrary(root.paths, root.name) : null), [root])
  const total = library?.series.reduce((sum, series) => sum + series.chapters.length, 0) ?? 0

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

  const opened = library?.series.find((series) => series.id === openId) ?? null
  const needle = query.trim().toLowerCase()
  const shown = library ? library.series.filter((series) => !needle || `${series.title} ${series.source}`.toLowerCase().includes(needle)) : []
  const lastRead = library
    ? library.series
        .map((series) => ({
          series,
          at: Math.max(0, ...series.chapters.map((chapter) => stands[standKey(series.title, chapter.title)]?.at ?? 0)),
        }))
        .filter((entry) => entry.at > 0)
        .sort((a, b) => b.at - a.at)
        .slice(0, 3)
    : []

  return (
    <div className="flex flex-col gap-[20px]">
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
        <SeriesPage root={root} series={opened} onBack={() => setOpenId(null)} onRead={(start) => setReading({ series: opened, start })} />
      ) : (
        <>
          <header className="flex flex-wrap items-end justify-between gap-x-[16px] gap-y-[10px]">
            <div className="flex min-w-0 flex-col gap-[2px]">
              <h2 className="m-0 text-subheading font-semibold text-ink">Lesen</h2>
              <p className="m-0 text-small text-prose">
                {root && library
                  ? `${source === 'drive' ? 'Drive · ' : ''}${root.name} · ${library.series.length} ${library.series.length === 1 ? 'Serie' : 'Serien'}, ${total} Kapitel`
                  : 'Manga, Manhwa und Comics aus einem Ordner'}
              </p>
            </div>
            {root ? (
              <div className="flex flex-wrap items-center gap-[8px]">
                {library && library.series.length > 11 ? (
                  <TextInput aria-label="Serie suchen" placeholder="Serie suchen" value={query} onChange={(event) => setQuery(event.target.value)} className="w-[200px]!" />
                ) : null}
                <Button size="sm" variant="quiet" disabled={busy !== null} onClick={() => (source === 'drive' ? setRoot(null) : void choose())}>
                  {source === 'drive' ? 'Anderer Ordner oder Quelle' : 'Anderer Ordner'}
                </Button>
              </div>
            ) : null}
          </header>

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

          {!root && !busy ? (
            <div className="grid items-start gap-[16px] lg:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-[12px] rounded-card bg-panel-soft p-[16px]">
                <p className="m-0 text-body font-semibold text-ink">Wählen Sie einen Ordner mit Ihren Kapiteln.</p>
                <p className="m-0 text-small leading-[1.55] text-prose">
                  Sondra liest CBZ-Dateien und Ordner voller Bilder — zum Beispiel die Downloads von Mihon. Die Bibliothek ist, was in dem Ordner liegt; es gibt keine eingebauten Quellen, und nichts
                  wird hochgeladen.
                </p>
                <div className="flex flex-wrap items-center gap-[8px]">
                  <Button onClick={() => void choose()}>Ordner wählen</Button>
                  {remembered ? (
                    <Button variant="quiet" onClick={() => void read(remembered)}>
                      „{remembered.name}“ wieder öffnen
                    </Button>
                  ) : null}
                </div>
                <p className="m-0 text-micro leading-[1.5] text-muted">CBR (RAR) und PDF liest Sondra noch nicht.</p>
              </div>

              <DriveSource busy={busy !== null} onPick={(folder) => void readDrive(folder)} />
            </div>
          ) : null}

          {root && library && library.series.length === 0 && !busy ? (
            <div className="flex max-w-[34em] flex-col gap-[8px] rounded-card bg-panel-soft p-[16px]">
              <p className="m-0 text-body font-semibold text-ink">In „{root.name}“ liegen keine Kapitel.</p>
              <p className="m-0 text-small leading-[1.55] text-prose">
                Gesucht werden .cbz- und .zip-Dateien und Ordner mit Bildern. Bei Mihon wählen Sie den Ordner, der `downloads` und `local` enthält — oder einen dieser beiden selbst.
              </p>
              {library.unsupported > 0 ? (
                <p className="m-0 text-small text-prose">
                  {library.unsupported} {library.unsupported === 1 ? 'Datei' : 'Dateien'} im Format CBR oder PDF liest Sondra noch nicht.
                </p>
              ) : null}
            </div>
          ) : null}

          {root && library && library.series.length > 0 ? (
            <>
              {lastRead.length > 0 && !needle ? (
                <section aria-label="Weiterlesen" className="flex flex-col gap-[10px]">
                  <h3 className="m-0 text-body font-semibold text-ink">Weiterlesen</h3>
                  <div className="flex flex-wrap gap-[8px]">
                    {lastRead.map(({ series }) => {
                      const next = nextChapter(series, stands)
                      const stand = next ? stands[standKey(series.title, next.title)] : undefined
                      return (
                        <button
                          key={series.id}
                          type="button"
                          onClick={() =>
                            next &&
                            setReading({
                              series,
                              start: series.chapters.indexOf(next),
                            })
                          }
                          className="press min-w-0 max-w-[320px] rounded-nav bg-panel-soft px-[12px] py-[8px] text-left ring-1 ring-inset ring-line hover:bg-panel-mid"
                        >
                          <span className="block truncate text-small font-semibold text-ink">{series.title}</span>
                          <span className="block truncate text-micro text-prose">
                            {next?.title}
                            {stand && !isFinished(stand) ? ` · Seite ${stand.page + 1}` : ''}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </section>
              ) : null}
              <div className="grid grid-cols-2 gap-x-[14px] gap-y-[20px] sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {shown.map((series) => (
                  <SeriesTile key={series.id} root={root} series={series} stands={stands} onOpen={() => setOpenId(series.id)} />
                ))}
              </div>
              {shown.length === 0 ? <p className="m-0 text-small text-muted">Keine Serie passt zu „{query}“.</p> : null}
              {library.unsupported > 0 ? (
                <p className="m-0 text-small text-muted">
                  {library.unsupported} {library.unsupported === 1 ? 'Datei' : 'Dateien'} (CBR, PDF …) liest Sondra noch nicht.
                </p>
              ) : null}
              <MihonImport root={root} library={library} onDone={() => setStands(readStands())} />
              <ComickAccount />
              {root.truncated ? <p className="m-0 text-small text-muted">Der Ordner ist sehr gross, es sind nicht alle Dateien erfasst.</p> : null}
            </>
          ) : null}
        </>
      )}
    </div>
  )
}
