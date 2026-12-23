/** A song and an archive for the store's screenshots, made here. */
import { crc32 } from 'node:zlib'

/** A quiet piece: chords, a melody and a soft beat, 16 bit stereo. */
export function song(seconds, rate = 44100) {
  const frames = seconds * rate
  const out = Buffer.alloc(44 + frames * 4)
  out.write('RIFF', 0)
  out.writeUInt32LE(36 + frames * 4, 4)
  out.write('WAVEfmt ', 8)
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(2, 22)
  out.writeUInt32LE(rate, 24)
  out.writeUInt32LE(rate * 4, 28)
  out.writeUInt16LE(4, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36)
  out.writeUInt32LE(frames * 4, 40)
  const chords = [[220, 261.6, 329.6], [174.6, 220, 261.6], [130.8, 164.8, 196], [196, 246.9, 293.7]]
  const tune = [659.3, 587.3, 523.3, 440, 523.3, 587.3, 440, 392, 523.3, 440, 349.2, 392, 440, 493.9, 587.3, 493.9]
  const beat = 60 / 84
  for (let i = 0; i < frames; i += 1) {
    const t = i / rate
    const bar = Math.floor(t / (beat * 4))
    const chord = chords[bar % 4]
    // Quiet at the start, a break in the middle, out at the end: a wave with a shape.
    const arc = Math.min(1, t / 5) * Math.min(1, (seconds - t) / 6) * (bar % 8 === 4 ? 0.45 : 1)
    const step = t % beat
    let pad = 0
    for (const f of chord) pad += Math.sin(2 * Math.PI * f * t) * 0.09
    const note = tune[Math.floor(t / beat) % tune.length]
    const lead = t > beat * 8 ? Math.sin(2 * Math.PI * note * t) * Math.exp(-step * 4.5) * 0.3 : 0
    const kick = Math.floor(t / beat) % 2 === 0 ? Math.sin(2 * Math.PI * (52 + 70 * Math.exp(-step * 32)) * t) * Math.exp(-step * 11) * 0.5 : 0
    const hat = (Math.sin(i * 12.9898) * 43758.5453) % 1 * Math.exp(-(t % (beat / 2)) * 60) * 0.07
    out.writeInt16LE(Math.round((pad + lead * 0.9 + kick + hat) * arc * 30000), 44 + i * 4)
    out.writeInt16LE(Math.round((pad + lead * 0.7 + kick - hat) * arc * 30000), 46 + i * 4)
  }
  return out
}

/** A .cbz: the pages stored as they are. */
export function zip(entries) {
  const parts = []
  const central = []
  let offset = 0
  for (const [name, data] of entries) {
    const n = Buffer.from(name)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt32LE(crc32(data), 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(n.length, 26)
    parts.push(local, n, data)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0)
    c.writeUInt16LE(20, 4)
    c.writeUInt16LE(20, 6)
    c.writeUInt32LE(crc32(data), 16)
    c.writeUInt32LE(data.length, 20)
    c.writeUInt32LE(data.length, 24)
    c.writeUInt16LE(n.length, 28)
    c.writeUInt32LE(offset, 42)
    central.push(c, n)
    offset += 30 + n.length + data.length
  }
  const dir = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, dir, end])
}
