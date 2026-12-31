/**
 * Expandable series seasons & Filme browser for the Downloader.
 *
 * Pasting a series address (e.g. `https://aniworld.to/anime/overgeared`,
 * `https://aniworld.to/anime/demon-slayer-kimetsu-no-yaiba`, or SerienStream)
 * shows every season plus the „Filme“ tab as collapsible rows. Expanding a
 * season fetches only that season's episode list (zero upfront hoster probes),
 * and lets you play or download individual episodes, a custom selection, or
 * a full season — automatically filed into the series folder.
 */

import { useEffect, useState } from 'react'

import { getLanguageOrder } from '../../lib/languages'
import { seasonsOf, type SavedLinkItem } from '../../lib/merkliste'
import {
  resolveViaService,
  type StudioPlaylist,
  type StudioPlaylistItem,
  type StudioSeasonTab,
} from '../../lib/studio'
import { Loading, ShapeMark } from '../ShapeArt'
import { Button, Card, Notice } from '../ui/primitives'
import type { AniworldLanguagePref } from './DownloaderPanel'
import { Fold } from '../Fold'

export interface SeasonQueueEpisode {
  url: string
  title: string
  seasonNumber: number
  episodeNumber?: number
}

interface SeriesSeasonsViewProps {
  playlist: StudioPlaylist
  language: AniworldLanguagePref
  savedItem?: SavedLinkItem
  onQueueEpisodes: (episodes: SeasonQueueEpisode[], autoStart: boolean) => void
  onPlayEpisode: (episode: SeasonQueueEpisode) => void
  onSaveToMerkliste: () => void
  onOpenMerkliste?: () => void
  onClose: () => void
}

function episodeShortTitle(item: StudioPlaylistItem, seriesTitle: string): string {
  const cleanSeries = seriesTitle.trim()
  let t = item.title.trim()
  if (cleanSeries && t.toLowerCase().startsWith(cleanSeries.toLowerCase())) {
    t = t.slice(cleanSeries.length).replace(/^\s*[-–:|]\s*/, '')
  }
  t = t.replace(/^(?:S\d{2}E\d{2}|Film\s+\d+)\s*[-–:|]?\s*/i, '').trim()
  return t
}

function episodeBadge(item: StudioPlaylistItem, fallbackSeason: number): string {
  const s = item.seasonNumber ?? fallbackSeason
  const ep = item.episodeNumber
  if (s === 0) return ep ? `Film ${ep}` : 'Film'
  if (ep) return `E${String(ep).padStart(2, '0')}`
  return 'Folge'
}

function normalizeSeasonTabs(playlist: StudioPlaylist): StudioSeasonTab[] {
  const rawList = Array.isArray(playlist.seasons) ? playlist.seasons : []
  const fallbackSeason = typeof playlist.seasonNumber === 'number' ? playlist.seasonNumber : rawList[0]?.number
  const rootItems = Array.isArray(playlist.items) ? playlist.items : []
  return rawList.map((tab) => {
    const ownItems = Array.isArray(tab.items) ? tab.items : []
    const hydrateFromRoot = ownItems.length === 0 && rootItems.length > 0 && tab.number === fallbackSeason
    const items = hydrateFromRoot ? rootItems : ownItems
    const loaded = Boolean(tab.loaded || items.length > 0)
    const count = typeof tab.count === 'number' ? tab.count : items.length > 0 ? items.length : null
    return { ...tab, loaded, count, items }
  })
}

export function SeriesSeasonsView({
  playlist,
  language,
  savedItem,
  onQueueEpisodes,
  onPlayEpisode,
  onSaveToMerkliste,
  onOpenMerkliste,
  onClose,
}: SeriesSeasonsViewProps) {
  const seriesTitle = playlist.author || playlist.title.replace(/\s*-\s*(?:Staffel\s+\d+|Filme)$/i, '').trim() || 'Serie'

  const [seasons, setSeasons] = useState<StudioSeasonTab[]>(() => normalizeSeasonTabs(playlist))
  const [expanded, setExpanded] = useState<Record<number, boolean>>(() => {
    const initial: Record<number, boolean> = {}
    const list = normalizeSeasonTabs(playlist)
    const loadedTab = list.find((s) => s.loaded) ?? list[0]
    if (loadedTab) initial[loadedTab.number] = true
    return initial
  })
  const [loadingSeason, setLoadingSeason] = useState<Record<number, boolean>>({})
  const [seasonError, setSeasonError] = useState<Record<number, string>>({})
  const [selected, setSelected] = useState<Record<string, boolean>>({})

  // Reset state whenever a new series is resolved
  useEffect(() => {
    const list = normalizeSeasonTabs(playlist)
    setSeasons(list)
    const loadedTab = list.find((s) => s.loaded) ?? list[0]
    setExpanded(loadedTab ? { [loadedTab.number]: true } : {})
    setLoadingSeason({})
    setSeasonError({})
    setSelected({})
  }, [playlist])

  // Watched episodes lookup when series is tracked in Merkliste
  const watchedBySeason = new Map<number, Set<number>>()
  if (savedItem) {
    for (const s of seasonsOf(savedItem)) {
      watchedBySeason.set(s.number, new Set(s.watched))
    }
  }

  const toggleSeason = async (tab: StudioSeasonTab) => {
    const isOpen = Boolean(expanded[tab.number])
    if (isOpen) {
      setExpanded((prev) => ({ ...prev, [tab.number]: false }))
      return
    }
    setExpanded((prev) => ({ ...prev, [tab.number]: true }))

    if (tab.loaded || loadingSeason[tab.number]) return

    setLoadingSeason((prev) => ({ ...prev, [tab.number]: true }))
    setSeasonError((prev) => {
      const next = { ...prev }
      delete next[tab.number]
      return next
    })
    try {
      const fetched = await resolveViaService(tab.url, undefined, {
        language,
        languagePriority: getLanguageOrder(),
      })
      if (fetched.isPlaylist) {
        const matchedTab = fetched.seasons?.find((s) => s.number === tab.number && s.loaded)
        const loadedItems = matchedTab?.items?.length ? matchedTab.items : fetched.items
        setSeasons((prev) =>
          prev.map((s) =>
            s.number === tab.number
              ? { ...s, loaded: true, count: loadedItems.length, items: loadedItems }
              : s,
          ),
        )
      } else {
        setSeasonError((prev) => ({
          ...prev,
          [tab.number]: 'Keine Folgenliste für diese Staffel gefunden.',
        }))
      }
    } catch (cause) {
      setSeasonError((prev) => ({
        ...prev,
        [tab.number]: cause instanceof Error ? cause.message : 'Staffel konnte nicht geladen werden.',
      }))
    } finally {
      setLoadingSeason((prev) => ({ ...prev, [tab.number]: false }))
    }
  }

  const toggleSelectUrl = (epUrl: string) => {
    setSelected((prev) => {
      const next = { ...prev }
      if (next[epUrl]) delete next[epUrl]
      else next[epUrl] = true
      return next
    })
  }

  const toggleSelectSeason = (tab: StudioSeasonTab) => {
    const allSelected = tab.items.length > 0 && tab.items.every((ep) => selected[ep.url])
    setSelected((prev) => {
      const next = { ...prev }
      for (const ep of tab.items) {
        if (allSelected) delete next[ep.url]
        else next[ep.url] = true
      }
      return next
    })
  }

  const toQueueEpisode = (ep: StudioPlaylistItem, fallbackSeason: number): SeasonQueueEpisode => ({
    url: ep.url,
    title: ep.title,
    seasonNumber: ep.seasonNumber ?? fallbackSeason,
    episodeNumber: ep.episodeNumber,
  })

  const selectedEpisodes: SeasonQueueEpisode[] = []
  for (const tab of seasons) {
    for (const ep of tab.items) {
      if (selected[ep.url]) selectedEpisodes.push(toQueueEpisode(ep, tab.number))
    }
  }

  const yearsLabel =
    playlist.yearStart && playlist.yearEnd && playlist.yearEnd !== playlist.yearStart
      ? `${playlist.yearStart}–${playlist.yearEnd}`
      : playlist.yearStart
        ? playlist.isOngoing
          ? `${playlist.yearStart}–heute`
          : String(playlist.yearStart)
        : null

  const metaBits = [
    yearsLabel,
    playlist.ageRating,
    typeof playlist.ratingPercent === 'number' ? `${playlist.ratingPercent} %` : null,
    playlist.availableLanguages?.length
      ? playlist.availableLanguages.map((l) => l.label).join(' · ')
      : null,
  ].filter(Boolean)

  return (
    <Card tone="mint" className="rise">
      <div className="flex flex-col gap-[16px]" data-series-seasons-view>
        {/* Header: Poster + Series Info + Merkliste action */}
        <div className="flex flex-col gap-[14px] sm:flex-row sm:items-start">
        {playlist.coverUrl ? (
          <img
            src={playlist.coverUrl}
            alt={seriesTitle}
            className="h-[116px] w-[80px] shrink-0 rounded-nav object-cover ring-1 ring-line"
          />
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-[8px]">
            <ShapeMark shape="cookie9" tint="bg-panel-mid" className="size-[16px]" />
            <h3 className="display-sm min-w-0 break-words text-ink">{seriesTitle}</h3>
          </div>
          {metaBits.length > 0 ? (
            <p className="mt-[4px] text-small text-muted">{metaBits.join(' · ')}</p>
          ) : null}
          {playlist.genres && playlist.genres.length > 0 ? (
            <div className="mt-[8px] flex flex-wrap gap-[6px]">
              {playlist.genres.slice(0, 6).map((genre) => (
                <span
                  key={genre}
                  className="rounded-pill bg-raised px-[10px] py-[2px] text-[12px] text-prose ring-1 ring-inset ring-line"
                >
                  {genre}
                </span>
              ))}
            </div>
          ) : null}
          {playlist.description ? (
            <p className="mt-[8px] line-clamp-2 text-small leading-[1.5] text-prose">{playlist.description}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-[8px]">
          {savedItem ? (
            <Button type="button" size="sm" variant="quiet" onClick={onOpenMerkliste}>
              In „Serien“ · Öffnen
            </Button>
          ) : (
            <Button type="button" size="sm" variant="quiet" onClick={onSaveToMerkliste}>
              Zu „Serien“
            </Button>
          )}
          <Button type="button" size="sm" variant="ghost" onClick={onClose} title="Serienansicht schliessen">
            Schliessen
          </Button>
        </div>
      </div>

      {/* Auto-filing reassurance */}
      <div className="flex flex-wrap items-center justify-between gap-[10px] rounded-nav bg-raised px-[12px] py-[8px] text-small text-prose ring-1 ring-inset ring-line">
        <span>
          {seasons.length === 1
            ? '1 Staffel gefunden — klappen Sie Folgen zum Laden oder Abspielen auf.'
            : `${seasons.length} Bereiche gefunden (${seasons.map((s) => s.label).join(', ')}) — jede Staffel einzeln aufklappbar.`}
        </span>
        {selectedEpisodes.length > 0 ? (
          <Button
            type="button"
            size="sm"
            onClick={() => onQueueEpisodes(selectedEpisodes, true)}
            data-download-selected
          >
            Ausgewählte laden ({selectedEpisodes.length})
          </Button>
        ) : null}
      </div>

      {/* Expandable season & Filme rows */}
      <div className="flex flex-col gap-[8px]" data-series-seasons>
        {seasons.map((tab) => {
          const isOpen = Boolean(expanded[tab.number])
          const isLoading = Boolean(loadingSeason[tab.number])
          const err = seasonError[tab.number]
          const watchedSet = watchedBySeason.get(tab.number)
          const selectedCountInTab = tab.items.filter((ep) => selected[ep.url]).length
          const allSelectedInTab = tab.items.length > 0 && selectedCountInTab === tab.items.length

          return (
            <div
              key={tab.number}
              data-season-row={tab.number}
              className="overflow-hidden rounded-card bg-raised ring-1 ring-inset ring-line"
            >
              <div className="flex flex-wrap items-center justify-between gap-x-[10px] gap-y-[8px] px-[14px] py-[11px]">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  data-season-toggle={tab.number}
                  onClick={() => void toggleSeason(tab)}
                  className="press flex min-w-[160px] flex-1 items-center gap-[10px] text-left"
                >
                  <svg
                    viewBox="0 0 16 16"
                    aria-hidden
                    className={`size-[14px] shrink-0 text-muted transition-transform duration-[var(--dur-fast)] ${
                      isOpen ? 'rotate-90 text-ink' : ''
                    }`}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M6 3.5L10.5 8 6 12.5" />
                  </svg>
                  <ShapeMark
                    shape={tab.isMovies ? 'flower' : 'squircle'}
                    tint={isOpen ? 'bg-ink' : 'bg-panel-mid'}
                    className="size-[12px]"
                  />
                  <span className="whitespace-nowrap text-body font-semibold text-ink">{tab.label}</span>
                  <span className="value whitespace-nowrap text-small text-muted">
                    {isLoading
                      ? 'Lädt …'
                      : tab.loaded
                        ? `${tab.items.length} ${tab.isMovies ? (tab.items.length === 1 ? 'Film' : 'Filme') : tab.items.length === 1 ? 'Folge' : 'Folgen'}`
                        : 'Aufklappen'}
                  </span>
                  {selectedCountInTab > 0 ? (
                    <span className="rounded-pill bg-ink px-[8px] py-[1px] text-[11px] font-semibold text-on-ink">
                      {selectedCountInTab} gewählt
                    </span>
                  ) : null}
                </button>

                {tab.loaded && tab.items.length > 0 ? (
                  <div className="flex shrink-0 items-center gap-[6px]">
                    <Button
                      type="button"
                      size="sm"
                      variant="quiet"
                      data-download-season={tab.number}
                      onClick={() =>
                        onQueueEpisodes(
                          tab.items.map((ep) => toQueueEpisode(ep, tab.number)),
                          true,
                        )
                      }
                    >
                      {tab.isMovies ? 'Alle Filme laden' : 'Ganze Staffel laden'}
                    </Button>
                  </div>
                ) : null}
              </div>

              <Fold open={isOpen}>
                <div className="border-t border-line bg-panel-soft/60 px-[14px] py-[10px]">
                  {isLoading ? (
                    <Loading className="py-[8px]">Folgenliste wird geladen …</Loading>
                  ) : err ? (
                    <div className="flex flex-wrap items-center justify-between gap-[8px] py-[6px]">
                      <Notice tone="error" title="Konnte nicht geladen werden">
                        {err}
                      </Notice>
                      <Button type="button" size="sm" variant="quiet" onClick={() => void toggleSeason(tab)}>
                        Erneut versuchen
                      </Button>
                    </div>
                  ) : tab.items.length === 0 ? (
                    <p className="py-[8px] text-small text-muted">Keine Folgen in diesem Bereich gefunden.</p>
                  ) : (
                    <>
                      <div className="mb-[8px] flex flex-wrap items-center justify-between gap-[8px] text-small">
                        <button
                          type="button"
                          onClick={() => toggleSelectSeason(tab)}
                          className="press rounded-nav font-medium text-ink underline decoration-rule underline-offset-2 hover:decoration-ink"
                        >
                          {allSelectedInTab ? 'Auswahl aufheben' : 'Alle in diesem Bereich auswählen'}
                        </button>
                        {selectedCountInTab > 0 ? (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() =>
                              onQueueEpisodes(
                                tab.items
                                  .filter((ep) => selected[ep.url])
                                  .map((ep) => toQueueEpisode(ep, tab.number)),
                                true,
                              )
                            }
                          >
                            {selectedCountInTab} {selectedCountInTab === 1 ? 'Folge' : 'Folgen'} laden
                          </Button>
                        ) : null}
                      </div>

                      <ul className="divide-y divide-line border-t border-line">
                        {tab.items.map((ep, idx) => {
                          const epNum = ep.episodeNumber ?? idx + 1
                          const isChecked = Boolean(selected[ep.url])
                          const isSeen = Boolean(watchedSet?.has(epNum))
                          const subtitle = episodeShortTitle(ep, seriesTitle)

                          return (
                            <li
                              key={ep.url}
                              className="flex flex-wrap items-center justify-between gap-[8px] py-[8px]"
                            >
                              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-[10px]">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => toggleSelectUrl(ep.url)}
                                  className="size-[16px] shrink-0 accent-[var(--color-ink)]"
                                />
                                <span className="value w-[52px] shrink-0 text-small font-semibold text-ink">
                                  {episodeBadge(ep, tab.number)}
                                </span>
                                <span className="min-w-0 flex-1 truncate text-small text-prose">
                                  {subtitle || ep.title}
                                </span>
                                {isSeen ? (
                                  <span className="shrink-0 rounded-pill bg-panel-mid px-[8px] py-[1px] text-[11px] text-muted">
                                    Gesehen
                                  </span>
                                ) : null}
                              </label>
                              <div className="flex shrink-0 items-center gap-[6px]">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => onPlayEpisode(toQueueEpisode(ep, tab.number))}
                                >
                                  Abspielen
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="quiet"
                                  onClick={() => onQueueEpisodes([toQueueEpisode(ep, tab.number)], true)}
                                >
                                  Laden
                                </Button>
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                    </>
                  )}
                </div>
              </Fold>
            </div>
          )
        })}
      </div>

      {savedItem ? (
        <p className="text-small text-muted">
          Geladene Folgen werden automatisch in <span className="font-medium text-ink">{savedItem.title}</span> eingeordnet.
        </p>
      ) : null}
      </div>
    </Card>
  )
}
