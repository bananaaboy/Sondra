/** Einstellungen → Lesen: the reader on this device, and how a new series begins. */
import { useState } from 'react'
import { haptic } from '../../lib/haptics'
import { PRESET_KINDS, PRESET_LABEL, PRESETS_BUILT_IN, setKindPreset, useKindPresets, type PresetKind } from '../../lib/mangaSeries'
import { readerHand, setReaderDevice, useReaderDevice, type Hand } from '../../lib/readerDevice'
import { type ShapeName } from '../../lib/shapes'
import { ShapeMark } from '../ShapeArt'
import { BAND_OPTIONS, DIRECTION_OPTIONS, FIT_OPTIONS, LookPicture, lookWords, MODE_OPTIONS, nearestWidth, TileChoice, WIDTH_OPTIONS, type Look } from '../panels/reader/ReadChoices'
import { ReaderComfort } from '../panels/reader/ReaderComfort'
import { Toggle } from '../ui/primitives'
import { Group } from './pieces'
import { Fold } from '../Fold'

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
      <Fold open={open}>
        <div id={body} className="flex flex-col gap-[14px] px-[12px] pb-[14px] pt-[6px]">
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
      </Fold>
    </div>
  )
}

const HANDS: { value: Hand; label: string; glyph: string }[] = [
  { value: 'desk', label: 'Computer', glyph: 'M3 4.5h14v9H3zM7.5 17h5M10 13.5V17' },
  { value: 'phone', label: 'Handy', glyph: 'M6.5 2.5h7a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1zM9 15h2' },
]

export function ReadPart() {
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
