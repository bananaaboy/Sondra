/**
 * „Quellen“ in „Lesen“ (4.12.2026, Wunsch: „in Android einen extra Untertab …
 * Quellen … die gleiche Quelle wie Mihon hinzufügen und vom Handy aus alle
 * Chapters downloaden über Sondra“; „standardmässig sind keine Quellen gegeben“).
 *
 * Four steps, each a page of its own: the overview (stores, the sources
 * installed, the extensions a store offers), a source's titles, one title with
 * its chapters, and the downloads as a bar at the bottom. What is downloaded
 * lies in Download/Sondra/Mihon in Mihon's layout and comes to the library as
 * „Auf diesem Handy“.
 *
 * Only in the Android app; the app does the work (`lib/quellen.ts`).
 */

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { MoreMenu, MenuItem } from '../../MerkParts'
import { driveLinked, useDrive } from '../../../lib/googleDrive'
import { phoneToDriveOn, sendPhoneChaptersToDrive, setPhoneToDrive } from '../../../lib/mihonDrive'
import { Button, Dialog, Notice, TextInput, Toggle } from '../../ui/primitives'
import {
  languageName,
  pictureUrl,
  problemText,
  QuellenError,
  quellen,
  type QChapter,
  type QInstalled,
  type QJob,
  type QManga,
  type QOffer,
  type QSource,
  type QStatus,
  type QStore,
} from '../../../lib/quellen'

type Screen =
  | { at: 'home' }
  | { at: 'source'; source: QSource }
  | { at: 'manga'; source: QSource; manga: QManga }

const ADULT_KEY = 'sondra:quellen:erwachsene'

export function QuellenView({ onLibrary }: { onLibrary: () => void }) {
  const [status, setStatus] = useState<QStatus | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [screen, setScreen] = useState<Screen>({ at: 'home' })
  const [jobs, setJobs] = useState<QJob[]>([])

  const refresh = useCallback(async () => {
    try {
      const next = await quellen.status()
      setStatus(next)
      setJobs(next.jobs)
      setProblem(null)
    } catch (error) {
      setProblem(problemText(error))
    }
  }, [])

  useEffect(() => {
    void refresh()
    // What came down while this view was closed goes to Drive now; each finished chapter right after.
    void sendPhoneChaptersToDrive().catch(() => undefined)
    return quellen.onJob((job) => {
      if (job.state === 'done') void sendPhoneChaptersToDrive().catch(() => undefined)
      setJobs((list) => {
        const at = list.findIndex((item) => item.id === job.id)
        if (at < 0) return [...list, job]
        const copy = [...list]
        copy[at] = job
        return copy
      })
    })
  }, [refresh])

  if (problem && !status) {
    return (
      <section className="flex flex-col gap-[16px]">
        <h2 className="display-md">Quellen</h2>
        <Notice tone="warn">{problem}</Notice>
        <div>
          <Button size="sm" variant="quiet" onClick={() => void refresh()}>
            Erneut versuchen
          </Button>
        </div>
      </section>
    )
  }
  if (!status) return <p className="text-body text-muted">Quellen werden geladen …</p>

  return (
    <>
      {screen.at === 'home' ? (
        <Overview status={status} onChanged={refresh} onOpen={(source) => setScreen({ at: 'source', source })} />
      ) : screen.at === 'source' ? (
        <SourcePage source={screen.source} onBack={() => setScreen({ at: 'home' })} onOpen={(manga) => setScreen({ at: 'manga', source: screen.source, manga })} />
      ) : (
        <MangaPage source={screen.source} manga={screen.manga} jobs={jobs} onBack={() => setScreen({ at: 'source', source: screen.source })} />
      )}
      <JobsBar jobs={jobs} onLibrary={onLibrary} />
    </>
  )
}

/* -- The overview ---------------------------------------------------------------------------------------- */

function Overview({ status, onChanged, onOpen }: { status: QStatus; onChanged: () => Promise<void>; onOpen: (source: QSource) => void }) {
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<QStore | null>(null)
  const empty = status.stores.length === 0
  const sources = status.installed.flatMap((ext) => ext.sources.filter((s) => s.browsable).map((source) => ({ source, ext })))

  return (
    <section className="flex flex-col gap-[28px]" aria-label="Quellen">
      <header className="flex flex-wrap items-end justify-between gap-x-[16px] gap-y-[12px]">
        <div className="min-w-0">
          <h2 className="display-md">Quellen</h2>
          <p className="mt-[4px] max-w-[60ch] text-body text-prose">
            Erweiterungen wie in Mihon: Titel suchen und Kapitel auf dieses Handy laden. Sie landen in „Download/Sondra/Mihon“ — so, wie Mihon sie ablegt.
          </p>
        </div>
        {!empty ? (
          <div className="flex items-center gap-[8px]">
            <Button size="sm" onClick={() => setAdding(true)}>
              Store hinzufügen
            </Button>
            <MoreMenu>
              {status.stores.map((store) => (
                <MenuItem key={store.indexUrl} onClick={() => setRemoving(store)}>
                  „{store.name}“ entfernen …
                </MenuItem>
              ))}
            </MoreMenu>
          </div>
        ) : null}
      </header>

      <p className="max-w-[70ch] rounded-card bg-panel-cool px-[16px] py-[12px] text-small text-ink">
        Quellen holen Titel und Seiten direkt von den Seiten der Anbieter — diese sehen, was Sie suchen und laden. Erweiterungen laufen in Sondra mit denselben Rechten wie Sondra selbst.
      </p>

      <ToDrive />

      {empty ? <AddStore onAdded={onChanged} first /> : null}

      {sources.length > 0 ? (
        <div className="flex flex-col gap-[12px]">
          <h3 className="text-subheading text-ink">Ihre Quellen</h3>
          <ul className="rise-list grid grid-cols-1 gap-[8px] sm:grid-cols-2 xl:grid-cols-3">
            {sources.map(({ source, ext }) => (
              <li key={source.id}>
                <button
                  type="button"
                  onClick={() => onOpen(source)}
                  className="press flex w-full items-center justify-between gap-[12px] rounded-card bg-panel-soft px-[16px] py-[12px] text-left hover:bg-panel-mid"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-body font-semibold text-ink">{source.name}</span>
                    <span className="block truncate text-small text-prose">
                      {languageName(source.lang)} · {ext.name} <span className="font-mono">{ext.version}</span>
                    </span>
                  </span>
                  <span aria-hidden className="text-muted">
                    ›
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {Object.keys(status.broken).length > 0 ? (
        <Notice tone="warn" title="Nicht geladen">
          {Object.entries(status.broken).map(([pkg, why]) => (
            <span key={pkg} className="block">
              <span className="font-mono">{pkg}</span>: {problemText(new QuellenError(why))}
            </span>
          ))}
        </Notice>
      ) : null}

      {status.stores.map((store) => (
        <Catalogue key={store.indexUrl} store={store} installed={status.installed} onChanged={onChanged} />
      ))}

      <Dialog open={adding} onClose={() => setAdding(false)} title="Store hinzufügen" size="md">
        <AddStore onAdded={async () => (await onChanged(), setAdding(false))} />
      </Dialog>
      <Dialog open={removing !== null} onClose={() => setRemoving(null)} title="Store entfernen" size="md">
        {removing ? (
          <div className="flex flex-col gap-[16px]">
            <p className="text-body text-prose">
              „{removing.name}“ und die Erweiterungen daraus werden entfernt. Geladene Kapitel bleiben in „Download/Sondra/Mihon“.
            </p>
            <div className="flex justify-end gap-[8px]">
              <Button variant="quiet" size="sm" onClick={() => setRemoving(null)}>
                Abbrechen
              </Button>
              <Button
                size="sm"
                onClick={async () => {
                  await quellen.removeStore(removing.indexUrl).catch(() => undefined)
                  setRemoving(null)
                  await onChanged()
                }}
              >
                Entfernen
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </section>
  )
}

/** Chapters from the phone also into „Sondra/Mihon“ in Drive, so the website and the Windows app read them. */
function ToDrive() {
  const linked = useDrive((state) => driveLinked(state))
  const [on, setOn] = useState(phoneToDriveOn)
  if (!linked) {
    return (
      <p className="max-w-[70ch] text-small text-prose">
        Mit Google Drive verbunden (oben „Drive anmelden“), legt Sondra die Kapitel auch in „Sondra/Mihon“ ab — dann liest „Lesen“ sie auf der Website und in der Windows-App, ohne weitere Anmeldung.
      </p>
    )
  }
  return (
    <div className="flex max-w-[70ch] flex-col gap-[6px]">
      <Toggle
        checked={on}
        onChange={(next: boolean) => {
          setOn(next)
          setPhoneToDrive(next)
          if (next) void sendPhoneChaptersToDrive().catch(() => undefined)
        }}
        label="Geladene Kapitel auch in Google Drive ablegen („Sondra/Mihon“)"
      />
      <p className="rounded-card bg-panel-cool px-[14px] py-[10px] text-small text-ink">Dort liest „Lesen“ sie auf der Website und in der Windows-App. Was Sie in Drive speichern, verlässt dieses Gerät.</p>
    </div>
  )
}

/** The way a store comes in: its address, then its key shown before anything is trusted. */
function AddStore({ onAdded, first = false }: { onAdded: () => Promise<void> | void; first?: boolean }) {
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [found, setFound] = useState<{ store: QStore; count: number; nsfw: number } | null>(null)

  const inspect = async (event: FormEvent) => {
    event.preventDefault()
    if (!address.trim()) return
    setBusy(true)
    setProblem(null)
    try {
      setFound(await quellen.inspect(address.trim()))
    } catch (error) {
      setProblem(problemText(error))
    } finally {
      setBusy(false)
    }
  }

  const trust = async () => {
    if (!found) return
    setBusy(true)
    setProblem(null)
    try {
      await quellen.addStore(address.trim(), found.store.signingKey)
      setFound(null)
      setAddress('')
      await onAdded()
    } catch (error) {
      setProblem(problemText(error))
    } finally {
      setBusy(false)
    }
  }

  if (found) {
    return (
      <div className="flex max-w-[64ch] flex-col gap-[14px]" data-store-trust>
        <div>
          <p className="text-subheading text-ink">{found.store.name}</p>
          <p className="text-small text-prose">
            {found.count} Erweiterungen{found.nsfw > 0 ? `, ${found.nsfw} davon für Erwachsene` : ''}
            {found.store.website ? (
              <>
                {' · '}
                <a href={found.store.website} target="_blank" rel="noreferrer" className="underline decoration-rule hover:decoration-ink">
                  {found.store.website.replace(/^https?:\/\//, '')}
                </a>
              </>
            ) : null}
          </p>
        </div>
        <div>
          <p className="text-small text-prose">Schlüssel, mit dem jede Erweiterung daraus signiert sein muss:</p>
          <p className="mt-[4px] break-all font-mono text-small text-ink" data-store-key>
            {found.store.signingKey.match(/.{1,8}/g)?.join(' ')}
          </p>
        </div>
        <p className="text-small text-ink">
          Erweiterungen sind Programme. Sie laufen in Sondra mit denselben Rechten wie Sondra — sie könnten sehen, wo Sie in Sondra angemeldet sind. Fügen Sie nur
          einen Store hinzu, dem Sie vertrauen; Sondra lässt danach nur Erweiterungen mit genau diesem Schlüssel zu.
        </p>
        {problem ? <Notice tone="error">{problem}</Notice> : null}
        <div className="flex flex-wrap gap-[8px]">
          <Button size="sm" disabled={busy} onClick={() => void trust()}>
            {busy ? 'Wird hinzugefügt …' : 'Vertrauen und hinzufügen'}
          </Button>
          <Button size="sm" variant="quiet" disabled={busy} onClick={() => setFound(null)}>
            Abbrechen
          </Button>
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={(event) => void inspect(event)} className="flex max-w-[64ch] flex-col gap-[10px]">
      {first ? (
        <>
          <h3 className="text-subheading text-ink">Noch kein Store</h3>
          <p className="text-body text-prose">
            Sondra bringt keine Quellen mit. Tragen Sie die Adresse eines Stores ein — dieselbe, die Sie in Mihon unter „Erweiterungs-Repos“ eintragen.
          </p>
        </>
      ) : (
        <p className="text-body text-prose">Die Adresse, die Sie in Mihon unter „Erweiterungs-Repos“ eintragen würden.</p>
      )}
      <div className="flex flex-wrap gap-[8px]">
        <TextInput
          type="url"
          inputMode="url"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          placeholder="https://…"
          aria-label="Adresse des Stores"
          className="min-w-0 flex-1 basis-[260px]"
          autoFocus={!first}
        />
        <Button size="sm" type="submit" disabled={busy || !address.trim()}>
          {busy ? 'Wird geprüft …' : 'Prüfen'}
        </Button>
      </div>
      {problem ? <Notice tone="error">{problem}</Notice> : null}
    </form>
  )
}

/** What one store offers: search, languages, installing and updating. */
function Catalogue({ store, installed, onChanged }: { store: QStore; installed: QInstalled[]; onChanged: () => Promise<void> }) {
  const [offers, setOffers] = useState<QOffer[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [lang, setLang] = useState('de')
  const [adult, setAdult] = useState(() => localStorage.getItem(ADULT_KEY) === '1')
  const [working, setWorking] = useState<string | null>(null)
  const [rowProblem, setRowProblem] = useState<{ pkg: string; text: string } | null>(null)

  const load = useCallback(async () => {
    setProblem(null)
    try {
      setOffers(await quellen.catalogue(store.indexUrl))
    } catch (error) {
      setProblem(problemText(error))
    }
  }, [store.indexUrl])

  useEffect(() => {
    void load()
  }, [load])

  const languages = useMemo(() => {
    const counts = new Map<string, number>()
    for (const offer of offers ?? []) counts.set(offer.lang, (counts.get(offer.lang) ?? 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([code]) => code)
  }, [offers])

  const installedBy = new Map(installed.map((ext) => [ext.pkg, ext]))
  const needle = query.trim().toLowerCase()
  const shown = (offers ?? [])
    .filter((offer) => adult || !offer.nsfw)
    .filter((offer) => (needle ? offer.name.toLowerCase().includes(needle) : lang === 'alle' || offer.lang === lang || (lang !== 'all' && offer.lang === 'all')))
    .sort((a, b) => Number(installedBy.has(b.pkg)) - Number(installedBy.has(a.pkg)) || a.name.localeCompare(b.name))

  const install = async (offer: QOffer) => {
    setWorking(offer.pkg)
    setRowProblem(null)
    try {
      await quellen.install(store.indexUrl, offer.pkg)
      await onChanged()
      await load()
    } catch (error) {
      setRowProblem({ pkg: offer.pkg, text: problemText(error) })
    } finally {
      setWorking(null)
    }
  }

  const uninstall = async (offer: QOffer) => {
    setWorking(offer.pkg)
    await quellen.uninstall(offer.pkg).catch(() => undefined)
    await onChanged()
    await load()
    setWorking(null)
  }

  return (
    <section className="flex flex-col gap-[12px]" aria-label={`Erweiterungen aus ${store.name}`}>
      <div className="flex flex-wrap items-end justify-between gap-[12px] border-t border-line pt-[20px]">
        <div>
          <h3 className="text-subheading text-ink">Erweiterungen · {store.name}</h3>
          {offers ? <p className="text-small text-prose">{offers.length} im Store</p> : null}
        </div>
        <TextInput
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Erweiterung suchen"
          aria-label="Erweiterung suchen"
          className="w-full sm:w-[240px]"
        />
      </div>
      {problem ? (
        <Notice tone="warn">
          {problem}{' '}
          <button type="button" className="underline decoration-rule hover:decoration-ink" onClick={() => void load()}>
            Erneut versuchen
          </button>
        </Notice>
      ) : !offers ? (
        <p className="text-small text-muted">Der Store wird gelesen …</p>
      ) : (
        <>
          {!needle ? (
            <nav aria-label="Sprache" className="flex flex-wrap gap-[6px]">
              {['de', 'en', 'all', ...languages.filter((code) => !['de', 'en', 'all'].includes(code)).slice(0, 8), 'alle'].map((code) => (
                <button
                  key={code}
                  type="button"
                  aria-pressed={lang === code}
                  onClick={() => setLang(code)}
                  className={`press rounded-pill px-[12px] py-[6px] text-small ${
                    lang === code ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-prose ring-1 ring-inset ring-line hover:text-ink'
                  }`}
                >
                  {code === 'alle' ? 'Alle Sprachen' : languageName(code)}
                </button>
              ))}
            </nav>
          ) : null}
          <Toggle
            checked={adult}
            onChange={(on: boolean) => {
              setAdult(on)
              localStorage.setItem(ADULT_KEY, on ? '1' : '0')
            }}
            label="Auch Erweiterungen für Erwachsene zeigen"
          />
          {shown.length === 0 ? (
            <p className="text-small text-muted">{needle ? `Keine Erweiterung heisst „${query.trim()}“.` : 'In dieser Sprache gibt es hier keine.'}</p>
          ) : (
            <ul className="flex flex-col">
              {shown.slice(0, 200).map((offer) => {
                const have = installedBy.get(offer.pkg)
                const update = have && offer.versionCode > have.versionCode
                const busy = working === offer.pkg
                return (
                  <li key={offer.pkg} className="flex max-w-none items-center gap-[12px] border-b border-line py-[10px]" data-offer={offer.pkg}>
                    <img src={offer.icon} alt="" loading="lazy" className="size-[36px] shrink-0 rounded-nav bg-panel-mid" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-body text-ink">{offer.name}</p>
                      <p className="truncate text-small text-prose">
                        {languageName(offer.lang)} · <span className="font-mono">{offer.version}</span>
                        {offer.nsfw ? ' · für Erwachsene' : ''}
                      </p>
                      {rowProblem?.pkg === offer.pkg ? <p className="text-small text-ink">! {rowProblem.text}</p> : null}
                    </div>
                    {!offer.supported ? (
                      <span className="text-small text-muted">Nicht unterstützt</span>
                    ) : have && !update ? (
                      <Button size="sm" variant="quiet" disabled={busy} onClick={() => void uninstall(offer)}>
                        {busy ? '…' : 'Entfernen'}
                      </Button>
                    ) : (
                      <Button size="sm" variant={update ? 'primary' : 'quiet'} disabled={busy || working !== null} onClick={() => void install(offer)}>
                        {busy ? 'Wird installiert …' : update ? 'Aktualisieren' : 'Installieren'}
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {shown.length > 200 ? <p className="text-small text-muted">Die ersten 200 — suchen Sie nach einem Namen für den Rest.</p> : null}
        </>
      )}
    </section>
  )
}

/* -- A source's titles ----------------------------------------------------------------------------------- */

function SourcePage({ source, onBack, onOpen }: { source: QSource; onBack: () => void; onOpen: (manga: QManga) => void }) {
  const [kind, setKind] = useState<'popular' | 'latest'>('popular')
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [mangas, setMangas] = useState<QManga[]>([])
  const [page, setPage] = useState(1)
  const [hasNext, setHasNext] = useState(false)
  const [busy, setBusy] = useState(true)
  const [problem, setProblem] = useState<string | null>(null)

  const load = useCallback(
    async (nextPage: number) => {
      setBusy(true)
      setProblem(null)
      try {
        const found = await quellen.browse(source.id, kind, query, nextPage)
        setMangas((list) => (nextPage === 1 ? found.mangas : [...list, ...found.mangas.filter((m) => !list.some((have) => have.url === m.url))]))
        setHasNext(found.hasNext)
        setPage(nextPage)
      } catch (error) {
        setProblem(problemText(error))
      } finally {
        setBusy(false)
      }
    },
    [source.id, kind, query],
  )

  useEffect(() => {
    setMangas([])
    void load(1)
  }, [load])

  return (
    <section className="flex flex-col gap-[20px]" aria-label={source.name}>
      <header className="flex flex-col gap-[12px]">
        <button type="button" onClick={onBack} className="press self-start text-small text-prose underline decoration-rule hover:text-ink">
          ‹ Quellen
        </button>
        <div className="flex flex-wrap items-end justify-between gap-[12px]">
          <div>
            <h2 className="display-md">{source.name}</h2>
            <p className="text-small text-prose">{languageName(source.lang)}</p>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              setQuery(draft.trim())
            }}
            className="flex w-full gap-[8px] sm:w-auto"
          >
            <TextInput
              type="search"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value)
                if (!event.target.value) setQuery('')
              }}
              placeholder="Titel suchen"
              aria-label={`In ${source.name} suchen`}
              className="min-w-0 flex-1 sm:w-[240px]"
            />
            <Button size="sm" type="submit">
              Suchen
            </Button>
          </form>
        </div>
        {!query ? (
          <nav aria-label="Liste" className="flex gap-[6px]">
            {(['popular', ...(source.latest ? ['latest'] : [])] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => setKind(k as 'popular' | 'latest')}
                className={`press rounded-pill px-[14px] py-[7px] text-small ${
                  kind === k ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-prose ring-1 ring-inset ring-line hover:text-ink'
                }`}
              >
                {k === 'popular' ? 'Beliebt' : 'Neu'}
              </button>
            ))}
          </nav>
        ) : (
          <p className="text-small text-prose">
            Treffer für „{query}“ ·{' '}
            <button
              type="button"
              className="underline decoration-rule hover:decoration-ink"
              onClick={() => {
                setDraft('')
                setQuery('')
              }}
            >
              Suche leeren
            </button>
          </p>
        )}
      </header>

      {problem ? <Notice tone="warn">{problem}</Notice> : null}
      {mangas.length === 0 && busy ? <p className="text-small text-muted">Titel werden geladen …</p> : null}
      {mangas.length === 0 && !busy && !problem ? <p className="text-body text-prose">{query ? 'Nichts gefunden.' : 'Diese Quelle nennt hier keine Titel.'}</p> : null}

      <ul className="rise-list grid grid-cols-2 gap-x-[12px] gap-y-[18px] sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
        {mangas.map((manga) => (
          <li key={manga.url}>
            <button type="button" onClick={() => onOpen(manga)} className="press group flex w-full flex-col gap-[8px] text-left" data-manga={manga.title}>
              <Poster source={source.id} manga={manga} />
              <span className="line-clamp-2 text-small font-medium text-ink group-hover:underline">{manga.title}</span>
            </button>
          </li>
        ))}
      </ul>
      {hasNext && mangas.length > 0 ? (
        <div>
          <Button size="sm" variant="quiet" disabled={busy} onClick={() => void load(page + 1)}>
            {busy ? 'Wird geladen …' : 'Weitere laden'}
          </Button>
        </div>
      ) : null}
    </section>
  )
}

function Poster({ source, manga }: { source: string; manga: QManga }) {
  const [failed, setFailed] = useState(false)
  const src = pictureUrl(source, manga.thumbnail)
  return (
    <span className="relative block aspect-[2/3] w-full overflow-hidden rounded-card bg-panel-mid">
      {src && !failed ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="size-full object-cover" />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center p-[10px] text-center text-small text-prose">{manga.title}</span>
      )}
    </span>
  )
}

/* -- One title ------------------------------------------------------------------------------------------- */

function MangaPage({ source, manga, jobs, onBack }: { source: QSource; manga: QManga; jobs: QJob[]; onBack: () => void }) {
  const [details, setDetails] = useState<QManga>(manga)
  const [chapters, setChapters] = useState<QChapter[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [newestFirst, setNewestFirst] = useState(true)

  const load = useCallback(async () => {
    setProblem(null)
    try {
      const found = await quellen.manga(source.id, manga)
      setDetails(found.manga)
      setChapters(found.chapters)
    } catch (error) {
      setProblem(problemText(error))
    }
  }, [source.id, manga])

  useEffect(() => {
    void load()
  }, [load])

  // A chapter counts as kept once its job is done in this session too.
  const jobOf = (chapter: QChapter) => [...jobs].reverse().find((job) => job.source === source.id && job.url === chapter.url)
  const isKept = (chapter: QChapter) => chapter.kept || jobOf(chapter)?.state === 'done'
  const missing = (chapters ?? []).filter((chapter) => !isKept(chapter) && !['queued', 'running'].includes(jobOf(chapter)?.state ?? ''))
  const ordered = chapters ? (newestFirst ? chapters : [...chapters].reverse()) : []

  const download = async (list: QChapter[]) => {
    if (list.length === 0) return
    setSending(true)
    setProblem(null)
    try {
      // Oldest first, so the queue reads in order.
      await quellen.download(source.id, details, [...list].sort((a, b) => a.number - b.number))
    } catch (error) {
      setProblem(problemText(error))
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="flex flex-col gap-[24px]" aria-label={details.title}>
      <button type="button" onClick={onBack} className="press self-start text-small text-prose underline decoration-rule hover:text-ink">
        ‹ {source.name}
      </button>
      <header className="grid grid-cols-[96px_1fr] gap-[16px] sm:grid-cols-[160px_1fr] sm:gap-[24px]">
        <Poster source={source.id} manga={details} />
        <div className="flex min-w-0 flex-col gap-[8px]">
          <h2 className="display-md break-words">{details.title}</h2>
          {details.author || details.artist ? (
            <p className="text-small text-prose">{[...new Set([details.author, details.artist].filter(Boolean))].join(', ')}</p>
          ) : null}
          {details.genre ? <p className="text-small text-prose">{details.genre}</p> : null}
          {details.description ? <p className="line-clamp-5 max-w-[70ch] whitespace-pre-line text-small text-prose">{details.description}</p> : null}
        </div>
      </header>

      {problem ? (
        <Notice tone="warn">
          {problem}{' '}
          <button type="button" className="underline decoration-rule hover:decoration-ink" onClick={() => void load()}>
            Erneut versuchen
          </button>
        </Notice>
      ) : null}

      {!chapters && !problem ? <p className="text-small text-muted">Kapitel werden geladen …</p> : null}

      {chapters ? (
        <div className="flex flex-col gap-[12px]">
          <div className="flex flex-wrap items-center justify-between gap-[12px] border-t border-line pt-[16px]">
            <h3 className="text-subheading text-ink">
              {chapters.length} Kapitel{chapters.some(isKept) ? ` · ${chapters.filter(isKept).length} auf dem Handy` : ''}
            </h3>
            <div className="flex flex-wrap gap-[8px]">
              <Button size="sm" variant="quiet" onClick={() => setNewestFirst((on) => !on)}>
                {newestFirst ? 'Älteste zuerst' : 'Neueste zuerst'}
              </Button>
              <Button size="sm" disabled={sending || missing.length === 0} onClick={() => void download(missing)}>
                {missing.length > 0 ? `Alle laden (${missing.length})` : chapters.every(isKept) ? 'Alle auf dem Handy' : 'Wird geladen …'}
              </Button>
            </div>
          </div>
          {chapters.length === 0 ? <p className="text-body text-prose">Diese Quelle nennt keine Kapitel.</p> : null}
          <ul className="flex flex-col">
            {ordered.map((chapter) => {
              const job = jobOf(chapter)
              const kept = isKept(chapter)
              return (
                <li key={chapter.url} className="cv-row flex max-w-none items-center gap-[12px] border-b border-line py-[10px]" data-chapter={chapter.name}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body text-ink">{chapter.name}</p>
                    <p className="truncate text-small text-prose">
                      {[chapter.scanlator, chapter.date > 0 ? new Date(chapter.date).toLocaleDateString('de-CH') : null].filter(Boolean).join(' · ') || ' '}
                    </p>
                    {job?.state === 'failed' ? <p className="text-small text-ink">! {job.error ? problemText(new QuellenError(job.error)) : 'Nicht geladen'}</p> : null}
                  </div>
                  {kept ? (
                    <span className="text-small text-prose">✓ Auf dem Handy</span>
                  ) : job?.state === 'running' ? (
                    <span className="font-mono text-small text-ink">{job.pages ? `${job.page}/${job.pages}` : '…'}</span>
                  ) : job?.state === 'queued' ? (
                    <span className="text-small text-muted">Wartet</span>
                  ) : (
                    <Button size="sm" variant="quiet" disabled={sending} onClick={() => void download([chapter])}>
                      {job?.state === 'failed' ? 'Erneut' : 'Laden'}
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}
    </section>
  )
}

/* -- Downloads ------------------------------------------------------------------------------------------- */

function JobsBar({ jobs, onLibrary }: { jobs: QJob[]; onLibrary: () => void }) {
  const open = jobs.filter((job) => job.state === 'queued' || job.state === 'running')
  const running = jobs.find((job) => job.state === 'running')
  const [recent, setRecent] = useState(0)
  const done = jobs.filter((job) => job.state === 'done').length
  useEffect(() => {
    if (open.length === 0 && done > 0) setRecent(done)
  }, [open.length, done])
  if (open.length === 0 && recent === 0) return null
  return (
    <div
      role="status"
      className="dock fixed inset-x-[12px] bottom-[max(12px,env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-[560px] items-center gap-[12px] rounded-card bg-raised px-[16px] py-[12px] shadow-[var(--shadow-lift)] ring-1 ring-rule"
      data-quellen-jobs
    >
      <div className="min-w-0 flex-1">
        {open.length > 0 ? (
          <>
            <p className="truncate text-small font-semibold text-ink">
              Lädt {open.length} Kapitel
            </p>
            <p className="truncate text-small text-prose">
              {running ? `${running.title} · ${running.chapter}` : 'Wartet …'}
              {running?.pages ? <span className="font-mono"> {` ${running.page}/${running.pages}`}</span> : null}
            </p>
          </>
        ) : (
          <p className="truncate text-small text-ink">{recent === 1 ? 'Ein Kapitel geladen.' : `${recent} Kapitel geladen.`}</p>
        )}
      </div>
      {open.length > 0 ? (
        <Button size="sm" variant="quiet" onClick={() => void quellen.cancel()}>
          Abbrechen
        </Button>
      ) : (
        <>
          <Button size="sm" onClick={onLibrary}>
            In „Lesen“ öffnen
          </Button>
          <button type="button" aria-label="Schliessen" onClick={() => setRecent(0)} className="press rounded-pill px-[8px] py-[4px] text-prose hover:text-ink">
            ×
          </button>
        </>
      )}
    </div>
  )
}
