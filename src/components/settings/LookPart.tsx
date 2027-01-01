/** Einstellungen → Darstellung: theme, Festtage, the Android widgets, vibration. */
import { useState } from 'react'

import { IN_ANDROID_APP } from '../../lib/desktop'
import { activeFesttag, allFesttageOff, allFesttageSeasonal, FESTTAGE, festtagPeriodLabel, isFesttagInSeason, setAllFesttage, setFesttagChoice, useFesttage, type FesttagId, type FesttagMode, type FesttageMap } from '../../lib/festtage'
import { HAPTICS_SUPPORTED, haptic, setHapticsEnabled, useHapticsEnabled } from '../../lib/haptics'
import { lessMotion } from '../../lib/snow'
import type { ThemeChoice } from '../../lib/theme'
import { FestFrieze } from '../fest/Frieze'
import { ShapeMark } from '../ShapeArt'
import { VibrationPlay } from '../vibration/VibrationPlay'
import { useVault } from '../../lib/useVault'
import { seals } from '../../lib/vault'
import { pinWidget, useWidgetPin } from '../../lib/widgetPin'
import { Button, Toggle } from '../ui/primitives'
import { Choice, Group } from './pieces'

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: 'light', label: 'Hell' },
  { value: 'system', label: 'Wie das System' },
  { value: 'dark', label: 'Dunkel' },
]
const FESTTAG_MODES: { value: FesttagMode; label: string }[] = [
  { value: 'season', label: 'Zur Zeit' },
  { value: 'always', label: 'Immer' },
  { value: 'off', label: 'Nie' },
]

function FesttagGlyph({ id, active }: { id: FesttagId; active: boolean }) {
  const tone = active ? 'text-on-ink' : 'text-ink'
  const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.35, strokeLinecap: 'round', strokeLinejoin: 'round' } as const
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={`size-[14px] ${tone}`}>
      {id === 'neujahr' ? (
        <g {...line}>
          <path d="M8 2.2 9.2 6.8 13.8 8 9.2 9.2 8 13.8 6.8 9.2 2.2 8 6.8 6.8Z" />
          <path d="M3.6 3.6l1 1M12.4 3.6l-1 1M3.6 12.4l1-1M12.4 12.4l-1-1" strokeWidth={1.15} />
        </g>
      ) : id === 'valentin' ? (
        <path d="M8 13.2s-4.6-2.9-4.6-6.2a2.6 2.6 0 0 1 4.6-1.6A2.6 2.6 0 0 1 12.6 7c0 3.3-4.6 6.2-4.6 6.2Z" {...line} />
      ) : id === 'ostern' ? (
        <g {...line}>
          <path d="M8 2.3C5.6 2.3 4.1 6.2 4.1 9.2a3.9 3.9 0 0 0 7.8 0C11.9 6.2 10.4 2.3 8 2.3Z" />
          <path d="M4.6 8.6l1.7-1.2 1.7 1.2 1.7-1.2 1.7 1.2" strokeWidth={1.15} />
        </g>
      ) : id === 'bundesfeier' ? (
        <path d="M8 3.2v9.6M3.2 8h9.6" fill="none" stroke="currentColor" strokeWidth={2.7} strokeLinecap="butt" />
      ) : id === 'halloween' ? (
        <g>
          <path d="M4.2 13V7.6a3.8 3.8 0 0 1 7.6 0V13l-1.9-1.2L8 13l-1.9-1.2L4.2 13Z" {...line} />
          <circle cx="6.7" cy="7.4" r="0.85" fill="currentColor" />
          <circle cx="9.3" cy="7.4" r="0.85" fill="currentColor" />
        </g>
      ) : id === 'schnee' ? (
        <g {...line}>
          <path d="M8 2.3v11.4M3.1 5.15l9.8 5.7M12.9 5.15l-9.8 5.7" />
          <polygon points="8,5.8 9.9,6.9 9.9,9.1 8,10.2 6.1,9.1 6.1,6.9" strokeWidth={1.1} />
        </g>
      ) : (
        <g {...line}>
          <path d="M8 2.4 4.7 7.1h2L3.8 11.4h8.4L9.3 7.1h2L8 2.4Z" />
          <path d="M8 11.4v2.3M6.4 13.7h3.2" />
        </g>
      )}
    </svg>
  )
}

/** The two widgets of the Android app (1.3.10); nothing at all outside it, or in an app before them. */
function Widgets() {
  const pin = useWidgetPin()
  const [refused, setRefused] = useState(false)
  const locked = useVault().set && seals('lists')
  if (pin === null) return null
  const put = (kind: 'next' | 'new') => {
    haptic('tick')
    void pinWidget(kind).then((ok) => setRefused(!ok))
  }
  return (
    <Group title="Auf dem Startbildschirm">
      <p className="m-0 max-w-none text-small text-prose">
        „Weiter“ zeigt, bei welcher Folge Sie stehen, „Neue Kapitel“, was diese Woche dazukam. Beide zeigen den Stand vom letzten Mal, als Sondra offen war.
        {locked ? ' Weil die Sperre für „Serien“ und „Lesen“ gilt, nennen sie keine Titel.' : ''}
      </p>
      {pin ? (
        <div className="flex flex-wrap gap-[8px]">
          <Button size="sm" variant="quiet" onClick={() => put('next')}>
            „Weiter“ hinzufügen
          </Button>
          <Button size="sm" variant="quiet" onClick={() => put('new')}>
            „Neue Kapitel“ hinzufügen
          </Button>
        </div>
      ) : null}
      {!pin || refused ? <p className="m-0 max-w-none text-small text-prose">So geht es von Hand: lange auf eine leere Stelle des Startbildschirms drücken, „Widgets“ wählen, dann „Sondra“.</p> : null}
    </Group>
  )
}

function festtageStatusText(choices: FesttageMap, active: FesttagId | null, reducedMotion: boolean, now: Date): string {
  if (reducedMotion) {
    return 'Dieses Gerät bittet um weniger Bewegung — deshalb steht der Schmuck still, und es fällt weder Schnee noch Konfetti.'
  }
  const alwaysEntry = FESTTAGE.find((entry) => choices[entry.id] === 'always')
  if (alwaysEntry) {
    if (alwaysEntry.id === 'schnee') {
      return 'Es schneit immer leise über der Seite — alle anderen Festtage sind ausgeschaltet. Leser, Player und Fenster bleiben frei.'
    }
    return `${alwaysEntry.title} ist immer aktiv — alle anderen Festtage sind ausgeschaltet. Leser, Player und Fenster bleiben frei.`
  }
  if (active !== null) {
    const activeMeta = FESTTAGE.find((entry) => entry.id === active)
    if (activeMeta) {
      return `Jetzt aktiv: ${activeMeta.title} (${festtagPeriodLabel(active, now.getFullYear())}). Leser, Player und Fenster bleiben frei.`
    }
  }
  if (allFesttageOff(choices)) {
    return 'Alle Festtage sind ausgeschaltet.'
  }
  return 'Die gewählten Festtage erscheinen während ihrer Tage von selbst. Leser, Player und Fenster bleiben frei.'
}

/* -- Darstellung -------------------------------------------------------------------------------------------------- */

export function LookPart({ open, themeChoice, onThemeChange }: { open: boolean; themeChoice: ThemeChoice; onThemeChange: (choice: ThemeChoice) => void }) {
  const vibration = useHapticsEnabled()
  const choices = useFesttage((state) => state.choices)
  const now = new Date()
  const reducedMotion = lessMotion()
  const active = activeFesttag(choices, now)
  const seasonalAll = allFesttageSeasonal(choices)
  const offAll = allFesttageOff(choices)
  return (
    <>
      <Group>
        <Choice label="Erscheinungsbild" value={themeChoice} options={THEMES} onChange={onThemeChange} />
      </Group>
      <Group title="Festtage">
        <p className="m-0 text-small text-prose" data-festtage-state>
          {festtageStatusText(choices, active, reducedMotion, now)}
        </p>
        <div className="flex flex-wrap gap-[6px]">
          <button
            type="button"
            data-festtage-all="season"
            aria-pressed={seasonalAll}
            onClick={() => {
              if (!seasonalAll) haptic('tick')
              setAllFesttage('season')
            }}
            className={`press rounded-pill px-[14px] py-[6px] text-small transition-colors ${seasonalAll ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-ink hover:bg-panel-mid'}`}
          >
            Alle zur Zeit
          </button>
          <button
            type="button"
            data-festtage-all="off"
            aria-pressed={offAll}
            onClick={() => {
              if (!offAll) haptic('tick')
              setAllFesttage('off')
            }}
            className={`press rounded-pill px-[14px] py-[6px] text-small transition-colors ${offAll ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-ink hover:bg-panel-mid'}`}
          >
            Alle aus
          </button>
        </div>
        <div className="flex flex-col divide-y divide-line/60">
          {FESTTAGE.map((entry) => {
            const mode = choices[entry.id]
            const inSeason = isFesttagInSeason(entry.id, now)
            const isActive = active === entry.id
            return (
              <div
                key={entry.id}
                data-festtag-row={entry.id}
                className="flex flex-col gap-[10px] py-[16px] first:pt-[4px] last:pb-0"
              >
                {/* What it looks like, whatever the date: the window hides the page behind it. */}
                <div className={`overflow-hidden rounded-card bg-canvas ring-1 ring-inset ring-line transition-opacity duration-200 ${mode === 'off' ? 'opacity-45' : ''}`}>
                  <FestFrieze id={entry.id} moving={false} preview />
                </div>
                <div className="flex flex-col gap-[8px] sm:flex-row sm:items-center sm:justify-between sm:gap-[14px]">
                <div className="flex min-w-0 flex-1 items-start gap-[10px]">
                  <ShapeMark shape={entry.shape} tint={isActive ? 'bg-ink' : 'bg-panel-mid'} className="mt-[1px] size-[28px]">
                    <FesttagGlyph id={entry.id} active={isActive} />
                  </ShapeMark>
                  <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
                    <div className="flex flex-wrap items-center gap-[6px]">
                      <span className="text-small font-semibold text-ink">{entry.title}</span>
                      {inSeason ? (
                        <span className="rounded-pill bg-panel-mid px-[7px] py-[1px] text-micro font-semibold text-ink">jetzt</span>
                      ) : null}
                    </div>
                    <p className="m-0 text-small leading-[1.45] text-prose">
                      {festtagPeriodLabel(entry.id, now.getFullYear())} · {entry.summary}
                    </p>
                  </div>
                </div>
                <div role="radiogroup" aria-label={entry.title} className="flex shrink-0 flex-wrap gap-[4px] pl-[38px] sm:pl-0">
                  {FESTTAG_MODES.map((opt) => {
                    const on = mode === opt.value
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => {
                          if (choices[entry.id] !== opt.value) haptic('tick')
                          setFesttagChoice(entry.id, opt.value)
                        }}
                        className={`press rounded-pill px-[11px] py-[5px] text-small transition-colors ${on ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-ink hover:bg-panel-mid'}`}
                      >
                        {opt.label}
                      </button>
                    )
                  })}
                </div>
                </div>
              </div>
            )
          })}
        </div>
      </Group>
      <Widgets />
      <Group title="Vibration">
        {HAPTICS_SUPPORTED ? (
          <>
            <Toggle
              label="Vibration"
              checked={vibration}
              onChange={setHapticsEnabled}
              hint={
                IN_ANDROID_APP
                  ? 'Ein kurzes Antippen beim Entsperren, bei Schaltern, beim Ziehen der Seiten, bei +1 und wenn etwas fertig ist. Ist die Berührungsrückmeldung des Handys aus, bleibt es still.'
                  : 'Ein kurzes Antippen beim Entsperren, bei Schaltern, beim Ziehen der Seiten, bei +1 und wenn etwas fertig ist.'
              }
            />
            <VibrationPlay enabled={vibration} open={open} />
          </>
        ) : (
          <p className="m-0 text-small text-prose">Vibration gibt es auf einem Handy — in der Android-App und in Chrome auf Android. Dieses Gerät kann nicht vibrieren.</p>
        )}
      </Group>
    </>
  )
}
