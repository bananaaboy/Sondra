/**
 * Titles that stand twice in „Lesen“ (1.3.18, Wunsch: „kopieren geht, aber erkennt keine Doppelten … ich will, dass man
 * Doppelte richtig beseitigen kann“): which names are one work, and which of the entries stays.
 *
 * Sure is only what is written the same once case, accents, punctuation, spaces and marks like „(Official)“ are left
 * out, or what is linked to the same Comick title. Alike names, other names Comick knows, another edition („Colored“)
 * are a maybe: shown, never chosen by itself.
 *
 * Who stays, as the user set it: chapters that are here come first, the entry with more of them before the one with
 * fewer; then what can be read before what only points somewhere; then what was here earlier.
 *
 * Pure: `twinCleanup.ts` gathers the entries and does the cleaning.
 */

export interface TwinEntry {
  id: string
  title: string
  /** Other names of the same entry: its own name in Sondra. */
  names?: string[]
  /** Other names Comick knows: a hint, no proof. */
  also?: string[]
  /** The Comick title it is, or is linked to. */
  comick?: string | null
  /** It can be read here: from a source or from chapters. False for a title that was only copied from Comick. */
  readable: boolean
  /** How many of its chapters are here (phone, Drive, folder). */
  loaded: number
  /** Read up to this chapter. */
  read: number
  /** When it came to Sondra; 0 when nobody noted it. */
  added: number
}

/** Why the first of a group stays. */
export type TwinReason = 'more' | 'loaded' | 'readable' | 'earlier' | 'read'

export interface TwinGroup<T extends TwinEntry = TwinEntry> {
  key: string
  /** The one that stays by the rules first, then the rest by the same rules. */
  entries: T[]
  reason: TwinReason
}

/* -- Names --------------------------------------------------------------------------------------------------- */

const ROMAN: Record<string, string> = { ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9' }

const folded = (name: string): string =>
  name
    .normalize('NFKD')
    // Latin accents only: the marks of Japanese kana make another letter.
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/['’‘`´ʼ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/×/g, ' x ')

const bare = (text: string): string => {
  const words = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const last = words.length > 1 ? ROMAN[words[words.length - 1]] : undefined
  if (last) words[words.length - 1] = last
  return words.join('')
}

/** What a site adds to a name without making it another work. */
const MARK = '(?:the\\s+)?(?:official|officially translated|offiziell|manga|manhwa|manhua|webtoon|web\\s?comic|comic|scanlation|hq|ongoing|completed?|abgeschlossen|laufend)(?:\\s+(?:translation|version|comic|manga|manhwa|webtoon|übersetzung|ubersetzung))?'
const BRACKET_MARK = new RegExp(`[([{【]\\s*${MARK}\\s*[)\\]}】]`, 'gu')
const TRAILING_MARK = /\s+[-–—:|]\s+(?:official(?:\s+(?:translation|version))?|offiziell)\s*$/u

const known = new Map<string, string>()
/** One name however it is written: „The Beginning After the End (Official)“ is „the beginning after the end“. */
export function soleKey(name: string): string {
  let key = known.get(name)
  if (key === undefined) {
    const text = folded(name)
    key = bare(text.replace(BRACKET_MARK, ' ').replace(TRAILING_MARK, '')) || bare(text) || name.trim().toLowerCase()
    if (known.size > 40_000) known.clear()
    known.set(name, key)
  }
  return key
}

/** The same without editions („(Colored)“, „[Remake]“) and a leading article: alike, but not surely one work. */
export function nearKey(name: string): string {
  const text = folded(name)
  const plain = text
    .replace(/[([{【][^)\]}】]*[)\]}】]/gu, ' ')
    .replace(TRAILING_MARK, '')
    .trim()
    .replace(/^(?:the|a|an|der|die|das|el|la|le|les)\s+(?=\S)/u, '')
  return bare(plain) || soleKey(name)
}

const digits = (key: string) => key.replace(/\D+/g, ' ').trim()

/** One letter more, fewer, other or two swapped — in names long enough for that to be a slip. */
export function oneSlip(a: string, b: string): boolean {
  if (a === b) return true
  if (Math.min(a.length, b.length) < 10 || Math.abs(a.length - b.length) > 1 || digits(a) !== digits(b)) return false
  let at = 0
  while (at < a.length && at < b.length && a[at] === b[at]) at += 1
  const restA = a.slice(at)
  const restB = b.slice(at)
  if (a.length === b.length) return restA.slice(1) === restB.slice(1) || (restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2))
  return a.length > b.length ? restA.slice(1) === restB : restA === restB.slice(1)
}

/* -- Who stays ------------------------------------------------------------------------------------------------- */

/** The order of the rules: what is first stays. */
export function byRules(a: TwinEntry, b: TwinEntry): number {
  return (
    b.loaded - a.loaded ||
    Number(b.readable) - Number(a.readable) ||
    a.added - b.added ||
    b.read - a.read ||
    (a.title < b.title ? -1 : a.title > b.title ? 1 : a.id < b.id ? -1 : 1)
  )
}

function reasonOf([first, ...rest]: TwinEntry[]): TwinReason {
  const next = rest[0]
  if (first.loaded > next.loaded) return next.loaded > 0 ? 'more' : 'loaded'
  if (first.readable && !next.readable) return 'readable'
  if (first.added !== next.added) return 'earlier'
  return 'read'
}

/* -- Groups ------------------------------------------------------------------------------------------------------ */

/** Two entries the person said are different works. */
export const apartKey = (a: string, b: string): string => (a < b ? `${a}\n${b}` : `${b}\n${a}`)

class Sets {
  private up = new Map<string, string>()
  find(id: string): string {
    const parent = this.up.get(id)
    if (parent === undefined || parent === id) return id
    const root = this.find(parent)
    this.up.set(id, root)
    return root
  }
  join(a: string, b: string): void {
    const [one, other] = [this.find(a), this.find(b)]
    if (one !== other) this.up.set(other, one)
  }
}

function groupsOf<T extends TwinEntry>(entries: T[], sets: Sets): TwinGroup<T>[] {
  const by = new Map<string, T[]>()
  for (const entry of entries) {
    const root = sets.find(entry.id)
    const list = by.get(root)
    if (list) list.push(entry)
    else by.set(root, [entry])
  }
  return [...by.values()]
    .filter((list) => list.length > 1)
    .map((list) => {
      const sorted = [...list].sort(byRules)
      return { key: sorted.map((entry) => entry.id).sort().join('\n'), entries: sorted, reason: reasonOf(sorted) }
    })
    .sort((a, b) => a.entries[0].title.localeCompare(b.entries[0].title, 'de'))
}

/** Which entries are one work for sure, and which may be. An entry stands in one group only. */
export function findTwins<T extends TwinEntry>(entries: T[], apart: ReadonlySet<string> = new Set()): { sure: TwinGroup<T>[]; maybe: TwinGroup<T>[] } {
  const bucketed = (list: T[], keysOf: (entry: T) => Iterable<string>) => {
    const buckets = new Map<string, T[]>()
    for (const entry of list) {
      for (const key of new Set(keysOf(entry))) {
        if (!key) continue
        const bucket = buckets.get(key)
        if (bucket) bucket.push(entry)
        else buckets.set(key, [entry])
      }
    }
    return buckets
  }
  const joinAll = (buckets: Map<string, T[]>, sets: Sets) => {
    for (const bucket of buckets.values()) {
      for (let i = 1; i < bucket.length; i += 1) {
        for (let j = 0; j < i; j += 1) if (!apart.has(apartKey(bucket[i].id, bucket[j].id))) sets.join(bucket[j].id, bucket[i].id)
      }
    }
  }

  const sureSets = new Sets()
  joinAll(
    bucketed(entries, (entry) => [...[entry.title, ...(entry.names ?? [])].map((name) => `n:${soleKey(name)}`), ...(entry.comick ? [`c:${entry.comick}`] : [])]),
    sureSets,
  )
  const sure = groupsOf(entries, sureSets)

  // One of each sure group stands for it among the maybes.
  const spoken = new Set(sure.flatMap((group) => group.entries.slice(1).map((entry) => entry.id)))
  const singles = entries.filter((entry) => !spoken.has(entry.id))
  const maybeSets = new Sets()
  const near = bucketed(singles, (entry) => [entry.title, ...(entry.names ?? [])].map(nearKey))
  joinAll(near, maybeSets)
  joinAll(
    bucketed(singles, (entry) => [entry.title, ...(entry.names ?? []), ...(entry.also ?? [])].map(soleKey)),
    maybeSets,
  )
  // A slip of the pen: two names that lose one letter each and are the same then.
  const cut = new Map<string, string[]>()
  for (const key of near.keys()) {
    if (key.length < 10 || key.length > 120) continue
    const shorter = new Set([key])
    for (let i = 0; i < key.length; i += 1) shorter.add(key.slice(0, i) + key.slice(i + 1))
    for (const piece of shorter) {
      const others = cut.get(piece)
      if (!others) {
        cut.set(piece, [key])
        continue
      }
      for (const other of others) {
        if (!oneSlip(key, other)) continue
        for (const a of near.get(key)!) for (const b of near.get(other)!) if (a.id !== b.id && !apart.has(apartKey(a.id, b.id))) maybeSets.join(a.id, b.id)
      }
      others.push(key)
    }
  }
  return { sure, maybe: groupsOf(singles, maybeSets) }
}
