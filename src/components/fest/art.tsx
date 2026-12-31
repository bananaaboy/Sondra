/**
 * Everything the Festtage are drawn with (1.3.18): the ornaments on the garland and the figures on the footer's rule.
 * Flat, in full colour and in Sondra's own shapes (`lib/shapes.ts`) — a bauble is a cookie, a blossom the flower, a
 * lucky clover the clover. Colours come from `--fest-*` in `theme.css`, one set for paper and one for the dark sheet.
 */
import type { ReactNode } from 'react'
import { SHAPE_ANGLES, shapeRadii, type ShapeName } from '../../lib/shapes'

const memo = new Map<string, string>()
/** A shape as SVG points, `r` to its widest point. */
function points(name: ShapeName, cx: number, cy: number, r: number, turn = 0): string {
  const key = `${name}|${cx}|${cy}|${r}|${turn}`
  const kept = memo.get(key)
  if (kept) return kept
  const radii = shapeRadii(name)
  const text = SHAPE_ANGLES.map((angle, i) => `${(cx + r * radii[i] * Math.cos(angle + turn)).toFixed(1)},${(cy + r * radii[i] * Math.sin(angle + turn)).toFixed(1)}`).join(' ')
  memo.set(key, text)
  return text
}
const Form = ({ shape, cx = 20, cy = 20, r, fill, turn, opacity }: { shape: ShapeName; cx?: number; cy?: number; r: number; fill: string; turn?: number; opacity?: number }) => (
  <polygon points={points(shape, cx, cy, r, turn)} fill={fill} opacity={opacity} />
)

const RED = 'var(--fest-red)'
const GOLD = 'var(--fest-gold)'
const PINE = 'var(--fest-pine)'
const LEAF = 'var(--fest-leaf)'
const BLUSH = 'var(--fest-blush)'
const ORANGE = 'var(--fest-orange)'
const NIGHT = 'var(--fest-night)'
const SNOW = 'var(--fest-snow)'
const ICE = 'var(--fest-ice)'
const WOOD = 'var(--fest-wood)'
const LIGHT = 'var(--fest-light)'
/** Cream and near-black that stay what they are in both themes: a stripe on an egg, the eye of a bunny. */
const PAPER = 'var(--fest-paper)'
const COAL = 'var(--fest-coal)'

const STAR = 'M20 2.4 L24.9 13.4 L36.8 14.7 L27.9 22.7 L30.4 34.5 L20 28.4 L9.6 34.5 L12.1 22.7 L3.2 14.7 L15.1 13.4 Z'
const HEART = 'M20 36 C20 36 3 25.6 3 14.4 C3 8.4 7.6 4.4 12.4 4.4 C15.9 4.4 18.6 6.3 20 9 C21.4 6.3 24.1 4.4 27.6 4.4 C32.4 4.4 37 8.4 37 14.4 C37 25.6 20 36 20 36 Z'
const EGG = 'M20 2 C28.6 2 34.4 14.6 34.4 23.6 C34.4 32.4 28.2 38 20 38 C11.8 38 5.6 32.4 5.6 23.6 C5.6 14.6 11.4 2 20 2 Z'

const Cap = () => <rect x="16.4" y="0" width="7.2" height="5.4" rx="1.6" fill={GOLD} />
const Shine = ({ d = 'M9.6 17.6 C10.6 13.4 13.2 10.8 16.6 9.8' }: { d?: string }) => <path d={d} fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" opacity="0.55" />

function Egg({ id, fill, children }: { id: string; fill: string; children: ReactNode }) {
  return (
    <>
      <defs>
        <clipPath id={id}>
          <path d={EGG} />
        </clipPath>
      </defs>
      <path d={EGG} fill={fill} />
      <g clipPath={`url(#${id})`}>{children}</g>
      <Shine d="M11.4 18.4 C12.4 12.8 14.6 9 17.4 7" />
    </>
  )
}

/** A snow crystal: one arm, drawn six times. */
const Crystal = ({ arm, heart }: { arm: string; heart?: ReactNode }) => (
  <>
    <g fill="none" stroke={ICE} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      {[0, 60, 120, 180, 240, 300].map((turn) => (
        <path key={turn} d={arm} transform={`rotate(${turn} 20 20)`} />
      ))}
    </g>
    {heart}
  </>
)

const Face = ({ fill, y = 0 }: { fill: string; y?: number }) => (
  <g fill={fill} transform={`translate(0 ${y})`}>
    <path d="M12.2 17.2 L17.6 20.4 L11.4 21.4 Z" strokeLinejoin="round" stroke={fill} strokeWidth="1" />
    <path d="M27.8 17.2 L22.4 20.4 L28.6 21.4 Z" strokeLinejoin="round" stroke={fill} strokeWidth="1" />
    <path d="M9.8 26 L14.2 28.2 L17.2 26.6 L20 28.8 L22.8 26.6 L25.8 28.2 L30.2 26 C28.6 32.2 24.6 34.2 20 34.2 C15.4 34.2 11.4 32.2 9.8 26 Z" />
  </g>
)

/** A pumpkin of three ribs; its face is lit from inside (`data-fest-glow` flickers). */
const Pumpkin = () => (
  <>
    <path d="M19.4 9.4 C18.6 5.4 20 2.6 24 1.6" fill="none" stroke={LEAF} strokeWidth="3.4" strokeLinecap="round" />
    <ellipse cx="11.6" cy="23" rx="9.8" ry="13.4" fill={ORANGE} />
    <ellipse cx="28.4" cy="23" rx="9.8" ry="13.4" fill={ORANGE} />
    <ellipse cx="20" cy="23" rx="10" ry="14.6" fill="var(--fest-orange-lit)" />
    <g className="fest-glow">
      <Face fill={LIGHT} />
    </g>
  </>
)

const GhostBody = ({ smile = false }: { smile?: boolean }) => (
  <>
    <path d="M20 2 C10.6 2 6 9.4 6 18.4 V36 C8.4 38.6 10.8 38.6 13 36 C15.2 38.8 17.8 38.8 20 36 C22.2 38.8 24.8 38.8 27 36 C29.2 38.6 31.6 38.6 34 36 V18.4 C34 9.4 29.4 2 20 2 Z" fill="var(--fest-ghost)" />
    <ellipse cx="15" cy="16.6" rx="2.5" ry="3.5" fill={COAL} />
    <ellipse cx="25" cy="16.6" rx="2.5" ry="3.5" fill={COAL} />
    {smile ? <path d="M15.6 23.6 C17.6 26.4 22.4 26.4 24.4 23.6" fill="none" stroke={COAL} strokeWidth="2.2" strokeLinecap="round" /> : <ellipse cx="20" cy="24.8" rx="2.8" ry="3.6" fill={COAL} />}
    <circle cx="10.8" cy="21.8" r="1.9" fill={BLUSH} opacity="0.7" />
    <circle cx="29.2" cy="21.8" r="1.9" fill={BLUSH} opacity="0.7" />
  </>
)

export const BatShape = () => (
  <path
    d="M20 14.4 L17.8 9.6 L16 13.8 C12.4 9.4 6.8 8.4 1 11.4 C5.2 13.6 7 16.8 6.8 20.8 C10 18.6 12.8 19 15 21.6 C16.8 20.4 18.8 21.4 20 24.8 C21.2 21.4 23.2 20.4 25 21.6 C27.2 19 30 18.6 33.2 20.8 C33 16.8 34.8 13.6 39 11.4 C33.2 8.4 27.6 9.4 24 13.8 L22.2 9.6 Z"
    fill={NIGHT}
    stroke={NIGHT}
    strokeWidth="1.2"
    strokeLinejoin="round"
  />
)

/** One ornament in a box of 40 × 40, hung at the middle of its upper edge. */
export function Ornament({ kind, uid }: { kind: string; uid: string }) {
  switch (kind) {
    case 'bauble-red':
      return (
        <>
          <Cap />
          <circle cx="20" cy="22" r="17" fill={RED} />
          <path d="M3.6 24.6 q4.1 -5.4 8.2 0 t8.2 0 t8.2 0 t8.2 0" fill="none" stroke={PAPER} strokeWidth="2.6" strokeLinecap="round" />
          <Shine />
        </>
      )
    case 'bauble-gold':
      return (
        <>
          <Cap />
          <Form shape="cookie9" cy={22} r={17.4} fill={GOLD} />
          <Form shape="flower" cy={22} r={8.6} fill={PAPER} opacity={0.75} />
        </>
      )
    case 'bauble-pine':
      return (
        <>
          <Cap />
          <circle cx="20" cy="22" r="17" fill={LEAF} />
          <path d="M4.6 17 H35.4 M4.6 27 H35.4" stroke={GOLD} strokeWidth="2.4" />
          <circle cx="12" cy="22" r="1.8" fill={PAPER} />
          <circle cx="20" cy="22" r="1.8" fill={PAPER} />
          <circle cx="28" cy="22" r="1.8" fill={PAPER} />
        </>
      )
    case 'star':
      return <path d={STAR} fill={GOLD} stroke={GOLD} strokeWidth="2.6" strokeLinejoin="round" />
    case 'cane':
      return (
        <>
          <path d="M27 37 V14.4 C27 4 12.4 4 12.4 14.4 V17" fill="none" stroke={RED} strokeWidth="7" strokeLinecap="round" />
          <path d="M27 37 V14.4 C27 4 12.4 4 12.4 14.4 V17" fill="none" stroke={PAPER} strokeWidth="7" strokeDasharray="4 6.4" strokeDashoffset="-3" />
        </>
      )
    case 'burst':
      return (
        <>
          <g stroke={RED} strokeWidth="2.8" strokeLinecap="round">
            {Array.from({ length: 8 }, (_, i) => {
              const a = (i / 8) * 2 * Math.PI
              return <line key={i} x1={20 + Math.cos(a) * 8.6} y1={20 + Math.sin(a) * 8.6} x2={20 + Math.cos(a) * 14} y2={20 + Math.sin(a) * 14} />
            })}
          </g>
          {Array.from({ length: 8 }, (_, i) => {
            const a = ((i + 0.5) / 8) * 2 * Math.PI
            return <circle key={i} cx={20 + Math.cos(a) * 16.4} cy={20 + Math.sin(a) * 16.4} r="2.2" fill={GOLD} />
          })}
          <Form shape="burst" r={5} fill={GOLD} />
        </>
      )
    case 'heart-red':
      return (
        <>
          <path d={HEART} fill={RED} />
          <Shine d="M9 15.4 C9 12 10.8 10.2 13.2 9.8" />
        </>
      )
    case 'heart-blush':
      return (
        <>
          <path d={HEART} fill={BLUSH} />
          <path d="M20 29.4 C20 29.4 9.4 22.8 9.4 15.4 C9.4 12.4 11.4 10.6 13.6 10.6 C16.6 10.6 18.8 12.6 20 15 C21.2 12.6 23.4 10.6 26.4 10.6 C28.6 10.6 30.6 12.4 30.6 15.4 C30.6 22.8 20 29.4 20 29.4 Z" fill="none" stroke={PAPER} strokeWidth="1.8" strokeDasharray="0.1 3.4" strokeLinecap="round" />
        </>
      )
    case 'heart-line':
      return <path d={HEART} fill="none" stroke={RED} strokeWidth="4" strokeLinejoin="round" transform="translate(1.6 1.6) scale(0.92)" />
    case 'heart-small':
      return <path d={HEART} fill={GOLD} />
    case 'heart-pair':
      return (
        <>
          <path d={HEART} fill={BLUSH} transform="translate(13.6 9) scale(0.66) rotate(12 20 20)" />
          <path d={HEART} fill={RED} transform="translate(0.6 0.4) scale(0.76) rotate(-8 20 20)" />
        </>
      )
    case 'egg-stripes':
      return (
        <Egg id={`${uid}e`} fill={BLUSH}>
          <path d="M0 13 H40 M0 30.6 H40" stroke={PAPER} strokeWidth="2.8" />
          <path d="M2 24.6 l4 -5 l4 5 l4 -5 l4 5 l4 -5 l4 5 l4 -5 l4 5 l4 -5" fill="none" stroke={GOLD} strokeWidth="2.8" strokeLinejoin="round" />
        </Egg>
      )
    case 'egg-dots':
      return (
        <Egg id={`${uid}e`} fill={GOLD}>
          {[[13, 12], [26, 11], [19.5, 19], [9, 22], [30.4, 21.6], [15, 28.6], [25.6, 28.4], [20, 35.4]].map(([x, y]) => (
            <circle key={`${x}${y}`} cx={x} cy={y} r="2.5" fill={PAPER} />
          ))}
        </Egg>
      )
    case 'egg-waves':
      return (
        <Egg id={`${uid}e`} fill={LEAF}>
          <path d="M0 15 q5 -5.4 10 0 t10 0 t10 0 t10 0" fill="none" stroke={PAPER} strokeWidth="2.8" />
          <path d="M0 24 H40" stroke={GOLD} strokeWidth="3.4" />
          <path d="M0 33 q5 -5.4 10 0 t10 0 t10 0 t10 0" fill="none" stroke={PAPER} strokeWidth="2.8" />
        </Egg>
      )
    case 'lantern-swiss':
      return (
        <>
          <rect x="13" y="0" width="14" height="4.2" rx="1.6" fill={NIGHT} />
          <Form shape="squircle" cy={20} r={17} fill={RED} />
          <path d="M12.6 4.6 C7.6 14 7.6 26 12.6 35.4 M27.4 4.6 C32.4 14 32.4 26 27.4 35.4" fill="none" stroke="#fff" strokeWidth="1.3" opacity="0.3" />
          <path d="M17 11.4 h6 v5.6 h5.6 v6 H23 v5.6 h-6 V23 h-5.6 v-6 H17 Z" fill="#fff" />
          <rect x="13" y="35.8" width="14" height="4.2" rx="1.6" fill={NIGHT} />
        </>
      )
    case 'lantern-tall':
      return (
        <>
          <rect x="12" y="0" width="16" height="3.8" rx="1.6" fill={NIGHT} />
          <rect x="7.6" y="3" width="24.8" height="34" rx="7" fill={GOLD} />
          <path d="M8 11 H32 M8 17.6 H32 M8 24.2 H32 M8 30.8 H32" stroke={ORANGE} strokeWidth="2" opacity="0.75" />
          <rect x="12" y="36.2" width="16" height="3.8" rx="1.6" fill={NIGHT} />
        </>
      )
    case 'lantern-sun':
      return (
        <>
          <rect x="13" y="0" width="14" height="4.2" rx="1.6" fill={NIGHT} />
          <circle cx="20" cy="20" r="17" fill={ORANGE} />
          <g className="fest-glow">
            <Form shape="burst" r={9.4} fill={LIGHT} />
          </g>
          <rect x="13" y="35.8" width="14" height="4.2" rx="1.6" fill={NIGHT} />
        </>
      )
    case 'lantern-stripes':
      return (
        <>
          <defs>
            <clipPath id={`${uid}l`}>
              <circle cx="20" cy="20" r="17" />
            </clipPath>
          </defs>
          <rect x="13" y="0" width="14" height="4.2" rx="1.6" fill={NIGHT} />
          <g clipPath={`url(#${uid}l)`}>
            <rect width="40" height="40" fill={PAPER} />
            <path d="M4 0 V40 M14.7 0 V40 M25.3 0 V40 M36 0 V40" stroke={RED} strokeWidth="5.4" />
          </g>
          <circle cx="20" cy="20" r="16.4" fill="none" stroke={RED} strokeWidth="1.8" />
          <rect x="13" y="35.8" width="14" height="4.2" rx="1.6" fill={NIGHT} />
        </>
      )
    case 'pumpkin':
    case 'pumpkin-small':
      return <Pumpkin />
    case 'ghost':
      return <GhostBody smile />
    case 'bat':
      return (
        <g transform="translate(0 -7)">
          <BatShape />
        </g>
      )
    case 'moon':
      return (
        <>
          <path d="M26.6 3.4 C15 3.4 6.4 11.2 6.4 20.6 C6.4 30.2 15 37.6 26.6 37 C20.4 33.6 16.8 27.6 16.8 20.4 C16.8 13 20.4 6.8 26.6 3.4 Z" fill={GOLD} stroke={GOLD} strokeWidth="2" strokeLinejoin="round" />
          <path d="M29 14 L30.6 18.4 L35 20 L30.6 21.6 L29 26 L27.4 21.6 L23 20 L27.4 18.4 Z" fill={GOLD} />
        </>
      )
    case 'crystal-a':
      return <Crystal arm="M20 20 V3 M20 9.4 L15.4 5.4 M20 9.4 L24.6 5.4 M20 14.6 L16.8 11.8 M20 14.6 L23.2 11.8" heart={<Form shape="gem" r={3.2} fill={ICE} />} />
    case 'crystal-b':
      return <Crystal arm="M20 20 V4 M20 11 L15 7 M20 11 L25 7" />
    case 'crystal-c':
      return <Crystal arm="M20 13 V4.4 M20 13 L14 9.6 M20 13 L26 9.6" heart={<><Form shape="flower" r={7.6} fill={ICE} /><circle cx="20" cy="20" r="2.6" fill={PAPER} /></>} />
    default:
      return null
  }
}

/* -- Figures on the footer's rule ----------------------------------------------------------------------------------- */

const FIR = 'M50 4 L69 33 H60.6 L80 62 H69 L92 98 H8 L31 62 H20 L39.4 33 H31 Z'

/** Each figure stands on the lower edge of its box. Height over width, so a scene knows how much room it needs. */
export const FIGURE_RATIO: Record<string, number> = {
  fir: 1.12,
  'fir-lit': 1.2,
  'fir-snow': 1.12,
  parcels: 0.72,
  snowman: 1.2,
  rocket: 2.6,
  clover: 1.16,
  clock: 1.08,
  tulips: 1.06,
  letter: 0.72,
  balloons: 1.72,
  eggs: 0.62,
  bunny: 1.16,
  fire: 0.98,
  alp: 0.34,
  'pumpkin-big': 0.94,
  'pumpkin-low': 0.94,
  'ghost-big': 1.2,
  'tree-bare': 1.1,
  stone: 1,
}

export function FigureArt({ kind }: { kind: string }) {
  switch (kind) {
    case 'fir':
    case 'fir-snow':
    case 'fir-lit':
      return (
        <svg viewBox={kind === 'fir-lit' ? '0 -8 100 120' : '0 0 100 112'} aria-hidden>
          <rect x="43" y="94" width="14" height="18" rx="3" fill={WOOD} />
          <path d={FIR} fill={kind === 'fir' ? PINE : LEAF} stroke={kind === 'fir' ? PINE : LEAF} strokeWidth="7" strokeLinejoin="round" />
          {kind === 'fir-snow' ? (
            <g fill={SNOW}>
              <path d="M50 1 L62.6 20.4 C58.6 24.4 55.4 17.6 51 22.4 C46.6 26.4 43.4 18.6 37.4 20.4 Z" stroke={SNOW} strokeWidth="5" strokeLinejoin="round" />
              <path d="M33.6 41 L39.4 33 H60.6 L66.4 41 C61 46.4 57 39.4 50.6 44.4 C44 48.6 40 40.6 33.6 41 Z" />
              <path d="M23.4 74 L31 62 H69 L76.6 74 C69 80.4 63 71.4 53 78 C43 84 34 72 23.4 74 Z" />
            </g>
          ) : null}
          {kind === 'fir-lit' ? (
            <>
              <path d="M36 37 C46 45 58 43 65.4 36.4 M27 67 C43 78 63 74 74 64.6" fill="none" stroke={GOLD} strokeWidth="3" strokeLinecap="round" />
              <circle cx="46" cy="28" r="4.4" fill={RED} />
              <circle cx="60" cy="55" r="5" fill={RED} />
              <circle cx="36" cy="57" r="4.4" fill={GOLD} />
              <circle cx="28" cy="88" r="5" fill={RED} />
              <circle cx="52" cy="88" r="4.6" fill={GOLD} />
              <circle cx="75" cy="87" r="5" fill={BLUSH} />
              <g className="fest-glow">
                <path d={STAR} fill={GOLD} stroke={GOLD} strokeWidth="3" strokeLinejoin="round" transform="translate(36.5 -9) scale(0.675)" />
              </g>
            </>
          ) : null}
        </svg>
      )
    case 'parcels':
      return (
        <svg viewBox="0 0 100 72" aria-hidden>
          <rect x="2" y="26" width="52" height="46" rx="7" fill={RED} />
          <rect x="22.6" y="26" width="10.8" height="46" fill={GOLD} />
          <path d="M28 25 C14 25 12 8 21 9.4 C26 10.4 28 18 28 25 C28 18 30 10.4 35 9.4 C44 8 42 25 28 25 Z" fill="none" stroke={GOLD} strokeWidth="4.6" strokeLinejoin="round" />
          <rect x="58" y="42" width="40" height="30" rx="6" fill={LEAF} />
          <rect x="58" y="52.4" width="40" height="8.6" fill={PAPER} />
          <path d="M78 41 C68 41 67 29 73.4 30 C77 30.8 78 36 78 41 C78 36 79 30.8 82.6 30 C89 29 88 41 78 41 Z" fill="none" stroke={PAPER} strokeWidth="3.8" strokeLinejoin="round" />
        </svg>
      )
    case 'snowman':
      return (
        <svg viewBox="0 0 100 120" aria-hidden>
          <path d="M20 66 L2 50 M6 53.6 L4 43 M80 66 L98 50 M94 53.6 L96 43" stroke={WOOD} strokeWidth="4.4" strokeLinecap="round" fill="none" />
          <circle cx="50" cy="86" r="34" fill={SNOW} />
          <circle cx="50" cy="42" r="23" fill={SNOW} />
          <path d="M28 57 C40 66 60 66 72 57 L73 65 C60 74 40 74 27 65 Z" fill={RED} />
          <path d="M62 66 L72 86 L60 89 L55 68 Z" fill={RED} />
          <rect x="24" y="19" width="52" height="7.6" rx="3.8" fill={NIGHT} />
          <rect x="33" y="-1" width="34" height="23" rx="5" fill={NIGHT} />
          <rect x="33" y="12.6" width="34" height="6" fill={RED} />
          <circle cx="42" cy="39" r="3" fill={COAL} />
          <circle cx="58" cy="39" r="3" fill={COAL} />
          <path d="M50 43.4 L67 48 L50 50.6 Z" fill={ORANGE} stroke={ORANGE} strokeWidth="2" strokeLinejoin="round" />
          <circle cx="50" cy="86" r="3.2" fill={COAL} />
          <circle cx="50" cy="100" r="3.2" fill={COAL} />
        </svg>
      )
    case 'rocket':
      return (
        <svg viewBox="0 0 40 104" aria-hidden>
          <path d="M20 54 V104" stroke={WOOD} strokeWidth="4" strokeLinecap="round" />
          <rect x="8" y="20" width="24" height="42" rx="4" fill={RED} />
          <path d="M8 46 L32 32 M8 60 L32 46" stroke={GOLD} strokeWidth="5" />
          <path d="M5 22 L20 2 L35 22 Z" fill={GOLD} stroke={GOLD} strokeWidth="4" strokeLinejoin="round" />
        </svg>
      )
    case 'clover':
      return (
        <svg viewBox="0 0 100 116" aria-hidden>
          <path d="M50 78 C50 62 47 54 50 40 M50 78 C40 66 34 62 27 58 M50 78 C60 66 67 63 74 60" fill="none" stroke={PINE} strokeWidth="4.6" strokeLinecap="round" />
          <Form shape="clover" cx={50} cy={27} r={25} fill={LEAF} turn={Math.PI / 4} />
          <Form shape="clover" cx={22} cy={53} r={17} fill={PINE} turn={Math.PI / 4} />
          <Form shape="clover" cx={78} cy={55} r={17} fill={PINE} turn={Math.PI / 4} />
          <path d="M22 76 H78 L72 112 C71.4 115 70 116 67 116 H33 C30 116 28.6 115 28 112 Z" fill={RED} />
          <rect x="18" y="71" width="64" height="13" rx="5" fill={GOLD} />
        </svg>
      )
    case 'clock':
      return (
        <svg viewBox="0 0 100 108" aria-hidden>
          <path d="M26 96 L20 107 M74 96 L80 107" stroke={NIGHT} strokeWidth="6" strokeLinecap="round" />
          <Form shape="cookie9" cx={50} cy={54} r={47} fill={GOLD} />
          <circle cx="50" cy="54" r="34" fill={PAPER} />
          <path d="M50 24.6 V29 M50 79 V83.4 M20.6 54 H25 M75 54 H79.4" stroke={COAL} strokeWidth="4" strokeLinecap="round" />
          <path d="M50 54 L44.6 36" stroke={COAL} strokeWidth="6" strokeLinecap="round" />
          <path d="M50 54 L38.4 31.4" stroke={RED} strokeWidth="4" strokeLinecap="round" />
          <circle cx="50" cy="54" r="5" fill={COAL} />
        </svg>
      )
    case 'tulips':
      return (
        <svg viewBox="0 0 100 106" aria-hidden>
          <path d="M50 106 V44 M24 106 C25 84 24 74 21 62 M76 106 C75 86 77 76 80 66" fill="none" stroke={PINE} strokeWidth="5" strokeLinecap="round" />
          <path d="M50 104 C36 98 32 84 33 72 C44 78 50 88 50 104 Z M50 104 C64 96 68 84 67 74 C56 80 50 90 50 104 Z" fill={LEAF} />
          <path d="M32 8 C35 16 39 16 41.4 6 C45 16 55 16 58.6 6 C61 16 65 16 68 8 C72 34 65 48 50 48 C35 48 28 34 32 8 Z" fill={RED} />
          <path d="M6 32 C8.4 38 11.4 38 13.4 30 C16.4 38 23.6 38 26.6 30 C28.6 38 31.6 38 34 32 C37 53 32 65 20 65 C8 65 3 53 6 32 Z" fill={GOLD} />
          <path d="M66 36 C68.4 42 71.4 42 73.4 34 C76.4 42 83.6 42 86.6 34 C88.6 42 91.6 42 94 36 C97 57 92 69 80 69 C68 69 63 57 66 36 Z" fill={BLUSH} />
        </svg>
      )
    case 'letter':
      return (
        <svg viewBox="0 0 100 72" aria-hidden>
          <rect x="2" y="8" width="96" height="64" rx="10" fill={BLUSH} />
          <path d="M6 14 L44 45 C48 48 52 48 56 45 L94 14" fill="none" stroke={PAPER} strokeWidth="4.6" strokeLinecap="round" strokeLinejoin="round" />
          <path d={HEART} fill={RED} transform="translate(34 30) scale(0.8)" stroke={BLUSH} strokeWidth="5" paintOrder="stroke" />
        </svg>
      )
    case 'balloons':
      return (
        <svg viewBox="0 0 60 103" aria-hidden>
          <path d="M19 42 C21 62 29 74 30 102 M43 58 C42 74 32 82 30 102" fill="none" stroke="var(--color-rule)" strokeWidth="2.2" strokeLinecap="round" />
          <path d={HEART} fill={BLUSH} transform="translate(26 24) scale(0.84)" />
          <path d={HEART} fill={RED} transform="translate(-1 -3) scale(1.02)" />
          <path d="M9 14 C9 9.6 11 7.6 13.4 7" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" opacity="0.55" />
        </svg>
      )
    case 'eggs':
      return (
        <svg viewBox="0 0 120 74.4" aria-hidden>
          <g transform="translate(6 12) rotate(-12 26 52) scale(1.4)">
            <path d={EGG} fill={BLUSH} />
            <path d="M6.6 19.6 H33.4 M6.2 28 H33.8" stroke={PAPER} strokeWidth="2.8" />
          </g>
          <g transform="translate(58 14) rotate(13 28 52) scale(1.36)">
            <path d={EGG} fill={LEAF} />
            {[[14, 13], [25.4, 12], [20, 20.6], [11.4, 25], [28.4, 25], [20, 32]].map(([x, y]) => (
              <circle key={`${x}${y}`} cx={x} cy={y} r="2.4" fill={PAPER} />
            ))}
          </g>
          <g transform="translate(37 21) scale(1.4)">
            <path d={EGG} fill={GOLD} />
            <path d="M7 24 l4.3 -5.4 l4.4 5.4 l4.3 -5.4 l4.4 5.4 l4.3 -5.4 l4.3 5.4" fill="none" stroke={PAPER} strokeWidth="2.8" strokeLinejoin="round" />
          </g>
          <path d="M2 74 C4 62 7 57 10 53 M12 74 C12 64 10 60 8 56 M108 74 C109 63 113 58 117 54 M116 74 C117 66 115 61 112 58 M34 74 C34 66 36 62 38 59 M86 74 C85 66 83 62 81 59" fill="none" stroke={PINE} strokeWidth="4" strokeLinecap="round" />
        </svg>
      )
    case 'bunny':
      return (
        <svg viewBox="0 0 100 116" aria-hidden>
          <g className="fest-ears">
            <ellipse cx="37" cy="27" rx="10" ry="27" fill={WOOD} transform="rotate(-9 37 50)" />
            <ellipse cx="37" cy="29" rx="4.8" ry="18" fill={BLUSH} transform="rotate(-9 37 50)" />
            <ellipse cx="63" cy="27" rx="10" ry="27" fill={WOOD} transform="rotate(13 63 50)" />
            <ellipse cx="63" cy="29" rx="4.8" ry="18" fill={BLUSH} transform="rotate(13 63 50)" />
          </g>
          <path d="M14 116 C10 88 26 78 50 78 C74 78 90 88 86 116 Z" fill={WOOD} />
          <circle cx="50" cy="66" r="29" fill={WOOD} />
          <ellipse cx="50" cy="106" rx="19" ry="17" fill={PAPER} opacity="0.75" />
          <circle cx="39" cy="62" r="3.8" fill={COAL} />
          <circle cx="61" cy="62" r="3.8" fill={COAL} />
          <path d="M45.6 70.4 H54.4 L50 75.4 Z" fill={RED} stroke={RED} strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M50 76 V79 M43 80.6 C45.6 83.4 48.8 82.4 50 79 C51.2 82.4 54.4 83.4 57 80.6" fill="none" stroke={COAL} strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="30" cy="72" r="4.6" fill={BLUSH} opacity="0.75" />
          <circle cx="70" cy="72" r="4.6" fill={BLUSH} opacity="0.75" />
        </svg>
      )
    case 'fire':
      return (
        <svg viewBox="0 0 100 98" aria-hidden>
          <g className="fest-flame">
            <path d="M50 2 C56 20 78 32 78 58 C78 78 66 88 50 88 C34 88 22 78 22 58 C22 44 32 38 34 26 C41 30 44 36 44 42 C50 34 52 18 50 2 Z" fill={RED} />
            <path d="M51 26 C55 38 69 46 69 63 C69 78 61 87 50 87 C39 87 31 79 31 66 C31 57 37 52 39 45 C44 48 46 52 46 56 C51 48 53 38 51 26 Z" fill={ORANGE} />
            <path d="M51 52 C54 60 61 64 61 73 C61 82 57 87 50 87 C43 87 39 82 39 75 C39 68 48 64 51 52 Z" fill={LIGHT} />
          </g>
          <path d="M8 92 L88 78 M12 78 L92 92" stroke={WOOD} strokeWidth="10" strokeLinecap="round" />
        </svg>
      )
    case 'alp':
      return (
        <svg viewBox="0 0 300 102" aria-hidden>
          <path d="M0 102 L62 34 L96 66 L150 6 L212 70 L244 42 L300 102 Z" fill="var(--color-panel-mid)" stroke="var(--color-panel-mid)" strokeWidth="6" strokeLinejoin="round" />
          <path d="M150 6 L178 35 L163 32 L153 44 L142 31 L125 34 Z" fill={SNOW} stroke={SNOW} strokeWidth="4" strokeLinejoin="round" />
          <path d="M62 34 L78 49 L66 49 L58 56 L46 52 Z" fill={SNOW} stroke={SNOW} strokeWidth="3" strokeLinejoin="round" />
          <g className="fest-glow" fill={ORANGE}>
            <circle cx="98" cy="70" r="4" />
            <circle cx="214" cy="74" r="4" />
            <circle cx="246" cy="50" r="3.4" />
          </g>
        </svg>
      )
    case 'pumpkin-big':
    case 'pumpkin-low':
      return (
        <svg viewBox="1 0 38 37.4" aria-hidden>
          <Pumpkin />
        </svg>
      )
    case 'ghost-big':
      return (
        <svg viewBox="4 0 32 40" aria-hidden>
          <GhostBody />
        </svg>
      )
    case 'tree-bare':
      return (
        <svg viewBox="0 0 100 110" aria-hidden>
          <path d="M50 110 C46 88 50 76 48 60 M48.6 72 C36 62 26 60 14 62 M30 61 C26 50 20 46 12 42 M48 60 C44 44 34 34 34 18 M37 36 C30 32 24 30 18 22 M48 62 C56 50 70 46 72 26 M63 44 C74 42 82 38 90 30 M71 32 C68 24 68 18 64 10 M49.4 82 C62 74 74 74 86 76" fill="none" stroke={NIGHT} strokeWidth="5.4" strokeLinecap="round" />
        </svg>
      )
    case 'stone':
      return (
        <svg viewBox="0 0 100 100" aria-hidden>
          <path d="M14 100 V44 C14 18 30 4 50 4 C70 4 86 18 86 44 V100 Z" fill="var(--color-rule)" />
          <path d="M50 28 V66 M36 42 H64" stroke={PAPER} strokeWidth="8" strokeLinecap="round" />
          <path d="M4 100 C5 90 8 86 11 82 M94 100 C94 90 91 86 88 82" fill="none" stroke={PINE} strokeWidth="5" strokeLinecap="round" />
        </svg>
      )
    default:
      return null
  }
}

/* -- The rope itself ------------------------------------------------------------------------------------------------- */

/** Six blossoms' worth of petals around a middle. */
export const Blossom = ({ x, y, r }: { x: number; y: number; r: number }) => (
  <g>
    <Form shape="flower" cx={x} cy={y} r={r} fill={BLUSH} />
    <circle cx={x} cy={y} r={r * 0.3} fill={GOLD} />
  </g>
)

export { BLUSH, GOLD, ICE, LEAF, LIGHT, NIGHT, ORANGE, PINE, RED, SNOW, WOOD, HEART, STAR }
