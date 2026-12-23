/**
 * What follows a finished series (`lib/sequel.ts`), the goal of a week (`lib/weekGoal.ts`) and the weighing of the
 * storage (`lib/weigh.ts`), without a network: AniList's answers are made up here.
 */
const store = new Map<string, string>()
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size
    },
  },
})

const { knownOf, pickNext, findSequel, SequelOffline } = await import('../src/lib/sequel')
const { doingOf, laterGoal, reached, usualWeek, weekCount, weekFrom, weeksInRow } = await import('../src/lib/weekGoal')

let failed = 0
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) failed += 1
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : ` — ${detail}`}`)
}

const title = (id: number, format: string, episodes: number | null, status = 'FINISHED', year = 2020) => ({ id, title: `Titel ${id}`, format, status, episodes, year, starts: null, cover: null })
const season = (number: number, episodes: number | null, watched: number[] = []) => ({ number, episodes, watched })

console.log('Was kommt danach?')
const chain = [title(1, 'TV', 12), title(2, 'TV', 12), title(3, 'MOVIE', 1), title(4, 'TV', 13)]
const one = pickNext(chain, knownOf({ seasons: [season(1, 12)] } as never))
check('nach Staffel 1 die zweite', one.length === 1 && one[0].title.id === 2 && one[0].number === 2 && one[0].kind === 'season')
const two = pickNext(chain, knownOf({ seasons: [season(1, 12), season(2, 12)] } as never))
check('nach Staffel 2 der Film und die dritte', two.map((entry) => entry.title.id).join() === '3,4' && two[0].kind === 'film' && two[0].number === 1 && two[1].number === 3)
const withFilm = pickNext(chain, knownOf({ seasons: [season(1, 12), season(2, 12), season(0, 1, [1])] } as never))
check('ein Film, der schon da ist, kommt nicht noch einmal', withFilm.map((entry) => entry.title.id).join() === '4')
check('alles schon da: nichts', pickNext(chain, knownOf({ seasons: [season(1, 12), season(2, 12), season(3, 13), season(0, 1)] } as never)).length === 0)
const merged = pickNext(chain, knownOf({ seasons: [season(1, 24)] } as never))
check('zwei Titel als eine Staffel geführt: danach die nächste', merged.some((entry) => entry.title.id === 4 && entry.number === 2), JSON.stringify(merged))
const unknown = pickNext(chain, knownOf({ seasons: [season(1, null)] } as never))
check('ohne Folgenzahl zählen die Staffeln', unknown[0]?.title.id === 2)
const extras = pickNext([title(1, 'TV', 12), title(9, 'OVA', 2), title(8, 'SPECIAL', 1), title(2, 'TV', 12, 'NOT_YET_RELEASED', 2027)], knownOf({ seasons: [season(1, 12)] } as never))
check('Extras zählen nicht, Angekündigtes heisst so', extras.length === 1 && extras[0].title.id === 2 && extras[0].state === 'coming')
check('Abgesagtes wird übergangen', pickNext([title(1, 'TV', 12), title(2, 'TV', 12, 'CANCELLED')], knownOf({ seasons: [season(1, 12)] } as never)).length === 0)

console.log('AniList')
const media: Record<string, unknown> = {}
const raw = (id: number, format: string, episodes: number, next: number[], extra: object = {}) => ({ id, type: 'ANIME', format, status: 'FINISHED', episodes, seasonYear: 2020 + id, title: { romaji: `Titel ${id}` }, relations: { edges: next.map((other) => ({ relationType: 'SEQUEL', node: media[other] })) }, ...extra })
media[4] = raw(4, 'TV', 13, [])
media[3] = raw(3, 'MOVIE', 1, [4])
media[2] = raw(2, 'TV', 12, [3])
media[1] = raw(1, 'TV', 12, [2])
const asked: unknown[] = []
let mode: 'ok' | 'offline' | 'none' | 'busy' = 'ok'
globalThis.fetch = (async (_url: string, init: RequestInit) => {
  if (mode === 'offline') throw new TypeError('Failed to fetch')
  if (mode === 'none') return new Response('{"data":{"Media":null}}', { status: 404 })
  if (mode === 'busy') return new Response('{}', { status: 429 })
  const { variables } = JSON.parse(String(init.body)) as { variables: { search?: string; id?: number } }
  asked.push(variables)
  return Response.json({ data: { Media: variables.search ? media[1] : media[variables.id!] } })
}) as never
const found = await findSequel({ title: 'Titel 1', seasons: [season(1, 12), season(2, 12)] } as never)
check('die Kette wird gelaufen, bis eine neue Staffel kommt', found.next.map((entry) => entry.title.id).join() === '3,4', JSON.stringify(found.next))
check('gefragt wird nur mit Titel oder Nummer', JSON.stringify(asked[0]) === '{"search":"Titel 1"}' && asked.length <= 4, JSON.stringify(asked))
mode = 'none'
check('unbekannter Titel', (await findSequel({ title: 'Gibt es nicht', seasons: [] } as never)).base === null)
for (const next of ['offline', 'busy'] as const) {
  mode = next
  check(next === 'offline' ? 'ohne Netz ein eigener Fehler' : 'zu viele Fragen ebenso', await findSequel({ title: 'x', seasons: [] } as never).then(() => false, (error) => error instanceof SequelOffline))
}

console.log('Wochenziel')
const at = (text: string) => new Date(text).getTime()
const now = at('2026-12-23T12:00')
check('die Woche beginnt am Montag', new Date(weekFrom(now)).getDay() === 1 && new Date(weekFrom(now)).getDate() === 21)
check('auch am Sonntag', new Date(weekFrom(at('2026-12-27T23:59'))).getDate() === 21)
check('sieben Tage auch über die Zeitumstellung', new Date(weekFrom(at('2026-10-28T12:00'), 1)).getHours() === 0)
const items = [{ id: 'a', history: [{ season: 1, episode: 1, at: at('2026-12-21T00:00') }, { season: 1, episode: 1, at: at('2026-12-22T20:00') }, { season: 1, episode: 2, at: at('2026-12-20T23:59') }, { season: 1, episode: 3, at: at('2026-12-23T09:00') }] }]
const stand = (day: string, page = 9) => ({ page, total: 10, at: at(day) })
const stands = { 'a|1': stand('2026-12-22T10:00'), 'a|2': stand('2026-12-22T10:00', 4), 'a|3': { page: 9, total: 10, at: 1 }, '@p@a|4': stand('2026-12-22T10:00'), 'geheim|1': stand('2026-12-22T10:00') }
const doing = doingOf(items, stands, '', (series) => series !== 'geheim')
const count = weekCount(doing, now)
check('eine Folge zählt einmal, die von Sonntag in der Vorwoche', count.episodes === 2 && weekCount(doing, now, 1).episodes === 1, JSON.stringify(count))
check('Kapitel: nur fertig, mit Tag, sichtbar und aus diesem Profil', count.chapters === 1)
check('ein Profil mit eigenem Stand zählt seine', weekCount(doingOf([], stands, '@p@', () => true), now).chapters === 1)
const goal = { episodes: 2, chapters: 1, at: 1 }
check('erreicht, wenn beides da ist', reached(goal, count) && !reached({ ...goal, chapters: 2 }, count) && !reached({ episodes: 0, chapters: 0, at: 1 }, count))
const steady = { episodes: [0, 1, 2, 4].map((back) => weekFrom(now, back) + 3_600_000), chapters: [] }
check('Wochen in Folge brechen an der Lücke', weeksInRow({ episodes: 1, chapters: 0, at: 1 }, steady, now) === 3)
check('eine offene Woche bricht die Reihe nicht', weeksInRow({ episodes: 1, chapters: 0, at: 1 }, { episodes: steady.episodes.slice(1), chapters: [] }, now) === 2)
check('eine übliche Woche aus den letzten vier', usualWeek({ episodes: [1, 1, 2, 3, 4].map((back) => weekFrom(now, back) + 1000), chapters: [] }, now).episodes === 1)
check('das spätere Ziel gilt, gleich herum gefragt', laterGoal({ ...goal, at: 5 }, { ...goal, episodes: 9, at: 4 })?.episodes === 2 && laterGoal({ ...goal, episodes: 9, at: 4 }, { ...goal, at: 5 })?.episodes === 2 && laterGoal(null, goal) === goal)

console.log('Speicher')
const { weigh } = await import('../src/lib/weigh')
check('Bytes, Blobs und Text', weigh(new Uint8Array(10)) === 10 && weigh(new Blob(['abc'])) === 3 && weigh('abcd') === 4 && weigh(new ArrayBuffer(7)) === 7)
check('ein Datensatz mit allem darin', weigh({ a: new Blob(['abc']), b: [new Uint8Array(5)] }) === 10 && weigh(null) === 0)

console.log(failed ? `\n${failed} fehlgeschlagen` : '\nalles in Ordnung')
process.exit(failed ? 1 : 0)
