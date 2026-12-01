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
  comickRedirectUri,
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
  unlinkComick,
  useComick,
  type ComickHit,
} from '../../../lib/comick'
import { readStands, type Series } from '../../../lib/manga'
import { Button, TextInput, Toggle } from '../../ui/primitives'
import { CopyValue } from './DriveSource'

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
          <details open={!COMICK_BUILT_IN} className={COMICK_BUILT_IN ? 'rounded-nav ring-1 ring-inset ring-line' : ''}>
            {COMICK_BUILT_IN ? <summary className="press cursor-pointer rounded-nav px-[12px] py-[10px] text-small font-medium text-ink">Mit einer eigenen Comick-App anmelden</summary> : null}
            <div className={`flex flex-col gap-[12px] ${COMICK_BUILT_IN ? 'px-[12px] pb-[12px]' : ''}`}>
              <p className="m-0 max-w-none">
                {COMICK_BUILT_IN
                  ? 'Wer lieber eine eigene App bei Comick hat:'
                  : 'In dieser Fassung von Sondra ist keine Comick-App eingebaut: Sie legen bei Comick eine kleine App an und tragen ihre Client-ID hier ein. Es gibt kein Passwort und kein Secret.'}
              </p>
              <ol className="m-0 flex list-decimal flex-col gap-[6px] pl-[20px]">
                <li className="max-w-none">
                  Auf{' '}
                  <a className="text-ink underline decoration-rule hover:decoration-ink" href="https://comick.dev/developers/apps" target="_blank" rel="noreferrer">
                    comick.dev/developers/apps
                  </a>{' '}
                  eine App registrieren, mit der Erlaubnis „Bibliothek ändern“ (<code className="value">library:write</code>), als App ohne eigenen Server („Browser or mobile app without a private
                  backend“).
                </li>
                <li className="max-w-none">
                  Als Weiterleitung diese Adresse eintragen:
                  <div className="mt-[6px]">
                    <CopyValue label="Weiterleitungs-URI" value={comickRedirectUri()} />
                  </div>
                </li>
                <li className="max-w-none">Die Client-ID hier eintragen und anmelden.</li>
              </ol>
              <div className="flex flex-wrap items-center gap-[8px]">
                <TextInput
                  aria-label="Client-ID der Comick-App"
                  className="min-w-[240px] flex-1"
                  placeholder="Client-ID"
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
                    Mit Comick verbinden
                  </Button>
                )}
              </div>
            </div>
          </details>
          <p className="m-0 max-w-none text-micro leading-[1.5] text-muted">
            Nach Mihons Tracker gebaut; Comicks eigene Seiten waren für diese Prüfung nicht lesbar. Meldet Comick beim Anmelden einen Fehler, steht hier, welcher. In der Windows- und der Android-App
            geht das Anmelden noch nicht — dort öffnet sich kein Anmeldefenster.
          </p>
        </>
      )}
    </div>
  )
}

/** On a series' page: the Comick title it belongs to, and sending what was read. */
export function ComickSeries({ series }: { series: Series }) {
  const { settings, links, problem } = useComick()
  const connected = comickConnected(settings)
  const link = links[linkKey(series.title)] ?? null
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState(series.title)
  const [hits, setHits] = useState<ComickHit[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    setSearching(false)
    setHits(null)
    setNote(null)
    setFailure(null)
    setQuery(series.title)
  }, [series.title])

  if (!connected) return null

  const search = async () => {
    setBusy(true)
    setFailure(null)
    try {
      setHits(await searchComick(query))
    } catch (error) {
      setFailure(comickProblem(error))
    } finally {
      setBusy(false)
    }
  }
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

  return (
    <div className="flex max-w-[44em] flex-col gap-[8px] border-t border-line pt-[12px]">
      <h3 className="m-0 text-small font-semibold text-ink">Comick</h3>
      {link ? (
        <div className="flex flex-wrap items-center gap-[8px] text-small text-prose">
          <span className="min-w-0">
            Verknüpft mit <span className="font-medium text-ink">{link.title}</span>
            {link.reported ? ` · gemeldet bis Kapitel ${link.reported}` : ''}
          </span>
          <Button size="sm" variant="quiet" disabled={busy} onClick={() => void send()}>
            {busy ? 'Sendet …' : 'Jetzt übertragen'}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => unlinkComick(series.title)}>
            Lösen
          </Button>
        </div>
      ) : searching ? (
        <div className="flex flex-col gap-[8px]">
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
            <Button size="sm" variant="ghost" type="button" onClick={() => setSearching(false)}>
              Abbrechen
            </Button>
          </form>
          {hits && hits.length === 0 ? <p className="m-0 text-small text-muted">Comick kennt keinen Titel zu „{query}“.</p> : null}
          {hits && hits.length > 0 ? (
            <ul className="m-0 flex max-h-[280px] list-none flex-col overflow-y-auto p-0">
              {hits.map((hit) => (
                <li key={hit.hid} className="max-w-none border-b border-line">
                  <button
                    type="button"
                    className="press flex w-full min-w-0 items-baseline gap-[8px] px-[4px] py-[8px] text-left text-small text-ink hover:bg-panel-soft"
                    onClick={() => {
                      linkComick(series.title, hit)
                      setSearching(false)
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate">{hit.title}</span>
                    <span className="value shrink-0 text-micro text-muted">{[hit.year, hit.country?.toUpperCase()].filter(Boolean).join(' · ')}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <div>
          <Button size="sm" variant="quiet" onClick={() => (setSearching(true), void search())}>
            Mit einem Comick-Titel verknüpfen
          </Button>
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
