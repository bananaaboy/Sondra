/**
 * „Einstellungen“ (1.2.23, „Einstellungen, wo nicht Tab sind … Google Drive, PIN und so weiter“; 1.3.1 neu gestaltet
 * „im Stil vom Lockscreen“): one window, opened from the gear in the header, the footer and `openSettings(part?)`.
 *
 * The parts are the lock's world: each has a shape of its own (`lib/shapes.ts`) that the picture at the top of the part
 * changes into (no turning), with the same spring as the PIN pad. At a desk the parts stand in a column on the left and the chosen one
 * fills the right; on a phone the window is a list of the parts, and a part opens in its place with „Zurück“.
 *
 * Darstellung (theme, Festtage, vibration and its demo), Google Drive, PIN-Schutz (where it holds: this device or all of
 * them), Geräte (this device and the others of the account, with their PIN state), Lesen (the reader on this device,
 * the presets of each kind per hand), Abspielen und Herunterladen, Über Sondra. What was a setting elsewhere writes the
 * same keys as there.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useKept } from '../hooks/useKeptSession'
import { getDownloadChimeEnabled, setDownloadChimeEnabled } from '../lib/backgroundDownload'
import { IN_ANDROID_APP, IN_DESKTOP_APP } from '../lib/desktop'
import { saveBytes } from '../lib/download'
import {
  activeFesttag,
  allFesttageOff,
  allFesttageSeasonal,
  FESTTAGE,
  festtagPeriodLabel,
  isFesttagInSeason,
  setAllFesttage,
  setFesttagChoice,
  useFesttage,
  type FesttagId,
  type FesttagMode,
  type FesttageMap,
} from '../lib/festtage'
import {
  applyFullBackup,
  createFullBackup,
  inspectFullBackup,
  MIN_BACKUP_PASSWORD_LENGTH,
  type FullBackupApplyResult,
  type FullBackupPayload,
  type FullBackupSummary,
} from '../lib/fullBackup'
import { isOnline, removeDevice, renameThisDevice, setDevicesEnabled, useDevices, type DeviceRecord } from '../lib/devices'
import { connectDrive, disconnectDrive, driveLinked, openDriveDialog, setDriveSetting, useDrive } from '../lib/googleDrive'
import { HAPTICS_SUPPORTED, haptic, setHapticsEnabled, useHapticsEnabled } from '../lib/haptics'
import { PRESET_KINDS, PRESET_LABEL, PRESETS_BUILT_IN, setKindPreset, useKindPresets, type PresetKind } from '../lib/mangaSeries'
import { hasWindowEvents, setPauseOnMinimize, usePauseOnMinimize } from '../lib/pauseOnMinimize'
import { readerHand, setReaderDevice, useReaderDevice, type Hand } from '../lib/readerDevice'
import { ART_STEPS, shapePath, type ShapeName } from '../lib/shapes'
import { lessMotion } from '../lib/snow'
import type { ThemeChoice } from '../lib/theme'
import { checkPin, vaultSet, vaultSettings, waitBeforeTry } from '../lib/vault'
import { previewYear, wrappedWindow } from '../lib/wrapped'
import { openWrapped } from './wrapped/WrappedHost'
import { clearJournal, journalCounts, journalSince, setWrappedLogOn, useWrappedLog } from '../lib/wrappedLog'
import { PinPad } from './PinPad'
import { ShapeMark } from './ShapeArt'
import { BAND_OPTIONS, DIRECTION_OPTIONS, FIT_OPTIONS, LookPicture, lookWords, MODE_OPTIONS, nearestWidth, TileChoice, WIDTH_OPTIONS, type Look } from './panels/reader/ReadChoices'
import { APP_VERSION } from '../lib/version'
import { DeviceGlyph } from './DeviceSend'
import { DonatePart } from './DonatePart'
import { useDonationRoute } from '../lib/donate'
import { openGetAppDialog } from './GetApp'
import { ProfileSettings } from './Profiles'
import { PinSettings } from './PinDialog'
import { ReaderComfort } from './panels/reader/ReaderComfort'
import { PushSettingsLink } from './PushSettings'
import { VibrationDemo } from './VibrationDemo'
import { openWhatsNew } from './WhatsNew'
import { Button, Dialog, TextInput, Toggle } from './ui/primitives'

/* -- The parts and their shapes ------------------------------------------------------------------------------------ */

type PartId = 'darstellung' | 'drive' | 'profile' | 'pin' | 'geraete' | 'lesen' | 'abspielen' | 'ueber' | 'spenden'

interface PartInfo {
  id: PartId
  title: string
  /** One line under the title in the list, and at the top of the part. */
  line: string
  shapes: [ShapeName, ShapeName, ShapeName]
  glyph: ReactNode
}

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

const PARTS: PartInfo[] = [
  {
    id: 'darstellung',
    title: 'Darstellung',
    line: 'Hell oder dunkel, Festtage, Vibration',
    shapes: ['flower', 'cookie9', 'circle'],
    glyph: <path d="M12 4v1.5M12 18.5V20M4 12h1.5M18.5 12H20M6.3 6.3l1 1M16.7 16.7l1 1M6.3 17.7l1-1M16.7 7.3l1-1M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" {...stroke} />,
  },
  {
    id: 'drive',
    title: 'Google Drive',
    line: 'Abgleich zwischen Ihren Geräten',
    shapes: ['cookie7', 'squircle', 'cookie4'],
    glyph: <path d="M7 18h10.5a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.7-1.3A4 4 0 0 0 7 18z" {...stroke} />,
  },
  {
    id: 'profile',
    title: 'Profile',
    line: 'Was Merkliste und „Lesen“ zeigen, je Profil',
    shapes: ['cookie9', 'circle', 'clover'],
    glyph: (
      <g {...stroke}>
        <circle cx="9" cy="9" r="3.2" />
        <path d="M3.8 19a5.2 5.2 0 0 1 10.4 0M15.5 6.2a3 3 0 0 1 0 5.6M17.5 14.5a4.8 4.8 0 0 1 2.7 4.5" />
      </g>
    ),
  },
  {
    id: 'pin',
    title: 'PIN-Schutz',
    line: 'Verschlüsseln, Fingerabdruck, wo der PIN gilt',
    shapes: ['squircle', 'gem', 'cookie5'],
    glyph: (
      <g {...stroke}>
        <rect x="5" y="10.5" width="14" height="10" rx="3" />
        <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
      </g>
    ),
  },
  {
    id: 'geraete',
    title: 'Geräte',
    line: 'Dieses und Ihre anderen Geräte',
    shapes: ['clover', 'cookie9', 'squircle'],
    glyph: (
      <g {...stroke}>
        <rect x="3.5" y="5" width="12" height="9" rx="2" />
        <rect x="14" y="9" width="6.5" height="11" rx="1.8" />
        <path d="M6 18h6" />
      </g>
    ),
  },
  {
    id: 'lesen',
    title: 'Lesen',
    line: 'Der Leser und Vorgaben für Manga, Manhwa, Comic',
    shapes: ['burst', 'cookie4', 'gem'],
    glyph: <path d="M4 6.5c2.8-1 5.5-.8 8 1 2.5-1.8 5.2-2 8-1V18c-2.8-1-5.5-.8-8 1-2.5-1.8-5.2-2-8-1zM12 7.5V19" {...stroke} />,
  },
  {
    id: 'abspielen',
    title: 'Abspielen und Herunterladen',
    line: 'Pausieren, Klang, Sitzung, Meldungen',
    shapes: ['cookie5', 'flower', 'circle'],
    glyph: <path d="M9 7.5v9l7.5-4.5z" {...stroke} />,
  },
  {
    id: 'ueber',
    title: 'Über Sondra',
    line: `Fassung ${APP_VERSION}, Komplett-Sicherung, was neu ist`,
    shapes: ['gem', 'clover', 'cookie7'],
    glyph: <path d="M12 11v5.5M12 7.6v.2M12 3.8a8.2 8.2 0 1 0 0 16.4 8.2 8.2 0 0 0 0-16.4z" {...stroke} />,
  },
  {
    // Only listed where a way to donate exists (src/lib/donate.ts).
    id: 'spenden',
    title: 'Sondra unterstützen',
    line: 'Freiwillig — es schaltet nichts frei',
    shapes: ['clover', 'cookie9', 'flower'],
    glyph: <path d="M12 19.5s-7-4.3-7-9.4A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.1c0 5.1-7 9.4-7 9.4z" {...stroke} />,
  },
]

const partOf = (id: string | null | undefined): PartInfo | null => PARTS.find((part) => part.id === id) ?? null

/** A small shape with the part's sign: in ink and the part's own shape when chosen; pointed at, it takes that shape too. */
function PartMark({ part, on, size = 34 }: { part: PartInfo; on: boolean; size?: number }) {
  const rest = shapePath(on ? part.shapes[0] : 'squircle')
  return (
    <span aria-hidden className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <span
        className={`shape-morph absolute inset-0 [clip-path:var(--mark-rest)] group-hover:[clip-path:var(--mark-hover)] group-hover:scale-[1.06] group-active:scale-90 ${on ? 'bg-ink' : 'bg-panel-mid'}`}
        style={{ '--mark-rest': rest, '--mark-hover': shapePath(part.shapes[0]) } as CSSProperties}
      />
      <svg viewBox="0 0 24 24" width={size * 0.56} height={size * 0.56} className={`relative transition-transform duration-200 group-active:scale-90 ${on ? 'text-on-ink' : 'text-ink'}`}>
        {part.glyph}
      </svg>
    </span>
  )
}

/**
 * The picture at the top of a part: three shapes like the lock's, in the part's own (no turning: 1.3.1, „die
 * Drehanimation gefällt mir nicht“). It plays along instead: the layers lean towards the pointer, each by its depth;
 * pressed, they give way and spring back in the next shape; every choice made below gives it a beat.
 */
function PartArt({ part, size, beat, onTap }: { part: PartInfo; size: number; beat: number; onTap?: () => void }) {
  const box = useRef<HTMLSpanElement>(null)
  const [step, setStep] = useState(0)
  const [pressed, setPressed] = useState(false)
  const holding = useRef(false)
  const [bump, setBump] = useState(false)
  const seen = useRef(beat)
  // A choice below: a short swell, and the inner shape moves on.
  useEffect(() => {
    if (seen.current === beat) return undefined
    seen.current = beat
    setStep((value) => value + 1)
    setBump(true)
    const timer = window.setTimeout(() => setBump(false), 170)
    return () => window.clearTimeout(timer)
  }, [beat])
  // The pointer anywhere in the window: the layers lean towards it (not with reduced motion, not with a finger).
  useEffect(() => {
    const node = box.current
    const area = node?.closest('[data-settings]')
    if (!node || !area || lessMotion()) return undefined
    // At most once a frame, and only when the lean changed noticeably (1.3.2: every pointer event restyled the art).
    let frame = 0
    let at = { x: 0, y: 0 }
    let shown = { x: 0, y: 0 }
    // The pointer is only noted on each event; where the art stands is read once a frame, in the frame — reading it
    // in the event forced a layout right after the last lean was set (1.3.7).
    let pointer: { x: number; y: number } | null = null
    const apply = () => {
      frame = 0
      if (pointer) {
        const r = node.getBoundingClientRect()
        const clamp = (v: number) => Math.max(-1, Math.min(1, v))
        at = { x: clamp((pointer.x - (r.left + r.width / 2)) / 320), y: clamp((pointer.y - (r.top + r.height / 2)) / 320) }
      }
      if (Math.abs(at.x - shown.x) < 0.02 && Math.abs(at.y - shown.y) < 0.02) return
      shown = at
      node.style.setProperty('--lean-x', at.x.toFixed(2))
      node.style.setProperty('--lean-y', at.y.toFixed(2))
    }
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      pointer = { x: event.clientX, y: event.clientY }
      if (!frame) frame = requestAnimationFrame(apply)
    }
    const onLeave = () => {
      pointer = null
      at = { x: 0, y: 0 }
      if (!frame) frame = requestAnimationFrame(apply)
    }
    area.addEventListener('pointermove', onMove as EventListener)
    area.addEventListener('pointerleave', onLeave)
    return () => {
      cancelAnimationFrame(frame)
      area.removeEventListener('pointermove', onMove as EventListener)
      area.removeEventListener('pointerleave', onLeave)
    }
  }, [])
  const shapes: ShapeName[] = [part.shapes[0], step % 2 ? ART_STEPS[(step + 3) % ART_STEPS.length] : part.shapes[1], step ? ART_STEPS[step % ART_STEPS.length] : part.shapes[2]]
  const layers = [
    { scale: 1, depth: 3, tint: 'bg-panel-soft' },
    { scale: 0.72, depth: 7, tint: 'bg-panel-mid' },
    { scale: 0.46, depth: 12, tint: 'bg-ink' },
  ]
  const squeeze = pressed ? 0.88 : bump ? 1.08 : 1
  return (
    <span
      ref={box}
      aria-hidden
      data-part-art={step}
      className="relative grid shrink-0 cursor-pointer touch-manipulation select-none place-items-center"
      style={{ width: size, height: size, '--lean-x': '0', '--lean-y': '0' } as CSSProperties}
      onPointerDown={() => {
        holding.current = true
        setPressed(true)
        haptic('tap')
      }}
      onPointerUp={() => {
        if (!holding.current) return
        holding.current = false
        setPressed(false)
        setStep((value) => value + 1)
        onTap?.()
      }}
      onPointerLeave={() => {
        holding.current = false
        setPressed(false)
      }}
      onPointerCancel={() => {
        holding.current = false
        setPressed(false)
      }}
    >
      {layers.map((layer, index) => (
        <span
          key={index}
          className={`shape-morph absolute ${layer.tint}`}
          style={
            {
              width: size * layer.scale,
              height: size * layer.scale,
              clipPath: shapePath(shapes[index]),
              transform: `translate(calc(var(--lean-x) * ${layer.depth}px), calc(var(--lean-y) * ${layer.depth}px)) scale(${index === 0 ? squeeze : 1 + (squeeze - 1) * (1 + index * 0.4)})`,
              transitionDelay: `${index * 30}ms`,
            } as CSSProperties
          }
        />
      ))}
      <svg
        viewBox="0 0 24 24"
        width={size * 0.24}
        height={size * 0.24}
        className="relative text-on-ink transition-transform duration-300 ease-[var(--ease-spring)] motion-reduce:transition-none"
        style={{ transform: `translate(calc(var(--lean-x) * 14px), calc(var(--lean-y) * 14px)) scale(${squeeze})` }}
      >
        {part.glyph}
      </svg>
    </span>
  )
}

/* -- Small pieces ------------------------------------------------------------------------------------------------- */

/** A few choices of which one holds, as pills. */
function Choice<T extends string>({ label, value, options, onChange, disabled, onTint }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; disabled?: boolean; onTint?: boolean }) {
  return (
    <div className="flex flex-col gap-[8px]">
      <span className="text-small text-prose">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-[6px]">
        {options.map((option) => {
          const on = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled}
              onClick={() => {
                if (!on) haptic('tick')
                onChange(option.value)
              }}
              className={`press rounded-pill px-[14px] py-[6px] text-small transition-colors disabled:opacity-50 ${on ? 'bg-ink font-semibold text-on-ink' : onTint ? 'bg-canvas text-ink hover:bg-panel-mid' : 'bg-panel-soft text-ink hover:bg-panel-mid'}`}
            >
              {option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** A group inside a part: a heading of its own and air above; a line only between groups. */
function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-[12px] border-t border-rule/60 pt-[16px] first:border-t-0 first:pt-0">
      {title ? <h4 className="m-0 text-small font-semibold text-ink">{title}</h4> : null}
      {children}
    </div>
  )
}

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

function festtageStatusText(choices: FesttageMap, active: FesttagId | null, reducedMotion: boolean, now: Date): string {
  if (reducedMotion) {
    return 'Dieses Gerät bittet um weniger Bewegung — deshalb bleiben alle Festtage still, was auch gewählt ist.'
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

function LookPart({ themeChoice, onThemeChange }: { themeChoice: ThemeChoice; onThemeChange: (choice: ThemeChoice) => void }) {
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
            const isActive = !reducedMotion && active === entry.id
            return (
              <div
                key={entry.id}
                data-festtag-row={entry.id}
                className="flex flex-col gap-[8px] py-[10px] first:pt-[4px] last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-[14px]"
              >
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
            )
          })}
        </div>
      </Group>
      <Group title="Vibration">
        {HAPTICS_SUPPORTED ? (
          <>
            <Toggle
              label="Vibration"
              checked={vibration}
              onChange={setHapticsEnabled}
              hint={
                IN_ANDROID_APP
                  ? 'Ein kurzes Antippen beim PIN, bei Schaltern, beim Ziehen der Seiten, bei +1 und wenn etwas fertig ist. Ist die Berührungsrückmeldung des Handys aus, bleibt es still.'
                  : 'Ein kurzes Antippen beim PIN, bei Schaltern, beim Ziehen der Seiten, bei +1 und wenn etwas fertig ist.'
              }
            />
            <VibrationDemo enabled={vibration} />
          </>
        ) : (
          <p className="m-0 text-small text-prose">Vibration gibt es auf einem Handy — in der Android-App und in Chrome auf Android. Dieses Gerät kann nicht vibrieren.</p>
        )}
      </Group>
    </>
  )
}

/* -- Google Drive ------------------------------------------------------------------------------------------------- */

function DrivePart({ onLeave }: { onLeave: () => void }) {
  const drive = useDrive()
  const linked = driveLinked(drive)
  const [busy, setBusy] = useState(false)
  const account = drive.account ?? (drive.settings.email ? { name: drive.settings.name, email: drive.settings.email } : null)

  if (!drive.ready) return <p className="m-0 text-small text-prose">Sondra fragt nach, ob Google Drive eingerichtet ist …</p>
  if (!drive.configured) return <p className="m-0 text-small text-prose">Google Drive ist in dieser Fassung von Sondra nicht eingerichtet.</p>

  return (
    <>
      <Group>
        <p className="m-0 text-small text-prose" data-drive-state={linked ? 'linked' : drive.signingIn ? 'signing-in' : 'off'}>
          {drive.signingIn
            ? 'Die Anmeldung bei Google ist offen. Danach geht es hier von selbst weiter.'
            : linked
              ? `Verbunden${account?.email ? ` als ${account.email}` : ''}. Sondra sieht dort nur, was es selbst ablegt.`
              : 'Nicht verbunden. Mit Drive gleichen Merkliste, „Lesen“, die Galerie und — wenn Sie wollen — der PIN alle Geräte desselben Google-Kontos ab.'}
        </p>
        <div className="flex flex-wrap gap-[8px]">
          {linked ? (
            <Button
              size="sm"
              variant="quiet"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                void disconnectDrive().finally(() => setBusy(false))
              }}
            >
              Trennen
            </Button>
          ) : drive.signingIn ? null : (
            // Opened in the click itself: a browser lets a sign-in window through only from there.
            <Button size="sm" onClick={() => void connectDrive()}>
              Bei Google anmelden
            </Button>
          )}
          <Button
            size="sm"
            variant="quiet"
            onClick={() => {
              onLeave()
              openDriveDialog()
            }}
          >
            Ordner, Projekte und Übertragungen …
          </Button>
        </div>
      </Group>
      {linked ? (
        <Group title="Was abgeglichen wird">
          <Toggle label="Heruntergeladenes in Drive speichern" checked={drive.settings.autoDownloads} onChange={(next) => setDriveSetting({ autoDownloads: next })} />
          <Toggle label="Merkliste über Drive abgleichen" checked={drive.settings.merkliste} onChange={(next) => setDriveSetting({ merkliste: next })} />
          <Toggle label="„Lesen“ über Drive abgleichen" checked={drive.settings.lesen} onChange={(next) => setDriveSetting({ lesen: next })} />
          <Toggle label="Kalender über Drive abgleichen" checked={drive.settings.kalender} onChange={(next) => setDriveSetting({ kalender: next })} />
          <Toggle label="„Weiter bei“ über Drive abgleichen" checked={drive.settings.weiter} onChange={(next) => setDriveSetting({ weiter: next })} />
          <Toggle label="Wrapped-Tagebuch über Drive abgleichen" checked={drive.settings.tagebuch} onChange={(next) => setDriveSetting({ tagebuch: next })} />
        </Group>
      ) : null}
      <p role="note" className="m-0 rounded-nav bg-panel-cool px-[12px] py-[10px] text-small leading-[1.55] text-ink ring-1 ring-inset ring-rule">Was Sie in Drive speichern, verlässt dieses Gerät und liegt bei Google.</p>
    </>
  )
}

/* -- Geräte ------------------------------------------------------------------------------------------------------- */

function seenLabel(device: DeviceRecord, now: number): string {
  if (isOnline(device, now)) return 'offen'
  const minutes = Math.max(1, Math.round((now - device.seen) / 60_000))
  if (minutes < 60) return `vor ${minutes} Min.`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `vor ${hours} Std.`
  return `vor ${Math.round(hours / 24)} Tagen`
}

/** What a device's signed record says about its PIN (1.3.1); older versions say nothing. */
function pinOf(caps: string[] | undefined): string {
  if (!caps?.some((cap) => cap.startsWith('pin'))) return 'PIN unbekannt (ältere Fassung)'
  if (caps.includes('pin-shared')) return 'PIN des Kontos'
  if (caps.includes('pin')) return 'eigener PIN'
  return 'ohne PIN'
}

function DevicesPart({ go, onLeave }: { go: (id: PartId) => void; onLeave: () => void }) {
  const drive = useDrive()
  const devices = useDevices()
  const [naming, setNaming] = useState<string | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  const pin = vaultSettings()
  const linked = driveLinked(drive)

  const thisPin = pin ? (pin.shared ? 'PIN des Kontos — gilt auf allen Geräten, die ihn übernommen haben' : 'eigener PIN — nur auf diesem Gerät') : 'ohne PIN'

  return (
    <>
      <Group title="Dieses Gerät">
        <div className="flex items-start gap-[12px]" data-device-self>
          <span className="grid size-[40px] shrink-0 place-items-center rounded-nav bg-panel-soft text-ink">
            <DeviceGlyph kind={IN_ANDROID_APP ? 'android' : IN_DESKTOP_APP ? 'windows' : 'browser'} />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-[4px]">
            {naming !== null ? (
              <form
                className="flex flex-wrap items-center gap-[8px]"
                onSubmit={(event) => {
                  event.preventDefault()
                  setBusy(true)
                  void renameThisDevice(naming.trim() || devices.self?.name || '')
                    .then(() => setNaming(null))
                    .finally(() => setBusy(false))
                }}
              >
                <TextInput value={naming} onChange={(event) => setNaming(event.target.value)} aria-label="Name dieses Geräts" maxLength={40} autoFocus className="max-w-[260px]" />
                <Button size="sm" type="submit" disabled={busy}>
                  Speichern
                </Button>
                <Button size="sm" variant="quiet" type="button" onClick={() => setNaming(null)}>
                  Abbrechen
                </Button>
              </form>
            ) : (
              <p className="m-0 text-body font-semibold text-ink">{devices.self?.name ?? 'Dieses Gerät'}</p>
            )}
            <p className="m-0 text-small text-prose">{devices.self?.platform ? `${devices.self.platform} · ` : ''}{thisPin}</p>
            <div className="flex flex-wrap gap-[8px] pt-[4px]">
              {devices.self && naming === null ? (
                <Button size="sm" variant="quiet" onClick={() => setNaming(devices.self?.name ?? '')}>
                  Umbenennen
                </Button>
              ) : null}
              <Button size="sm" variant="quiet" onClick={() => go('pin')}>
                {pin ? 'PIN einstellen' : 'PIN festlegen'}
              </Button>
            </div>
          </div>
        </div>
      </Group>

      <Group title="Ihre anderen Geräte">
        {!linked ? (
          <p className="m-0 text-small text-prose">Geräte desselben Google-Kontos finden sich über Google Drive. Melden Sie sich zuerst unter „Google Drive“ an.</p>
        ) : !devices.enabled ? (
          <>
            <p className="m-0 text-small text-prose">Ist dieses Gerät verbunden, sehen Sie hier Ihre anderen Geräte — wann sie zuletzt offen waren und ob sie mit PIN geschützt sind — und können ihnen Dateien schicken.</p>
            <div>
              <Button size="sm" onClick={() => void setDevicesEnabled(true)}>
                Dieses Gerät verbinden
              </Button>
            </div>
          </>
        ) : devices.status === 'joining' && devices.devices.length === 0 ? (
          <p className="m-0 text-small text-prose">Sondra sieht in Drive nach …</p>
        ) : devices.devices.length === 0 ? (
          <p className="m-0 text-small text-prose">Noch kein anderes Gerät. Öffnen Sie Sondra auf einem anderen Gerät mit demselben Google-Konto und verbinden Sie es dort.</p>
        ) : (
          <ul className="rise-list m-0 flex list-none flex-col gap-[4px] p-0" data-device-list>
            {devices.devices.map((device) => {
              const online = isOnline(device, now)
              return (
                <li key={device.id} className="flex max-w-none flex-wrap items-center gap-x-[12px] gap-y-[6px] rounded-card px-[4px] py-[8px]" data-device={device.id}>
                  <span className="relative grid size-[36px] shrink-0 place-items-center rounded-nav bg-panel-soft text-ink">
                    <DeviceGlyph kind={device.kind} className="h-[18px] w-[18px]" />
                    {online ? <span className="absolute -right-[2px] -top-[2px] size-[9px] rounded-pill bg-ink ring-2 ring-canvas" aria-hidden /> : null}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-body font-semibold text-ink">{device.name}</span>
                    <span className="text-small text-prose">
                      {device.platform} · {seenLabel(device, now)} · <span data-device-pin>{pinOf(device.caps)}</span>
                    </span>
                  </div>
                  {online ? null : asking === device.id ? (
                    <span className="flex items-center gap-[6px]">
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          setBusy(true)
                          void removeDevice(device.id).finally(() => {
                            setBusy(false)
                            setAsking(null)
                          })
                        }}
                      >
                        Entfernen
                      </Button>
                      <Button size="sm" variant="quiet" onClick={() => setAsking(null)}>
                        Behalten
                      </Button>
                    </span>
                  ) : (
                    <Button size="sm" variant="quiet" onClick={() => setAsking(device.id)} aria-label={`${device.name} aus der Liste nehmen`}>
                      Aus der Liste …
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {linked && devices.enabled ? (
          <p className="m-0 text-small text-prose">
            Ein Gerät, das noch benutzt wird, trägt sich beim nächsten Öffnen wieder ein. Mit „PIN des Kontos“ gilt ein PIN, den Sie hier ändern, auf jedem dieser Geräte.
          </p>
        ) : null}
        {linked && devices.enabled ? (
          <div className="flex flex-wrap gap-[8px]">
            <Button
              size="sm"
              variant="quiet"
              onClick={() => {
                onLeave()
                location.hash = '#geraete'
              }}
            >
              Dateien senden …
            </Button>
            <Button size="sm" variant="quiet" onClick={() => void setDevicesEnabled(false)}>
              Dieses Gerät trennen
            </Button>
          </div>
        ) : null}
      </Group>
    </>
  )
}

/* -- Wrapped's journal ------------------------------------------------------------------------------------------ */

const SINCE = new Intl.DateTimeFormat('de-CH', { day: 'numeric', month: 'long', year: 'numeric' })

/** The switch for what Wrapped notes as it happens, and what it holds this year. */
function WrappedJournal() {
  const { on } = useWrappedLog()
  useWrappedLog((state) => state.version)
  const [asking, setAsking] = useState(false)
  const year = previewYear()
  const counts = journalCounts(year)
  const since = journalSince()
  const parts = [
    counts.ep ? `${counts.ep} ${counts.ep === 1 ? 'Folge' : 'Folgen'}` : '',
    counts.ch ? `${counts.ch} Kapitel` : '',
    counts.dl ? `${counts.dl} ${counts.dl === 1 ? 'Download' : 'Downloads'}` : '',
    counts.pic ? `${counts.pic} ${counts.pic === 1 ? 'Bild' : 'Bilder'}` : '',
  ].filter(Boolean)
  return (
    <div className="flex flex-col gap-[8px]" data-wrapped-journal>
      <Toggle
        label="Für Sondra Wrapped mitschreiben"
        checked={on}
        onChange={(next) => {
          setWrappedLogOn(next)
          haptic(next ? 'toggle-on' : 'toggle-off')
        }}
        hint="Jede Folge, die Sie abhaken, jedes Kapitel bis zur letzten Seite, jeder fertige Download und jedes Bild aus dem Leser wird gleich mit Datum festgehalten — auch wenn die Liste es später vergisst. Ganze Staffeln, die in einem Zug nachgetragen werden, zählen nicht. Unter dem PIN; mit Google Drive auf allen Geräten dasselbe, sodass Laptop und Handy ein Jahr ergeben."
      />
      <p className="m-0 text-small text-prose" data-wrapped-journal-count>
        {parts.length ? `${year} festgehalten: ${parts.join(', ')}` : `${year} ist noch nichts festgehalten.`}
        {since ? ` · seit ${SINCE.format(since)}` : ''}
      </p>
      {parts.length ? (
        asking ? (
          <span className="flex flex-wrap items-center gap-[8px]">
            <Button
              size="sm"
              onClick={() => {
                clearJournal()
                setAsking(false)
              }}
            >
              Festgehaltenes löschen
            </Button>
            <Button size="sm" variant="quiet" onClick={() => setAsking(false)}>
              Behalten
            </Button>
          </span>
        ) : (
          <span>
            <Button size="sm" variant="quiet" onClick={() => setAsking(true)}>
              Festgehaltenes löschen …
            </Button>
          </span>
        )
      ) : null}
    </div>
  )
}

/* -- Full backup („Komplett-Sicherung“) ------------------------------------------------------------------------- */

const BACKUP_DATE = new Intl.DateTimeFormat('de-CH', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

function formatBackupDate(iso: string): string {
  if (!iso) return ''
  const parsed = new Date(iso)
  return Number.isNaN(parsed.getTime()) ? '' : BACKUP_DATE.format(parsed)
}

function EyeGlyph({ shown }: { shown: boolean }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden className="size-[15px] shrink-0" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5Z" />
      <circle cx="10" cy="10" r="2.2" />
      {shown ? <path d="M3.5 16.5 16.5 3.5" /> : null}
    </svg>
  )
}

function formatApplySummary(result: FullBackupApplyResult): string {
  const parts: string[] = []
  if (result.merkliste.added > 0 || result.merkliste.updated > 0) {
    const sub = [
      result.merkliste.added ? `${result.merkliste.added} neu` : '',
      result.merkliste.updated ? `${result.merkliste.updated} aktualisiert` : '',
    ].filter(Boolean)
    parts.push(`Merkliste (${sub.join(', ')})`)
  }
  if (result.lesen.standsChanged > 0 || result.lesen.seriesChanged > 0 || result.lesen.extrasChanged > 0) {
    const sub = [
      result.lesen.seriesChanged ? `${result.lesen.seriesChanged} ${result.lesen.seriesChanged === 1 ? 'Serie' : 'Serien'}` : '',
      result.lesen.standsChanged ? `${result.lesen.standsChanged} ${result.lesen.standsChanged === 1 ? 'Lesestand' : 'Lesestände'}` : '',
      result.lesen.extrasChanged ? 'weitere Daten' : '',
    ].filter(Boolean)
    parts.push(`„Lesen“ (${sub.join(', ')})`)
  }
  if (result.profiles.added > 0 || result.profiles.updated > 0) {
    const sub = [
      result.profiles.added ? `${result.profiles.added} neu` : '',
      result.profiles.updated ? `${result.profiles.updated} aktualisiert` : '',
    ].filter(Boolean)
    parts.push(`Profile (${sub.join(', ')})`)
  }
  if (result.calendar.added > 0 || result.calendar.updated > 0) {
    const sub = [
      result.calendar.added ? `${result.calendar.added} neu` : '',
      result.calendar.updated ? `${result.calendar.updated} aktualisiert` : '',
    ].filter(Boolean)
    parts.push(`Kalender (${sub.join(', ')})`)
  }
  if (result.wrapped.added > 0) {
    parts.push(`Tagebuch (${result.wrapped.added} ${result.wrapped.added === 1 ? 'Eintrag' : 'Einträge'})`)
  }
  if (result.settings.applied > 0) {
    parts.push('Einstellungen übernommen')
  }
  const storageWarning =
    !result.merkliste.saved || !result.calendar.saved
      ? ' Hinweis: Der Gerätespeicher war teilweise voll — nicht alle Daten konnten gespeichert werden.'
      : ''
  if (parts.length === 0) {
    return `Alles aus dieser Sicherung war bereits auf aktuellem Stand.${storageWarning}`
  }
  return `Zusammengeführt: ${parts.join(' · ')}.${storageWarning}`
}

type ImportPhase =
  | { kind: 'idle' }
  | { kind: 'locked'; createdAt: string; appVersion: string }
  | { kind: 'preview'; encrypted: boolean; payload: FullBackupPayload; summary: FullBackupSummary }

/** Export and restore all portable Sondra data in one `.sondra` file, with optional encryption and preview. */
function FullBackupSection({ open, onThemeChange }: { open: boolean; onThemeChange: (choice: ThemeChoice) => void }) {
  const pickerRef = useRef<HTMLInputElement>(null)
  const [encrypt, setEncrypt] = useState(false)
  const [exportPassword, setExportPassword] = useState('')
  const [showExportPassword, setShowExportPassword] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportNote, setExportNote] = useState<{ ok: boolean; text: string } | null>(null)

  const [importSource, setImportSource] = useState<{ name: string; bytes: Uint8Array } | null>(null)
  const [importPhase, setImportPhase] = useState<ImportPhase>({ kind: 'idle' })
  const [importPassword, setImportPassword] = useState('')
  const [showImportPassword, setShowImportPassword] = useState(false)
  const [inspecting, setInspecting] = useState(false)
  const [applying, setApplying] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [importResult, setImportResult] = useState<string | null>(null)

  // Clear in-progress passwords and staged files when the settings dialog closes.
  useEffect(() => {
    if (open) return
    setExportPassword('')
    setShowExportPassword(false)
    setExportNote(null)
    setImportSource(null)
    setImportPhase({ kind: 'idle' })
    setImportPassword('')
    setShowImportPassword(false)
    setImportError(null)
    setImportResult(null)
  }, [open])

  const passwordTooShort = encrypt && exportPassword.length < MIN_BACKUP_PASSWORD_LENGTH

  const handleExport = async () => {
    if (exporting || passwordTooShort) return
    setExporting(true)
    setExportNote(null)
    try {
      const backup = await createFullBackup(encrypt ? { password: exportPassword } : undefined)
      saveBytes(backup.bytes, backup.filename, 'application/json')
      haptic('success')
      setExportNote({
        ok: true,
        text: backup.encrypted
          ? `Sicherung „${backup.filename}“ gespeichert (verschlüsselt).`
          : `Sicherung „${backup.filename}“ gespeichert.`,
      })
      if (encrypt) setExportPassword('')
    } catch {
      haptic('error')
      setExportNote({ ok: false, text: 'Die Sicherung liess sich nicht erstellen.' })
    } finally {
      setExporting(false)
    }
  }

  const cancelImport = () => {
    setImportSource(null)
    setImportPhase({ kind: 'idle' })
    setImportPassword('')
    setShowImportPassword(false)
    setImportError(null)
  }

  const handlePickFile = async (file: File) => {
    setInspecting(true)
    setImportError(null)
    setImportResult(null)
    setImportPassword('')
    setShowImportPassword(false)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const inspected = await inspectFullBackup(bytes)
      if (!inspected.ok) {
        haptic('error')
        setImportSource(null)
        setImportPhase({ kind: 'idle' })
        setImportError(inspected.error)
        return
      }
      setImportSource({ name: file.name, bytes })
      if (inspected.needsPassword) {
        setImportPhase({ kind: 'locked', createdAt: inspected.createdAt, appVersion: inspected.appVersion })
      } else {
        setImportPhase({
          kind: 'preview',
          encrypted: inspected.encrypted,
          payload: inspected.payload,
          summary: inspected.summary,
        })
      }
    } catch {
      haptic('error')
      setImportSource(null)
      setImportPhase({ kind: 'idle' })
      setImportError('Die Datei liess sich nicht lesen.')
    } finally {
      setInspecting(false)
    }
  }

  const handleUnlock = async () => {
    if (!importSource || inspecting || !importPassword) return
    setInspecting(true)
    setImportError(null)
    try {
      const inspected = await inspectFullBackup(importSource.bytes, importPassword)
      if (!inspected.ok) {
        haptic('error')
        setImportError(inspected.error)
        return
      }
      if (inspected.needsPassword) {
        setImportError('Bitte geben Sie das Passwort oder den PIN ein.')
        return
      }
      haptic('success')
      setImportPassword('')
      setShowImportPassword(false)
      setImportPhase({
        kind: 'preview',
        encrypted: inspected.encrypted,
        payload: inspected.payload,
        summary: inspected.summary,
      })
    } catch {
      haptic('error')
      setImportError('Die Sicherung liess sich nicht entsperren.')
    } finally {
      setInspecting(false)
    }
  }

  const handleApply = () => {
    if (importPhase.kind !== 'preview' || applying) return
    setApplying(true)
    setImportError(null)
    try {
      const result = applyFullBackup(importPhase.payload)
      if (result.settings.theme) onThemeChange(result.settings.theme)
      haptic('success')
      setImportResult(formatApplySummary(result))
      setImportSource(null)
      setImportPhase({ kind: 'idle' })
    } catch {
      haptic('error')
      setImportError('Die Daten liessen sich nicht zusammenführen.')
    } finally {
      setApplying(false)
    }
  }

  return (
    <div className="flex flex-col gap-[12px]" data-full-backup>
      <p className="m-0 text-small leading-[1.55] text-prose">
        Sichert Merkliste, „Lesen“, Profile, Kalender, Einstellungen und das Wrapped-Tagebuch in einer einzigen Datei — ohne Anmeldedaten, Tokens oder PINs. Beim Einlesen wird zusammengeführt statt überschrieben: Neueres auf diesem Gerät bleibt erhalten.
      </p>

      <Toggle
        label="Mit Passwort oder PIN verschlüsseln"
        checked={encrypt}
        onChange={(next) => {
          setEncrypt(next)
          setExportNote(null)
          if (!next) {
            setExportPassword('')
            setShowExportPassword(false)
          }
        }}
        hint="Schützt die Datei direkt auf diesem Gerät. Ohne Passwort bleibt sie als kompaktes JSON lesbar."
      />

      {encrypt ? (
        <div className="flex flex-col gap-[6px]">
          <div className="flex flex-wrap items-center gap-[8px]">
            <TextInput
              type={showExportPassword ? 'text' : 'password'}
              value={exportPassword}
              onChange={(event) => setExportPassword(event.target.value)}
              placeholder={`Mindestens ${MIN_BACKUP_PASSWORD_LENGTH} Zeichen`}
              aria-label="Passwort oder PIN für die Sicherung"
              autoComplete="new-password"
              data-backup-export-password
              className="min-w-[180px] flex-1"
            />
            <Button
              size="sm"
              variant="quiet"
              type="button"
              aria-pressed={showExportPassword}
              aria-label={showExportPassword ? 'Passwort verbergen' : 'Passwort anzeigen'}
              onClick={() => setShowExportPassword((shown) => !shown)}
            >
              <EyeGlyph shown={showExportPassword} />
              {showExportPassword ? 'Verbergen' : 'Anzeigen'}
            </Button>
          </div>
          {exportPassword.length > 0 && passwordTooShort ? (
            <p className="m-0 text-micro text-muted">Mindestens {MIN_BACKUP_PASSWORD_LENGTH} Zeichen erforderlich.</p>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-[8px]">
        <Button size="sm" data-backup-export disabled={exporting || passwordTooShort} onClick={() => void handleExport()}>
          {exporting ? 'Wird erstellt …' : 'Alles sichern'}
        </Button>
        <input
          ref={pickerRef}
          type="file"
          accept=".sondra,.json,application/json"
          className="hidden"
          aria-hidden
          tabIndex={-1}
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void handlePickFile(file)
            event.target.value = ''
          }}
        />
        <Button
          size="sm"
          variant="quiet"
          data-backup-import
          disabled={exporting || inspecting || applying}
          onClick={() => pickerRef.current?.click()}
        >
          Sicherung einlesen
        </Button>
      </div>

      {exportNote ? (
        <p role={exportNote.ok ? 'status' : 'alert'} className={`m-0 text-small ${exportNote.ok ? 'text-prose' : 'font-medium text-ink'}`} data-backup-export-status>
          {exportNote.text}
        </p>
      ) : null}

      {importPhase.kind === 'locked' && importSource ? (
        <div className="part-in flex flex-col gap-[10px] rounded-card bg-panel-soft p-[14px]" data-backup-locked>
          <div className="flex flex-col gap-[2px]">
            <span className="text-small font-semibold text-ink">Verschlüsselte Sicherung</span>
            <span className="truncate text-small text-prose">
              {importSource.name}
              {formatBackupDate(importPhase.createdAt) ? ` · ${formatBackupDate(importPhase.createdAt)}` : ''}
              {importPhase.appVersion ? ` · Fassung ${importPhase.appVersion}` : ''}
            </span>
          </div>
          <form
            className="flex flex-col gap-[8px]"
            onSubmit={(event) => {
              event.preventDefault()
              void handleUnlock()
            }}
          >
            <div className="flex flex-wrap items-center gap-[8px]">
              <TextInput
                type={showImportPassword ? 'text' : 'password'}
                value={importPassword}
                onChange={(event) => {
                  setImportPassword(event.target.value)
                  if (importError) setImportError(null)
                }}
                placeholder="Passwort oder PIN eingeben"
                aria-label="Passwort oder PIN zum Entsperren"
                autoComplete="current-password"
                autoFocus
                data-backup-unlock-password
                className="min-w-[180px] flex-1"
              />
              <Button
                size="sm"
                variant="quiet"
                type="button"
                aria-pressed={showImportPassword}
                aria-label={showImportPassword ? 'Passwort verbergen' : 'Passwort anzeigen'}
                onClick={() => setShowImportPassword((shown) => !shown)}
              >
                <EyeGlyph shown={showImportPassword} />
                {showImportPassword ? 'Verbergen' : 'Anzeigen'}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-[8px]">
              <Button size="sm" type="submit" data-backup-unlock disabled={inspecting || !importPassword}>
                {inspecting ? 'Wird entsperrt …' : 'Entsperren'}
              </Button>
              <Button size="sm" variant="quiet" type="button" disabled={inspecting} onClick={cancelImport}>
                Abbrechen
              </Button>
            </div>
          </form>
          {importError ? (
            <p role="alert" className="m-0 text-small font-medium text-ink" data-backup-error>
              {importError}
            </p>
          ) : null}
        </div>
      ) : null}

      {importPhase.kind === 'preview' && importSource ? (
        <div className="part-in flex flex-col gap-[12px] rounded-card bg-panel-soft p-[14px]" data-backup-preview>
          <div className="flex flex-col gap-[2px]">
            <span className="text-small font-semibold text-ink">Vorschau: {importSource.name}</span>
            <span className="text-small text-prose">
              {[
                formatBackupDate(importPhase.summary.createdAt) ? `Erstellt am ${formatBackupDate(importPhase.summary.createdAt)}` : '',
                importPhase.summary.appVersion ? `Fassung ${importPhase.summary.appVersion}` : '',
                importPhase.encrypted ? 'verschlüsselt' : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
          <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-[20px] gap-y-[6px] border-t border-line/70 pt-[10px] text-small">
            <div className="contents">
              <dt className="text-prose">Merkliste</dt>
              <dd className="value m-0 text-right font-semibold text-ink">{importPhase.summary.merklisteCount.toLocaleString('de-CH')}</dd>
            </div>
            <div className="contents">
              <dt className="text-prose">„Lesen“ · Serien</dt>
              <dd className="value m-0 text-right font-semibold text-ink">{importPhase.summary.lesenSeriesCount.toLocaleString('de-CH')}</dd>
            </div>
            <div className="contents">
              <dt className="text-prose">„Lesen“ · Lesestände</dt>
              <dd className="value m-0 text-right font-semibold text-ink">{importPhase.summary.lesenStandsCount.toLocaleString('de-CH')}</dd>
            </div>
            <div className="contents">
              <dt className="text-prose">Profile</dt>
              <dd className="value m-0 text-right font-semibold text-ink">{importPhase.summary.profilesCount.toLocaleString('de-CH')}</dd>
            </div>
            <div className="contents">
              <dt className="text-prose">Kalender-Termine</dt>
              <dd className="value m-0 text-right font-semibold text-ink">{importPhase.summary.calendarCount.toLocaleString('de-CH')}</dd>
            </div>
            <div className="contents">
              <dt className="text-prose">Wrapped-Tagebuch</dt>
              <dd className="value m-0 text-right font-semibold text-ink">{importPhase.summary.journalCount.toLocaleString('de-CH')}</dd>
            </div>
            <div className="contents">
              <dt className="text-prose">Einstellungen</dt>
              <dd className="value m-0 text-right font-semibold text-ink">{importPhase.summary.hasSettings ? 'enthalten' : 'keine'}</dd>
            </div>
          </dl>
          <div className="flex flex-wrap items-center gap-[8px]">
            <Button size="sm" data-backup-apply disabled={applying} onClick={handleApply}>
              {applying ? 'Wird zusammengeführt …' : 'Zusammenführen'}
            </Button>
            <Button size="sm" variant="quiet" disabled={applying} onClick={cancelImport}>
              Abbrechen
            </Button>
          </div>
          {importError ? (
            <p role="alert" className="m-0 text-small font-medium text-ink" data-backup-error>
              {importError}
            </p>
          ) : null}
        </div>
      ) : null}

      {importPhase.kind === 'idle' && importError ? (
        <p role="alert" className="m-0 text-small font-medium text-ink" data-backup-error>
          {importError}
        </p>
      ) : null}

      {importResult ? (
        <p role="status" className="m-0 text-small text-prose" data-backup-result>
          {importResult}
        </p>
      ) : null}
    </div>
  )
}

/* -- Lesen -------------------------------------------------------------------------------------------------------- */

/** Each kind its own still shape, as the states of a series have theirs. */
const KIND_SHAPE: Record<PresetKind, ShapeName> = { manga: 'flower', manhwa: 'cookie4', comic: 'clover', other: 'squircle' }

/**
 * One kind's preset, as a row that shows how it reads (a picture and its words) and opens to its tiles (15.12.2026:
 * the four kinds stood open at once as walls of pills, „hässlich“). One open at a time.
 */
function KindPreset({ hand, kind, open, onToggle }: { hand: Hand; kind: PresetKind; open: boolean; onToggle: () => void }) {
  const preset = useKindPresets((state) => state.presets[hand][kind])
  const built = PRESETS_BUILT_IN[hand][kind]
  const own = JSON.stringify({ ...built, ...preset }) !== JSON.stringify({ ...built })
  const look: Look = { mode: preset.mode ?? 'strip', rtl: preset.rtl, fit: preset.fit, width: preset.width }
  const body = `kind-${hand}-${kind}`
  return (
    <div className={`rounded-card transition-colors ${open ? 'bg-panel-soft' : ''}`} data-kind-preset={kind}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={body}
        onClick={onToggle}
        data-kind-toggle
        className={`press group flex w-full items-center gap-[12px] rounded-card p-[6px] pr-[12px] text-left ${open ? '' : 'hover:bg-panel-soft'}`}
      >
        <span className="relative block h-[42px] w-[56px] shrink-0 overflow-hidden rounded-[10px] ring-1 ring-rule">
          <LookPicture look={look} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-[6px] text-body font-semibold text-ink">
            <ShapeMark shape={KIND_SHAPE[kind]} tint="bg-ink" className="size-[12px]" />
            {PRESET_LABEL[kind]}
            {own ? <span className="rounded-pill bg-panel-mid px-[7px] py-[1px] text-micro font-semibold text-ink">eigene</span> : null}
          </span>
          <span className="block truncate text-small text-prose">{lookWords(look)}</span>
        </span>
        <svg viewBox="0 0 20 20" aria-hidden className={`size-[16px] shrink-0 text-ink transition-transform duration-200 ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8l4 4 4-4" />
        </svg>
      </button>
      {open ? (
        <div id={body} className="part-in flex flex-col gap-[14px] px-[12px] pb-[14px] pt-[6px]">
          {kind === 'other' ? <p className="m-0 text-small leading-[1.45] text-prose">Serien, deren Art Sondra nicht erkennt — die meisten Ordner mit schlichten Namen.</p> : null}
          <TileChoice label="Ansicht" value={look.mode} options={MODE_OPTIONS(look)} onChange={(mode) => setKindPreset(hand, kind, { mode })} />
          {look.mode === 'strip' ? (
            <TileChoice label="Breite" value={nearestWidth(look.width)} options={WIDTH_OPTIONS} onChange={(next) => setKindPreset(hand, kind, { width: Number(next) })} />
          ) : (
            <div className={`grid gap-[14px] ${look.mode === 'single' ? 'sm:grid-cols-2' : ''}`}>
              <TileChoice label="Richtung" value={look.rtl ? 'rtl' : 'ltr'} options={DIRECTION_OPTIONS(look)} onChange={(next) => setKindPreset(hand, kind, { rtl: next === 'rtl' })} />
              {look.mode === 'single' ? <TileChoice label="Einpassen" value={look.fit ?? 'height'} options={FIT_OPTIONS(look)} onChange={(fit) => setKindPreset(hand, kind, { fit })} /> : null}
            </div>
          )}
          {own ? (
            <button type="button" onClick={() => setKindPreset(hand, kind, null)} className="press self-start text-small font-semibold text-ink underline decoration-rule underline-offset-[3px] hover:decoration-ink">
              Wie Sondra es vorgibt
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

const HANDS: { value: Hand; label: string; glyph: string }[] = [
  { value: 'desk', label: 'Computer', glyph: 'M3 4.5h14v9H3zM7.5 17h5M10 13.5V17' },
  { value: 'phone', label: 'Handy', glyph: 'M6.5 2.5h7a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1zM9 15h2' },
]

function ReadPart() {
  const reader = useReaderDevice()
  const here = readerHand()
  const [hand, setHand] = useState<Hand>(here)
  const [open, setOpen] = useState<PresetKind | null>(null)
  return (
    <>
      <Group title="Auf diesem Gerät, für alle Serien">
        <TileChoice label="Wo die Seitenleiste steht" value={reader.band} options={BAND_OPTIONS} onChange={(band) => setReaderDevice({ band })} />
        <Toggle label="Vollbild beim Öffnen eines Kapitels" checked={reader.fullscreen} onChange={(fullscreen) => setReaderDevice({ fullscreen })} hint="Der Browser kann es ablehnen; dann bleibt es beim Fenster." />
        <ReaderComfort wide />
      </Group>
      <Group title="So beginnt eine neue Serie">
        <p className="m-0 text-small leading-[1.55] text-prose">
          Sondra erkennt Manga, Manhwa und Comic am Namen, an der Quelle oder an der Form der Seiten. Was Sie danach im Leser umstellen, gilt nur für diese eine Serie. Computer und Handy haben je ihre eigenen Vorgaben.
        </p>
        <div role="radiogroup" aria-label="Vorgaben für" className="flex gap-[4px] self-start rounded-pill bg-panel-soft p-[4px]">
          {HANDS.map((entry) => {
            const on = entry.value === hand
            return (
              <button
                key={entry.value}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={entry.value === here ? `${entry.label} (dieses Gerät)` : entry.label}
                onClick={() => {
                  if (!on) haptic('tick')
                  setHand(entry.value)
                  setOpen(null)
                }}
                className={`press flex items-center gap-[7px] rounded-pill px-[14px] py-[7px] text-small ${on ? 'bg-ink font-semibold text-on-ink' : 'text-ink hover:bg-panel-mid'}`}
              >
                <svg viewBox="0 0 20 20" aria-hidden className="size-[16px]" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
                  <path d={entry.glyph} />
                </svg>
                {entry.label}
                {entry.value === here ? <span className={`text-micro ${on ? 'text-on-ink' : 'text-prose'}`}>· dieses Gerät</span> : null}
              </button>
            )
          })}
        </div>
        <div className="flex flex-col gap-[2px]" data-kind-presets={hand}>
          {PRESET_KINDS.map((kind) => (
            <KindPreset key={`${hand}-${kind}`} hand={hand} kind={kind} open={open === kind} onToggle={() => setOpen((was) => (was === kind ? null : kind))} />
          ))}
        </div>
      </Group>
    </>
  )
}

/* -- Abspielen ---------------------------------------------------------------------------------------------------- */

function PlayPart({ open }: { open: boolean }) {
  const pause = usePauseOnMinimize((state) => state.on)
  const keep = useKept((state) => state.keep)
  const setKeep = useKept((state) => state.setKeep)
  const [chime, setChime] = useState(getDownloadChimeEnabled)
  useEffect(() => {
    if (open) setChime(getDownloadChimeEnabled())
  }, [open])
  return (
    <Group>
      <Toggle
        label="Beim Minimieren pausieren"
        checked={pause}
        onChange={setPauseOnMinimize}
        hint={
          hasWindowEvents()
            ? 'Alles, was in Sondra spielt — Player, Ton, Vorschauen — hält an, wenn das Fenster minimiert wird.'
            : 'Alles, was in Sondra spielt, hält an, wenn die Seite verlassen wird — auch beim Wechsel zu einem anderen Tab.'
        }
      />
      <Toggle
        label="Klang, wenn ein Download fertig ist"
        checked={chime}
        onChange={(next) => {
          setDownloadChimeEnabled(next)
          setChime(next)
        }}
      />
      <Toggle
        label="Sitzung auf diesem Gerät behalten"
        checked={keep}
        onChange={(next) => void setKeep(next)}
        hint={keep ? 'Nach dem Schliessen oder einem Update bietet Sondra die Dateien wieder an.' : 'Schliessen löscht alles. Für fremde oder geteilte Rechner.'}
      />
      <PushSettingsLink />
    </Group>
  )
}

/* -- The window --------------------------------------------------------------------------------------------------- */

function useWide(): boolean {
  const query = '(min-width: 640px)'
  const [wide, setWide] = useState(() => (typeof matchMedia === 'function' ? matchMedia(query).matches : true))
  useEffect(() => {
    const list = matchMedia(query)
    const change = () => setWide(list.matches)
    list.addEventListener('change', change)
    return () => list.removeEventListener('change', change)
  }, [])
  return wide
}

export default function SettingsDialog({
  open,
  part: asked,
  onClose,
  themeChoice,
  onThemeChange,
}: {
  open: boolean
  part?: string | null
  onClose: () => void
  themeChoice: ThemeChoice
  onThemeChange: (choice: ThemeChoice) => void
}) {
  const wide = useWide()
  const donation = useDonationRoute()
  const parts = donation ? PARTS : PARTS.filter((entry) => entry.id !== 'spenden')
  const [chosen, setChosen] = useState<PartId | null>(null)
  /** Choices made in the shown part: its picture plays along. */
  const [beat, setBeat] = useState(0)
  const body = useRef<HTMLDivElement>(null)
  /** An early look, asked for in „Über Sondra“: waits for the PIN when one is set. */
  const [peek, setPeek] = useState(false)
  const taps = useRef<{ count: number; at: number }>({ count: 0, at: 0 })

  useEffect(() => {
    if (open) setChosen(partOf(asked)?.id ?? null)
    setPeek(false)
    taps.current = { count: 0, at: 0 }
  }, [open, asked])

  const lookEarly = () => {
    onClose()
    openWrapped(previewYear())
  }
  const tapAbout = () => {
    const now = performance.now()
    taps.current = { count: taps.current.at && now - taps.current.at < 1500 ? taps.current.count + 1 : 1, at: now }
    if (taps.current.count < 9) return
    taps.current = { count: 0, at: 0 }
    if (vaultSet()) setPeek(true)
    else lookEarly()
  }

  // At a desk one part is always shown; on a phone the list comes first.
  const current = chosen ?? (wide ? 'darstellung' : null)
  const part = partOf(current)

  const go = (id: PartId) => {
    if (id !== current) haptic('tick')
    setPeek(false)
    setChosen(id)
    body.current?.scrollTo?.({ top: 0 })
    body.current?.closest('dialog')?.querySelector('.overflow-y-auto')?.scrollTo?.({ top: 0 })
  }

  const content = (id: PartId) => {
    switch (id) {
      case 'darstellung':
        return <LookPart themeChoice={themeChoice} onThemeChange={onThemeChange} />
      case 'drive':
        return <DrivePart onLeave={onClose} />
      case 'profile':
        return <ProfileSettings />
      case 'pin':
        return <PinSettings open={open && current === 'pin'} />
      case 'geraete':
        return <DevicesPart go={go} onLeave={onClose} />
      case 'lesen':
        return <ReadPart />
      case 'abspielen':
        return <PlayPart open={open} />
      case 'ueber':
        return (
          <>
            <Group>
              {peek ? <PeekPin onOpen={lookEarly} onCancel={() => setPeek(false)} /> : null}
              <p className="m-0 text-small text-prose">
                Sondra <span className="font-mono text-ink">{APP_VERSION}</span>
                {IN_ANDROID_APP ? ' · Android-App' : IN_DESKTOP_APP ? ' · Windows-App' : ' · im Browser'}
              </p>
              {wrappedWindow().open ? null : (
                <p className="m-0 text-small text-prose" data-wrapped-later>
                  Sondra Wrapped, Ihr Jahr in Zahlen, ist ab dem 1. Januar verfügbar.
                </p>
              )}
              <WrappedJournal />
              <div className="flex flex-wrap gap-[8px]">
                <Button
                  size="sm"
                  variant="quiet"
                  onClick={() => {
                    onClose()
                    openWhatsNew()
                  }}
                >
                  Was ist neu
                </Button>
                {wrappedWindow().open ? (
                  <Button
                    size="sm"
                    variant="quiet"
                    data-wrapped-open
                    onClick={() => {
                      onClose()
                      openWrapped(wrappedWindow().year)
                    }}
                  >
                    Sondra Wrapped {wrappedWindow().year}
                  </Button>
                ) : null}
                {IN_DESKTOP_APP || IN_ANDROID_APP ? null : (
                  <Button
                    size="sm"
                    variant="quiet"
                    onClick={() => {
                      onClose()
                      openGetAppDialog()
                    }}
                  >
                    Sondra als App
                  </Button>
                )}
                {donation ? (
                  <Button size="sm" variant="quiet" data-donate-open onClick={() => go('spenden')}>
                    Sondra unterstützen
                  </Button>
                ) : null}
              </div>
            </Group>
            <Group title="Komplett-Sicherung">
              <FullBackupSection open={open} onThemeChange={onThemeChange} />
            </Group>
          </>
        )
      case 'spenden':
        return <DonatePart route={donation} />
    }
  }

  const nav = (
    <nav aria-label="Teile der Einstellungen" className={wide ? 'sticky top-0 flex flex-col gap-[2px]' : 'rise-list flex flex-col gap-[2px]'}>
      {parts.map((entry) => {
        const on = entry.id === current
        return (
          <button
            key={entry.id}
            type="button"
            onClick={() => go(entry.id)}
            aria-current={on ? 'page' : undefined}
            data-settings-nav={entry.id}
            className={`press group flex items-center gap-[12px] rounded-card px-[10px] py-[8px] text-left transition-colors duration-200 ${on ? 'bg-panel-soft' : 'hover:bg-panel-soft/70'}`}
          >
            <PartMark part={entry} on={on} />
            <span className="flex min-w-0 flex-col">
              <span className={`text-small text-ink ${on ? 'font-semibold' : ''}`}>{entry.title}</span>
              {wide ? null : <span className="truncate text-small text-prose">{entry.line}</span>}
            </span>
            {wide ? null : (
              <svg viewBox="0 0 16 16" className="ml-auto size-[14px] shrink-0 text-prose" fill="none" aria-hidden>
                <path d="M6 3.5L10.5 8 6 12.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </button>
        )
      })}
    </nav>
  )

  const shown = part ? (
    <section key={part.id} aria-labelledby={`einstellungen-${part.id}`} className="part-in flex min-w-0 flex-col gap-[18px]" data-settings-part={part.id}>
      {wide ? null : (
        <button type="button" onClick={() => setChosen(null)} className="press flex items-center gap-[6px] self-start rounded-nav py-[4px] text-small text-ink" data-settings-back>
          <svg viewBox="0 0 16 16" className="size-[14px]" fill="none" aria-hidden>
            <path d="M10 3.5L5.5 8l4.5 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Alle Einstellungen
        </button>
      )}
      <header className="flex items-center gap-[16px]">
        <PartArt part={part} size={wide ? 76 : 60} beat={beat} onTap={part.id === 'ueber' ? tapAbout : undefined} />
        <div className="flex min-w-0 flex-col gap-[2px]">
          <h3 id={`einstellungen-${part.id}`} className="m-0 text-[20px] font-semibold leading-tight text-ink">
            {part.title}
          </h3>
          <p className="m-0 text-small text-prose">{part.line}</p>
        </div>
      </header>
      <div
        className="flex min-w-0 flex-col gap-[18px]"
        onClickCapture={(event) => {
          // Every choice made in a part gives its picture a beat.
          if ((event.target as HTMLElement).closest('button, input, [role="radio"], [role="switch"]')) setBeat((value) => value + 1)
        }}
      >
        {content(part.id)}
      </div>
    </section>
  ) : null

  return (
    <Dialog open={open} onClose={onClose} title="Einstellungen" size="lg">
      <div ref={body} className="pb-[max(0px,var(--edge-bottom))]" data-settings>
        {wide ? (
          <div className="grid min-h-[min(520px,70vh)] grid-cols-[220px_minmax(0,1fr)] items-start gap-[28px]">
            {nav}
            {shown}
          </div>
        ) : (
          (shown ?? nav)
        )}
      </div>
    </Dialog>
  )
}

/** The PIN once more before an early look; nothing else opens with it. */
function PeekPin({ onOpen, onCancel }: { onOpen: () => void; onCancel: () => void }) {
  const settings = vaultSettings()
  const digits = settings?.digits ?? true
  const [value, setValue] = useState('')
  const [wrong, setWrong] = useState(false)
  const [busy, setBusy] = useState(false)
  const submit = async (pin: string) => {
    if (busy || !pin) return
    if (waitBeforeTry() > 0) {
      setWrong(true)
      setValue('')
      return
    }
    setBusy(true)
    const ok = await checkPin(pin)
    setBusy(false)
    if (ok) {
      haptic('success')
      onOpen()
      return
    }
    haptic('error')
    setWrong(true)
    setValue('')
  }
  return (
    <div className="flex flex-col items-center gap-[12px] rounded-card bg-panel-soft p-[16px]" data-peek-pin>
      <p className="m-0 text-small text-ink">PIN eingeben</p>
      {digits ? (
        <PinPad
          value={value}
          onChange={(next) => {
            setValue(next)
            if (next) setWrong(false)
          }}
          onSubmit={(pin) => void submit(pin)}
          length={settings?.length ?? null}
          disabled={busy}
          wrong={wrong}
          label="PIN"
        />
      ) : (
        <form
          className="flex w-full max-w-[280px] gap-[8px]"
          onSubmit={(event) => {
            event.preventDefault()
            void submit(value)
          }}
        >
          <TextInput type="password" value={value} onChange={(event) => setValue(event.target.value)} aria-label="PIN" autoFocus className="flex-1" />
          <Button size="sm" type="submit" disabled={busy}>
            Weiter
          </Button>
        </form>
      )}
      {wrong ? <p className="m-0 text-small text-prose" role="status">Das war nicht der PIN.</p> : null}
      <Button size="sm" variant="quiet" onClick={onCancel}>
        Abbrechen
      </Button>
    </div>
  )
}
