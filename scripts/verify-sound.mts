/**
 * „Beim Downloader wird kein Sound heruntergeladen“ (22.12.2026): which tracks the app's service takes from what yt-dlp
 * lists, that a stream with its sound in a track of its own brings it along, and that a picture without sound gets the
 * sound beside it. The lists are what yt-dlp 2026.08.19 said for real addresses, shortened.
 */
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { __pick } from '../desktop/downloader.mjs'
import { fetchHlsStream } from '../src/lib/download'
import { localJobArgs, type LocalJob } from '../src/lib/service'
import { withSound } from '../src/lib/streamSound'
import type { StudioStream } from '../src/lib/studio'

let failed = 0
const check = (label: string, ok: boolean, detail = '') => {
  if (!ok) failed += 1
  console.log(`${ok ? '✓' : '✗'} ${label}${detail ? ` — ${detail}` : ''}`)
}
const { pickVideo, pickAudio, pickWhole } = __pick
const hls = 'm3u8_native'

const youtube = [
  { format_id: '234', ext: 'mp4', protocol: hls, vcodec: 'none', acodec: null },
  { format_id: '139', ext: 'm4a', protocol: 'https', vcodec: 'none', acodec: 'mp4a.40.5', abr: 49, language_preference: -1 },
  { format_id: '140-drc', ext: 'm4a', protocol: 'https', vcodec: 'none', acodec: 'mp4a.40.2', abr: 129.9, language_preference: -1, format_note: 'medium, DRC' },
  { format_id: '140', ext: 'm4a', protocol: 'https', vcodec: 'none', acodec: 'mp4a.40.2', abr: 129.8, language_preference: -1 },
  { format_id: '251', ext: 'webm', protocol: 'https', vcodec: 'none', acodec: 'opus', abr: 128, language_preference: -1 },
  { format_id: '299', ext: 'mp4', protocol: 'https', height: 1080, vcodec: 'avc1.64002A', acodec: 'none', tbr: 3000 },
]
check('YouTube: Bild 1080p und der gute Ton, nicht der kleine und nicht „DRC“', pickVideo(youtube, 0)?.format_id === '299' && pickAudio(youtube)?.format_id === '140' && pickWhole(youtube, 0) === null)
const dubbed = [
  { format_id: 'en', ext: 'm4a', protocol: 'https', vcodec: 'none', acodec: 'mp4a.40.2', abr: 129, language_preference: 10 },
  { format_id: 'fr', ext: 'm4a', protocol: 'https', vcodec: 'none', acodec: 'mp4a.40.2', abr: 130, language_preference: -1 },
]
check('Mehrere Sprachen: die des Originals', pickAudio(dubbed)?.format_id === 'en')

const apart = [
  { format_id: 'aud', ext: 'mp4', protocol: hls, vcodec: 'none', acodec: null },
  { format_id: '530', ext: 'mp4', protocol: hls, height: 270, vcodec: 'avc1.640015', acodec: 'none', tbr: 530 },
  { format_id: '895', ext: 'mp4', protocol: hls, height: 360, vcodec: 'avc1.64001e', acodec: 'none', tbr: 895 },
]
check('Ein Stream mit eigener Tonspur: beide werden erkannt', pickVideo(apart, 0)?.format_id === '895' && pickAudio(apart)?.format_id === 'aud')
const together = [288, 480, 1080].map((height) => ({ format_id: String(height), ext: 'mp4', protocol: hls, height, vcodec: 'avc1', acodec: 'mp4a.40.2', tbr: height }))
check('Ein Stream mit beidem: die beste Qualität, nicht die erste', pickWhole(together, 0)?.format_id === '1080' && pickWhole(together, 480)?.format_id === '480')
check('Eine Datei, von der yt-dlp nichts sagt, gilt nicht als stumm', pickWhole([{ format_id: 'x', ext: 'mp4', protocol: 'https', vcodec: null, acodec: null, height: 720 }], 0)?.format_id === 'x')

// The bridge for the website carries the same rules in a file of its own.
const rules = (file: string) => {
  // Windows checks files out with CRLF.
  const text = readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
  return [/acodec === 'none'\n/.test(text), /acodec !== 'none' &&/.test(text), /said === -1 \? 0/.test(text), /const only = whole \?\? video \?\? audio/.test(text)].every(Boolean)
}
check('Die Brücke hat dieselben Regeln', rules('public/sondra-ytdlp.mjs') && rules('desktop/downloader.mjs'))

/* -- A master playlist whose sound lies apart ------------------------------------------------------------------- */
const server = createServer((request, response) => {
  const path = request.url ?? ''
  const text: Record<string, string> = {
    '/master.m3u8': '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Deutsch",DEFAULT=YES,URI="ton.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=9,AUDIO="a"\nbild.m3u8\n',
    '/bild.m3u8': '#EXTM3U\n#EXTINF:1,\nbild.ts\n#EXT-X-ENDLIST\n',
    '/ton.m3u8': '#EXTM3U\n#EXTINF:1,\nton.ts\n#EXT-X-ENDLIST\n',
  }
  response.end(text[path] ?? Buffer.alloc(5000, path === '/ton.ts' ? 2 : 1))
})
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
const got = await fetchHlsStream(`http://127.0.0.1:${(server.address() as AddressInfo).port}/master.m3u8`)
server.close()
check('Die Playlist: Bild und Ton kommen beide', got.video[0] === 1 && got.audio?.[0] === 2)
const job = { type: 'remux', tunnels: ['x'], filename: 'a.mp4' } as unknown as LocalJob
check('… und werden zusammengefügt', localJobArgs(job, ['part0', 'sound'], 'out.mp4').join(' ') === '-i part0 -i sound -map 0:v:0 -map 1:a:0 -c copy out.mp4' && localJobArgs(job, ['part0'], 'out.mp4').join(' ') === '-i part0 -c copy out.mp4')

/* -- What the site's own route lists ------------------------------------------------------------------------------- */
const stream = (id: string, video: boolean, audio: boolean, ext: string, bytes: number): StudioStream => ({ id, label: id, hasVideo: video, hasAudio: audio, width: null, height: null, ext, mime: '', bytes, token: id })
const paired = withSound({ streams: [stream('137', true, false, 'mp4', 100), stream('248', true, false, 'webm', 90), stream('18', true, true, 'mp4', 50), stream('140', false, true, 'm4a', 10), stream('251', false, true, 'webm', 12)] }).streams
check('Ein Bild ohne Ton bekommt den passenden dazu', paired[0].sound?.id === '140' && paired[0].hasAudio && paired[0].bytes === 110 && paired[1].sound?.id === '251' && paired[1].ext === 'webm')
check('… was schon Ton hat, bleibt', paired[2].sound === undefined && paired[2].bytes === 50)
check('Gibt es keinen Ton, wird keiner behauptet', withSound({ streams: [stream('137', true, false, 'mp4', 100)] }).streams[0].hasAudio === false)

console.log(failed ? `\n${failed} Prüfung(en) gescheitert.` : '\nAlles grün.')
process.exit(failed ? 1 : 0)
