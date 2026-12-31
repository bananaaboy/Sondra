// „Gemeinsam schauen“ (`src/lib/watchTogether.ts`) under Node: two players on two clocks that disagree by minutes and
// run apart, a line with a delay, and everything a person does on either side.
import { Together, readTogether, type TogetherMessage, type TogetherPlayer, type TogetherStand } from '../src/lib/watchTogether'
import { readCommand, readFilm, readSnapshot } from '../src/lib/playerPort'

let failed = 0
const check = (label: string, ok: boolean, detail = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`)
}

/** One world clock in ms, moved by hand. */
let world = 0
const later: { at: number; run: () => void }[] = []
const after = (ms: number, run: () => void) => later.push({ at: world + ms, run })

class Player implements TogetherPlayer {
  t = 0
  on = false
  speed = 1
  factor = 1
  loaded = true
  refuse = false
  length = 1000
  seeks = 0
  tell: () => void = () => undefined
  /** This device's film runs a touch fast or slow, as real ones do. */
  constructor(private crystal = 1) {}
  advance(ms: number) {
    if (this.on && this.loaded) this.t = Math.min(this.length, this.t + (ms / 1000) * this.speed * this.factor * this.crystal)
    if (this.t >= this.length && this.on) {
      this.on = false
      after(1, this.tell)
    }
  }
  time() { return this.t }
  duration() { return this.length }
  playing() { return this.on }
  rate() { return this.speed }
  ready() { return this.loaded }
  play() {
    if (this.refuse) return Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' }))
    this.on = true
    after(3, this.tell)
    return Promise.resolve()
  }
  pause() { this.on = false; after(3, this.tell) }
  seek(s: number) { this.t = s; this.seeks++; after(5, this.tell) }
  setRate(r: number) { this.speed = r; after(1, this.tell) }
  nudge(f: number) { this.factor = f }
  // What the person does at the device itself.
  click = { play: () => { this.refuse = false; this.play() }, pause: () => this.pause(), jump: (s: number) => this.seek(s), rate: (r: number) => this.setRate(r) }
}

function pair({ delay = 40, crystalB = 1.004, offsetB = 3_600_000 }: { delay?: number; crystalB?: number; offsetB?: number } = {}) {
  later.length = 0
  const a = new Player()
  const b = new Player(crystalB)
  const sent = { a: [] as TogetherMessage[], b: [] as TogetherMessage[] }
  const stands = { a: 'even' as TogetherStand, b: 'even' as TogetherStand }
  const A: Together = new Together(a, (m) => { sent.a.push(m); after(delay, () => B.receive(readTogether(JSON.parse(JSON.stringify(m)))!)) }, () => world, (s) => (stands.a = s))
  const B: Together = new Together(b, (m) => { sent.b.push(m); after(delay * 1.4, () => A.receive(readTogether(JSON.parse(JSON.stringify(m)))!)) }, () => world + offsetB, (s) => (stands.b = s))
  a.tell = () => A.changed()
  b.tell = () => B.changed()
  return { a, b, A, B, sent, stands }
}
type Pair = ReturnType<typeof pair>
async function run(p: Pair, seconds: number) {
  for (let ms = 0; ms < seconds * 1000; ms += 10) {
    world += 10
    p.a.advance(10)
    p.b.advance(10)
    for (let i = 0; i < later.length; ) {
      if (later[i].at <= world) later.splice(i, 1)[0].run()
      else i++
    }
    if (world % 250 === 0) { p.A.tick(); p.B.tick() }
    if (world % 500 === 0) await Promise.resolve()
  }
}
const apart = (p: Pair) => Math.abs(p.a.t - p.b.t)
const acts = (list: TogetherMessage[]) => list.filter((m) => m.t === 'act').length

{
  const p = pair()
  p.a.t = 100
  p.a.on = true
  p.A.start(true)
  p.B.start(false)
  await run(p, 3)
  check('Die andere Seite springt an die Stelle und spielt', p.b.on && apart(p) < 0.12, apart(p).toFixed(3))
  await run(p, 120)
  check('Zwei Minuten später im Takt, obwohl eine Uhr eine Stunde vorgeht und ein Gerät 0,4 % schneller läuft', apart(p) < 0.1, apart(p).toFixed(3))
  check('… ohne sichtbare Sprünge, nur über das Tempo', p.b.seeks <= 1 && p.a.seeks === 0, `${p.a.seeks}/${p.b.seeks}`)
  check('… und ohne Echo: von selbst ändert keine Seite etwas', acts(p.sent.a) === 1 && acts(p.sent.b) === 0, `${acts(p.sent.a)}/${acts(p.sent.b)}`)
  p.b.click.pause()
  await run(p, 1)
  check('Pause auf der anderen Seite hält beide an, an derselben Stelle', !p.a.on && !p.b.on && apart(p) < 0.06, apart(p).toFixed(3))
  p.a.click.jump(400)
  await run(p, 1)
  check('Ein Sprung in der Pause geht mit', Math.abs(p.b.t - 400) < 0.06 && !p.b.on, String(p.b.t))
  p.b.click.play()
  await run(p, 2)
  check('Weiter von dort: beide spielen', p.a.on && p.b.on && apart(p) < 0.12, apart(p).toFixed(3))
  p.a.click.jump(410)
  await run(p, 2)
  check('Zehn Sekunden vor, während es läuft: die andere Seite auch', p.b.t > 411 && apart(p) < 0.12, apart(p).toFixed(3))
  p.b.click.rate(1.5)
  await run(p, 4)
  check('Das Tempo gilt für beide', p.a.speed === 1.5 && apart(p) < 0.15, apart(p).toFixed(3))
  const count = acts(p.sent.a) + acts(p.sent.b)
  await run(p, 20)
  check('Danach ist Ruhe auf der Leitung', acts(p.sent.a) + acts(p.sent.b) === count)
}
{
  const p = pair({ delay: 90 })
  p.a.on = true
  p.A.start(true)
  p.B.start(false)
  await run(p, 5)
  p.b.loaded = false
  await run(p, 1.5)
  check('Eine Seite lädt: die andere wartet mit und weiss, warum', !p.a.on && p.stands.a === 'loading-there' && p.stands.b === 'loading-here')
  const at = p.b.t
  await run(p, 10)
  check('… beliebig lange, ohne dass etwas weiterläuft', p.b.t === at && Math.abs(p.a.t - at) < 1.2, `${p.a.t.toFixed(2)} / ${at.toFixed(2)}`)
  p.b.loaded = true
  await run(p, 2)
  check('Geladen: beide gehen von der langsameren Stelle weiter', p.a.on && p.b.on && apart(p) < 0.2 && p.b.t < at + 2.5, apart(p).toFixed(3))
  p.b.loaded = false
  await run(p, 1.5)
  p.b.click.pause()
  await run(p, 1)
  check('Pause, während es lädt, ist eine Pause', !p.a.on && !p.b.on && p.stands.a === 'even')
}
{
  const p = pair()
  p.b.refuse = true
  p.a.on = true
  p.A.start(true)
  p.B.start(false)
  await run(p, 4)
  check('Der Browser lässt erst nach einem Klick spielen: gesagt, die andere Seite läuft weiter', p.stands.b === 'needs-click' && p.a.on && !p.b.on)
  p.b.click.play()
  await run(p, 2)
  check('… nach dem Klick ist er da, wo die andere Seite ist', p.b.on && apart(p) < 0.15 && p.a.t > 5.5, apart(p).toFixed(3))
}
{
  // Both touch it in the same moment: each side used to go on with what the other had set, five seconds apart for good.
  for (const delay of [15, 90, 400]) {
    const p = pair({ delay })
    p.A.start(true)
    p.B.start(false)
    await run(p, 2)
    p.a.click.jump(5)
    p.a.click.play()
    p.b.click.jump(60)
    p.b.click.play()
    await run(p, 4)
    check(`Zwei Änderungen im selben Augenblick (${delay} ms Weg): beide landen an derselben Stelle`, p.a.on && p.b.on && apart(p) < 0.15, `${p.a.t.toFixed(2)} / ${p.b.t.toFixed(2)}`)
    p.b.click.jump(200)
    await run(p, 3)
    check('… und danach gilt wieder, wer etwas tut', p.a.t > 202 && apart(p) < 0.15, `${p.a.t.toFixed(2)} / ${p.b.t.toFixed(2)}`)
  }
}
{
  // The other device still runs 1.3.12, which knows nothing of this.
  const old = readTogether({ t: 'ping', a: 12 })
  check('Eine Frage ohne Stand (ältere Fassung) wird gelesen', old?.t === 'ping' && !('s' in old))
  check('Unsinn im Stand gilt als keiner', !('s' in (readTogether({ t: 'ping', a: 1, s: { time: 'x', at: 1, rate: 1 } }) ?? { s: 1 })))
}
{
  const p = pair()
  p.a.length = p.b.length = 20
  p.a.t = 15
  p.a.on = true
  p.A.start(true)
  p.B.start(false)
  await run(p, 10)
  check('Das Ende des Films ist keine Pause, die einer drückte', acts(p.sent.a) === 1 && acts(p.sent.b) === 0 && p.a.t === 20 && p.b.t === 20)
}
{
  const p = pair()
  p.a.t = p.b.t = 50
  p.A.start(true)
  p.B.start(false)
  await run(p, 1)
  p.a.click.play()
  p.b.click.play()
  await run(p, 3)
  check('Beide drücken zugleich auf Abspielen: es läuft, im Takt', p.a.on && p.b.on && apart(p) < 0.12, apart(p).toFixed(3))
}
{
  // 1.3.18: the film the invited side had to fetch opens there as every film does — it begins by itself, from the start.
  const p = pair()
  p.b.loaded = false
  p.A.start(true)
  p.B.start(false)
  await run(p, 0.6)
  p.b.loaded = true
  p.b.click.play()
  await run(p, 0.01)
  p.a.click.jump(5)
  await run(p, 2)
  check('Der Film beginnt drüben von selbst: das ist niemandes Klick, und der Sprung hier gilt', !p.a.on && !p.b.on && p.a.t === 5 && apart(p) < 0.06, `${p.a.t} / ${p.b.t}`)
  p.b.click.play()
  await run(p, 1)
  check('… danach zählt drüben jeder Klick', p.a.on && p.b.on && apart(p) < 0.12, apart(p).toFixed(3))
}
{
  const p = pair()
  p.a.t = 300
  p.a.on = true
  p.b.loaded = false
  p.A.start(true)
  p.B.start(false)
  await run(p, 0.5)
  p.b.t = 0
  p.b.loaded = true
  p.b.click.play()
  await run(p, 2)
  check('Läuft er hier schon, wirft das Öffnen drüben niemanden an den Anfang', p.a.t > 301 && p.a.on && p.b.on && apart(p) < 0.15, `${p.a.t.toFixed(2)} / ${p.b.t.toFixed(2)}`)
}

check('Von der Leitung: Unsinn wird nicht gelesen', [null, 1, {}, { t: 'act', time: 'x' }, { t: 'act', time: NaN, at: 1, rate: 1 }, { t: 'ping' }].every((m) => readTogether(m) === null))
check('Ein Befehl: nur bekannte, Zahlen in Grenzen', JSON.stringify([readCommand({ do: 'volume', value: 9 }), readCommand({ do: 'seek', value: -4 }), readCommand({ do: 'löschen' }), readCommand({ do: 'seek' }), readCommand('toggle'), readCommand({ do: 'toggle', extra: 1 })]) === JSON.stringify([{ do: 'volume', value: 1 }, { do: 'seek', value: 0 }, null, null, null, { do: 'toggle' }]))
check('Eine Anzeige: Feld für Feld geprüft, die Liste begrenzt', (() => {
  const s = readSnapshot({ id: 'a', title: 'x'.repeat(900), time: -5, volume: 7, list: Array.from({ length: 500 }, (_, i) => ({ id: String(i), title: i })) })
  return s?.title.length === 300 && s.time === 0 && s.volume === 1 && s.list.length === 200 && s.list[3].title === ''
})())
check('Ein Film: eine Drive-Kennung nur, wenn sie eine ist', readFilm({ name: 'A.mkv', size: 5, drive: { id: "x' or 1" } })?.drive === undefined && readFilm({ name: 'A.mkv', size: 5, drive: { id: '1AbC-de_9', type: 'video/mp4' } })?.drive?.id === '1AbC-de_9')

if (failed) {
  console.log(`${failed} Prüfung(en) fehlgeschlagen.`)
  process.exit(1)
}
console.log('Gemeinsam schauen: alles in Ordnung.')
