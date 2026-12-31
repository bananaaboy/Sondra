/**
 * „Doppelte aufräumen“ (1.3.18): titles that stand twice, side by side with what decides — how many chapters are here,
 * how far it is read, since when it is there. The one that stays is marked with its reason, the others are chosen;
 * a tap changes that, and nothing goes before the button says how much.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'

import { connectDrive, driveReadable, useDrive } from '../../../lib/googleDrive'
import { haptic } from '../../../lib/haptics'
import { useShelf } from '../../../lib/lesenShelf'
import { displayName, prefsOf } from '../../../lib/mangaSeries'
import { lesenShown } from '../../../lib/profiles'
import { isRejected } from '../../../lib/quellenLibrary'
import { problemText } from '../../../lib/quellen'
import { byRules, type TwinGroup, type TwinReason } from '../../../lib/titleTwins'
import { cleanTwins, gatherTwins, keepApart, onlyIn, removable, type CleanResult, type TwinItem, type Twins } from '../../../lib/twinCleanup'
import { useGrowingRows } from '../../MerkParts'
import { EmptyState, MarkedHeading } from '../../PageHead'
import { Loading, PAGE_GLYPHS } from '../../ShapeArt'
import { Button, Dialog, Notice } from '../../ui/primitives'
import { chapterText } from './ComickLibrary'
import { BookCover } from './KeptShelf'
import { SeriesThumb } from './SeriesParts'

const REASON: Record<TwinReason, string> = {
  more: 'hat mehr Kapitel hier',
  loaded: 'hat Kapitel hier',
  readable: 'lässt sich lesen',
  earlier: 'war zuerst da',
  read: 'weiter gelesen',
}

const chapters = (count: number) => (count === 1 ? 'ein Kapitel' : `${count} Kapitel`)
const dayText = (at: number) => new Date(at).toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric' })

/** Checked: a bin in its shape, this one goes. Else the shape alone. */
function GoMark({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={`grid size-[28px] shrink-0 place-items-center transition-[clip-path,background-color] duration-200 ease-[var(--ease-settle)] ${on ? 'bg-ink text-on-ink [clip-path:var(--shape-flower)]' : 'bg-panel-mid text-transparent [clip-path:var(--shape-squircle)]'}`}>
      <svg viewBox="0 0 16 16" className="size-[13px]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 4.5h10M6.2 4.3V3h3.6v1.3M4.4 4.8l.6 8.2h6l.6-8.2M7 7.2v3.4M9 7.2v3.4" />
      </svg>
    </span>
  )
}

function Thumb({ item }: { item: TwinItem }) {
  const shelf = useShelf((state) => state.shelf)
  const inShelf = item.series && shelf?.series.some((series) => series.id === item.series!.id)
  return (
    <span className="block w-[44px] shrink-0 overflow-hidden rounded-[8px]" aria-hidden>
      {item.book ? (
        <BookCover book={item.book} className="aspect-[5/7] rounded-[8px]!" />
      ) : inShelf ? (
        <SeriesThumb root={shelf!.root} series={item.series!} className="w-[44px]" />
      ) : (
        <span className="grid aspect-[5/7] w-full place-items-center bg-panel-mid text-body font-semibold text-prose">{item.title.slice(0, 1)}</span>
      )}
    </span>
  )
}

function Row({ item, goes, stays, onToggle }: { item: TwinItem; goes: boolean; /** Why it stays, on the one that does by the rules. */ stays: string | null; onToggle: () => void }) {
  const can = removable(item)
  const name = displayName(item.title, prefsOf(item.title))
  const facts = [
    item.place,
    item.loaded > 0 ? `${chapters(item.loaded)} hier` : null,
    item.read > 0 ? `gelesen bis ${chapterText(item.read)}` : null,
    item.added > 0 ? `seit ${dayText(item.added)}` : null,
  ].filter(Boolean)
  const body = (
    <>
      <GoMark on={goes} />
      <Thumb item={item} />
      <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <span className={`line-clamp-2 text-small font-medium leading-snug [overflow-wrap:anywhere] ${goes ? 'text-prose line-through decoration-rule' : 'text-ink'}`}>{name}</span>
        <span className="text-micro leading-[1.5] text-prose">{facts.join(' · ')}</span>
        {goes && item.loaded > 0 ? <span className="text-micro font-medium text-ink">{item.loaded === 1 ? 'Das geladene Kapitel wird mitgelöscht.' : `Die ${item.loaded} geladenen Kapitel werden mitgelöscht.`}</span> : null}
        {!can ? <span className="text-micro text-ink">Liegt in Ihrem Ordner — löschen lässt es sich dort.</span> : null}
        <span className="sm:hidden">{goes ? null : <Stays why={stays} />}</span>
      </span>
      <span className="shrink-0 max-sm:hidden">{goes ? <span className="text-micro font-semibold text-ink">geht</span> : <Stays why={stays} />}</span>
    </>
  )
  const box = 'flex w-full min-w-0 items-center gap-[12px] px-[10px] py-[9px] text-left'
  return (
    <li className="max-w-none" data-twin-row={item.id} data-goes={goes}>
      {can ? (
        <button type="button" role="checkbox" aria-checked={goes} aria-label={`„${name}“ (${item.place}) löschen`} onClick={onToggle} className={`press ${box} rounded-nav hover:bg-panel-soft`}>
          {body}
        </button>
      ) : (
        <div className={box}>{body}</div>
      )}
    </li>
  )
}
const Stays = ({ why }: { why: string | null }) => (
  <span className="inline-block rounded-pill bg-panel-mid px-[10px] py-[3px] text-micro font-medium text-ink">bleibt{why ? ` — ${why}` : ''}</span>
)

function Group({ group, dropped, onToggle, onApart, onSame }: { group: TwinGroup<TwinItem>; dropped: Set<string>; onToggle: (item: TwinItem) => void; onApart: () => void; /** For a maybe: taken for one title, chosen by the rules. */ onSame?: () => void }) {
  const staying = group.entries.filter((item) => !dropped.has(item.id))
  const lost = group.entries.filter((item) => dropped.has(item.id)).reduce((sum, item) => sum + (item.loaded > 0 ? onlyIn(item, staying) : 0), 0)
  return (
    <li className="cv-row max-w-none border-b border-line py-[12px] [contain-intrinsic-size:auto_190px]" data-twin-group>
      <ul className="m-0 flex max-w-none list-none flex-col gap-[2px] p-0">
        {group.entries.map((item) => (
          <Row key={item.id} item={item} goes={dropped.has(item.id)} stays={staying.length === 1 || item === group.entries[0] ? (item === group.entries[0] ? REASON[group.reason] : null) : null} onToggle={() => onToggle(item)} />
        ))}
      </ul>
      {lost > 0 ? (
        <p role="note" className="m-0 px-[10px] pt-[4px] text-micro font-medium text-ink">
          {lost === 1 ? 'Ein Kapitel davon' : `${lost} Kapitel davon`} gibt es nur dort — der Titel, der bleibt, hat {lost === 1 ? 'es' : 'sie'} nicht geladen.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-x-[16px] px-[10px] pt-[4px]">
        {onSame ? (
          <button type="button" onClick={onSame} className="press py-[6px] text-small font-semibold text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink">
            Ist dasselbe
          </button>
        ) : null}
        <button type="button" onClick={onApart} className="press py-[6px] text-small text-prose underline decoration-rule underline-offset-[3px] hover:text-ink">
          Kein Doppel
        </button>
      </div>
    </li>
  )
}

export function TwinsDialog({ onClose }: { onClose: () => void }) {
  const [twins, setTwins] = useState<Twins | null>(null)
  const [dropped, setDropped] = useState<Set<string>>(() => new Set())
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [done, setDone] = useState<CleanResult | null>(null)
  const [undone, setUndone] = useState(false)
  const signedIn = useDrive(() => driveReadable())

  const gather = useCallback(async () => {
    setTwins(null)
    setAsking(false)
    const found = await gatherTwins(lesenShown)
    setTwins(found)
    // By the rules: the first stays, the rest is chosen — where Sondra can take it away.
    setDropped(new Set(found.sure.flatMap((group) => group.entries.slice(1).filter(removable).map((item) => item.id))))
  }, [])
  useEffect(() => {
    void gather()
  }, [gather])

  const all = useMemo(() => [...(twins?.sure ?? []), ...(twins?.maybe ?? [])], [twins])
  const toggle = (group: TwinGroup<TwinItem>, item: TwinItem) => {
    haptic('tick')
    setAsking(false)
    setDropped((have) => {
      const next = new Set(have)
      if (next.has(item.id)) next.delete(item.id)
      else {
        next.add(item.id)
        // One always stays: the next by the rules.
        if (group.entries.every((one) => next.has(one.id))) next.delete(group.entries.filter((one) => one !== item).sort(byRules)[0].id)
      }
      return next
    })
  }
  const apart = (group: TwinGroup<TwinItem>) => {
    keepApart(group.entries.map((item) => item.id))
    const ids = new Set(group.entries.map((item) => item.id))
    setDropped((have) => new Set([...have].filter((id) => !ids.has(id))))
    setTwins((now) => now && { sure: now.sure.filter((one) => one !== group), maybe: now.maybe.filter((one) => one !== group) })
  }
  const same = (group: TwinGroup<TwinItem>) => {
    haptic('tick')
    setDropped((have) => new Set([...have].filter((id) => id !== group.entries[0].id).concat(group.entries.slice(1).filter(removable).map((item) => item.id))))
  }

  const going = all.flatMap((group) => group.entries.filter((item) => dropped.has(item.id)))
  const loaded = going.reduce((sum, item) => sum + (item.own?.paths.length ?? 0), 0)
  const onPhone = going.reduce((sum, item) => sum + (item.own?.phone ?? 0), 0)
  const inDrive = going.reduce((sum, item) => sum + (item.own?.drive ?? 0), 0)

  const clean = async () => {
    setBusy(true)
    setProblem(null)
    try {
      const result = await cleanTwins(
        all.flatMap((group) => {
          const drop = group.entries.filter((item) => dropped.has(item.id))
          return drop.length > 0 ? [{ keep: group.entries.find((item) => !dropped.has(item.id))!, drop }] : []
        }),
      )
      haptic('success')
      setDone(result)
      setUndone(false)
    } catch (error) {
      setProblem(isRejected(error) ? 'Kapitel löschen kann Sondra erst ab 1.2.19 — aktualisieren Sie die App.' : problemText(error))
    } finally {
      setBusy(false)
      setAsking(false)
    }
  }
  const takeBack = async () => {
    if (!done) return
    setBusy(true)
    try {
      await done.undo()
      setUndone(true)
    } catch (error) {
      setProblem(problemText(error))
    } finally {
      setBusy(false)
    }
  }

  const sureRows = useGrowingRows(twins?.sure.length ?? 0, 40)
  const maybeRows = useGrowingRows(twins?.maybe.length ?? 0, 30)
  const again = () => (setDone(null), setProblem(null), void gather())

  return (
    <Dialog open onClose={busy ? () => undefined : onClose} title="Doppelte aufräumen" size="lg">
      <div className="flex flex-col gap-[16px]" data-twins>
        {done ? (
          <EmptyState
            shapes={['flower', 'squircle', 'cookie9']}
            glyph={<path d="M5.5 12.6l4.2 4.2 8.8-9.6" />}
            title={undone ? 'Alles steht wieder da.' : done.titles === 1 ? 'Ein Doppel ist weg.' : `${done.titles} Doppelte sind weg.`}
            actions={
              <>
                <Button onClick={onClose}>Fertig</Button>
                {undone ? null : (
                  <Button variant="quiet" disabled={busy} onClick={() => void takeBack()} data-twins-undo>
                    {busy ? 'Holt zurück …' : 'Rückgängig'}
                  </Button>
                )}
                <Button variant="quiet" disabled={busy} onClick={again}>
                  Noch einmal nachsehen
                </Button>
              </>
            }
          >
            <p role="status" data-twins-done>
              {undone
                ? done.forGood > 0
                  ? `Die ${chapters(done.forGood)} vom Handy kommen nicht zurück; laden lassen sie sich wieder aus der Quelle.`
                  : 'Auch Gelesenes, Sterne und Notizen sind wie vorher.'
                : [
                    'Gelesenes, Sterne, Notizen und die Verknüpfung mit Comick stehen jetzt bei dem Titel, der blieb.',
                    done.chapters > 0 ? `${done.chapters === 1 ? 'Ein geladenes Kapitel ging' : `${done.chapters} geladene Kapitel gingen`} mit.` : null,
                    done.phoneFailed > 0 ? `${done.phoneFailed === 1 ? 'Ein Kapitel' : `${done.phoneFailed} Kapitel`} liess Android nicht vom Handy löschen.` : null,
                    done.driveFailed > 0 ? `${done.driveFailed === 1 ? 'Ein Kapitel' : `${done.driveFailed} Kapitel`} nahm Drive nicht in den Papierkorb.` : null,
                  ]
                    .filter(Boolean)
                    .join(' ')}
            </p>
            {problem ? <Notice tone="warn">{problem}</Notice> : null}
          </EmptyState>
        ) : twins === null ? (
          <Loading>Titel werden verglichen …</Loading>
        ) : all.length === 0 ? (
          <EmptyState shapes={['cookie9', 'clover', 'squircle']} glyph={PAGE_GLYPHS.lesen} title="Nichts steht doppelt da." actions={<Button onClick={onClose}>Fertig</Button>}>
            <p>Sondra vergleicht die Namen ohne Gross und Klein, Akzente, Satzzeichen und Zusätze wie „(Official)“, dazu die Verknüpfung mit Comick.</p>
          </EmptyState>
        ) : (
          <>
            <p className="m-0 max-w-[72ch] text-small leading-[1.55] text-prose">
              Es bleibt der Titel, der Kapitel hier hat. Haben beide welche, der mit den meisten; hat keiner welche, der zuerst da war. Angekreuzt ist, was geht; ein Tipp ändert es. Gelesenes, Sterne und Notizen gehen auf den Titel über, der bleibt.
            </p>
            {twins.sure.length > 0 ? (
              <section aria-label="Doppelt" className="flex flex-col">
                <MarkedHeading shape="flower" className="border-b border-line pb-[10px]">
                  Doppelt
                  <span className="value text-small font-normal text-muted">{twins.sure.length}</span>
                </MarkedHeading>
                <ul className="m-0 flex max-w-none list-none flex-col p-0" data-twins-sure>
                  {twins.sure.slice(0, sureRows.shown).map((group) => (
                    <Group key={group.key} group={group} dropped={dropped} onToggle={(item) => toggle(group, item)} onApart={() => apart(group)} />
                  ))}
                </ul>
                {sureRows.shown < twins.sure.length ? (
                  <p ref={sureRows.sentinel} className="m-0 py-[12px] text-small text-prose">
                    Noch {twins.sure.length - sureRows.shown} …
                  </p>
                ) : null}
              </section>
            ) : null}
            {twins.maybe.length > 0 && sureRows.shown >= twins.sure.length ? (
              <section aria-label="Vielleicht doppelt" className="flex flex-col">
                <MarkedHeading shape="cookie5" className="border-b border-line pb-[10px]">
                  Vielleicht doppelt
                  <span className="value text-small font-normal text-muted">{twins.maybe.length}</span>
                </MarkedHeading>
                <p className="m-0 max-w-[68ch] pt-[10px] text-small text-prose">Ähnlich geschrieben, eine andere Ausgabe oder bei Comick unter beiden Namen bekannt. Hier ist nichts vorgewählt.</p>
                <ul className="m-0 flex max-w-none list-none flex-col p-0" data-twins-maybe>
                  {twins.maybe.slice(0, maybeRows.shown).map((group) => (
                    <Group key={group.key} group={group} dropped={dropped} onToggle={(item) => toggle(group, item)} onApart={() => apart(group)} onSame={() => same(group)} />
                  ))}
                </ul>
                {maybeRows.shown < twins.maybe.length ? (
                  <p ref={maybeRows.sentinel} className="m-0 py-[12px] text-small text-prose">
                    Noch {twins.maybe.length - maybeRows.shown} …
                  </p>
                ) : null}
              </section>
            ) : null}
            <div className="sticky -bottom-[20px] -mx-[clamp(14px,4.6vw,24px)] -mb-[20px] flex flex-col gap-[10px] border-t border-line bg-canvas px-[clamp(14px,4.6vw,24px)] py-[14px]" data-twins-foot>
              {problem ? <Notice tone="warn">{problem}</Notice> : null}
              {asking ? (
                <p role="alert" className="m-0 max-w-none text-small text-ink" data-twins-ask>
                  {chapters(loaded).replace(/^e/, 'E')} {loaded === 1 ? 'geht' : 'gehen'} mit
                  {onPhone > 0 ? `: ${onPhone} vom Handy, endgültig` : ''}
                  {inDrive > 0 ? `${onPhone > 0 ? '; ' : ': '}${inDrive} aus Google Drive, dort 30 Tage im Papierkorb` : ''}.
                </p>
              ) : null}
              {inDrive > 0 && !signedIn ? (
                <p className="m-0 flex max-w-none flex-wrap items-center gap-[10px] text-small text-ink">
                  Ein Teil davon liegt in Google Drive. Melden Sie sich dafür an.
                  <Button size="sm" variant="quiet" onClick={() => void connectDrive()}>
                    Drive anmelden
                  </Button>
                </p>
              ) : null}
              <div className="flex flex-wrap items-center justify-end gap-[8px]">
                <span className="mr-auto text-small text-prose" aria-live="polite">
                  {going.length === 0 ? 'Nichts gewählt' : going.length === 1 ? 'Ein Titel geht' : `${going.length} Titel gehen`}
                  {loaded > 0 && !asking ? `, mit ${loaded === 1 ? 'einem geladenen Kapitel' : `${loaded} geladenen Kapiteln`}` : ''}
                </span>
                <Button variant="quiet" disabled={busy} onClick={asking ? () => setAsking(false) : onClose} className="max-sm:px-[14px]">
                  Abbrechen
                </Button>
                <Button
                  disabled={busy || going.length === 0 || (inDrive > 0 && !signedIn)}
                  // Chapters that go for good are asked about once more; titles alone come back with „Rückgängig“.
                  onClick={() => (loaded > 0 && !asking ? setAsking(true) : void clean())}
                  className="max-sm:px-[14px]"
                  data-twins-go
                >
                  {busy ? 'Löscht …' : asking ? 'Ja, löschen' : going.length > 1 ? `${going.length} löschen` : 'Löschen'}
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </Dialog>
  )
}
