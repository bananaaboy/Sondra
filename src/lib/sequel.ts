/**
 * „Geht es weiter?“ (1.3.10): what follows a finished series, asked of AniList — only on a click, with the title and
 * nothing else. AniList keeps every season as a title of its own, joined by „Sequel“; the Merkliste keeps them as
 * seasons of one entry. So the chain is walked from the first title, and what the entry already holds is counted off
 * by episodes (by seasons where the numbers are not known). `pickNext` is pure and tested (`verify:sequel`).
 */
import type { SavedLinkItem } from './merkliste'

export interface ChainTitle {
  id: number
  title: string
  format: string | null
  status: string | null
  episodes: number | null
  year: number | null
  /** The day it starts, `YYYY-MM-DD`, as far as it is known. */
  starts: string | null
  cover: string | null
}

export interface Known {
  /** Seasons in the entry, films not counted. */
  seasons: number
  /** Their episodes together; null when one of them is not known. */
  episodes: number | null
  films: number
}

export interface Sequel {
  title: ChainTitle
  kind: 'season' | 'film'
  /** The number it gets in the entry. */
  number: number
  state: 'done' | 'running' | 'coming'
}

const isFilm = (title: ChainTitle) => title.format === 'MOVIE'
/** Extras between the seasons: neither a season nor a film of the story. */
const isExtra = (title: ChainTitle) => title.format === 'SPECIAL' || title.format === 'OVA' || title.format === 'MUSIC'

export function knownOf(item: Pick<SavedLinkItem, 'seasons'>): Known {
  const seasons = (item.seasons ?? []).filter((season) => season.number > 0)
  const films = (item.seasons ?? []).find((season) => season.number === 0)
  return {
    seasons: Math.max(1, seasons.length),
    episodes: seasons.length && seasons.every((season) => season.episodes) ? seasons.reduce((sum, season) => sum + season.episodes!, 0) : null,
    films: films ? Math.max(films.episodes ?? 0, films.watched.length) : 0,
  }
}

const stateOf = (status: string | null): Sequel['state'] => (status === 'NOT_YET_RELEASED' ? 'coming' : status === 'RELEASING' || status === 'HIATUS' ? 'running' : 'done')

/** What comes after what the entry holds: the next season, and a film that stands before it in the story. */
export function pickNext(chain: ChainTitle[], known: Known): Sequel[] {
  let seasons = 0
  let episodes = 0
  let films = 0
  const found: Sequel[] = []
  for (const title of chain) {
    if (title.status === 'CANCELLED' || isExtra(title)) continue
    if (isFilm(title)) {
      films += 1
      // A film the entry already counts, or one that lies before seasons it holds, is not news.
      if (films > known.films && covered(seasons, episodes, known)) found.push({ title, kind: 'film', number: films, state: stateOf(title.status) })
      continue
    }
    if (covered(seasons, episodes, known)) {
      found.push({ title, kind: 'season', number: known.seasons + 1, state: stateOf(title.status) })
      return found
    }
    seasons += 1
    episodes += title.episodes ?? 0
  }
  return found
}

/** The titles so far hold everything the entry holds. One episode of slack: recaps are counted differently. */
function covered(seasons: number, episodes: number, known: Known): boolean {
  if (seasons === 0) return false
  return known.episodes !== null && episodes > 0 ? episodes >= known.episodes - 1 : seasons >= known.seasons
}

/* -- AniList ------------------------------------------------------------------------------------------------------------ */

const URL_ = 'https://graphql.anilist.co'
const FIELDS = 'id format status episodes seasonYear startDate { year month day } title { romaji english } coverImage { large }'
interface RawTitle {
  id: number
  type?: string
  format?: string | null
  status?: string | null
  episodes?: number | null
  seasonYear?: number | null
  startDate?: { year?: number | null; month?: number | null; day?: number | null } | null
  title?: { romaji?: string | null; english?: string | null }
  coverImage?: { large?: string | null } | null
  relations?: { edges?: { relationType?: string; node?: RawTitle }[] }
}

const two = (value: number) => String(value).padStart(2, '0')
const toTitle = (raw: RawTitle): ChainTitle => ({
  id: raw.id,
  title: raw.title?.english || raw.title?.romaji || 'Ohne Titel',
  format: raw.format ?? null,
  status: raw.status ?? null,
  episodes: raw.episodes && raw.episodes > 0 ? raw.episodes : null,
  year: raw.seasonYear ?? raw.startDate?.year ?? null,
  starts: raw.startDate?.year && raw.startDate.month && raw.startDate.day ? `${raw.startDate.year}-${two(raw.startDate.month)}-${two(raw.startDate.day)}` : null,
  cover: raw.coverImage?.large ?? null,
})

export class SequelOffline extends Error {}

async function ask(variables: { search: string } | { id: number }, signal?: AbortSignal): Promise<RawTitle | null> {
  const by = 'search' in variables ? '$search: String' : '$id: Int'
  const where = 'search' in variables ? 'search: $search, sort: SEARCH_MATCH' : 'id: $id'
  const query = `query (${by}) { Media(${where}, type: ANIME) { ${FIELDS} relations { edges { relationType(version: 2) node { type ${FIELDS} } } } } }`
  let response: Response
  try {
    response = await fetch(URL_, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, variables }), signal })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new SequelOffline('offline')
  }
  if (response.status === 404) return null
  if (!response.ok) throw new SequelOffline(`HTTP ${response.status}`)
  const answer = (await response.json()) as { data?: { Media?: RawTitle | null } }
  return answer.data?.Media ?? null
}

/** Titles followed at most: long-running stories end before that, and AniList allows few questions a minute. */
const LONGEST = 12

export async function findSequel(item: Pick<SavedLinkItem, 'title' | 'seasons'>, signal?: AbortSignal): Promise<{ base: ChainTitle | null; next: Sequel[] }> {
  let raw = await ask({ search: item.title.trim() }, signal)
  if (!raw) return { base: null, next: [] }
  const base = toTitle(raw)
  const known = knownOf(item)
  const chain = [base]
  const seen = new Set([raw.id])
  let next = pickNext(chain, known)
  while (chain.length < LONGEST && !next.some((entry) => entry.kind === 'season')) {
    const followers: RawTitle[] = (raw.relations?.edges ?? []).filter((edge) => edge.relationType === 'SEQUEL' && edge.node?.type === 'ANIME' && !seen.has(edge.node.id)).map((edge) => edge.node!)
    // A season before a film before an extra, the earlier one first.
    const rank = (title: RawTitle) => (['TV', 'TV_SHORT', 'ONA'].includes(title.format ?? '') ? 0 : title.format === 'MOVIE' ? 1 : 2)
    followers.sort((a, b) => rank(a) - rank(b) || (a.seasonYear ?? 9999) - (b.seasonYear ?? 9999))
    if (!followers.length) break
    chain.push(toTitle(followers[0]))
    seen.add(followers[0].id)
    next = pickNext(chain, known)
    if (next.some((entry) => entry.kind === 'season')) break
    raw = await ask({ id: followers[0].id }, signal)
    if (!raw) break
  }
  return { base, next }
}
