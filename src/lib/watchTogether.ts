/**
 * Two players, one timeline — „Gemeinsam schauen“ (1.3.10).
 *
 * Neither side leads. What both agree on is a timeline: „playing, at 12:34.5 at this moment, at this speed“. Whoever
 * plays, pauses or jumps sets a new one and sends it; each side then holds its own player to it. The two clocks are
 * compared by asking (`ping`/`pong`, the quickest answer counts), so „at this moment“ means the same on both.
 *
 * A player's own events (play, pause, seeked) say only that something changed, not who did it: they are taken for the
 * person's doing only where the player no longer matches the agreed timeline. So nothing a side does because the other
 * asked comes back as an echo.
 *
 * A side that has to load says so (`hold`), the other waits with it, and both go on from where the slower one is.
 * Two changes that cross on the way would leave each side on the other's timeline for good (1.3.13): right after such
 * a moment, and every few seconds, the side that was invited says which timeline it holds itself to (`s` in `ping`), and
 * where the two differ the side that invited sends its own once more.
 *
 * Nothing here knows WebRTC or the DOM: `npm run verify:together` plays two of these against each other.
 */

export interface TogetherPlayer {
  time(): number
  /** Seconds, 0 while unknown. */
  duration(): number
  /** Asked to play (it may still be loading). */
  playing(): boolean
  /** The speed the person chose, not the small correction (`nudge`). */
  rate(): number
  /** Has enough to go on. */
  ready(): boolean
  /** Rejects where the browser lets nothing play before a click. */
  play(): Promise<void> | void
  pause(): void
  seek(seconds: number): void
  setRate(rate: number): void
  /** A little faster or slower for a moment, 1 for the chosen speed. */
  nudge(factor: number): void
}

interface Agreed {
  playing: boolean
  time: number
  at: number
  rate: number
}

export type TogetherMessage =
  | { t: 'ping'; a: number; s?: Agreed }
  | { t: 'pong'; a: number; b: number }
  | { t: 'act'; playing: boolean; time: number; at: number; rate: number }
  | { t: 'hold'; on: boolean }

export type TogetherStand = 'even' | 'loading-here' | 'loading-there' | 'needs-click'

/** This far off (seconds) is a jump by the person, not a player being slow. */
const JUMP = 0.8
/** Beyond this the player jumps to the timeline; below it runs a little faster or slower until it is there. */
const FAR = 1
const NEAR = 0.05
const LOADING_AFTER = 700
/** Something set here this shortly before the other side's change arrived may have crossed it. */
const CROSSING = 1500

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

function readAgreed(raw: unknown): Agreed | null {
  const m = raw as Record<string, unknown> | null
  if (!m || typeof m !== 'object' || !isNumber(m.time) || !isNumber(m.at) || !isNumber(m.rate)) return null
  return { playing: m.playing === true, time: Math.max(0, m.time), at: m.at, rate: Math.min(4, Math.max(0.25, m.rate)) }
}

export function readTogether(raw: unknown): TogetherMessage | null {
  const m = raw as Record<string, unknown> | null
  if (!m || typeof m !== 'object') return null
  if (m.t === 'ping' && isNumber(m.a)) {
    const s = readAgreed(m.s)
    return s ? { t: 'ping', a: m.a, s } : { t: 'ping', a: m.a }
  }
  if (m.t === 'pong' && isNumber(m.a) && isNumber(m.b)) return { t: 'pong', a: m.a, b: m.b }
  if (m.t === 'act') {
    const s = readAgreed(m)
    return s ? { t: 'act', ...s } : null
  }
  if (m.t === 'hold') return { t: 'hold', on: m.on === true }
  return null
}

export class Together {
  private agreed: Agreed | null = null
  /** This side invited the other: where the two timelines differ, this one's counts. */
  private lead = false
  /** When this side last set a timeline of its own. */
  private setAt = -Infinity
  /** The other clock minus this one, in ms, from the quickest answer lately. */
  private offset = 0
  private samples: { rtt: number; offset: number }[] = []
  private holdsHere = false
  private holdsThere = false
  private blocked = false
  private loadingSince: number | null = null
  /**
   * The invited side's film has come to rest on the timeline. Until then its player opens the film as always — begins by
   * itself, from the start —, and that is nobody's doing: taken for it, it threw both back to the beginning (1.3.18).
   */
  private arrived = false
  private restful = 0
  private lastPing = -Infinity
  /** Came before the clocks were compared: its moment cannot be read yet. */
  private early: (TogetherMessage & { t: 'act' }) | null = null

  constructor(
    private player: TogetherPlayer,
    private send: (message: TogetherMessage) => void,
    private clock: () => number,
    private onStand: (stand: TogetherStand, drift: number) => void = () => undefined,
  ) {}

  /** Asks for the other clock a few times; what the player shows here becomes the timeline if `lead`. */
  start(lead: boolean): void {
    this.lead = lead
    this.arrived = lead
    for (let n = 0; n < 4; n += 1) this.ping()
    if (lead) this.set(this.player.playing(), this.player.time())
  }

  private ping(): void {
    this.lastPing = this.clock()
    const s = !this.lead && this.agreed && !this.holdsHere && !this.holdsThere ? this.agreed : undefined
    this.send(s ? { t: 'ping', a: this.lastPing, s } : { t: 'ping', a: this.lastPing })
  }

  /** What the invited side holds itself to: something else than here, then this side's timeline goes out once more. */
  private compare(theirs: Agreed): void {
    const mine = this.agreed
    if (!this.lead || !mine || this.holdsHere || this.holdsThere || this.samples.length === 0) return
    const now = this.clock()
    const there = theirs.time + (theirs.playing ? (Math.max(0, now - (theirs.at - this.offset)) / 1000) * theirs.rate : 0)
    const here = mine.time + (mine.playing ? (Math.max(0, now - mine.at) / 1000) * mine.rate : 0)
    if (theirs.playing === mine.playing && theirs.rate === mine.rate && Math.abs(there - here) < JUMP) return
    this.send({ t: 'act', ...mine })
  }

  private set(playing: boolean, time: number): void {
    const now = this.clock()
    this.agreed = { playing, time, at: now, rate: this.player.rate() }
    this.setAt = now
    this.send({ t: 'act', ...this.agreed })
  }

  /** Where the film should be now. */
  expected(now = this.clock()): number {
    if (!this.agreed) return this.player.time()
    const { playing, time, at, rate } = this.agreed
    const there = playing && !this.holdsHere && !this.holdsThere ? time + (Math.max(0, now - at) / 1000) * rate : time
    const length = this.player.duration()
    return length > 0 ? Math.min(length, there) : there
  }

  /** The film ran to its end: that is nobody's pause. */
  private atEnd(): boolean {
    const length = this.player.duration()
    return length > 0 && this.player.time() >= length - 0.5
  }

  /** After play, pause, seeked or a new speed at this player: the person's doing, or what was agreed anyway? */
  changed(): void {
    if (!this.agreed) return
    const playing = this.player.playing()
    const time = this.player.time()
    if (this.blocked) {
      if (!playing) return
      // The click the browser wanted: join in where the other is by now.
      this.blocked = false
      this.follow()
      return
    }
    if (this.atEnd() && !playing) return
    const rate = this.player.rate()
    const jumped = Math.abs(time - this.expected()) > JUMP
    if (!this.arrived && ((playing && !this.agreed.playing) || jumped)) return this.follow()
    if (this.holdsThere) {
      // Waiting for the other: this player stands still because of that. Only a jump is news.
      if (playing) this.player.pause()
      if (jumped) this.setHeld(time)
      return
    }
    if (playing === this.agreed.playing && !jumped && rate === this.agreed.rate) return
    if (this.holdsHere && playing === this.agreed.playing && !jumped) return
    if (this.holdsHere) {
      this.holdsHere = false
      this.loadingSince = null
      this.send({ t: 'hold', on: false })
    }
    this.set(playing, time)
    this.report()
  }

  /** A jump while the other loads: it keeps loading, at the new place, and both go on when it is there. */
  private setHeld(time: number): void {
    const playing = this.agreed?.playing ?? false
    this.holdsThere = false
    this.set(playing, time)
    if (playing) this.follow()
  }

  receive(message: TogetherMessage): void {
    const now = this.clock()
    if (message.t === 'ping') {
      this.send({ t: 'pong', a: message.a, b: now })
      if (message.s) this.compare(message.s)
      return
    }
    if (message.t === 'pong') {
      const rtt = now - message.a
      this.samples = [...this.samples, { rtt, offset: message.b - (message.a + rtt / 2) }].slice(-8)
      this.offset = this.samples.reduce((best, sample) => (sample.rtt < best.rtt ? sample : best)).offset
      const waiting = this.early
      this.early = null
      if (waiting) this.receive(waiting)
      return
    }
    if (message.t === 'hold') {
      this.holdsThere = message.on
      if (message.on) {
        if (this.agreed) this.agreed = { ...this.agreed, time: this.player.time(), at: now }
        this.player.pause()
      }
      return this.report()
    }
    if (this.samples.length === 0) {
      this.early = message
      return
    }
    this.holdsThere = false
    // Both clocks compared: the moment the other set it, as this clock counts.
    this.agreed = { playing: message.playing, time: message.time, at: Math.min(now, message.at - this.offset), rate: message.rate }
    if (this.player.rate() !== message.rate) this.player.setRate(message.rate)
    this.follow()
    if (!this.lead && now - this.setAt < CROSSING) this.ping()
  }

  /** Brings the player to the timeline. */
  private follow(): void {
    if (!this.agreed) return
    this.player.nudge(1)
    if (!this.agreed.playing) {
      if (this.player.playing()) this.player.pause()
      if (Math.abs(this.player.time() - this.agreed.time) > 0.05) this.player.seek(this.agreed.time)
      return this.report()
    }
    const target = this.expected()
    if (Math.abs(this.player.time() - target) > 0.25) this.player.seek(target)
    if (!this.player.playing()) {
      const started = this.player.play()
      if (started)
        started.catch((error: unknown) => {
          // A play cut short by a pause or a jump is no refusal.
          if ((error as { name?: string } | null)?.name === 'AbortError') return
          this.blocked = true
          this.report()
        })
    }
    this.report()
  }

  /** Several times a second: loading noticed, small differences evened out, the clocks compared again now and then. */
  tick(): void {
    const now = this.clock()
    if (now - this.lastPing > 5000) this.ping()
    if (!this.agreed || this.blocked) return this.report()
    if (!this.arrived) {
      const there = this.player.ready() && this.player.playing() === this.agreed.playing && Math.abs(this.player.time() - this.expected(now)) < JUMP
      this.restful = there ? this.restful + 1 : 0
      this.arrived = this.restful > 1
    }
    if (this.agreed.playing && !this.holdsThere && !this.atEnd()) {
      if (this.player.ready()) {
        this.loadingSince = null
        if (this.holdsHere) {
          // Loaded: both go on from where this one is.
          this.holdsHere = false
          this.send({ t: 'hold', on: false })
          this.set(true, this.player.time())
          if (!this.player.playing()) this.follow()
        }
      } else {
        this.loadingSince ??= now
        if (!this.holdsHere && now - this.loadingSince > LOADING_AFTER) {
          this.holdsHere = true
          this.agreed = { ...this.agreed, time: this.player.time(), at: now }
          this.send({ t: 'hold', on: true })
        }
      }
    }
    if (this.agreed.playing && !this.holdsHere && !this.holdsThere && this.player.playing() && this.player.ready()) {
      const drift = this.player.time() - this.expected(now)
      if (Math.abs(drift) > FAR) this.player.seek(this.expected(now))
      else if (Math.abs(drift) > NEAR) this.player.nudge(1 - Math.max(-0.06, Math.min(0.06, drift * 0.4)))
      else this.player.nudge(1)
    }
    this.report()
  }

  stand(): TogetherStand {
    if (this.blocked) return 'needs-click'
    if (this.holdsHere) return 'loading-here'
    if (this.holdsThere) return 'loading-there'
    return 'even'
  }

  private report(): void {
    this.onStand(this.stand(), this.agreed ? this.player.time() - this.expected() : 0)
  }

  /** The line is gone or the film is another: the player keeps what it does, at the chosen speed. */
  stop(): void {
    this.agreed = null
    this.player.nudge(1)
  }
}
