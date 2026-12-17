/**
 * What makes long reading easier on this device (1.3.5, „der Reader braucht mehr Funktionen“): the screen stays on,
 * the pages drawn darker or warmer, a gap in the strip, how fast the strip scrolls by itself. The device's, not the
 * series' — the same in the reader's panel and under Settings → Lesen.
 */
import type { CSSProperties } from 'react'

import { haptic } from '../../../lib/haptics'
import { setReaderDevice, useReaderDevice } from '../../../lib/readerDevice'
import { shapePath, type ShapeName } from '../../../lib/shapes'
import { Slider, Toggle } from '../../ui/primitives'

const SPEED_SHAPES: ShapeName[] = ['squircle', 'cookie4', 'clover', 'flower', 'burst']
const SPEED_NAMES = ['Sehr langsam', 'Langsam', 'Mittel', 'Schnell', 'Sehr schnell']

export function ReaderComfort({ wide = false }: { wide?: boolean }) {
  const device = useReaderDevice()
  return (
    <div className="flex flex-col gap-[14px]" data-reader-comfort>
      <Toggle label="Bildschirm bleibt an" hint="Solange ein Kapitel offen ist." checked={device.awake} onChange={(awake) => setReaderDevice({ awake })} />
      <Slider
        label="Abdunkeln"
        display={device.dim > 0 ? `${Math.round(device.dim * 100)} %` : 'aus'}
        min={0}
        max={70}
        step={5}
        value={Math.round(device.dim * 100)}
        onChange={(event) => setReaderDevice({ dim: Number(event.target.value) / 100 })}
        data-reader-dim
      />
      <Toggle label="Warmes Licht" hint="Weniger Blau, für das Lesen am Abend." checked={device.warm} onChange={(warm) => setReaderDevice({ warm })} />
      <Toggle label="Abstand zwischen den Seiten" hint="Im Streifen: wo eine Seite endet, steht eine schmale Fuge." checked={device.gap} onChange={(gap) => setReaderDevice({ gap })} />
      <div data-reader-trim-toggle>
        <Toggle
          label="Ränder abschneiden"
          hint="Schneidet breite weisse oder schwarze Scan-Ränder automatisch ab."
          checked={Boolean(device.trimMargins)}
          onChange={(trimMargins) => setReaderDevice({ trimMargins })}
        />
      </div>
      <div className="flex flex-col gap-[8px]">
        <div className="flex items-baseline justify-between gap-[12px]">
          <span className="text-small text-prose" id="reader-auto-speed">
            Tempo von „Automatisch“
          </span>
          <span className="value text-small text-ink">{SPEED_NAMES[device.autoSpeed - 1]}</span>
        </div>
        <div role="radiogroup" aria-labelledby="reader-auto-speed" className={`grid grid-cols-5 gap-[6px] ${wide ? 'max-w-[320px]' : ''}`}>
          {SPEED_SHAPES.map((shape, index) => {
            const speed = index + 1
            const on = device.autoSpeed === speed
            return (
              <button
                key={speed}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={SPEED_NAMES[index]}
                onClick={() => {
                  haptic('tick')
                  setReaderDevice({ autoSpeed: speed })
                }}
                className="press group grid aspect-square place-items-center rounded-nav hover:bg-panel-soft"
              >
                <span
                  aria-hidden
                  className={`shape-morph block group-active:scale-90 ${on ? 'bg-ink' : 'bg-panel-mid group-hover:bg-ink/60'}`}
                  style={{ width: `${44 + index * 11}%`, height: `${44 + index * 11}%`, clipPath: shapePath(on ? shape : 'squircle') } as CSSProperties}
                />
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
