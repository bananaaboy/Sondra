/**
 * The band under the header (1.3.18): the garland of a Festtag, laid out for the width it gets (`lib/festScene.ts`).
 * It stands in the page, not over it: it has its own room under the rule, scrolls away with the page, and never lies
 * on a heading. Ornaments swing by `transform` alone, each on its own small layer (`gait.ts`); out of sight, and while
 * one scrolls, they stand still.
 *
 * With `preview` it is the small still picture in the settings.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { FesttagId } from '../../lib/festtage'
import { cobwebSize, frieze, greetedYear, swagPoint, YEAR_CARD, yearWidth, type Frieze as FriezePlan, type Swag } from '../../lib/festScene'
import { useGaits } from './gait'
import { Lively, livelyPart } from './Lively'
import { BatShape, Blossom, BLUSH, GOLD, LEAF, LIGHT, NIGHT, ORANGE, Ornament, PINE, RED, SNOW, WOOD } from './art'

/** Always the same numbers for the same band: a garland that rearranged itself on every visit would be restless. */
function steady(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const n1 = (n: number): string => n.toFixed(1)
/** The bows as one line. A parabola is exactly one quadratic curve. */
const ropePath = (swags: Swag[], lift = 0): string => swags.map((one) => `M${n1(one.x0)} ${n1(-lift)} Q${n1((one.x0 + one.x1) / 2)} ${n1(one.sag * 2 - lift)} ${n1(one.x1)} ${n1(-lift)}`).join(' ')

/** Places every `step` px along the bows. */
function along(swags: Swag[], step: number): { x: number; y: number; angle: number }[] {
  return swags.flatMap((one) => {
    const count = Math.max(2, Math.round((one.x1 - one.x0) / step))
    return Array.from({ length: count }, (_, i) => swagPoint(one, (i + 0.5) / count))
  })
}

function FirRope({ plan }: { plan: FriezePlan }) {
  const { needles, lights } = useMemo(() => {
    const { u, swags } = plan
    const rand = steady(24)
    const tones: string[][] = [[], [], []]
    for (const at of along(swags, 3 * u)) {
      for (let i = 0; i < 3; i += 1) {
        const side = i % 2 === 0 ? 1 : -1
        const turn = at.angle + side * (0.55 + rand() * 0.95)
        const length = (8 + rand() * 7) * u
        tones[Math.floor(rand() * 3)].push(`M${n1(at.x)} ${n1(at.y)}l${n1(Math.cos(turn) * length)} ${n1(Math.sin(turn) * length)}`)
      }
    }
    return {
      needles: tones.map((tone) => tone.join('')),
      lights: along(swags, 21 * u).map((at, i) => ({ x: at.x, y: at.y + (i % 2 === 0 ? 5 : -2.5) * u, i })),
    }
  }, [plan])
  const { u, w, height, swags } = plan
  return (
    <>
      <Sheet w={w} height={height}>
        <path d={ropePath(swags)} fill="none" stroke={PINE} strokeWidth={3.4 * u} />
        <g fill="none" strokeWidth={2 * u} strokeLinecap="round">
          <path d={needles[0]} stroke={PINE} />
          <path d={needles[1]} stroke={LEAF} />
          <path d={needles[2]} stroke="var(--fest-pine-soft)" />
        </g>
      </Sheet>
      {[0, 1, 2].map((group) => (
        <Sheet key={group} w={w} height={height} go="twinkle" from={group / 30}>
          {lights
            .filter((one) => one.i % 3 === group)
            .map((one) => (
              <g key={one.i}>
                <circle cx={one.x} cy={one.y} r={4.6 * u} fill={LIGHT} opacity="0.4" />
                <circle cx={one.x} cy={one.y} r={2.5 * u} fill={LIGHT} />
              </g>
            ))}
        </Sheet>
      ))}
      {swags.slice(1).map((one) => (
        <Bow key={one.x0} x={one.x0} u={u} fill={RED} />
      ))}
    </>
  )
}

/** A bow tied where two swags meet. */
function Bow({ x, u, fill }: { x: number; u: number; fill: string }) {
  const size = 34 * u
  return (
    <svg viewBox="0 0 40 40" className="absolute" style={{ left: x - size / 2, top: -7 * u, width: size, height: size }}>
      <path d="M18.4 15 L11 34 L16.6 31.4 L20 37 L21 16 M21.6 15 L29 34 L23.4 31.4 L20 37" fill={fill} stroke={fill} strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M20 14 C10 2 1 6 3.4 14 C5.6 21.6 14 20.4 20 14 C30 2 39 6 36.6 14 C34.4 21.6 26 20.4 20 14 Z" fill={fill} />
      <path d="M8 13 C11 11.4 14 12 17 14 M32 13 C29 11.4 26 12 23 14" fill="none" stroke="var(--fest-paper)" strokeWidth="1.5" strokeLinecap="round" opacity="0.6" />
      <circle cx="20" cy="14" r="4.2" fill={fill} stroke="var(--fest-paper)" strokeWidth="1.4" />
    </svg>
  )
}

/** Snow lying over the rule: soft lobes, some long, some short, an icicle between them now and then. */
function SnowDrape({ plan }: { plan: FriezePlan }) {
  const { back, front, ice } = useMemo(() => {
    const { u, w } = plan
    const drape = (seed: number, low: number, high: number): { d: string; dips: { x: number; y: number }[] } => {
      const rand = steady(seed)
      const dips: { x: number; y: number }[] = []
      let x = -20 * u
      let d = `M${n1(x)} -4`
      while (x < w + 24 * u) {
        const span = (24 + rand() * 40) * u
        const depth = (low + rand() * (high - low)) * u
        d += ` C${n1(x + span * 0.12)} ${n1(depth * 1.3)} ${n1(x + span * 0.88)} ${n1(depth * 1.3)} ${n1(x + span)} ${n1(3.4 * u)}`
        x += span
        dips.push({ x, y: 3.4 * u })
      }
      return { d: `${d} V-4 Z`, dips }
    }
    const a = drape(7, 13, 25)
    const b = drape(31, 7, 16)
    const rand = steady(3)
    return {
      back: a.d,
      front: b.d,
      ice: a.dips
        .filter((at, i) => i % 2 === 1 && plan.hangers.every((one) => Math.abs(one.x - at.x) > 16 * u))
        // Two or three side by side, the middle one longest.
        .flatMap((at) => {
          const long = (24 + rand() * 12) * u
          return [-1, 0, 1].map((place) => {
            const h = place === 0 ? long : long * (0.45 + rand() * 0.25)
            const r = (place === 0 ? 3 : 2.3) * u
            const x = at.x + place * 5.4 * u
            return `M${n1(x - r)} 0 V${n1(at.y)} Q${n1(x - r * 0.5)} ${n1(h * 0.7)} ${n1(x)} ${n1(h)} Q${n1(x + r * 0.5)} ${n1(h * 0.7)} ${n1(x + r)} ${n1(at.y)} V0 Z`
          })
        })
        .join(' '),
    }
  }, [plan])
  return (
    <Sheet w={plan.w} height={plan.height}>
      <path d={back} fill={SNOW} />
      <path d={ice} fill="var(--fest-ice-soft)" />
      <path d={front} fill="var(--fest-snow-top)" />
    </Sheet>
  )
}

const PENNANTS = [GOLD, RED, LEAF, BLUSH]
function Bunting({ plan }: { plan: FriezePlan }) {
  const { u, w, height, swags } = plan
  const year = String(greetedYear())
  const middle = swags[(swags.length - 1) / 2] ?? swags[0]
  const half = yearWidth(u) / 2 + 5 * u
  const flags = swags.flatMap((one, s) => {
    const count = Math.max(4, Math.round((one.x1 - one.x0) / (30 * u)))
    return Array.from({ length: count }, (_, i) => ({ at: swagPoint(one, (i + 0.5) / count), i: s * 3 + i }))
      .filter((flag) => Math.abs(flag.at.x - w / 2) > half + 8 * u)
      // Where a star hangs, the bunting leaves a gap for its thread.
      .filter((flag) => plan.hangers.every((one) => Math.abs(one.x - flag.at.x) > 13 * u))
  })
  return (
    <>
      <Sheet w={w} height={height}>
        <path d={ropePath(swags)} fill="none" stroke="var(--color-rule)" strokeWidth={2 * u} />
      </Sheet>
      {flags.map((flag) => {
        const size = 25 * u
        return (
          <span
            key={`${flag.at.x}`}
            data-go="flutter"
            data-go-from={((flag.i * 7) % 11) / 66}
            className="absolute"
            style={{ left: flag.at.x - size / 2, top: flag.at.y - 1, width: size, height: size * 1.1, rotate: `${flag.at.angle}rad` }}
          >
            <svg viewBox="0 0 40 44">
              <path d="M3 2 H37 L20 40 Z" fill={PENNANTS[flag.i % PENNANTS.length]} stroke={PENNANTS[flag.i % PENNANTS.length]} strokeWidth="4" strokeLinejoin="round" />
              {flag.i % 2 === 0 ? <circle cx="20" cy="14" r="5" fill="var(--fest-paper)" opacity="0.85" /> : <path d="M9 11 H31" stroke="var(--fest-paper)" strokeWidth="4" strokeLinecap="round" opacity="0.85" />}
            </svg>
          </span>
        )
      })}
      {year.split('').map((digit, i) => {
        const x = w / 2 - yearWidth(u) / 2 + i * (YEAR_CARD + 5) * u
        const at = swagPoint(middle, (x + (YEAR_CARD / 2) * u - middle.x0) / (middle.x1 - middle.x0))
        return (
          <span
            key={i}
            data-fest-digit={digit}
            data-go={`swing:${i % 3}`}
            data-go-from={i * 0.027}
            className="absolute flex items-center justify-center rounded-[28%] font-mono font-bold leading-none"
            style={{ left: x, top: at.y - 2 * u, width: YEAR_CARD * u, height: 35 * u, fontSize: 25 * u, background: i % 2 === 0 ? RED : GOLD, color: i % 2 === 0 ? 'var(--fest-paper)' : 'var(--fest-coal)' }}
          >
            {digit}
          </span>
        )
      })}
    </>
  )
}

function HeartRope({ plan }: { plan: FriezePlan }) {
  const { u, w, height, swags } = plan
  return (
    <>
      <Sheet w={w} height={height}>
        <path d={ropePath(swags)} fill="none" stroke={BLUSH} strokeWidth={2.2 * u} />
        {along(swags, 13.5 * u).map((at, i) => (
          <circle key={i} cx={at.x} cy={at.y} r={(i % 4 === 0 ? 2.9 : 1.9) * u} fill={i % 4 === 0 ? RED : BLUSH} />
        ))}
      </Sheet>
      {swags.slice(1).map((one) => (
        <Bow key={one.x0} x={one.x0} u={u} fill={BLUSH} />
      ))}
    </>
  )
}

function BlossomBranch({ plan }: { plan: FriezePlan }) {
  const { u, w, height, swags } = plan
  const parts = useMemo(() => {
    const rand = steady(11)
    const leaves: string[] = []
    const twigs: string[] = []
    const blossoms: { x: number; y: number; r: number }[] = []
    const buds: { x: number; y: number }[] = []
    along(swags, 15 * u).forEach((at, i) => {
      const side = i % 2 === 0 ? 1 : -1
      const turn = at.angle + side * (0.7 + rand() * 0.5)
      const long = (13 + rand() * 6) * u
      if (i % 4 === 2) {
        blossoms.push({ x: at.x, y: Math.max(7 * u, at.y + side * 3 * u), r: (9 + rand() * 3.4) * u })
        return
      }
      const x = at.x + Math.cos(turn) * long
      const y = at.y + Math.sin(turn) * long
      if (i % 7 === 5 && y > 4 * u) {
        twigs.push(`M${n1(at.x)} ${n1(at.y)} L${n1(x)} ${n1(y)}`)
        buds.push({ x, y })
        return
      }
      // A leaf: two curves from stem to tip.
      const wide = 4.8 * u
      const mx = (at.x + x) / 2
      const my = (at.y + y) / 2
      const nx = -Math.sin(turn) * wide
      const ny = Math.cos(turn) * wide
      leaves.push(`M${n1(at.x)} ${n1(at.y)} Q${n1(mx + nx)} ${n1(my + ny)} ${n1(x)} ${n1(y)} Q${n1(mx - nx)} ${n1(my - ny)} ${n1(at.x)} ${n1(at.y)} Z`)
    })
    return { leaves: leaves.join(' '), twigs: twigs.join(' '), blossoms, buds }
  }, [swags, u])
  return (
    <Sheet w={w} height={height}>
      <path d={ropePath(swags, -5 * u)} transform={`translate(0 ${n1(-5 * u)})`} fill="none" stroke={WOOD} strokeWidth={3.4 * u} strokeLinecap="round" />
      <path d={parts.leaves} fill={LEAF} />
      <path d={parts.twigs} stroke={WOOD} strokeWidth={2 * u} strokeLinecap="round" />
      {parts.buds.map((bud, i) => (
        <circle key={i} cx={bud.x} cy={bud.y} r={4 * u} fill={BLUSH} />
      ))}
      {parts.blossoms.map((one, i) => (
        <Blossom key={i} x={one.x} y={one.y} r={one.r} />
      ))}
    </Sheet>
  )
}

function LanternRope({ plan }: { plan: FriezePlan }) {
  const { u, w, height, swags } = plan
  const bulbs = along(swags, 19 * u)
  return (
    <>
      <Sheet w={w} height={height}>
        <path d={ropePath(swags)} fill="none" stroke={NIGHT} strokeWidth={2 * u} />
      </Sheet>
      {[0, 1].map((group) => (
        <Sheet key={group} w={w} height={height} go="twinkle" from={group / 20}>
          {bulbs.map((at, i) => (i % 2 === group ? <circle key={i} cx={at.x} cy={at.y + 3 * u} r={3.1 * u} fill={i % 4 < 2 ? GOLD : ORANGE} /> : null))}
        </Sheet>
      ))}
    </>
  )
}

function Cobweb({ size, right = false }: { size: number; right?: boolean }) {
  return (
    <svg viewBox="0 0 100 100" className="absolute top-0" style={{ width: size, height: size, ...(right ? { right: 0, transform: 'scaleX(-1)' } : { left: 0 }) }}>
      <g fill="none" stroke="var(--fest-web)" strokeWidth="1.9" strokeLinecap="round">
        <path d="M0 0 L96 22 M0 0 L82 50 M0 0 L50 82 M0 0 L22 96" />
        <path d="M27 0 Q23 4.4 26.3 6 Q20 9.6 23.1 14 Q15.4 15.4 14 23.1 Q9.6 20 6 26.3 Q4.4 23 0 27" />
        <path d="M53 0 Q46 7.6 51.7 11.8 Q40 18.4 45.2 27.6 Q31 31 27.6 45.2 Q18.4 40 11.8 51.7 Q7.6 46 0 53" />
        <path d="M81 0 Q70 11 78.9 18 Q61 27.6 69 42.2 Q47 47 42.2 69 Q27.6 61 18 78.9 Q11 70 0 81" />
      </g>
    </svg>
  )
}

function SpookyRope({ plan, moving }: { plan: FriezePlan; moving: boolean }) {
  const { u, w, height, swags } = plan
  const web = cobwebSize(w, u)
  return (
    <>
      <Sheet w={w} height={height}>
        <path d={ropePath(swags)} fill="none" stroke={NIGHT} strokeWidth={2 * u} />
      </Sheet>
      <Cobweb size={web} />
      <Cobweb size={web} right />
      {/* It lets itself down and climbs up again; the thread is longer than the way, so its end is never seen. */}
      <span data-fest-spider data-go="spider" className="absolute" style={{ right: web * 0.3, top: -height, width: 20 * u, height: height * 1.5 }}>
        <span className="absolute left-1/2 top-0 w-px -translate-x-1/2" style={{ height: height * 1.5 - 16 * u, background: 'var(--fest-web)' }} />
        <svg viewBox="0 0 40 40" className="absolute bottom-0 left-0 w-full">
          <path d="M14 18 L5 12 L2 18 M14 22 L4 23 L1 30 M15 27 L8 33 L8 39 M26 18 L35 12 L38 18 M26 22 L36 23 L39 30 M25 27 L32 33 L32 39" fill="none" stroke={NIGHT} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          <ellipse cx="20" cy="20" rx="9" ry="10.4" fill={NIGHT} />
          <circle cx="20" cy="31" r="5.6" fill={NIGHT} />
          <circle cx="17.8" cy="32" r="1.5" fill={LIGHT} />
          <circle cx="22.2" cy="32" r="1.5" fill={LIGHT} />
        </svg>
      </span>
      {moving
        ? [0, 1].map((i) => (
            <span key={i} data-go={`fly:${i}`} data-go-from={i / 3} className="absolute left-0" style={{ top: height * (i === 0 ? 0.52 : 0.3), width: 32 * u }}>
              <span data-go="wing" className="block">
                <svg viewBox="0 4 40 22" className="block w-full">
                  <BatShape />
                </svg>
              </span>
            </span>
          ))
        : null}
    </>
  )
}

const Sheet = ({ w, height, go, from, children }: { w: number; height: number; go?: string; from?: number; children: ReactNode }) => (
  <span data-go={go} data-go-from={from} className="absolute left-0 top-0 block">
    <svg width={w} height={height} viewBox={`0 0 ${w} ${height}`} className="block overflow-visible">
      {children}
    </svg>
  </span>
)

function Rope({ id, plan, moving }: { id: FesttagId; plan: FriezePlan; moving: boolean }) {
  switch (id) {
    case 'weihnachten':
      return <FirRope plan={plan} />
    case 'schnee':
      return <SnowDrape plan={plan} />
    case 'neujahr':
      return <Bunting plan={plan} />
    case 'valentin':
      return <HeartRope plan={plan} />
    case 'ostern':
      return <BlossomBranch plan={plan} />
    case 'bundesfeier':
      return <LanternRope plan={plan} />
    case 'halloween':
      return <SpookyRope plan={plan} moving={moving} />
  }
}

const THREAD: Record<FesttagId, string> = {
  weihnachten: GOLD,
  schnee: 'var(--fest-ice-soft)',
  neujahr: 'var(--color-rule)',
  valentin: BLUSH,
  ostern: GOLD,
  bundesfeier: NIGHT,
  halloween: NIGHT,
}

export function FestFrieze({ id, moving, preview = false }: { id: FesttagId; moving: boolean; preview?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const uid = useId().replace(/:/g, '')
  const [width, setWidth] = useState(0)
  const [seen, setSeen] = useState(true)
  useLayoutEffect(() => {
    const node = box.current
    if (!node) return undefined
    const measure = () => setWidth((old) => (Math.abs(old - node.clientWidth) < 1 ? old : node.clientWidth))
    measure()
    const watcher = new ResizeObserver(measure)
    watcher.observe(node)
    return () => watcher.disconnect()
  }, [])
  useEffect(() => {
    const node = box.current
    if (!node || !moving) return undefined
    // Scrolled away it costs nothing at all.
    const watcher = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting))
    watcher.observe(node)
    return () => watcher.disconnect()
  }, [moving])
  const plan = useMemo(() => (width > 0 ? frieze(id, width, preview ? 900 : window.innerHeight) : null), [id, width, preview])
  useGaits(box, moving && seen, plan)
  return (
    <div
      ref={box}
      aria-hidden
      data-fest-frieze={id}
      {...(preview ? { 'data-fest-preview': '' } : { 'data-festtag': id })}
      className={`fest pointer-events-none relative w-full select-none overflow-x-clip ${preview ? '' : '-mb-[10px]'}`}
      style={{ height: plan?.height ?? (preview ? 60 : 44) }}
    >
      {plan ? (
        <>
          <Rope id={id} plan={plan} moving={moving && !preview} />
          {plan.hangers.map((one, i) => (
            <span
              key={i}
              data-fest-ornament={one.kind}
              data-go={`swing:${i % 3}`}
              data-go-from={((i * 13) % 17) / 92}
              className="absolute"
              style={{ left: one.x - one.size / 2, top: one.y, width: one.size, height: one.drop + one.size }}
            >
              <span className="absolute left-1/2 top-0 -translate-x-1/2" style={{ width: Math.max(1, 1.5 * plan.u), height: one.drop + one.size * 0.1, background: THREAD[id] }} />
              <span data-go={one.kind.startsWith('crystal') ? 'turn' : undefined} data-go-from={i / 7} className="absolute bottom-0 left-0 block" style={{ width: one.size, height: one.size }}>
                <Lively part={livelyPart(one.kind)} from={i / 9}>
                  <svg viewBox="0 0 40 40" className="block size-full overflow-visible">
                    <Ornament kind={one.kind} uid={`${uid}${i}`} />
                  </svg>
                </Lively>
              </span>
            </span>
          ))}
        </>
      ) : null}
    </div>
  )
}

