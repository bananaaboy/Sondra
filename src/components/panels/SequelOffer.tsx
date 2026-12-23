/** „Fortsetzung suchen“ on a series that is seen to the end (1.3.10): asks AniList on the click, offers what follows. */
import { useEffect, useRef, useState } from 'react'

import { seasonsOf, updateMerkItem, type SavedLinkItem } from '../../lib/merkliste'
import { findSequel, SequelOffline, type Sequel } from '../../lib/sequel'
import { ShapeMark } from '../ShapeArt'
import { Button } from '../ui/primitives'

const DAY = new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'long', year: 'numeric' })

function words({ kind, number, state, title }: Sequel): string {
  const what = kind === 'film' ? 'Film' : `Staffel ${number}`
  const count = title.episodes && kind === 'season' ? ` · ${title.episodes} Folgen` : ''
  if (state === 'coming') return `${what}${count} · angekündigt${title.starts ? ` für den ${DAY.format(new Date(`${title.starts}T12:00`))}` : title.year ? ` für ${title.year}` : ''}`
  return `${what}${count}${title.year ? ` · ${title.year}` : ''}${state === 'running' ? ' · läuft gerade' : ''}`
}

type State = { kind: 'idle' } | { kind: 'asking' } | { kind: 'found'; next: Sequel[] } | { kind: 'none'; text: string } | { kind: 'taken'; text: string }

export function SequelOffer({ item }: { item: SavedLinkItem }) {
  const [state, setState] = useState<State>({ kind: 'idle' })
  const abort = useRef<AbortController | null>(null)
  useEffect(() => {
    setState({ kind: 'idle' })
    return () => abort.current?.abort()
  }, [item.id])

  const look = async () => {
    abort.current = new AbortController()
    setState({ kind: 'asking' })
    try {
      const { base, next } = await findSequel(item, abort.current.signal)
      if (!base) setState({ kind: 'none', text: `AniList kennt „${item.title}“ unter diesem Namen nicht.` })
      else if (!next.length) setState({ kind: 'none', text: `Nichts Neues: AniList nennt nach „${base.title}“ keine weitere Staffel.` })
      else setState({ kind: 'found', next })
    } catch (error) {
      if (abort.current?.signal.aborted) return
      setState({ kind: 'none', text: error instanceof SequelOffline ? 'AniList war nicht zu erreichen. Später noch einmal.' : 'Das hat nicht geklappt.' })
    }
  }

  const take = (sequel: Sequel) => {
    updateMerkItem(item.id, (current) => {
      const seasons = seasonsOf(current)
      if (sequel.kind === 'film') {
        const films = seasons.find((season) => season.number === 0)
        const count = Math.max(films?.episodes ?? 0, films?.watched.length ?? 0) + 1
        const rest = seasons.filter((season) => season.number !== 0)
        return { seasons: [...rest, { ...(films ?? { number: 0, watched: [] }), episodes: count }], season: 0, episode: count, status: sequel.state === 'coming' ? 'later' : 'watching' }
      }
      const number = Math.max(0, ...seasons.map((season) => season.number)) + 1
      return { seasons: [...seasons, { number, episodes: sequel.title.episodes, watched: [] }], season: number, episode: 1, status: sequel.state === 'coming' ? 'later' : 'watching' }
    })
    setState({ kind: 'taken', text: sequel.state === 'coming' ? 'Vorgemerkt unter „Später“.' : 'Steht jetzt auf der Merkliste.' })
  }

  return (
    <div className="flex flex-col gap-[10px]" data-sequel={state.kind}>
      {state.kind === 'found' ? (
        <ul className="m-0 flex list-none flex-col gap-[8px] p-0">
          {state.next.map((sequel) => (
            <li key={sequel.title.id} className="flex max-w-none flex-wrap items-center gap-x-[14px] gap-y-[8px] rounded-card bg-canvas px-[14px] py-[10px]">
              <ShapeMark shape={sequel.kind === 'film' ? 'cookie4' : 'burst'} tint="bg-ink" className="size-[14px]" />
              <span className="flex min-w-0 flex-1 basis-[200px] flex-col">
                <span className="text-body font-semibold text-ink">{sequel.title.title}</span>
                <span className="text-small text-prose">{words(sequel)}</span>
              </span>
              <Button size="sm" onClick={() => take(sequel)}>
                {sequel.state === 'coming' ? 'Vormerken' : 'Dazunehmen'}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="m-0 flex max-w-none flex-wrap items-center gap-x-[12px] gap-y-[6px] text-small text-prose" role="status">
        {state.kind === 'none' || state.kind === 'taken' ? <span className="text-ink">{state.text}</span> : null}
        {state.kind === 'asking' ? <span>Fragt AniList …</span> : null}
        {state.kind === 'found' ? <span>Nicht das Richtige? Dann lassen Sie es einfach stehen.</span> : null}
        {state.kind === 'idle' || state.kind === 'none' ? (
          <>
            <Button size="sm" variant="quiet" onClick={() => void look()}>
              {state.kind === 'idle' ? 'Fortsetzung suchen' : 'Noch einmal suchen'}
            </Button>
            {state.kind === 'idle' ? <span>Fragt AniList nach dem Titel, erst wenn Sie klicken.</span> : null}
          </>
        ) : null}
      </p>
    </div>
  )
}
