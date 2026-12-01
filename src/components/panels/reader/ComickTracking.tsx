/**
 * Comick, the tracker, in „Lesen“: the account (a block under the library),
 * and on a series' page the link to its Comick title with „Jetzt übertragen“.
 * Finished chapters are reported by themselves (`reportFinished`, called by
 * the reader) when the series is linked and the switch is on.
 *
 * Reporting leaves the device — a title and a chapter number, never a page —
 * so the one sentence for that sits on `panel-cool`, the tint kept for it.
 */

import { useEffect, useState } from 'react'

import {
  cancelComickSignIn,
  comickConnected,
  comickProblem,
  connectComick,
  disconnectComick,
  lastFinished,
  linkKey,
  linkComick,
  searchComick,
  setComickAuto,
  setComickAutoAdd,
  cancelComickSync,
  COMICK_BUILT_IN,
  setComickMeta,
  setComickClientId,
  syncSeries,
  trackSeries,
  unlinkComick,
  useComick,
  type ComickHit,
} from '../../../lib/comick'
import { readStands, type Series } from '../../../lib/manga'
import { displayName, prefsOf } from '../../../lib/mangaSeries'
import { Button, TextInput, Toggle } from '../../ui/primitives'

function NotLocal() {
  return (
    <div role="note" className="rounded-nav bg-panel-cool px-[12px] py-[8px] text-small leading-[1.5] text-ink ring-1 ring-inset ring-rule">
      <span className="font-semibold">Was Sie bei Comick melden, verlässt dieses Gerät.</span>{' '}
      <span className="text-prose">
        Es gehen die Titel Ihrer Serien (zum Suchen und Eintragen), die Nummer des zuletzt gelesenen Kapitels und — solange Sie es nicht abschalten — Stand und Bewertung an Comick, nie eine Seite.
      </span>
    </div>
  )
}

function Problem({ text }: { text: string }) {
  return (
    <p role="alert" className="m-0 text-small font-medium text-ink">
      <span aria-hidden className="mr-[8px] inline-block size-[8px] rounded-pill align-middle ring-2 ring-inset ring-ink" />
      {text}
    </p>
  )
}

/** The account: connect with the client id of one's own Comick app, or see who is connected. */
export function ComickAccount({ onSync }: { onSync?: () => void }) {
  const { settings, signingIn, problem, sync } = useComick()
  const connected = comickConnected(settings)
  const [clientId, setClientId] = useState(settings.clientId)

  const connectButtons = signingIn ? (
    <>
      <Button size="sm" disabled>
        Wartet auf Comick …
      </Button>
      <Button size="sm" variant="quiet" onClick={cancelComickSignIn}>
        Abbrechen
      </Button>
    </>
  ) : null

  return (
    <div className="flex flex-col gap-[12px] text-small leading-[1.55] text-prose">
      <NotLocal />
      {problem ? <Problem text={problem} /> : null}

      {connected ? (
        <>
          <Toggle
            label="Meine Serien bei Comick eintragen"
            hint="Sondra sucht jede Serie Ihrer Bibliothek bei Comick — nur ein Titel mit genau diesem Namen zählt — und trägt sie mit Stand, Bewertung und den gelesenen Kapiteln ein. Was Sie später lesen, geht von selbst mit."
            checked={settings.autoAdd}
            onChange={setComickAutoAdd}
          />
          <Toggle label="Fertig gelesene Kapitel von selbst melden" hint="Für jede Serie, die einem Comick-Titel zugeordnet ist." checked={settings.auto} onChange={setComickAuto} />
          <Toggle
            label="Stand und Bewertung mitsenden"
            hint="Am Lesen, Später, Pausiert, Fertig, Abgebrochen und Ihre Sterne (als zehn Punkte) gehen an Comick, sobald Sie sie ändern."
            checked={settings.meta}
            onChange={setComickMeta}
          />
          {sync.running ? (
            <p role="status" className="m-0 text-ink">
              Gleicht ab … {sync.done} von {sync.total}
              {sync.added > 0 ? ` · ${sync.added} neu bei Comick` : ''}
            </p>
          ) : sync.total > 0 ? (
            <p role="status" className="m-0">
              Abgeglichen: {sync.total} {sync.total === 1 ? 'Serie' : 'Serien'}
              {sync.added > 0 ? `, ${sync.added} neu bei Comick eingetragen` : ''}
              {sync.unmatched.length > 0 ? `, ${sync.unmatched.length} ohne Treffer — die lassen sich auf der Seite der Serie von Hand zuordnen` : ''}.
            </p>
          ) : null}
          {sync.unmatched.length > 0 && !sync.running ? (
            <details className="text-micro text-muted">
              <summary className="press cursor-pointer text-small text-prose">Ohne Treffer bei Comick ({sync.unmatched.length})</summary>
              <ul className="mt-[6px] flex max-w-none list-none flex-col gap-[2px] p-0">
                {sync.unmatched.slice(0, 40).map((title) => (
                  <li key={title} className="max-w-none truncate">
                    {title}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <div className="flex flex-wrap items-center gap-[8px]">
            {sync.running ? (
              <Button size="sm" variant="quiet" onClick={cancelComickSync}>
                Abgleich anhalten
              </Button>
            ) : (
              <Button size="sm" variant="quiet" disabled={!onSync} onClick={onSync} title={onSync ? undefined : 'Erst einen Ordner öffnen'}>
                Jetzt abgleichen
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={disconnectComick}>
              Von Comick trennen
            </Button>
          </div>
        </>
      ) : (
        <>
          {COMICK_BUILT_IN ? (
            <>
              <p className="m-0 max-w-none">
                Melden Sie sich bei Comick an, mehr ist nicht nötig. Danach sucht Sondra Ihre Serien bei Comick, trägt ein, was dort noch fehlt, und meldet, was Sie lesen — Stand, Bewertung und
                Kapitel. Comick fragt Sie im Browser, ob Sondra Ihre Bibliothek ändern darf; ein Passwort sieht Sondra nie.
              </p>
              <div className="flex flex-wrap items-center gap-[8px]">
                {connectButtons ?? (
                  <Button size="sm" onClick={() => void connectComick()}>
                    Mit Comick anmelden
                  </Button>
                )}
              </div>
            </>
          ) : null}
          {!COMICK_BUILT_IN ? (
            <div className="flex flex-wrap items-center gap-[8px]">
              <TextInput
                aria-label="Client-ID der Comick-App"
                className="min-w-[240px] flex-1"
                placeholder="Client-ID der Comick-App"
                autoComplete="off"
                spellCheck={false}
                value={clientId}
                onChange={(event) => setClientId(event.target.value)}
              />
              {connectButtons ?? (
                <Button
                  size="sm"
                  disabled={!clientId.trim()}
                  onClick={() => {
                    setComickClientId(clientId)
                    void connectComick()
                  }}
                >
                  Mit Comick anmelden
                </Button>
              )}
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}

const COUNTRY: Record<string, string> = { jp: 'Manga', kr: 'Manhwa', cn: 'Manhua' }
const hitFacts = (hit: ComickHit) => [COUNTRY[hit.country ?? ''] ?? hit.country?.toUpperCase(), hit.year].filter(Boolean).join(' · ')

/**
 * „Tracking“ on a series' page, as in Mihon: search the right title at Comick
 * by hand and pick it. The pick is entered in the Comick library at once with
 * the stand, the stars and the chapters read here; from then on finished
 * chapters follow by themselves. Without a sign-in it leads to the sign-in.
 */
export function SeriesTracking({ series }: { series: Series }) {
  const { settings, links, problem } = useComick()
  const connected = comickConnected(settings)
  const link = links[linkKey(series.title)] ?? null
  const start = displayName(series.title, prefsOf(series.title))
  const [changing, setChanging] = useState(false)
  const [query, setQuery] = useState(start)
  const [hits, setHits] = useState<ComickHit[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const searching = !link || changing

  const search = async (text = query) => {
    setBusy(true)
    setFailure(null)
    try {
      setHits(await searchComick(text))
    } catch (error) {
      setFailure(comickProblem(error))
    } finally {
      setBusy(false)
    }
  }
  // Looks for the series' own name as soon as there is something to choose.
  useEffect(() => {
    if (connected && searching && hits === null) void search(start)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, searching])

  const send = async () => {
    setBusy(true)
    setFailure(null)
    setNote(null)
    try {
      const stands = readStands()
      const result = await syncSeries(series, stands)
      const number = lastFinished(series, stands)
      setNote(
        result === 'nothing' ? 'Noch kein Kapitel ist fertig gelesen.' : result === 'already' ? `Comick steht schon auf Kapitel ${number} oder weiter.` : `Kapitel ${number} ist bei Comick gemeldet.`,
      )
    } catch (error) {
      setFailure(comickProblem(error))
    } finally {
      setBusy(false)
    }
  }
  const pick = async (hit: ComickHit) => {
    linkComick(series.title, hit)
    setChanging(false)
    setBusy(true)
    setFailure(null)
    setNote(null)
    try {
      await trackSeries(series, readStands())
      setNote(`„${hit.title}“ ist verknüpft und steht in Ihrer Comick-Bibliothek.`)
    } catch (error) {
      setFailure(comickProblem(error))
    } finally {
      setBusy(false)
    }
  }

  if (!connected) {
    return (
      <div className="flex flex-col gap-[12px]">
        <p className="m-0 text-body text-prose">Melden Sie sich bei Comick an, dann suchen Sie hier den richtigen Titel für diese Serie aus. Gelesene Kapitel, Stand und Bewertung gehen danach mit.</p>
        <ComickAccount />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-[12px]">
      {link && !changing ? (
        <div className="flex flex-col gap-[10px]">
          <p className="m-0 text-body text-prose">
            Verknüpft mit <span className="font-medium text-ink">{link.title}</span>
            {link.reported ? ` · gemeldet bis Kapitel ${link.reported}` : ''}
          </p>
          <div className="flex flex-wrap items-center gap-[8px]">
            <Button size="sm" disabled={busy} onClick={() => void send()}>
              {busy ? 'Sendet …' : 'Jetzt übertragen'}
            </Button>
            <Button size="sm" variant="quiet" disabled={busy} onClick={() => (setChanging(true), setHits(null), setQuery(start))}>
              Anderen Titel wählen
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => (unlinkComick(series.title), setHits(null), setNote(null))}>
              Lösen
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-[10px]">
          <p className="m-0 text-body text-prose">Wählen Sie den Titel, der zu dieser Serie gehört.</p>
          <form
            className="flex flex-wrap items-center gap-[8px]"
            onSubmit={(event) => {
              event.preventDefault()
              void search()
            }}
          >
            <TextInput aria-label="Titel bei Comick suchen" className="min-w-[220px] flex-1" value={query} onChange={(event) => setQuery(event.target.value)} />
            <Button size="sm" type="submit" disabled={busy || !query.trim()}>
              {busy ? 'Sucht …' : 'Suchen'}
            </Button>
            {changing ? (
              <Button size="sm" variant="ghost" type="button" onClick={() => setChanging(false)}>
                Abbrechen
              </Button>
            ) : null}
          </form>
          {hits && hits.length === 0 ? <p className="m-0 text-small text-muted">Comick kennt keinen Titel zu „{query}“. Versuchen Sie den englischen oder den Originalnamen.</p> : null}
          {hits && hits.length > 0 ? (
            <ul className="m-0 flex max-h-[360px] list-none flex-col overflow-y-auto p-0" aria-label="Treffer bei Comick">
              {hits.map((hit) => (
                <li key={hit.hid} className="max-w-none border-b border-line">
                  <button
                    type="button"
                    disabled={busy}
                    className="press flex w-full min-w-0 items-center gap-[12px] px-[4px] py-[8px] text-left text-small text-ink hover:bg-panel-soft"
                    onClick={() => void pick(hit)}
                  >
                    <span className="relative block h-[56px] w-[40px] shrink-0 overflow-hidden rounded-nav bg-panel-mid" aria-hidden>
                      {hit.cover ? <img src={hit.cover} alt="" loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-cover" /> : null}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{hit.title}</span>
                    <span className="value shrink-0 text-micro text-muted">{hitFacts(hit)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
      {note ? (
        <p role="status" className="m-0 text-small text-prose">
          {note}
        </p>
      ) : null}
      {(failure ?? problem) ? <Problem text={(failure ?? problem) as string} /> : null}
    </div>
  )
}
