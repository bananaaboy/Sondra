/**
 * Reading what FFmpeg printed about a file — pure text, no core. Kept apart from `ffmpegClient.ts` so a check under
 * Node (`verify:playable`) parses exactly as the page does without loading the browser's FFmpeg.
 */

export interface MediaFacts {
  durationSeconds: number | null
  width: number | null
  height: number | null
  frameRate: number | null
  videoCodec: string | null
  audioCodec: string | null
  sampleRate: number | null
  channels: string | null
}

export const EMPTY_FACTS: MediaFacts = {
  durationSeconds: null,
  width: null,
  height: null,
  frameRate: null,
  videoCodec: null,
  audioCodec: null,
  sampleRate: null,
  channels: null,
}

export interface StreamInfo {
  /** Position among the streams of its type: `0:a:<n>` in a `-map`. */
  index: number
  type: 'video' | 'audio' | 'subtitle'
  codec: string
  language: string | null
  title: string | null
  isDefault: boolean
}

export interface DiskFacts extends MediaFacts {
  streams: StreamInfo[]
}

/**
 * The part of the log about the input. A probe runs `-f null -`, and FFmpeg then lists the output's streams too —
 * also as `Stream #0:n` (`wrapped_avframe`, `pcm_s16le`): read along, they were a phantom second sound track.
 */
function inputPart(text: string): string {
  const output = text.search(/^Output #\d+/m)
  return output < 0 ? text : text.slice(0, output)
}

/** Every `Stream #0:n` line FFmpeg printed, numbered per type. */
export function parseStreams(text: string): StreamInfo[] {
  const streams: StreamInfo[] = []
  const counts = { video: 0, audio: 0, subtitle: 0 }
  const lines = inputPart(text).split('\n')
  lines.forEach((line, at) => {
    const match = line.match(/Stream #0:\d+(?:\[0x[0-9a-f]+\])?(?:\((\w+)\))?: (Video|Audio|Subtitle): (\w+)/)
    if (!match) return
    const type = match[2].toLowerCase() as StreamInfo['type']
    // Cover art arrives as a video stream; it is not a picture to play.
    if (type === 'video' && /attached pic/.test(line)) return
    // The title, if any, is in the metadata block right under the stream.
    let title: string | null = null
    for (let next = at + 1; next < Math.min(lines.length, at + 6); next += 1) {
      if (/Stream #/.test(lines[next])) break
      const found = lines[next].match(/^\s+title\s*:\s*(.+)$/)
      if (found) {
        title = found[1].trim()
        break
      }
    }
    streams.push({
      index: counts[type]++,
      type,
      codec: match[3],
      language: match[1] && match[1] !== 'und' ? match[1] : null,
      title,
      isDefault: /\(default\)/.test(line),
    })
  })
  return streams
}

/** Pulls the facts out of what FFmpeg printed to its log. */
export function parseProbe(whole: string): MediaFacts {
  const facts: MediaFacts = { ...EMPTY_FACTS }
  const text = inputPart(whole)

  const duration = text.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/)
  if (duration) {
    facts.durationSeconds =
      Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3])
  }

  const video = text.match(/Stream #\d+:\d+.*?: Video:\s*([\w\d]+)[^\n]*/)
  if (video) {
    facts.videoCodec = video[1]
    // The first WxH on the video line is the frame size. Anything later is an
    // aspect ratio or a display size, so the search stops at the first hit.
    const size = video[0].match(/(\d{2,5})x(\d{2,5})/)
    if (size) {
      facts.width = Number(size[1])
      facts.height = Number(size[2])
    }
    const fps = video[0].match(/([\d.]+)\s*fps/)
    if (fps) facts.frameRate = Number(fps[1])
  }

  const audio = text.match(/Stream #\d+:\d+.*?: Audio:\s*([\w\d]+)[^\n]*/)
  if (audio) {
    facts.audioCodec = audio[1]
    const rate = audio[0].match(/(\d{4,6})\s*Hz/)
    if (rate) facts.sampleRate = Number(rate[1])
    const layout = audio[0].match(/\b(mono|stereo|5\.1|7\.1|quad)\b/)
    if (layout) facts.channels = layout[1]
  }

  return facts
}
