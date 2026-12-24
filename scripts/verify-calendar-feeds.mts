/**
 * Verifies 1.3.11 features across calendar schedules, imported release feeds,
 * outdated Merkliste link auto-repair, and „Anpassungen zurücksetzen“:
 * - Ongoing / Hiatus / Upcoming release windows (`from`, `until`, `returnDate`, `returnNote`)
 * - Automatic calendar milestones (`Startet`, `Bis hier · danach Pause`, `Geht weiter`)
 * - Imported release calendar filtering (`merkliste`, `selected`, `all`), languages, and displayed fields
 * - Multi-device feed merging (`mergeCalendarFeeds`) and `CalendarFile` / `fullBackup` round-trips
 * - Outdated link canonical matching & upgrade (`s.to` → `serienstream.to`, `/anime/stream/` → `/anime/`)
 * - `resetItemFromMetadata` stripping all custom overrides while keeping 100% of watch progress
 */

import assert from 'node:assert/strict'

import {
  airsOn,
  itemsOn,
  mergeCalendars,
  readCalendarFile,
  type CalendarFile,
} from '../src/lib/calendar.ts'
import {
  DEFAULT_FEED_FIELDS,
  feedMatchesOn,
  formatFeedEntrySubtitle,
  matchesFeedFilter,
  mergeCalendarFeeds,
  type CalendarFeed,
  type CalendarFeedEntry,
} from '../src/lib/calendarFeeds.ts'
import {
  createMerkItem,
  resetItemFromMetadata,
  upgradeStoredSeriesUrl,
  urlsMatchSeries,
} from '../src/lib/merkliste.ts'

/* -------------------------------------------------------------------------- */
/* 1. Ongoing release windows, hiatus gaps & automatic returnDate resumption  */
/* -------------------------------------------------------------------------- */

{
  // Every Thursday (weekday = 3) from 2026-04-02 until 2026-06-25, then hiatus, returns 2026-10-08
  const series = {
    id: 'overgeared',
    title: 'Overgeared',
    status: 'ongoing',
    airing: {
      weekday: 3, // Thursday
      time: '18:00',
      remind: 10,
      from: '2026-04-02',
      until: '2026-06-25',
      returnDate: '2026-10-08',
      returnNote: 'Cour 2',
    },
  }

  // Before start -> not airing
  assert.equal(airsOn(series, '2026-03-26'), false)
  // Start day -> airs + Startet milestone
  assert.equal(airsOn(series, '2026-04-02'), true)
  const startDay = itemsOn('2026-04-02', [], [series])
  assert.equal(startDay.length, 1)
  assert.equal(startDay[0].badge, 'start')
  assert.equal(startDay[0].subLabel, 'Startet')

  // Mid-cour Thursday -> airs normally without milestone
  assert.equal(airsOn(series, '2026-05-14'), true)
  const midDay = itemsOn('2026-05-14', [], [series])
  assert.equal(midDay.length, 1)
  assert.equal(midDay[0].badge, undefined)

  // Last day before hiatus -> airs + hiatus milestone
  assert.equal(airsOn(series, '2026-06-25'), true)
  const lastDay = itemsOn('2026-06-25', [], [series])
  assert.equal(lastDay[0].badge, 'hiatus')
  assert(lastDay[0].subLabel?.includes('danach Pause'))
  assert(lastDay[0].subLabel?.includes('Cour 2'))

  // During hiatus (July–September Thursdays) -> NOT airing
  assert.equal(airsOn(series, '2026-07-02'), false)
  assert.equal(airsOn(series, '2026-08-20'), false)
  assert.equal(itemsOn('2026-08-20', [], [series]).length, 0)

  // Return date -> resumes automatically + return milestone
  assert.equal(airsOn(series, '2026-10-08'), true)
  const returnDay = itemsOn('2026-10-08', [], [series])
  assert.equal(returnDay.length, 1)
  assert.equal(returnDay[0].badge, 'return')
  assert.equal(returnDay[0].subLabel, 'Geht weiter · Cour 2')

  // Weeks after return -> keeps airing weekly!
  assert.equal(airsOn(series, '2026-10-15'), true)

  // Hiatus status without an explicit `until` window pauses repeats until `returnDate`
  const pausedHiatus = {
    id: 'hxh',
    title: 'Hunter x Hunter',
    status: 'hiatus',
    airing: { weekday: 6, returnDate: '2027-01-03', returnNote: 'Neue Folgen' },
  }
  assert.equal(airsOn(pausedHiatus, '2026-12-27'), false)
  assert.equal(airsOn(pausedHiatus, '2027-01-03'), true)
  assert.equal(itemsOn('2027-01-03', [], [pausedHiatus])[0]?.badge, 'return')

  // Completed / dropped series never air
  assert.equal(airsOn({ ...series, status: 'done' }, '2026-05-14'), false)
  assert.equal(airsOn({ ...series, status: 'dropped' }, '2026-05-14'), false)
  console.log('ok    Kalender: Laufend/Hiatus/Angekündigt, Zeitraum (von–bis), Pause & automatische Rückkehr')
}

/* -------------------------------------------------------------------------- */
/* 2. Imported release calendar filtering, field toggles & multi-device merge */
/* -------------------------------------------------------------------------- */

{
  const entries: CalendarFeedEntry[] = [
    {
      id: 'ani:1',
      date: '2026-12-24',
      time: '17:00',
      title: 'Overgeared',
      seriesKey: 'overgeared',
      season: 1,
      episode: 12,
      langCode: 'ger_sub',
      langLabel: 'Deutsch Sub',
      released: false,
      url: 'https://aniworld.to/anime/overgeared/staffel-1/episode-12',
      seriesUrl: 'https://aniworld.to/anime/overgeared',
      coverUrl: '',
    },
    {
      id: 'ani:2',
      date: '2026-12-24',
      time: '18:30',
      title: 'Overgeared',
      seriesKey: 'overgeared',
      season: 1,
      episode: 12,
      langCode: 'ger_dub',
      langLabel: 'Deutsch',
      released: false,
      url: 'https://aniworld.to/anime/overgeared/staffel-1/episode-12',
      seriesUrl: 'https://aniworld.to/anime/overgeared',
      coverUrl: '',
    },
    {
      id: 'ani:3',
      date: '2026-12-24',
      time: '20:00',
      title: 'Frieren',
      seriesKey: 'frieren',
      season: 2,
      episode: 4,
      langCode: 'eng_sub',
      langLabel: 'Englisch Sub',
      released: false,
      url: 'https://aniworld.to/anime/frieren/staffel-2/episode-4',
      seriesUrl: 'https://aniworld.to/anime/frieren',
      coverUrl: '',
    },
  ]

  // Merkliste has Overgeared with an OLD `/anime/stream/` URL — must still match!
  const merkliste = [{ title: 'Overgeared (Custom Name)', url: 'https://aniworld.to/anime/stream/overgeared/staffel-1/episode-5' }]

  const merkFeed: CalendarFeed = {
    id: 'feed-ani',
    url: 'https://aniworld.to/animekalender',
    provider: 'aniworld',
    label: 'AniWorld',
    mode: 'merkliste',
    selectedSeries: [],
    languages: ['ger_dub'],
    fields: { time: true, episode: true, language: true, link: false },
    enabled: true,
    updatedAt: 1000,
  }

  const hitsMerk = feedMatchesOn('2026-12-24', [merkFeed], { 'feed-ani': entries }, merkliste)
  assert.equal(hitsMerk.length, 1)
  assert.equal(hitsMerk[0].entry.id, 'ani:2')
  assert.equal(hitsMerk[0].time, '18:30')
  assert.equal(formatFeedEntrySubtitle(merkFeed, hitsMerk[0].entry), 'S01E12 · Deutsch')

  // Field selection: hide time & language, keep episode
  const compactFeed: CalendarFeed = {
    ...merkFeed,
    mode: 'selected',
    selectedSeries: ['frieren'],
    languages: [],
    fields: { time: false, episode: true, language: false, link: true },
  }
  const hitsSelected = feedMatchesOn('2026-12-24', [compactFeed], { 'feed-ani': entries }, merkliste)
  assert.equal(hitsSelected.length, 1)
  assert.equal(hitsSelected[0].entry.title, 'Frieren')
  assert.equal(hitsSelected[0].time, '') // time hidden by field toggle
  assert.equal(formatFeedEntrySubtitle(compactFeed, hitsSelected[0].entry), 'S02E04')

  // All mode with no language filter returns all 3 entries
  const allFeed: CalendarFeed = { ...merkFeed, mode: 'all', languages: [], fields: DEFAULT_FEED_FIELDS }
  assert.equal(entries.filter((e) => matchesFeedFilter(allFeed, e, merkliste)).length, 3)

  // Multi-device merge with tombstones + CalendarFile round-trip
  const now = Date.now()
  const feedA: CalendarFeed = { ...merkFeed, updatedAt: now - 30_000 }
  const feedB: CalendarFeed = { ...merkFeed, label: 'AniWorld DE', updatedAt: now - 10_000 }
  const feedDeleted: CalendarFeed = { ...compactFeed, id: 'feed-old', updatedAt: now - 40_000 }
  const deletedAt = now - 20_000
  const merged = mergeCalendarFeeds([feedA, feedDeleted], [feedB], {}, { 'feed-old': deletedAt })
  assert.equal(merged.feeds.length, 1)
  assert.equal(merged.feeds[0].label, 'AniWorld DE')
  assert.equal(merged.removed['feed-old'], deletedAt)

  const fileA: CalendarFile = { v: 1, kind: 'sondra-kalender', events: [], removed: {}, feeds: [feedA], feedsRemoved: {} }
  const fileB: CalendarFile = { v: 1, kind: 'sondra-kalender', events: [], removed: {}, feeds: [feedB], feedsRemoved: { 'feed-old': deletedAt } }
  const checked = readCalendarFile(JSON.parse(JSON.stringify(fileA)))
  assert(checked && checked.feeds?.length === 1)
  const mergedFiles = mergeCalendars(fileA, fileB)
  assert.equal(mergedFiles.feeds?.[0]?.label, 'AniWorld DE')
  console.log('ok    Release-Kalender: Filter (Merkliste/Auswahl/Alle), Sprachen, Felder & Drive-Sync-Merge')
}

/* -------------------------------------------------------------------------- */
/* 3. Outdated Merkliste URL matching & auto-upgrade                          */
/* -------------------------------------------------------------------------- */

{
  // Legacy /anime/stream/ matches modern /anime/
  assert.equal(
    urlsMatchSeries('https://aniworld.to/anime/stream/overgeared/staffel-1/episode-3', 'https://aniworld.to/anime/overgeared'),
    true,
  )
  // Legacy s.to matches modern serienstream.to
  assert.equal(
    urlsMatchSeries('https://s.to/serie/stream/breaking-bad/staffel-2/episode-4', 'https://serienstream.to/serie/breaking-bad'),
    true,
  )
  // Different series never match
  assert.equal(
    urlsMatchSeries('https://aniworld.to/anime/overgeared', 'https://aniworld.to/anime/frieren'),
    false,
  )

  // Upgrade preserves current season/episode while updating host + dropping /stream/
  assert.equal(
    upgradeStoredSeriesUrl('https://s.to/serie/stream/breaking-bad/staffel-2/episode-4', 'https://serienstream.to/serie/breaking-bad'),
    'https://serienstream.to/serie/breaking-bad/staffel-2/episode-4',
  )
  assert.equal(
    upgradeStoredSeriesUrl('https://aniworld.to/anime/stream/overgeared/filme/film-1', 'https://aniworld.to/anime/overgeared'),
    'https://aniworld.to/anime/overgeared/staffel-0/episode-1',
  )
  assert.equal(
    upgradeStoredSeriesUrl('https://aniworld.to/anime/stream/overgeared', 'https://aniworld.to/anime/overgeared'),
    'https://aniworld.to/anime/overgeared',
  )
  console.log('ok    Veraltete Merkliste-Links werden erkannt und verlustfrei aktualisiert')
}

/* -------------------------------------------------------------------------- */
/* 4. „Anpassungen zurücksetzen“ preserves 100% of watch progress             */
/* -------------------------------------------------------------------------- */

{
  const customized = createMerkItem({
    id: 'series-1',
    url: 'https://aniworld.to/anime/stream/demon-slayer/staffel-2/episode-5',
    title: 'Mein eigener Titel',
    cover: 'data:image/jpeg;base64,/9j/custom',
    coverFrame: { x: 20, y: 80, zoom: 1.5 },
    tileFormat: 'manga',
    tags: ['Mein Tag'],
    notes: 'Eigene Notiz',
    season: 2,
    episode: 5,
    status: 'watching',
    seasons: [
      { number: 1, episodes: 26, watched: [1, 2, 3, 26], title: 'Custom S1', cover: 'data:image/png;base64,abc', coverFrame: { x: 10, y: 10, zoom: 1.2 } },
      { number: 2, episodes: 10, watched: [1, 2, 3, 4], title: 'Custom S2' },
      { number: 0, episodes: 1, watched: [1], title: 'Custom Film' },
    ],
  })

  const reset = resetItemFromMetadata(customized, {
    canonicalUrl: 'https://aniworld.to/anime/demon-slayer',
    seriesTitle: 'Demon Slayer',
    coverUrl: 'https://aniworld.to/media/images/demon-slayer.jpg',
    description: 'Offizielle Beschreibung vom Anbieter.',
    genres: ['Action', 'Fantasy'],
    seasons: [
      { number: 1, episodes: 26 },
      { number: 2, episodes: 18 },
      { number: 3, episodes: 11 },
      { number: 0, episodes: 2 },
    ],
    hasMovies: true,
    episodeDuration: 24,
  })

  // Customizations stripped & replaced from link metadata
  assert.equal(reset.title, 'Demon Slayer')
  assert.equal(reset.url, 'https://aniworld.to/anime/demon-slayer/staffel-2/episode-5')
  assert.equal(reset.cover, 'https://aniworld.to/media/images/demon-slayer.jpg')
  assert.equal(reset.coverFrame, undefined)
  assert.equal(reset.tileFormat, undefined)
  assert.deepEqual(reset.tags, ['Action', 'Fantasy'])
  assert.equal(reset.notes, 'Offizielle Beschreibung vom Anbieter.')
  assert.equal(reset.episodeDuration, 24)

  // Custom season titles/covers stripped, fresh episode counts applied, AND 100% watch progress preserved!
  const s1 = reset.seasons?.find((s) => s.number === 1)
  const s2 = reset.seasons?.find((s) => s.number === 2)
  const s3 = reset.seasons?.find((s) => s.number === 3)
  const s0 = reset.seasons?.find((s) => s.number === 0)
  assert.deepEqual(s1?.watched, [1, 2, 3, 26])
  assert.equal(s1?.title, undefined)
  assert.equal(s1?.cover, undefined)
  assert.equal(s1?.coverFrame, undefined)
  assert.deepEqual(s2?.watched, [1, 2, 3, 4])
  assert.equal(s2?.episodes, 18)
  assert.equal(s3?.episodes, 11)
  assert.deepEqual(s3?.watched, [])
  assert.deepEqual(s0?.watched, [1])
  assert.equal(s0?.episodes, 2)
  assert.equal(reset.season, 2)
  assert.equal(reset.episode, 5)
  console.log('ok    „Anpassungen zurücksetzen“ erneuert Cover, Titel, Tags & Staffeln und bewahrt den Fortschritt')
}

console.log('\nKalender-Feeds & Merkliste-Extras: alles in Ordnung')
