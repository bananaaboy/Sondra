/**
 * The player's stand-ins against the real FFmpeg core, in Node (1.3.0: „Abspielen soll mehr Videoformate
 * unterstützen“).
 *
 * For each container people still bring — AVI with DivX, WMV, FLV, MPEG-2 from a DVD, a TV recording in TS, DV
 * from a camcorder, MXF, RealVideo, 3GP, Theora, ProRes, MKV with DTS or TrueHD, and sound-only files like WMA,
 * WavPack or Monkey's-style rarities — a short sample is made with the core's own encoders, probed the way
 * `probeDisk` probes, and the job `standJob` returns for the remedy `remedyFor` chooses (as Chrome would decide) is
 * run through the same core. The stand-in must exist, and the core must read it back with the codecs a browser
 * plays. The picture branch without H.264 (VP8 in WebM) runs once as well.
 *
 * Each job runs in its own process: a crash inside the core takes the process with it, as it takes a tab.
 *
 *   npm run verify:playable
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { parseProbe, parseStreams, type DiskFacts } from '../src/lib/probeText'
import { AUDIO_PATTERN, MEDIA_PATTERN, VIDEO_PATTERN } from '../src/lib/mediaFormats'
import { browserPlaysAudio, browserPlaysVideo, remedyFor, standJob } from '../src/lib/playable'
import { playerKind } from '../src/lib/player'

const CORE = path.resolve('node_modules/@ffmpeg/core/dist/umd')

/* -- one job, in a process of its own ------------------------------------- */

if (process.argv[2] === '--run') {
  const [dir, input, ...args] = process.argv.slice(3)
  const scope = globalThis as unknown as Record<string, unknown>
  scope.self = globalThis
  scope.location = { href: `file://${CORE}/` }
  const require = createRequire(import.meta.url)
  const createCore = require(path.join(CORE, 'ffmpeg-core.js'))
  const log: string[] = []
  const core = await createCore({
    locateFile: (file: string) => path.join(CORE, file),
    wasmBinary: fs.readFileSync(path.join(CORE, 'ffmpeg-core.wasm')),
    print: () => undefined,
    printErr: () => undefined,
  })
  core.setLogger(({ message }: { message: string }) => log.push(message))
  if (input !== '-') core.FS.writeFile(input, fs.readFileSync(path.join(dir, input)))
  const code = core.exec(...args)
  const output = args[args.length - 1]
  let size = 0
  if (output !== '-') {
    try {
      const data = core.FS.readFile(output) as Uint8Array
      fs.writeFileSync(path.join(dir, output), data)
      size = data.length
    } catch {
      /* nothing was written */
    }
  }
  process.stdout.write(JSON.stringify({ code, size, log: log.join('\n') }))
  process.exit(0)
}

/* -- what Chrome says it plays -------------------------------------------- */

// `playable.ts` asks a <video> element; this one answers like a current Chrome on Windows without the HEVC
// extension. `h264` can be switched off for the branch that makes VP8.
let h264 = true
const scope = globalThis as unknown as Record<string, unknown>
scope.document = {
  createElement: () => ({
    canPlayType: (type: string) => {
      if (/avc1/.test(type)) return h264 ? 'probably' : ''
      if (/hvc1|theora|wmv|divx/.test(type)) return ''
      return 'probably'
    },
  }),
}

/* -- the matrix ----------------------------------------------------------- */

const script = fileURLToPath(import.meta.url)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sondra-playable-'))

interface Ran {
  ok: boolean
  code: number
  size: number
  log: string
}

function run(input: string, args: string[]): Ran {
  try {
    const out = execFileSync(process.execPath, [script, '--run', dir, input, ...args], {
      encoding: 'utf8',
      timeout: 240_000,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 32 * 1024 * 1024,
    })
    const { code, size, log } = JSON.parse(out) as { code: number; size: number; log: string }
    return { ok: code === 0 && size > 0, code, size, log }
  } catch (failure) {
    const status = (failure as { status?: number }).status
    return { ok: false, code: -1, size: 0, log: `abgestürzt (Prozess endete mit ${status ?? 'Signal'})` }
  }
}

function probe(name: string): DiskFacts {
  // Exactly what `probeDisk` runs, minus the mount.
  const { log } = run(name, ['-hide_banner', '-i', name, '-t', '0.1', '-f', 'null', '-'])
  return { ...parseProbe(log), streams: parseStreams(log) }
}

const pictureIn = ['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25:duration=2']
const soundIn = (rate = 44100) => ['-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=${rate}:duration=2`]
const both = (rate?: number) => [...pictureIn, ...soundIn(rate)]

// name, how it is made, what the stand-in must do
// `native`: the WebAssembly core cannot encode these (MJPEG and x265 hang, libtheora crashes) — it only has to
// decode them. They are made with a system FFmpeg when there is one, and skipped with a note when not.
const SAMPLES: { name: string; make: string[]; expect: 'picture' | 'sound' | 'repack'; native?: true }[] = [
  { name: 'divx.avi', make: [...both(), '-c:v', 'mpeg4', '-vtag', 'DIVX', '-c:a', 'libmp3lame'], expect: 'picture' },
  { name: 'xvid.avi', make: [...both(), '-c:v', 'mpeg4', '-vtag', 'XVID', '-c:a', 'ac3'], expect: 'picture' },
  { name: 'kamera.avi', make: [...both(), '-c:v', 'mjpeg', '-pix_fmt', 'yuvj420p', '-q:v', '5', '-c:a', 'pcm_s16le'], expect: 'picture', native: true },
  { name: 'alt.wmv', make: [...both(), '-c:v', 'wmv2', '-c:a', 'wmav2'], expect: 'picture' },
  { name: 'alt.asf', make: [...both(), '-c:v', 'msmpeg4', '-c:a', 'wmav1'], expect: 'picture' },
  { name: 'clip.flv', make: [...both(), '-c:v', 'flv', '-c:a', 'libmp3lame'], expect: 'picture' },
  { name: 'dvd.mpg', make: [...both(48000), '-c:v', 'mpeg2video', '-c:a', 'mp2'], expect: 'picture' },
  { name: 'dvd.vob', make: [...both(48000), '-c:v', 'mpeg2video', '-c:a', 'ac3', '-f', 'vob'], expect: 'picture' },
  { name: 'tv.ts', make: [...both(48000), '-c:v', 'libx264', '-preset', 'medium', '-c:a', 'mp2'], expect: 'sound' },
  { name: 'aufnahme.m2ts', make: [...both(48000), '-c:v', 'libx264', '-preset', 'medium', '-c:a', 'ac3', '-f', 'mpegts'], expect: 'repack' },
  {
    name: 'camcorder.dv',
    make: ['-f', 'lavfi', '-i', 'testsrc=size=720x576:rate=25:duration=2', ...soundIn(48000), '-c:v', 'dvvideo', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', '-ac', '2'],
    expect: 'picture',
  },
  {
    name: 'sender.mxf',
    make: ['-f', 'lavfi', '-i', 'testsrc=size=720x576:rate=25:duration=2', ...soundIn(48000), '-c:v', 'mpeg2video', '-b:v', '5M', '-c:a', 'pcm_s16le'],
    expect: 'picture',
  },
  { name: 'alt.rm', make: [...both(), '-c:v', 'rv20', '-c:a', 'ac3'], expect: 'picture' },
  {
    name: 'handy.3gp',
    make: ['-f', 'lavfi', '-i', 'testsrc=size=176x144:rate=15:duration=2', ...soundIn(), '-c:v', 'h263', '-c:a', 'aac'],
    expect: 'picture',
  },
  { name: 'offen.ogv', make: [...both(), '-c:v', 'libtheora', '-c:a', 'libvorbis'], expect: 'picture', native: true },
  { name: 'schnitt.mov', make: [...both(48000), '-c:v', 'prores', '-c:a', 'pcm_s16le'], expect: 'picture' },
  { name: 'film.mkv', make: [...both(48000), '-c:v', 'libx264', '-preset', 'medium', '-c:a', 'dca', '-strict', '-2'], expect: 'sound' },
  { name: 'kino.mkv', make: [...both(48000), '-c:v', 'libx264', '-preset', 'medium', '-c:a', 'truehd', '-strict', '-2'], expect: 'sound' },
  { name: 'serie.mkv', make: [...both(), '-c:v', 'libx265', '-preset', 'ultrafast', '-c:a', 'aac'], expect: 'picture', native: true },
  { name: 'roh.nut', make: [...both(), '-c:v', 'mpeg4', '-c:a', 'flac'], expect: 'picture' },
  { name: 'stimme.wma', make: [...soundIn(), '-c:a', 'wmav2'], expect: 'sound' },
  { name: 'musik.wv', make: [...soundIn(), '-c:a', 'wavpack'], expect: 'sound' },
  { name: 'musik.tta', make: [...soundIn(), '-c:a', 'tta'], expect: 'sound' },
  { name: 'radio.mp2', make: [...soundIn(48000), '-c:a', 'mp2'], expect: 'sound' },
  { name: 'apple.caf', make: [...soundIn(), '-c:a', 'alac'], expect: 'sound' },
  { name: 'film.dts', make: [...soundIn(48000), '-c:a', 'dca', '-strict', '-2'], expect: 'sound' },
  { name: 'kino.mka', make: [...soundIn(48000), '-c:a', 'truehd', '-strict', '-2'], expect: 'sound' },
  { name: 'unix.au', make: [...soundIn(), '-c:a', 'pcm_s16be'], expect: 'sound' },
  // PCM the browser plays, in a container it does not: repacked.
  { name: 'gross.w64', make: [...soundIn(), '-c:a', 'pcm_s16le'], expect: 'repack' },
]

const failures: string[] = []
const say = (ok: boolean, text: string) => {
  const line = `${ok ? 'ok    ' : 'FEHLER'} ${text}`
  console.log(line)
  if (!ok) failures.push(line)
}

// Every sample's ending must be one the player takes, as the right kind.
for (const sample of SAMPLES) {
  const audioOnly = !sample.make.some((arg) => arg.startsWith('testsrc'))
  const kind = playerKind({ name: sample.name, type: '' })
  say(MEDIA_PATTERN.test(sample.name) && kind === (audioOnly ? 'audio' : 'video'), `${sample.name.padEnd(16)} gilt als ${kind ?? 'nichts'}`)
}
say(!VIDEO_PATTERN.test('brief.txt') && !AUDIO_PATTERN.test('bild.png'), 'Text und Bild gelten nicht als Film oder Ton')

console.log(`Arbeitsordner ${dir}`)
function stand(sample: (typeof SAMPLES)[number], useH264: boolean): void {
  const facts = probe(sample.name)
  h264 = useH264
  const remedy = remedyFor(facts, true)
  const shown = facts.streams.map((stream) => `${stream.type}:${stream.codec}`).join(' ')
  const label = `${sample.name.padEnd(16)} ${shown.padEnd(26)} → ${remedy ?? 'nichts'}${useH264 ? '' : ' (ohne H.264)'}`
  if (remedy !== sample.expect && useH264) {
    say(false, `${label}, erwartet ${sample.expect}`)
    return
  }
  if (!remedy) {
    say(false, `${label}: keine Vorschau`)
    return
  }
  const job = standJob(remedy, facts, sample.name)
  const made = run(sample.name, job.args)
  if (!made.ok) {
    say(false, `${label}: ${made.code === -1 ? made.log : `Code ${made.code}`}\n${made.log.split('\n').slice(-6).join('\n')}`)
    return
  }
  const back = probe(job.output)
  const plays = back.streams.every((stream) =>
    stream.type === 'video' ? browserPlaysVideo(stream.codec) : stream.type === 'audio' ? browserPlaysAudio(stream.codec) : true,
  )
  const hasPicture = back.streams.some((stream) => stream.type === 'video')
  const pictureWanted = facts.streams.some((stream) => stream.type === 'video')
  say(
    plays && hasPicture === pictureWanted && back.streams.some((stream) => stream.type === 'audio'),
    `${label} → ${job.output} ${back.streams.map((stream) => `${stream.type}:${stream.codec}`).join(' ')}, ${made.size} Bytes`,
  )
  fs.rmSync(path.join(dir, job.output), { force: true })
}

const systemFfmpeg = ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg'].find((file) => fs.existsSync(file))
let skipped = 0
for (const sample of SAMPLES) {
  if (sample.native) {
    if (!systemFfmpeg) {
      console.log(`--     ${sample.name.padEnd(16)} übersprungen: kein FFmpeg auf diesem Rechner, das es schreiben kann`)
      skipped += 1
      continue
    }
    try {
      execFileSync(systemFfmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...sample.make, path.join(dir, sample.name)], { stdio: 'pipe', timeout: 120_000 })
    } catch (failure) {
      say(false, `${sample.name} liess sich mit ${systemFfmpeg} nicht erzeugen: ${String((failure as { stderr?: Buffer }).stderr ?? failure).slice(-300)}`)
      continue
    }
    stand(sample, true)
    continue
  }
  const made = run('-', [...sample.make, sample.name])
  if (!made.ok) {
    say(false, `${sample.name} liess sich nicht erzeugen (Code ${made.code})\n${made.log.split('\n').slice(-6).join('\n')}`)
    continue
  }
  stand(sample, true)
}
// The branch for a browser without H.264: VP8 and Vorbis in WebM.
stand(SAMPLES[0], false)
h264 = true

fs.rmSync(dir, { recursive: true, force: true })
if (failures.length > 0) {
  console.error(`\n${failures.length} Fehler:\n${failures.join('\n')}`)
  process.exit(1)
}
console.log(`\nAlle ${SAMPLES.length - skipped} Formate spielen über eine Vorschau${skipped ? ` (${skipped} übersprungen)` : ''}.`)
