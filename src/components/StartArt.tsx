/**
 * The pictures of the start page (2.12.2026, „die startseite auch redesigned
 * mit grafiken“): drawn here as SVG in the palette's own colours, never a
 * raster and never fetched — they follow the theme like any other surface,
 * cost a few hundred bytes and stay sharp on any screen.
 *
 * The rules they keep: the stage colours only on the stage (it is dark and
 * neutral in both themes), the ink for the one thing each picture is about,
 * tints and lines for the rest. No text inside a picture — a label belongs to
 * the tile beside it, where it is read and translated with the page. Each is
 * `aria-hidden`: the tile's own words say what it opens.
 *
 * Motion: none of their own. A picture arrives with its tile (`rise`); the
 * waveform's bars land once, one after another (`pop`, through `--delay`),
 * because that is the one picture that shows something being worked on.
 */

import type { ReactNode } from 'react'

/** A deterministic waveform: the same bars on every visit, loud in the middle. */
function bars(count: number, seed: number): number[] {
  return Array.from({ length: count }, (_, index) => {
    const t = index / (count - 1)
    const envelope = 0.35 + 0.65 * Math.sin(Math.PI * t)
    const wobble = 0.55 + 0.45 * Math.abs(Math.sin(index * 1.7 + seed) * Math.cos(index * 0.6 + seed * 2))
    return Math.max(0.12, envelope * wobble)
  })
}

const HERO_BARS = bars(44, 0.8)

/**
 * The way in: what Sondra works on, as one studio scene — a picture being
 * edited on the stage, its sound under it, a photo and a song beside it.
 */
export function HeroArt({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 560 320" className={className} aria-hidden focusable="false">
      {/* The stage: dark in both themes, like every editor's. */}
      <rect x="24" y="28" width="404" height="264" rx="16" className="fill-stage stroke-stage-line" strokeWidth="1" />
      {/* The picture on it. */}
      <rect x="44" y="48" width="364" height="140" rx="8" className="fill-stage-soft" />
      <circle cx="330" cy="88" r="18" className="fill-stage-accent" opacity="0.9" />
      <path d="M44 188 L132 112 L188 160 L238 122 L330 188 Z" className="fill-stage-line" />
      <path d="M190 188 L280 138 L360 188 Z" className="fill-stage-muted" opacity="0.35" />
      {/* A subtitle being placed. */}
      <rect x="156" y="160" width="140" height="16" rx="4" className="fill-stage" opacity="0.75" />
      <rect x="168" y="166" width="116" height="4" rx="2" className="fill-stage-ink" opacity="0.85" />
      {/* The sound, bar by bar, and the playhead over it. */}
      <g>
        {HERO_BARS.map((height, index) => {
          const h = Math.round(height * 56)
          const x = 52 + index * 8
          return (
            <rect
              key={index}
              x={x}
              y={240 - h / 2}
              width="4"
              height={h}
              rx="2"
              className={`pop ${index < 26 ? 'fill-stage-accent' : 'fill-stage-line'}`}
              style={{ ['--delay' as string]: `${120 + index * 6}ms`, transformBox: 'fill-box', transformOrigin: 'center' }}
            />
          )
        })}
      </g>
      <rect x="258" y="204" width="2" height="72" rx="1" className="fill-stage-ink" />
      <circle cx="259" cy="204" r="5" className="fill-stage-ink" />

      {/* A photo lying beside the stage. */}
      <g transform="rotate(4 452 196)">
        <rect x="372" y="128" width="164" height="148" rx="16" className="fill-raised stroke-line" strokeWidth="1.5" />
        <rect x="386" y="142" width="136" height="94" rx="8" className="fill-panel-mid" />
        <circle cx="490" cy="168" r="11" className="fill-ink" opacity="0.85" />
        <path d="M386 236 L430 192 L462 220 L486 200 L522 236 Z" className="fill-ink" opacity="0.55" />
        <rect x="386" y="248" width="84" height="6" rx="3" className="fill-line" />
        <rect x="386" y="260" width="52" height="6" rx="3" className="fill-line" />
      </g>

      {/* A song, as a small sheet with its note. */}
      <g transform="rotate(-5 468 64)">
        <rect x="400" y="22" width="140" height="80" rx="16" className="fill-panel-soft stroke-line" strokeWidth="1.5" />
        <rect x="414" y="36" width="52" height="52" rx="10" className="fill-ink" />
        <path
          d="M446 46v24a6 6 0 1 1-4-5.6V52l-12 3v19a6 6 0 1 1-4-5.6V50z"
          className="fill-on-ink"
        />
        <rect x="476" y="44" width="50" height="6" rx="3" className="fill-rule" />
        <rect x="476" y="58" width="34" height="6" rx="3" className="fill-line" />
        <rect x="476" y="74" width="50" height="4" rx="2" className="fill-line" />
        <rect x="476" y="74" width="22" height="4" rx="2" className="fill-ink" />
      </g>
    </svg>
  )
}

/* -- the task tiles ---------------------------------------------------------- */

/** The frame every tile picture shares: the same box, so the row reads as one. */
function Scene({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 160 90" className="h-full w-full" aria-hidden focusable="false">
      {children}
    </svg>
  )
}

/** Merkliste: three posters fanned out, the front one ticked off. */
function WatchlistScene() {
  return (
    <Scene>
      <rect x="34" y="18" width="40" height="58" rx="6" transform="rotate(-10 54 47)" className="fill-panel-strong stroke-line" strokeWidth="1.2" />
      <rect x="86" y="18" width="40" height="58" rx="6" transform="rotate(10 106 47)" className="fill-panel-strong stroke-line" strokeWidth="1.2" />
      <rect x="58" y="12" width="44" height="64" rx="6" className="fill-raised stroke-line" strokeWidth="1.2" />
      <rect x="63" y="17" width="34" height="34" rx="4" className="fill-ink" opacity="0.8" />
      <rect x="63" y="56" width="26" height="4" rx="2" className="fill-rule" />
      <rect x="63" y="64" width="34" height="3" rx="1.5" className="fill-line" />
      <rect x="63" y="64" width="20" height="3" rx="1.5" className="fill-ink" />
      <circle cx="102" cy="16" r="9" className="fill-ink" />
      <path d="M98 16.2l2.6 2.6 5-5.2" fill="none" className="stroke-on-ink" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </Scene>
  )
}

/** Lesen: an open book, a panel on each page. */
function ReadScene() {
  return (
    <Scene>
      <path d="M80 22 C66 14 44 14 30 18 V74 C44 70 66 70 80 78 Z" className="fill-raised stroke-line" strokeWidth="1.2" />
      <path d="M80 22 C94 14 116 14 130 18 V74 C116 70 94 70 80 78 Z" className="fill-raised stroke-line" strokeWidth="1.2" />
      <rect x="38" y="24" width="34" height="20" rx="3" className="fill-panel-mid" />
      <rect x="38" y="48" width="15" height="16" rx="3" className="fill-ink" opacity="0.75" />
      <rect x="57" y="48" width="15" height="16" rx="3" className="fill-panel-mid" />
      <rect x="88" y="24" width="34" height="40" rx="3" className="fill-panel-mid" />
      <circle cx="105" cy="40" r="8" className="fill-ink" opacity="0.75" />
      <path d="M80 22 V78" className="stroke-rule" strokeWidth="1.2" />
    </Scene>
  )
}

/** Kalender: a week, today marked, a time on it. */
function CalendarScene() {
  return (
    <Scene>
      <rect x="22" y="14" width="116" height="64" rx="8" className="fill-raised stroke-line" strokeWidth="1.2" />
      <rect x="22" y="14" width="116" height="14" rx="8" className="fill-panel-mid" />
      <rect x="22" y="22" width="116" height="6" className="fill-panel-mid" />
      {Array.from({ length: 7 }, (_, day) => (
        <g key={day}>
          <rect x={30 + day * 15.4} y="34" width="11" height="11" rx="3" className={day === 3 ? 'fill-ink' : 'fill-panel-soft'} />
          <rect x={30 + day * 15.4} y="50" width="11" height="4" rx="2" className={day === 1 || day === 5 ? 'fill-rule' : 'fill-line'} />
        </g>
      ))}
      <rect x="64" y="60" width="44" height="10" rx="5" className="fill-ink" />
      <rect x="70" y="64" width="22" height="2.5" rx="1.25" className="fill-on-ink" />
    </Scene>
  )
}

/** Abspielen: a screen with a film running on it. */
function PlayScene() {
  return (
    <Scene>
      <rect x="20" y="12" width="120" height="66" rx="8" className="fill-stage" />
      <path d="M20 66 L58 40 L80 56 L100 44 L140 70 V70 Q140 78 132 78 H28 Q20 78 20 70 Z" className="fill-stage-soft" />
      <circle cx="80" cy="38" r="13" className="fill-stage-ink" opacity="0.92" />
      <path d="M76 31.5v13l10.5-6.5z" className="fill-stage" />
      <rect x="30" y="68" width="100" height="3" rx="1.5" className="fill-stage-line" />
      <rect x="30" y="68" width="58" height="3" rx="1.5" className="fill-stage-accent" />
      <circle cx="88" cy="69.5" r="3.5" className="fill-stage-ink" />
    </Scene>
  )
}

/** Ordner: a folder with films peeking out. */
function FolderScene() {
  return (
    <Scene>
      <rect x="44" y="14" width="34" height="44" rx="4" transform="rotate(-8 61 36)" className="fill-raised stroke-line" strokeWidth="1.2" />
      <rect x="82" y="12" width="34" height="44" rx="4" transform="rotate(7 99 34)" className="fill-raised stroke-line" strokeWidth="1.2" />
      <rect x="86" y="18" width="26" height="18" rx="3" transform="rotate(7 99 34)" className="fill-ink" opacity="0.7" />
      <rect x="48" y="20" width="26" height="18" rx="3" transform="rotate(-8 61 36)" className="fill-panel-mid" />
      <path d="M28 34 a6 6 0 0 1 6-6 h22 l8 7 h62 a6 6 0 0 1 6 6 v31 a6 6 0 0 1-6 6 H34 a6 6 0 0 1-6-6 Z" className="fill-panel-strong stroke-rule" strokeWidth="1.2" />
      <path d="M28 44 h104 v28 a6 6 0 0 1-6 6 H34 a6 6 0 0 1-6-6 Z" className="fill-panel-mid" />
      <rect x="70" y="54" width="20" height="5" rx="2.5" className="fill-ink" />
    </Scene>
  )
}

/** Herunterladen: from an address down into this device. */
function DownloadScene() {
  return (
    <Scene>
      <rect x="22" y="12" width="116" height="16" rx="8" className="fill-raised stroke-line" strokeWidth="1.2" />
      <circle cx="32" cy="20" r="3" className="fill-rule" />
      <rect x="40" y="18" width="70" height="4" rx="2" className="fill-line" />
      <path d="M80 34 V58 M70 49 l10 10 10-10" fill="none" className="stroke-ink" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M44 58 v8 a6 6 0 0 0 6 6 h60 a6 6 0 0 0 6-6 v-8" fill="none" className="stroke-rule" strokeWidth="2.4" strokeLinecap="round" />
      <rect x="54" y="80" width="52" height="4" rx="2" className="fill-line" />
      <rect x="54" y="80" width="34" height="4" rx="2" className="fill-ink" />
    </Scene>
  )
}

/** Galerie: pictures in a grid, one held up. */
function GalleryScene() {
  return (
    <Scene>
      {[0, 1, 2].map((column) =>
        [0, 1].map((row) => (
          <rect key={`${column}-${row}`} x={30 + column * 34} y={14 + row * 34} width="30" height="30" rx="5" className="fill-panel-mid" />
        )),
      )}
      <g transform="rotate(-6 112 50)">
        <rect x="92" y="30" width="48" height="48" rx="6" className="fill-raised stroke-line" strokeWidth="1.2" />
        <rect x="97" y="35" width="38" height="30" rx="3" className="fill-ink" opacity="0.7" />
        <circle cx="126" cy="43" r="4" className="fill-raised" />
      </g>
    </Scene>
  )
}

/** Geräte: a phone and a laptop, something on the way between them. */
function DevicesScene() {
  return (
    <Scene>
      <rect x="20" y="20" width="76" height="48" rx="6" className="fill-raised stroke-line" strokeWidth="1.2" />
      <rect x="26" y="26" width="64" height="36" rx="3" className="fill-panel-mid" />
      <path d="M14 70 h88 l-6 6 H20 Z" className="fill-panel-strong" />
      <rect x="114" y="22" width="30" height="54" rx="7" className="fill-raised stroke-line" strokeWidth="1.2" />
      <rect x="118" y="28" width="22" height="40" rx="3" className="fill-panel-mid" />
      <path d="M58 44 H120" fill="none" className="stroke-ink" strokeWidth="2" strokeDasharray="3 4" strokeLinecap="round" />
      <rect x="100" y="38" width="12" height="12" rx="3" className="fill-ink" />
    </Scene>
  )
}

export type SceneId = 'merkliste' | 'reader' | 'calendar' | 'player' | 'folder' | 'downloader' | 'gallery' | 'devices'

export const SCENES: Record<SceneId, () => ReactNode> = {
  merkliste: WatchlistScene,
  reader: ReadScene,
  calendar: CalendarScene,
  player: PlayScene,
  folder: FolderScene,
  downloader: DownloadScene,
  gallery: GalleryScene,
  devices: DevicesScene,
}

/* -- the app dialog's pictures (3.12.2026) -------------------------------- */

/** Windows: a laptop with Sondra open on it — the tab row, tiles, one in ink. */
export function LaptopArt({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 210" className={className} aria-hidden focusable="false">
      <rect x="44" y="18" width="232" height="150" rx="12" className="fill-raised stroke-rule" strokeWidth="2" />
      <rect x="56" y="30" width="208" height="126" rx="6" className="fill-panel-soft" />
      {/* Header and tab row. */}
      <rect x="66" y="40" width="12" height="12" rx="3" className="fill-ink" />
      <rect x="84" y="43" width="40" height="6" rx="3" className="fill-rule" />
      <rect x="214" y="41" width="40" height="10" rx="5" className="fill-panel-mid" />
      {[0, 1, 2, 3, 4].map((index) => (
        <rect key={index} x={66 + index * 30} y="60" width="22" height="4" rx="2" className={index === 1 ? 'fill-ink' : 'fill-line'} />
      ))}
      <rect x="56" y="70" width="208" height="1" className="fill-line" />
      {/* Tiles, one being opened. */}
      {[0, 1, 2, 3].map((index) => (
        <g key={index} className="rise" style={{ ['--delay' as string]: `${160 + index * 70}ms` }}>
          <rect x={66 + index * 49} y="80" width="42" height="32" rx="5" className={index === 0 ? 'fill-ink' : 'fill-panel-mid'} opacity={index === 0 ? 0.85 : 1} />
          <rect x={66 + index * 49} y="117" width="30" height="4" rx="2" className="fill-rule" />
          <rect x={66 + index * 49} y="125" width="38" height="3" rx="1.5" className="fill-line" />
        </g>
      ))}
      <rect x="66" y="138" width="188" height="8" rx="4" className="fill-panel-mid" />
      <rect x="66" y="138" width="112" height="8" rx="4" className="fill-ink" opacity="0.75" />
      {/* The base. */}
      <path d="M20 172 H300 L290 186 Q288 190 282 190 H38 Q32 190 30 186 Z" className="fill-panel-mid stroke-rule" strokeWidth="2" strokeLinejoin="round" />
      <rect x="136" y="172" width="48" height="5" rx="2.5" className="fill-rule" />
    </svg>
  )
}

/** Android: a phone with the Merkliste on it — a poster, its progress, the shelf. */
export function PhoneArt({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 210" className={className} aria-hidden focusable="false">
      <rect x="112" y="8" width="96" height="194" rx="18" className="fill-raised stroke-rule" strokeWidth="2" />
      <rect x="120" y="22" width="80" height="166" rx="8" className="fill-panel-soft" />
      <rect x="146" y="13" width="28" height="4" rx="2" className="fill-rule" />
      {/* The card on top: poster, title, progress. */}
      <rect x="128" y="30" width="64" height="58" rx="7" className="fill-raised stroke-line" strokeWidth="1.2" />
      <rect x="134" y="36" width="24" height="36" rx="4" className="fill-ink" opacity="0.85" />
      <rect x="162" y="40" width="24" height="4" rx="2" className="fill-rule" />
      <rect x="162" y="48" width="18" height="3" rx="1.5" className="fill-line" />
      <rect x="134" y="78" width="52" height="4" rx="2" className="fill-line" />
      <rect x="134" y="78" width="32" height="4" rx="2" className="fill-ink" />
      {/* The shelf below. */}
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <rect
          key={index}
          x={128 + (index % 3) * 22}
          y={98 + Math.floor(index / 3) * 40}
          width="18"
          height="30"
          rx="4"
          className="rise fill-panel-mid"
          style={{ ['--delay' as string]: `${160 + index * 60}ms` }}
        />
      ))}
      <rect x="128" y="176" width="64" height="4" rx="2" className="fill-line" />
      {/* A download landing on it. */}
      <circle cx="232" cy="52" r="20" className="fill-ink" />
      <path d="M232 42v16M225 51l7 7 7-7" fill="none" className="stroke-on-ink" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="88" cy="150" r="14" className="fill-panel-mid stroke-rule" strokeWidth="1.5" />
      <path d="M82 150l4 4 8-8" fill="none" className="stroke-ink" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
