/**
 * The pit of shapes and the wheel of „Vibration ausprobieren“ (1.3.18): nothing leaves the box, a pile comes to rest,
 * a harder knock is felt harder, and the wheel always stops in the middle of a field.
 *
 *   npm run verify:vibration
 */
import { blowPit, fillPit, pitRests, shakePit, stepPit, type Body, type Hit } from '../src/lib/pit'
import { FIELDS, fieldAt, spinWheel, stepWheel, type Wheel } from '../src/lib/wheel'

let failures = 0
function check(label: string, ok: boolean, detail: unknown = '') {
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FEHL'}  ${label}${detail === '' ? '' : ` — ${JSON.stringify(detail)}`}`)
}
/** The same dice every time. */
const dice = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
const DOWN = { x: 0, y: 1900 }
const run = (bodies: Body[], box: { width: number; height: number }, seconds: number, gravity = DOWN, each?: (hits: Hit[]) => void) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    const hits = stepPit(bodies, box, gravity, 1 / 60)
    each?.(hits)
  }
}
const inside = (bodies: Body[], box: { width: number; height: number }) => bodies.every((body) => body.x >= body.r - 1 && body.x <= box.width - body.r + 1 && body.y <= box.height - body.r + 1 && body.y >= body.r - 1)
const deepest = (bodies: Body[]) => Math.max(0, ...bodies.flatMap((a, i) => bodies.slice(i + 1).map((b) => a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y))))

for (const box of [{ width: 300, height: 280 }, { width: 350, height: 300 }, { width: 700, height: 320 }]) {
  const bodies = fillPit(box, dice(7))
  let took = 0
  for (let still = 0; took < 20 && still < 20; took += 1 / 60) {
    stepPit(bodies, box, DOWN, 1 / 60)
    still = took > 1 && pitRests(bodies) ? still + 1 : 0
  }
  check(`${box.width} × ${box.height}: ${bodies.length} Formen fallen hinein, bleiben drin und kommen zur Ruhe`, inside(bodies, box) && bodies.every((body) => body.y > 0) && took < 9, { sekunden: Math.round(took * 10) / 10 })
  check('… und liegen nicht ineinander', deepest(bodies) < 4, Math.round(deepest(bodies) * 10) / 10)
}
{
  const box = { width: 350, height: 300 }
  const bodies = fillPit(box, dice(3))
  run(bodies, box, 6)
  const before = bodies.map((body) => body.y)
  const hits: Hit[] = []
  shakePit(bodies, dice(5))
  run(bodies, box, 0.2)
  check('Schütteln wirft alles hoch', bodies.filter((body, index) => body.y < before[index] - 20).length >= bodies.length * 0.8, bodies.map((body, index) => Math.round(before[index] - body.y)))
  run(bodies, box, 2, DOWN, (found) => hits.push(...found))
  check('… und es prasselt: viele Stösse, von leise bis fest', hits.length > 10 && Math.max(...hits.map((hit) => hit.power)) > 0.4 && Math.min(...hits.map((hit) => hit.power)) < 0.2, hits.length)
  check('… alle zwischen 0 und 1', hits.every((hit) => hit.power >= 0 && hit.power <= 1))
  run(bodies, box, 6)
  blowPit(bodies, { x: 175, y: 290 })
  run(bodies, box, 0.1)
  check('Ein Druck in die Fläche schiebt alles von der Stelle weg', bodies.every((body) => Math.abs(body.x - 175) > 12 || body.y < 280))
  run(bodies, box, 8, { x: 1900, y: 0 })
  check('Zur Seite geneigt rutscht alles dorthin', bodies.reduce((sum, body) => sum + body.x, 0) / bodies.length > 200 && inside(bodies, box), Math.round(bodies.reduce((sum, body) => sum + body.x, 0) / bodies.length))
  run(bodies, box, 6, { x: 0, y: -1900 })
  check('Auf den Kopf gestellt fällt nichts hinaus', bodies.every((body) => body.y >= body.r - 1))
}
{
  const drop = (from: number) => {
    const body: Body = { x: 100, y: 300 - 30 - from, vx: 0, vy: 0, r: 30, angle: 0, spin: 0, hold: null }
    let first = 0
    run([body], { width: 200, height: 300 }, 1, DOWN, (hits) => (first ||= hits[0]?.power ?? 0))
    return first
  }
  check('Je tiefer der Fall, desto fester der Stoss', drop(20) < drop(80) && drop(80) < drop(250), [drop(20), drop(80), drop(250)].map((value) => Math.round(value * 100) / 100))
  const a: Body = { x: 60, y: 270, vx: 0, vy: 0, r: 30, angle: 0, spin: 0, hold: { x: 60, y: 270 } }
  const b: Body = { x: 190, y: 270, vx: 0, vy: 0, r: 30, angle: 0, spin: 0, hold: null }
  for (let n = 0; n < 40; n += 1) (a.hold = { x: 60 + n * 5, y: 270 }), stepPit([a, b], { width: 400, height: 300 }, DOWN, 1 / 60)
  check('Eine gehaltene Form folgt dem Finger und schiebt die andere vor sich her', Math.abs(a.x - 255) < 40 && b.x > a.x + 50, [Math.round(a.x), Math.round(b.x)])
}

/* -- The wheel ------------------------------------------------------------------------------------------------------------- */
{
  const landed = new Set<number>()
  let slow = true
  let ticksRight = true
  for (let n = 0; n < 60; n += 1) {
    const wheel: Wheel = { angle: n * 0.37, speed: 0, resting: true }
    spinWheel(wheel, 9 + (n % 11))
    let ticks = 0
    let time = 0
    const from = wheel.angle
    for (; !wheel.resting && time < 30; time += 1 / 60) ticks += stepWheel(wheel, 1 / 60).ticks
    const middle = Math.abs(Math.sin((wheel.angle * FIELDS) / 2))
    if (middle > 0.02 || time > 14) slow = false
    if (Math.abs(ticks - Math.abs(wheel.angle - from) / ((2 * Math.PI) / FIELDS)) > 1.01) ticksRight = false
    landed.add(fieldAt(wheel.angle))
  }
  check('Das Rad bleibt immer mitten in einem Feld stehen, in unter 14 Sekunden', slow)
  check('Es klickt einmal je Feld, das vorbeigeht', ticksRight)
  check('Jedes Feld kommt vor', landed.size === FIELDS, [...landed].sort((a, b) => a - b))
  const back: Wheel = { angle: 0, speed: 0, resting: true }
  spinWheel(back, -12)
  while (!back.resting) stepWheel(back, 1 / 60)
  check('Auch rückwärts', back.angle < -3)
}

if (failures) {
  console.error(`\n${failures} Prüfung(en) fehlgeschlagen`)
  process.exit(1)
}
console.log('\nVibration ausprobieren: alles in Ordnung')
