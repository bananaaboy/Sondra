/**
 * Comprehensive test suite for all extractors:
 * P.A.C.K.E.R, VOE, FileMoon, Vidmoly, Doodstream, Streamtape, Vidoza, AniWorld (s.to).
 *
 * Runs locally with an HTTP stand-in server: zero network calls needed.
 *
 * Run with: node scripts/verify-extractors.mjs
 */

// The stand-ins for media hosts run on this machine; everywhere else such an address is refused (api/_net.js).
process.env.SONDRA_TEST_LOCAL = '1'
import http from 'node:http'
import crypto from 'node:crypto'
import {
  unpackPackedJs,
  extractVoe,
  extractFilemoon,
  extractVidmoly,
  extractDoodstream,
  extractStreamtape,
  extractVidoza,
  extractAniworld,
  chooseAniworldLanguage,
  extractAniworldSeason,
  extractDirectHoster,
  checkAniworldOnlineUpdates,
  isAniworldUrl,
  isAniworldSeasonUrl,
  isVoeUrl,
  isFilemoonUrl,
  isVidmolyUrl,
  isDoodstreamUrl,
  isStreamtapeUrl,
  isVidozaUrl,
  isPodcastOrRssUrl,
  isSpotifyUrl,
  isMvflixUrl,
  is9AnimeUrl,
  isAnimeKaizenUrl,
  isGoogleDriveUrl,
  parsePodcastFeed,
  extractGenericUrlMetadata,
  parseAniworldCalendarJson,
  parseAnilistScheduleJson,
  parseLiveChartHtml,
  parseIcalFeed,
  summarizeCalendarSeries,
} from '../api/extractors.js'

let failures = 0
function check(label, actual, expected) {
  const ok = Object.is(actual, expected)
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FEHL'}  ${label}${ok ? '' : ` — erwartet: ${JSON.stringify(expected)}, erhalten: ${JSON.stringify(actual)}`}`)
}

/* -------------------------------------------------------------------------- */
/* 1. URL Pattern Checks                                                      */
/* -------------------------------------------------------------------------- */

check('URL: AniWorld Episode', isAniworldUrl('https://aniworld.to/anime/stream/one-piece/staffel-1/episode-1'), true)
check('URL: AniWorld Episode (neu ohne /stream/)', isAniworldUrl('https://aniworld.to/anime/one-piece/staffel-1/episode-1'), true)
check('URL: AniWorld Film', isAniworldUrl('https://aniworld.to/anime/stream/one-piece/filme/film-1'), true)
check('URL: s.to Episode', isAniworldUrl('https://s.to/serie/stream/breaking-bad/staffel-1/episode-1'), true)
check('URL: serienstream.to', isAniworldUrl('https://serienstream.to/serie/stream/dr-house/staffel-2/episode-4'), true)
check('URL: fremde Seite nicht AniWorld', isAniworldUrl('https://youtube.com/watch?v=123'), false)
check('URL: AniWorld Staffel', isAniworldSeasonUrl('https://aniworld.to/anime/stream/one-piece/staffel-1'), true)
check('URL: AniWorld Serie Root', isAniworldSeasonUrl('https://aniworld.to/anime/stream/one-piece'), true)
check('URL: AniWorld Staffel (neu)', isAniworldSeasonUrl('https://aniworld.to/anime/one-piece/staffel-1'), true)
check('URL: AniWorld Filme Staffel 0 (neu)', isAniworldSeasonUrl('https://aniworld.to/anime/one-piece/staffel-0'), true)
check('URL: AniWorld Serie Root (neu)', isAniworldSeasonUrl('https://aniworld.to/anime/one-piece'), true)
check('URL: AniWorld /anime/stream ohne Slug keine Staffel', isAniworldSeasonUrl('https://aniworld.to/anime/stream'), false)
check('URL: AniWorld Episode keine Staffel', isAniworldSeasonUrl('https://aniworld.to/anime/stream/one-piece/staffel-1/episode-1'), false)
check('URL: AniWorld Episode (neu) keine Staffel', isAniworldSeasonUrl('https://aniworld.to/anime/one-piece/staffel-1/episode-1'), false)
check('URL: AniWorld Film Staffel 0 keine Staffel', isAniworldSeasonUrl('https://aniworld.to/anime/one-piece/staffel-0/episode-1'), false)
check('URL: s.to Staffel (neu)', isAniworldSeasonUrl('https://s.to/serie/breaking-bad/staffel-1'), true)

check('URL: VOE sx', isVoeUrl('https://voe.sx/e/2ldxarskbpp2'), true)
check('URL: VOE Clone jamesbornmain', isVoeUrl('https://jamesbornmain.com/e/2ldxarskbpp2'), true)
check('URL: FileMoon', isFilemoonUrl('https://filemoon.sx/e/abc123xyz'), true)
check('URL: Vidmoly', isVidmolyUrl('https://vidmoly.to/embed-xyz.html'), true)
check('URL: DoodStream', isDoodstreamUrl('https://dood.to/e/xyz123'), true)
check('URL: Streamtape', isStreamtapeUrl('https://streamtape.com/e/68rB24M1gXszB12'), true)
check('URL: Vidoza', isVidozaUrl('https://vidoza.net/embed-8x7y6z5w4v.html'), true)
check('URL: Spotify Track', isSpotifyUrl('https://open.spotify.com/track/4HCOHRCSQelz2GPX8iTamO?si=274d78f4803a4df3'), true)
check('URL: Spotify Album', isSpotifyUrl('https://open.spotify.com/album/4m2880jivSbbyEGAKfITCa'), true)
check('URL: Spotify Playlist', isSpotifyUrl('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M'), true)
check('URL: Mvflix Movie Player', isMvflixUrl('https://mvflix.net/player/movie/1283515/verity'), true)
check('URL: Mvflix TV Player', isMvflixUrl('https://mvflix.net/player/tv/1234/1/1/title'), true)
check('URL: 9anime Watch', is9AnimeUrl('https://9anime.si/watch/uthvt6yr-episode-4'), true)
check('URL: 9anime Player CDN', is9AnimeUrl('https://cdn.9animez.to/v/egrVaBJbm737hMK'), true)
check('URL: AnimeKaizen Series', isAnimeKaizenUrl('https://www.animekaizen.org/the-detective-is-already-dead/'), true)
check('URL: Anime4u Mirror', isAnimeKaizenUrl('https://anime4u.org/series/xyz'), true)
check('URL: Google Drive Folder', isGoogleDriveUrl('https://drive.google.com/drive/folders/1G6pj8BT0OxWpm1U9Gcy_agIM1P3mb4an'), true)
check('URL: Google Drive File', isGoogleDriveUrl('https://drive.google.com/file/d/1jxqi5Tdi1OpxW69ILpRfz8P7dpb9QgYw/view'), true)

/* -------------------------------------------------------------------------- */
/* 2. P.A.C.K.E.R Unpacker Check                                              */
/* -------------------------------------------------------------------------- */

const packedSample =
  "eval(function(p,a,c,k,e,d){while(c--)if(k[c])p=p.replace(new RegExp('\\\\b'+c.toString(a)+'\\\\b','g'),k[c]);return p}('0 1=\"2\";',3,3,'var|source|https://storage.example/hls.m3u8'.split('|')))"
const unpacked = unpackPackedJs(packedSample)
check('PACKER: entpackt Code korrekt', unpacked, 'var source="https://storage.example/hls.m3u8";')

/* -------------------------------------------------------------------------- */
/* Mock Server for Hosters and AniWorld                                       */
/* -------------------------------------------------------------------------- */

// Generate VOE encoded payload
function createVoePayload(title, sourceUrl) {
  function rot13(s) {
    return s.replace(/[a-zA-Z]/g, (c) => {
      const base = c <= 'Z' ? 65 : 97
      return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base)
    })
  }
  const rawJson = JSON.stringify({ title, source: sourceUrl })
  const s5 = Buffer.from(rawJson, 'utf8').toString('base64').split('').reverse().join('')
  const s4 = Array.from(s5).map((c) => String.fromCharCode(c.charCodeAt(0) + 3)).join('')
  const s3 = Buffer.from(s4, 'latin1').toString('base64')
  const s2 = s3.slice(0, 8) + '@$' + s3.slice(8, 16) + '^^' + s3.slice(16, 24) + '*~' + s3.slice(24)
  return rot13(s2)
}

// Generate FileMoon AES-256-GCM payload
const filemoonKey1 = crypto.randomBytes(16)
const filemoonKey2 = crypto.randomBytes(16)
const filemoonKey = Buffer.concat([filemoonKey1, filemoonKey2])
const filemoonIv = crypto.randomBytes(12)
const filemoonPlaintext = JSON.stringify({
  sources: [{ file: 'https://cdn.filemoon.example/hls/stream.m3u8', mime_type: 'application/x-mpegurl' }],
})
const filemoonCipher = crypto.createCipheriv('aes-256-gcm', filemoonKey, filemoonIv)
const filemoonCt = Buffer.concat([filemoonCipher.update(filemoonPlaintext, 'utf8'), filemoonCipher.final()])
const filemoonTag = filemoonCipher.getAuthTag()
const filemoonPayload = Buffer.concat([filemoonCt, filemoonTag])

let serverBase = ''

const server = http.createServer((req, res) => {
  const url = new URL(req.url, serverBase)
  const p = url.pathname

  // 1. VOE Mock
  if (p === '/voe/e/sample') {
    const encoded = createVoePayload('One Piece - Episode 1', 'https://delivery.voe.example/hls/master.m3u8')
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(`
      <!DOCTYPE html><html><head><title>VOE Sample</title></head><body>
        <script type="application/json">["${encoded}"]</script>
      </body></html>
    `)
  }

  // 2. FileMoon Mock (API & Embed & Packed)
  if (p === '/filemoon/e/fm123') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(`
      <!DOCTYPE html><html><head><title>FileMoon Video</title></head><body>
        <div id="player"></div>
      </body></html>
    `)
  }
  if (p === '/filemoon/e/fm_packed') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(`
      <!DOCTYPE html><html><head><title>Packed FileMoon</title></head><body>
        <script>
          ${packedSample}
        </script>
      </body></html>
    `)
  }
  if (p === '/filemoon/api/videos/fm123') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    return res.end(
      JSON.stringify({
        title: 'Attack on Titan S01E01',
        playback: {
          key_parts: [filemoonKey1.toString('base64url'), filemoonKey2.toString('base64url')],
          iv: filemoonIv.toString('base64url'),
          payload: filemoonPayload.toString('base64url'),
        },
      }),
    )
  }
  if (p === '/filemoon/e/fm_v18') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(`<!DOCTYPE html><html><head><title>Byse Frontend</title></head><body><div id="root"></div></body></html>`)
  }
  if (p === '/filemoon/api/videos/fm_v18') {
    const decoyParts = Array.from({ length: 28 }, () => crypto.randomBytes(24).toString('base64url'))
    const keyParts = [
      ...decoyParts.slice(0, 7),
      filemoonKey1.toString('base64url'),
      ...decoyParts.slice(7, 21),
      filemoonKey2.toString('base64url'),
      ...decoyParts.slice(21),
    ]
    res.writeHead(200, { 'Content-Type': 'application/json' })
    return res.end(
      JSON.stringify({
        title: 'Solo Leveling S01E01',
        playback: {
          algorithm: 'AES-256-GCM',
          version: '18',
          key_parts: keyParts,
          iv: filemoonIv.toString('base64url'),
          payload: filemoonPayload.toString('base64url'),
        },
      }),
    )
  }

  // 3. Vidmoly Mock
  if (p === '/vidmoly/embed-vm123.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(`
      <!DOCTYPE html><html><head><title>Demon Slayer - Vidmoly</title></head><body>
        <script>
          var player = jwplayer("vplayer");
          player.setup({
            sources: [{ file: "https://stream.vidmoly.example/hls/ep1.m3u8" }]
          });
        </script>
      </body></html>
    `)
  }

  // 4. Doodstream Mock
  if (p === '/dood/e/dood123') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(`
      <!DOCTYPE html><html><head><title>Jujutsu Kaisen - Dood</title></head><body>
        <script>
          fetch('/pass_md5/mytoken12345');
        </script>
      </body></html>
    `)
  }
  if (p === '/pass_md5/mytoken12345') {
    res.writeHead(200, { 'Content-Type': 'text/plain' })
    return res.end('https://video.dood.example/stream/')
  }

  // 5. Streamtape Mock
  if (p === '/streamtape/e/st123') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(`
      <!DOCTYPE html><html><head><title>Naruto - Streamtape</title></head><body>
        <div id="norobotlink"></div>
        <script>
          document.getElementById('norobotlink').innerHTML = '//streamtape.com/get_video?id=st123&token=' + ('xyzTOKEN456').substring(3);
        </script>
      </body></html>
    `)
  }

  // 6. Vidoza Mock
  if (p === '/vidoza/embed-vz123.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(`
      <!DOCTYPE html><html><head><title>Bleach - Vidoza</title></head><body>
        <video id="player">
          <source src="https://media.vidoza.example/video.mp4" type="video/mp4">
        </video>
      </body></html>
    `)
  }

  // 7. AniWorld Episode Mock
  if (p === '/anime/stream/one-piece/staffel-1/episode-1') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(`
      <!DOCTYPE html><html><head><title>One Piece Staffel 1 Folge 1</title></head><body>
        <div class="series-title"><h1><span>One Piece</span></h1></div>
        <div class="hosterSiteTitle">
          <h2><span class="episodeGermanTitle">Ich bin Ruffy!</span> <small class="episodeEnglishTitle">I'm Luffy!</small></h2>
        </div>
        <div class="hosterSiteVideo">
          <ul class="row">
            <li class="col-md-3 episodeLink101" data-lang-key="3" data-link-id="101" data-link-target="/redirect/101">
              <div><a class="watchEpisode" href="/redirect/101"><h4>VOE</h4></a></div>
            </li>
            <li class="col-md-3 episodeLink102" data-lang-key="1" data-link-id="102" data-link-target="/redirect/102">
              <div><a class="watchEpisode" href="/redirect/102"><h4>Filemoon</h4></a></div>
            </li>
          </ul>
        </div>
      </body></html>
    `)
  }

  // 8. AniWorld Season Mock
  if (p === '/anime/stream/one-piece/staffel-1') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(`
      <!DOCTYPE html><html><head><title>One Piece Staffel 1</title></head><body>
        <div class="series-title"><h1><span>One Piece</span></h1></div>
        <table><tbody>
          <tr data-episode-id="1">
            <td><meta itemprop="episodeNumber" content="1" /><a href="/anime/stream/one-piece/staffel-1/episode-1">Folge 1</a></td>
            <td><strong>Ich bin Ruffy!</strong> - <span>I'm Luffy!</span></td>
          </tr>
          <tr data-episode-id="2">
            <td><meta itemprop="episodeNumber" content="2" /><a href="/anime/stream/one-piece/staffel-1/episode-2">Folge 2</a></td>
            <td><strong>Der große Schwertkämpfer</strong> - <span>Great Swordsman</span></td>
          </tr>
        </tbody></table>
      </body></html>
    `)
  }

  // 9. AniWorld Movie List Mock
  if (p === '/anime/stream/one-piece/filme') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(`
      <!DOCTYPE html><html><head><title>One Piece Filme</title></head><body>
        <div class="series-title"><h1><span>One Piece</span></h1></div>
        <table><tbody>
          <tr data-episode-id="101">
            <td><meta itemprop="episodeNumber" content="1" /><a href="/anime/stream/one-piece/filme/film-1">Film 1</a></td>
            <td><strong>Das Abenteuer beginnt</strong></td>
          </tr>
          <tr data-episode-id="102">
            <td><meta itemprop="episodeNumber" content="2" /><a href="/anime/stream/one-piece/filme/film-2">Film 2</a></td>
            <td><strong>Abenteuer auf der Spiralinsel</strong></td>
          </tr>
        </tbody></table>
      </body></html>
    `)
  }

  // AniWorld redirect endpoints
  if (p === '/redirect/101') {
    res.writeHead(302, { Location: `${serverBase}/voe/e/sample` })
    return res.end()
  }
  if (p === '/redirect/102') {
    res.writeHead(302, { Location: `${serverBase}/filemoon/e/fm123` })
    return res.end()
  }

  // 10. Modern 2026 AniWorld Episode Mock (Laravel: /anime/<slug>, data-play-url="/r?t=...", cookies, gate)
  if (p === '/anime/solo-leveling/staffel-1/episode-1') {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Set-Cookie': ['aniworld_session=mock_sess_1; Path=/', 'XSRF-TOKEN=mock_xsrf; Path=/'],
    })
    return res.end(`
      <!DOCTYPE html><html><head><title>Solo Leveling S01E01 | AniWorld</title></head><body>
        <h1 class="episode-title">
          <span class="episode-title__context">Solo Leveling · Staffel 1 · Episode 1</span>
          <span class="episode-title__main">Ich bin es bereits gewohnt</span>
        </h1>
        <h2 class="series-info-card__title"><a href="/anime/solo-leveling">Solo Leveling</a></h2>
        <button type="button" class="link-box hb-host-item"
          data-link-id="9001" data-play-url="/r?t=gated_voe"
          data-provider-name="VOE" data-language-label="Deutsch · Untertitel"
          data-track-key="ja+de" data-language-id="3"></button>
        <button type="button" class="link-box hb-host-item"
          data-link-id="9002" data-play-url="/r?t=fm_v18_sub"
          data-provider-name="Filemoon" data-language-label="Deutsch · Untertitel"
          data-track-key="ja+de" data-language-id="3"></button>
        <button type="button" class="link-box hb-host-item"
          data-link-id="9003" data-play-url="/r?t=vm_dub"
          data-provider-name="Vidmoly" data-language-label="Deutsch · Synchron"
          data-track-key="de" data-language-id="1"></button>
        <button type="button" class="link-box hb-host-item"
          data-link-id="9004" data-play-url="/r?t=voe_eng"
          data-provider-name="VOE" data-language-label="Englisch · Untertitel"
          data-track-key="ja+en" data-language-id="2"></button>
      </body></html>
    `)
  }

  // Modern 2026 AniWorld Movie Episode Mock (staffel-0/episode-1)
  if (p === '/anime/solo-leveling/staffel-0/episode-1') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(`
      <!DOCTYPE html><html><head><title>Solo Leveling S00E01 | AniWorld</title></head><body>
        <h1 class="episode-title">
          <span class="episode-title__context">Solo Leveling · Staffel 0 · Episode 1</span>
          <span class="episode-title__main">ReAwakening</span>
        </h1>
        <h2 class="series-info-card__title"><a href="/anime/solo-leveling">Solo Leveling</a></h2>
        <button type="button" class="link-box hb-host-item"
          data-link-id="9101" data-play-url="/r?t=fm_v18_sub"
          data-provider-name="Filemoon" data-language-label="Deutsch · Untertitel"
          data-track-key="ja+de" data-language-id="3"></button>
      </body></html>
    `)
  }

  // Reasons for „nothing found“ (1.3.12). An older site: the film only under /filme/, everything else sent on to the series.
  if (p === '/anime/alte-seite/filme/film-2') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(`
      <h1 itemprop="name"><span>Alte Seite</span></h1>
      <ul><li class="episodeLink102" data-lang-key="1" data-link-target="/redirect/101"><a href="/redirect/101"><h4>VOE</h4></a></li></ul>
    `)
  }
  if (p.startsWith('/anime/alte-seite/')) {
    res.writeHead(302, { Location: '/anime/alte-seite' })
    return res.end()
  }
  if (p === '/anime/alte-seite') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end('<h1 itemprop="name"><span>Alte Seite</span></h1><a href="/anime/solo-leveling/staffel-1/episode-1">Folge 1</a>')
  }
  if (p.startsWith('/anime/gesperrt/')) {
    res.writeHead(403, { 'Content-Type': 'text/html' })
    return res.end('<html><title>DDoS-Guard</title></html>')
  }
  if (p.startsWith('/anime/robotertest/')) {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    return res.end('<html><title>DDoS-Guard</title><body><script src="/.well-known/ddos-guard/js"></script>Checking your browser</body></html>')
  }
  if (p === '/anime/leer/staffel-1/episode-3') {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    return res.end('<h1 itemprop="name"><span>Leer</span></h1><p>Staffel 1 Episode 3</p><a href="/anime/solo-leveling/staffel-1/episode-1">Folge 1</a>')
  }

  // Modern 2026 AniWorld Season Mock (episode-row onclick, empty German title fallback to English)
  if (p === '/anime/solo-leveling/staffel-2') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(`
      <!DOCTYPE html><html><head><title>Solo Leveling Staffel 2 | AniWorld</title></head><body>
        <h1 class="series-hero__title fw-bold">Solo Leveling</h1>
        <table><tbody>
          <tr class="episode-row " onclick="window.location='/anime/solo-leveling/staffel-2/episode-1'">
            <th scope="row" class="episode-number-cell">1</th>
            <td class="episode-title-cell">
              <strong class="d-block episode-title-ger" title="Du bist kein E-Rang, oder?">Du bist kein E-Rang, oder?</strong>
              <span class="episode-title-eng">You Aren&#039;t E-Rank, Are You?</span>
            </td>
            <td class="episode-language-cell"><span class="lang-chip__txt">DUB</span></td>
          </tr>
          <tr class="episode-row " onclick="window.location='/anime/solo-leveling/staffel-2/episode-2'">
            <th scope="row" class="episode-number-cell">2</th>
            <td class="episode-title-cell">
              <strong class="d-block episode-title-ger" title=""></strong>
              <span class="episode-title-eng">I Suppose You Aren&#039;t Aware</span>
            </td>
            <td class="episode-language-cell"><span class="lang-chip__txt">SUB</span></td>
          </tr>
        </tbody></table>
      </body></html>
    `)
  }

  // Modern 2026 AniWorld Movies List Mock (staffel-0)
  if (p === '/anime/solo-leveling/staffel-0') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    return res.end(`
      <!DOCTYPE html><html><head><title>Solo Leveling Staffel 0 | AniWorld</title></head><body>
        <h1 class="series-hero__title fw-bold">Solo Leveling</h1>
        <table><tbody>
          <tr class="episode-row " onclick="window.location='/anime/solo-leveling/staffel-0/episode-1'">
            <th scope="row" class="episode-number-cell">1</th>
            <td class="episode-title-cell">
              <strong class="d-block episode-title-ger">ReAwakening</strong>
              <span class="episode-title-eng">ReAwakening</span>
            </td>
          </tr>
        </tbody></table>
      </body></html>
    `)
  }

  // Modern /r?t=... redirect handler (also checks cookie forwarding & Turnstile gate skipping)
  if (p === '/r') {
    const token = url.searchParams.get('t')
    if (token === 'gated_voe') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(`<!DOCTYPE html><html><body><form id="player-prepare-form"><div class="cf-turnstile"></div></form><script>window.location='/should-not-follow'</script></body></html>`)
    }
    if (token === 'fm_v18_sub') {
      res.writeHead(302, { Location: `${serverBase}/filemoon/e/fm_v18` })
      return res.end()
    }
    if (token === 'vm_dub') {
      if (!String(req.headers.cookie || '').includes('aniworld_session=mock_sess_1')) {
        res.writeHead(403)
        return res.end('Missing session cookie')
      }
      res.writeHead(302, { Location: `${serverBase}/vidmoly/embed-vm123.html` })
      return res.end()
    }
    if (token === 'voe_eng') {
      res.writeHead(302, { Location: `${serverBase}/voe/e/sample` })
      return res.end()
    }
  }

  res.writeHead(404)
  res.end('Not found')
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
serverBase = `http://127.0.0.1:${server.address().port}`

/* -------------------------------------------------------------------------- */
/* 3. Run Extractor Tests against Mock Server                                 */
/* -------------------------------------------------------------------------- */

// VOE
const voeResult = await extractVoe(`${serverBase}/voe/e/sample`)
check('VOE: Extraktion erfolgreich', Boolean(voeResult), true)
check('VOE: Stream-URL stimmt', voeResult?.url, 'https://delivery.voe.example/hls/master.m3u8')
check('VOE: isHls Flag gesetzt', voeResult?.isHls, true)

// FileMoon
const fmResult = await extractFilemoon(`${serverBase}/filemoon/e/fm123`)
check('FileMoon: Extraktion via AES-256-GCM', Boolean(fmResult), true)
check('FileMoon: Stream-URL stimmt', fmResult?.url, 'https://cdn.filemoon.example/hls/stream.m3u8')
check('FileMoon: Titel korrekt', fmResult?.title, 'Attack on Titan S01E01')

const fmPackedResult = await extractFilemoon(`${serverBase}/filemoon/e/fm_packed`)
check('FileMoon: Fallback via PACKER', Boolean(fmPackedResult), true)
check('FileMoon: Packed Stream-URL stimmt', fmPackedResult?.url, 'https://storage.example/hls.m3u8')

// Vidmoly
const vmResult = await extractVidmoly(`${serverBase}/vidmoly/embed-vm123.html`)
check('Vidmoly: Extraktion erfolgreich', Boolean(vmResult), true)
check('Vidmoly: Stream-URL stimmt', vmResult?.url, 'https://stream.vidmoly.example/hls/ep1.m3u8')
check('Vidmoly: isHls Flag gesetzt', vmResult?.isHls, true)

// DoodStream
const doodResult = await extractDoodstream(`${serverBase}/dood/e/dood123`)
check('DoodStream: Extraktion erfolgreich', Boolean(doodResult), true)
check('DoodStream: URL beginnt mit baseStream', doodResult?.url?.startsWith('https://video.dood.example/stream/'), true)
check('DoodStream: Token in URL', doodResult?.url?.includes('token=mytoken12345'), true)

// Streamtape
const stResult = await extractStreamtape(`${serverBase}/streamtape/e/st123`)
check('Streamtape: Extraktion erfolgreich', Boolean(stResult), true)
check('Streamtape: Token substring zusammengefügt', stResult?.url, 'https://streamtape.com/get_video?id=st123&token=TOKEN456&stream=1')

// Vidoza
const vzResult = await extractVidoza(`${serverBase}/vidoza/embed-vz123.html`)
check('Vidoza: Extraktion erfolgreich', Boolean(vzResult), true)
check('Vidoza: MP4 URL stimmt', vzResult?.url, 'https://media.vidoza.example/video.mp4')
check('Vidoza: isHls ist false', vzResult?.isHls, false)

// AniWorld Full Flow
const aniResult = await extractAniworld(`${serverBase}/anime/stream/one-piece/staffel-1/episode-1`)
check('AniWorld: Extraktion erfolgreich', Boolean(aniResult), true)
check('AniWorld: Titel zusammengesetzt', aniResult?.title, 'One Piece - S01E01 - Ich bin Ruffy!')
check('AniWorld: Hoster gewählt', aniResult?.hoster, 'VOE')
check('AniWorld: Direkte Stream-URL aufgelöst', aniResult?.url, 'https://delivery.voe.example/hls/master.m3u8')
check('AniWorld: isHls Flag', aniResult?.isHls, true)
check('AniWorld: mindestens ein aufgelöster Stream', aniResult?.streams?.length >= 1, true)
check('AniWorld: alle Hoster-Einträge erfasst', aniResult?.allEntries?.length, 2)
check('AniWorld: mehrere Stream-Spiegel verfügbar', aniResult?.streams?.length, 2)

// AniWorld: the order of languages. The stand-in episode has German sub (3, VOE) and German dub (1, Filemoon).
check('Sprache: gewünschte Fassung, wenn vorhanden', chooseAniworldLanguage([1, 3], { language: 'ger_dub' }), 1)
check('Sprache: Reihenfolge, wenn nichts verlangt ist', chooseAniworldLanguage([2, 3], { languagePriority: ['ger_dub', 'ger_sub', 'eng_sub'] }), 3)
check('Sprache: die erste der Reihenfolge, die da ist', chooseAniworldLanguage([1, 2, 3], { languagePriority: ['eng_sub', 'ger_dub'] }), 2)
check('Sprache: verlangt, aber nicht da — die Reihenfolge entscheidet', chooseAniworldLanguage([1, 3], { language: 'eng_sub', languagePriority: ['ger_dub', 'ger_sub'] }), 1)
check('Sprache: „auto“ folgt der Reihenfolge', chooseAniworldLanguage([1, 3], { language: 'auto', languagePriority: ['ger_dub'] }), 1)
check('Sprache: nichts passt — die eingebaute Reihenfolge bleibt', chooseAniworldLanguage([1, 3], { languagePriority: ['eng_sub'] }), null)
check('Sprache: Unsinn in der Reihenfolge wird übergangen', chooseAniworldLanguage([1], { languagePriority: ['klingon', 7, null, 'ger_dub'] }), 1)
const orderDub = await extractAniworld(`${serverBase}/anime/stream/one-piece/staffel-1/episode-1`, { languagePriority: ['ger_dub', 'ger_sub'] })
check('AniWorld: Reihenfolge „erst synchronisiert“ nimmt Filemoon (Deutsch)', `${orderDub?.langKey} ${orderDub?.hoster}`, '1 Filemoon')
const orderSub = await extractAniworld(`${serverBase}/anime/stream/one-piece/staffel-1/episode-1`, { languagePriority: ['eng_sub', 'ger_sub', 'ger_dub'] })
check('AniWorld: fehlt Englisch, gilt Deutsch untertitelt', `${orderSub?.langKey} ${orderSub?.hoster}`, '3 VOE')
const missing = await extractAniworld(`${serverBase}/anime/stream/one-piece/staffel-1/episode-1`, { language: 'eng_sub', languagePriority: ['ger_dub'] })
check('AniWorld: verlangte Fassung fehlt — die Reihenfolge entscheidet, nicht der Hoster', missing?.langKey, 1)
const only = await extractAniworld(`${serverBase}/anime/stream/one-piece/staffel-1/episode-1`, { languagesOnly: true })
check('AniWorld: nur die Sprachen — ohne einen Hoster aufzulösen', `${only?.languagesOnly} ${only?.availableLanguages?.map((l) => l.code).join()} ${only?.streams}`, 'true ger_sub,ger_dub undefined')

// AniWorld Season Extraction
const seasonResult = await extractAniworldSeason(`${serverBase}/anime/stream/one-piece/staffel-1`)
check('AniWorld Staffel: Extraktion erfolgreich', Boolean(seasonResult), true)
check('AniWorld Staffel: isPlaylist Flag', seasonResult?.isPlaylist, true)
check('AniWorld Staffel: Episodenanzahl', seasonResult?.items?.length, 2)
check('AniWorld Staffel: Titel', seasonResult?.title, 'One Piece - Staffel 1')
check('AniWorld Staffel: Episode 1 Titel', seasonResult?.items?.[0]?.title, 'One Piece - S01E01 - Ich bin Ruffy!')

// AniWorld Filme Extraction
const filmeResult = await extractAniworldSeason(`${serverBase}/anime/stream/one-piece/filme`)
check('AniWorld Filme: Extraktion erfolgreich', Boolean(filmeResult), true)
check('AniWorld Filme: isPlaylist Flag', filmeResult?.isPlaylist, true)
check('AniWorld Filme: Titel', filmeResult?.title, 'One Piece - Filme')
check('AniWorld Filme: Film 1 Titel', filmeResult?.items?.[0]?.title, 'One Piece - Film 1 - Das Abenteuer beginnt')

// Dispatcher checks (verify routing without false positives)
const dispSt = await extractDirectHoster(`${serverBase}/streamtape/e/st123`)
check('Dispatcher: Streamtape auflösen', dispSt?.hoster, 'Streamtape')
const dispFm = await extractDirectHoster(`${serverBase}/filemoon/e/fm123`)
check('Dispatcher: Filemoon auflösen', dispFm?.hoster, 'Filemoon')

// Podcast & RSS Feed
check('URL: Podcast RSS Feed', isPodcastOrRssUrl('https://feeds.example.com/podcast.rss'), true)
check('URL: Feed URL', isPodcastOrRssUrl('https://example.com/podcast/feed/'), true)
check('URL: Keine RSS URL', isPodcastOrRssUrl('https://example.com/video.mp4'), false)

const sampleRss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
  <channel>
    <title>Sondra Audio Talk</title>
    <itunes:author>Sondra Studio</itunes:author>
    <item>
      <title>Episode 1: Web Audio &amp; MIDI</title>
      <enclosure url="https://storage.example/ep1.mp3" length="12345678" type="audio/mpeg"/>
    </item>
    <item>
      <title>Episode 2: Pitch &amp; Time Stretch</title>
      <enclosure url="https://storage.example/ep2.mp3" length="23456789" type="audio/mpeg"/>
    </item>
  </channel>
</rss>`

const parsedRss = parsePodcastFeed(sampleRss, 'https://feeds.example.com/podcast.rss')
check('Podcast: parsePodcastFeed erfolgreich', Boolean(parsedRss), true)
check('Podcast: isPlaylist Flag', parsedRss?.isPlaylist, true)
check('Podcast: Episodenanzahl', parsedRss?.items?.length, 2)
check('Podcast: Titel', parsedRss?.title, 'Sondra Audio Talk')
check('Podcast: Author', parsedRss?.seriesTitle, 'Sondra Studio')
check('Podcast: Episode 1 Titel', parsedRss?.items?.[0]?.title, 'Episode 1: Web Audio & MIDI')
check('Podcast: Episode 1 URL', parsedRss?.items?.[0]?.url, 'https://storage.example/ep1.mp3')

// AniWorld: how far a series is online (the Merkliste's check). The pages
// come from a stand-in for fetch, since the check only takes AniWorld's own
// hosts: the series page names its seasons — and links to other series,
// which must not count — and the newest season lists its episodes.
{
  const pages = {
    'https://aniworld.to/anime/stream/frieren': `
      <div class="series-title"><h1 itemprop="name"><span>Frieren &amp; Co</span></h1></div>
      <ul><li><a href="/anime/stream/frieren/filme">Filme</a></li>
      <li><a href="/anime/stream/frieren/staffel-1" title="Staffel 1">1</a></li>
      <li><a href="/anime/stream/frieren/staffel-2" title="Staffel 2">2</a></li></ul>
      <a href="/anime/stream/frieren/staffel-1/episode-28">28</a>
      <aside><a href="/anime/stream/one-piece">One Piece</a>
      <a href="/anime/stream/one-piece/staffel-21/episode-1100">Neu: One Piece 1100</a>
      <div data-season-id="48213"></div></aside>`,
    'https://aniworld.to/anime/stream/frieren/staffel-2': `
      <tr data-episode-id="1"><td><meta itemprop="episodeNumber" content="1" /><a href="/anime/stream/frieren/staffel-2/episode-1">Folge 1</a></td></tr>
      <tr data-episode-id="2"><td><meta itemprop="episodeNumber" content="7" /><a href="/anime/stream/frieren/staffel-2/episode-7">Folge 7</a></td></tr>
      <aside><a href="/anime/stream/one-piece/staffel-21/episode-1100">Neu: One Piece 1100</a></aside>`,
  }
  const realFetch = globalThis.fetch
  const asked = []
  globalThis.fetch = async (url) => {
    asked.push(String(url))
    const body = pages[String(url)]
    return new Response(body ?? 'nicht da', { status: body ? 200 : 404, headers: { 'Content-Type': 'text/html' } })
  }
  try {
    const online = await checkAniworldOnlineUpdates('https://aniworld.to/anime/stream/frieren/staffel-1/episode-13')
    check('AniWorld online: Titel', online?.seriesTitle, 'Frieren & Co')
    check('AniWorld online: neueste Staffel', online?.maxSeason, 2)
    check('AniWorld online: neueste Folge darin', online?.maxEpisode, 7)
    check(
      'AniWorld online: Serienseite und neueste Staffel gelesen',
      asked.join(' '),
      'https://aniworld.to/anime/stream/frieren https://aniworld.to/anime/stream/frieren/staffel-2',
    )
    check('AniWorld online: fremde Seite nicht geprüft', await checkAniworldOnlineUpdates('https://example.com/anime/stream/frieren'), null)
    check('AniWorld online: Seite nicht erreichbar', await checkAniworldOnlineUpdates('https://aniworld.to/anime/stream/gibt-es-nicht'), null)
  } finally {
    globalThis.fetch = realFetch
  }
}

// FileMoon v18+ with decoy 24-byte key_parts
{
  const fmV18 = await extractFilemoon(`${serverBase}/filemoon/e/fm_v18`)
  check('FileMoon v18: Extraktion trotz Decoy-key_parts', Boolean(fmV18), true)
  check('FileMoon v18: Stream-URL stimmt', fmV18?.url, 'https://cdn.filemoon.example/hls/stream.m3u8')
  check('FileMoon v18: Titel korrekt', fmV18?.title, 'Solo Leveling S01E01')
}

// Modern 2026 AniWorld Episode (/anime/<slug>, data-play-url="/r?t=...", cookies, gate skip)
{
  const modernEp = await extractAniworld(`${serverBase}/anime/solo-leveling/staffel-1/episode-1`)
  check('AniWorld 2026: Episode aufgelöst', Boolean(modernEp), true)
  check('AniWorld 2026: Titel zusammengesetzt', modernEp?.title, 'Solo Leveling - S01E01 - Ich bin es bereits gewohnt')
  check('AniWorld 2026: Gesperrten VOE übersprungen, Filemoon v18 gewählt', modernEp?.hoster, 'Filemoon')
  check('AniWorld 2026: Stream-URL stimmt', modernEp?.url, 'https://cdn.filemoon.example/hls/stream.m3u8')
  check('AniWorld 2026: alle 4 Hoster-Buttons erfasst', modernEp?.allEntries?.length, 4)
  check('AniWorld 2026: 3 Spiegel inkl. Cookie-geschütztem Vidmoly aufgelöst', modernEp?.streams?.length, 3)

  const modernDub = await extractAniworld(`${serverBase}/anime/solo-leveling/staffel-1/episode-1`, { language: 'ger_dub' })
  check('AniWorld 2026: Ger-Dub nimmt Vidmoly mit Session-Cookie', `${modernDub?.langKey} ${modernDub?.hoster}`, '1 Vidmoly')

  const modernLangs = await extractAniworld(`${serverBase}/anime/solo-leveling/staffel-1/episode-1`, { languagesOnly: true })
  check(
    'AniWorld 2026: languagesOnly erkennt alle 3 Sprachen',
    modernLangs?.availableLanguages?.map((l) => l.code).join(','),
    'ger_sub,ger_dub,eng_sub',
  )

  const modernFilmEp = await extractAniworld(`${serverBase}/anime/solo-leveling/staffel-0/episode-1`)
  check('AniWorld 2026: Film über staffel-0/episode-1', modernFilmEp?.title, 'Solo Leveling - Film 1 - ReAwakening')
  check('AniWorld 2026: Film season === 0', modernFilmEp?.season, 0)

  const legacyFilmFallback = await extractAniworld(`${serverBase}/anime/stream/solo-leveling/filme/film-1`)
  check('AniWorld 2026: Altes /filme/film-1 fällt auf staffel-0/episode-1 zurück', legacyFilmFallback?.title, 'Solo Leveling - Film 1 - ReAwakening')

  // Why nothing was found, one reason each — and never another episode instead.
  const why = async (path) => {
    const report = {}
    const found = await extractAniworld(`${serverBase}${path}`, { report })
    return found ? `gefunden: ${found.title}` : (report.reason ?? 'kein Grund')
  }
  const otherWay = await extractAniworld(`${serverBase}/anime/alte-seite/staffel-0/episode-2`)
  check('Film: /staffel-0/episode-2 fällt auf /filme/film-2 zurück, auch nach einer Weiterleitung zur Serie', `${otherWay?.season} ${otherWay?.episode} ${Boolean(otherWay?.url)}`, '0 2 true')
  check('Film, den es nirgends gibt: sagt das, statt Staffel 1 Folge 1 zu nehmen', await why('/anime/alte-seite/staffel-0/episode-9'), 'not-there')
  check('Folge, die es nicht gibt (404)', await why('/anime/solo-leveling/staffel-1/episode-99'), 'not-there')
  check('Seite weist die Anfrage ab (403)', await why('/anime/gesperrt/staffel-1/episode-1'), 'site-blocked')
  check('Robotertest statt der Seite', await why('/anime/robotertest/staffel-1/episode-1'), 'site-blocked')
  check('Seite ohne Stream', await why('/anime/leer/staffel-1/episode-3'), 'no-hosters')
  {
    const report = {}
    await extractAniworld('http://127.0.0.1:1/anime/x/staffel-1/episode-1', { report })
    check('Seite nicht zu erreichen', report.reason, 'unreachable')
    const listReport = {}
    await extractAniworldSeason(`${serverBase}/anime/gesperrt/staffel-1`, { report: listReport })
    check('Folgenliste abgewiesen', listReport.reason, 'site-blocked')
  }
  const { missed } = await import('../api/resolve.js')
  const texts = ['not-there', 'no-hosters', 'site-blocked', 'unreachable', 'site-error', undefined].map((reason) => missed('https://aniworld.to/anime/x/staffel-0/episode-1', { reason }))
  check('Jeder Grund hat seinen eigenen Satz', new Set(texts.map((entry) => entry.message)).size, 6)
  check('Kein Satz des Servers schickt in die Windows-App', texts.some((entry) => /Windows-App|Brücke/.test(entry.message)), false)
  check('Ein Film heisst Film', /diesen Film/.test(texts[0].message), true)

  const modernSeason = await extractAniworldSeason(`${serverBase}/anime/solo-leveling/staffel-2`)
  check('AniWorld 2026 Staffel: Extraktion erfolgreich', Boolean(modernSeason), true)
  check('AniWorld 2026 Staffel: Episodenanzahl', modernSeason?.items?.length, 2)
  check('AniWorld 2026 Staffel: Episode 1 deutscher Titel', modernSeason?.items?.[0]?.title, 'Solo Leveling - S02E01 - Du bist kein E-Rang, oder?')
  check(
    'AniWorld 2026 Staffel: Episode 2 fällt bei leerem DE-Titel auf EN zurück',
    modernSeason?.items?.[1]?.title,
    "Solo Leveling - S02E02 - I Suppose You Aren't Aware",
  )

  const modernMovies = await extractAniworldSeason(`${serverBase}/anime/solo-leveling/staffel-0`)
  check('AniWorld 2026 Filme (staffel-0): Titel', modernMovies?.title, 'Solo Leveling - Filme')
  check('AniWorld 2026 Filme (staffel-0): Film 1', modernMovies?.items?.[0]?.title, 'Solo Leveling - Film 1 - ReAwakening')
}

// Modern 2026 AniWorld Online Updates & fullMetadata (no /stream/, staffel-0, series-hero__poster, data-desc-body)
{
  const pages = {
    'https://aniworld.to/anime/solo-leveling': `
      <div class="series-hero">
        <div class="series-hero__poster">
          <img data-src="/media/images/channel/desktop/solo-leveling-abc?format=jpg" src="data:image/gif;base64,R0lGODlhAQABAIAAAP///w==" alt="Solo Leveling">
        </div>
        <h1 class="series-hero__title fw-bold">Solo Leveling</h1>
        <p class="series-desc"><span data-desc-body>Jinwoo &amp; Co werden stärker.</span></p>
      </div>
      <a href="/anime/solo-leveling/staffel-0" data-season-pill="0">Filme</a>
      <a href="/anime/solo-leveling/staffel-1" data-season-pill="1">1</a>
      <a href="/anime/solo-leveling/staffel-2" data-season-pill="2">2</a>
      <tr class="episode-row" onclick="window.location='/anime/solo-leveling/staffel-1/episode-12'"></tr>
      <aside><a href="/anime/one-piece/staffel-23/episode-25">One Piece</a></aside>`,
    'https://aniworld.to/anime/solo-leveling/staffel-2': `
      <tr class="episode-row" onclick="window.location='/anime/solo-leveling/staffel-2/episode-1'"></tr>
      <tr class="episode-row" onclick="window.location='/anime/solo-leveling/staffel-2/episode-13'"></tr>`,
    'https://aniworld.to/anime/solo-leveling/staffel-0': `
      <tr class="episode-row" onclick="window.location='/anime/solo-leveling/staffel-0/episode-1'"></tr>
      <tr class="episode-row" onclick="window.location='/anime/solo-leveling/staffel-0/episode-2'"></tr>`,
  }
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    const body = pages[String(url)]
    return new Response(body ?? 'nicht da', { status: body ? 200 : 404, headers: { 'Content-Type': 'text/html' } })
  }
  try {
    const meta = await checkAniworldOnlineUpdates('https://aniworld.to/anime/solo-leveling/staffel-1/episode-1', { fullMetadata: true })
    check('AniWorld 2026 online: Titel', meta?.seriesTitle, 'Solo Leveling')
    check('AniWorld 2026 online: neueste Staffel', meta?.maxSeason, 2)
    check('AniWorld 2026 online: neueste Folge', meta?.maxEpisode, 13)
    check('AniWorld 2026 online: Cover (data-src statt data:gif)', meta?.coverUrl, 'https://aniworld.to/media/images/channel/desktop/solo-leveling-abc?format=jpg')
    check('AniWorld 2026 online: Beschreibung', meta?.description, 'Jinwoo & Co werden stärker.')
    check('AniWorld 2026 online: Filme erkannt (staffel-0)', meta?.hasMovies, true)
    check(
      'AniWorld 2026 online: alle Staffeln & Filme gezählt',
      meta?.seasons?.map((s) => `${s.number}:${s.episodes}`).join(','),
      '1:12,2:13,0:2',
    )
  } finally {
    globalThis.fetch = realFetch
  }
}

// 1.3.11: Dead s.to mirror fallback → serienstream.to, rich season tabs + Filme + metadata, & canonicalUrl
{
  const html = `
    <div class="series-hero">
      <div class="series-hero__poster"><img data-src="/media/images/breaking-bad.jpg" alt="Breaking Bad"></div>
      <h1 class="series-hero__title">Breaking Bad</h1>
      <div class="series-hero__meta"><span>2008 – 2013</span><span>FSK 16</span></div>
      <p class="series-desc"><span data-desc-body>Ein Chemielehrer kocht Kristalle.</span></p>
      <a class="genre-pill" href="/genre/drama">Drama</a>
      <a class="genre-pill" data-genre-extra href="/genre/crime">Crime</a>
    </div>
    <a href="/serie/breaking-bad/staffel-0" data-season-pill="0">Filme</a>
    <a href="/serie/breaking-bad/staffel-1" data-season-pill="1">1</a>
    <a href="/serie/breaking-bad/staffel-2" data-season-pill="2">2</a>
    <table><tbody>
      <tr class="episode-row" onclick="window.location='/serie/breaking-bad/staffel-1/episode-1'">
        <th class="episode-number-cell">1</th>
        <td class="episode-title-cell"><strong class="episode-title-ger">Der Einstieg</strong></td>
      </tr>
    </tbody></table>`
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.startsWith('https://s.to/')) throw new Error('getaddrinfo ENOTFOUND s.to')
    if (u === 'https://serienstream.to/serie/breaking-bad') {
      return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html' } })
    }
    return new Response('not found', { status: 404 })
  }
  try {
    const res = await extractAniworldSeason('https://s.to/serie/stream/breaking-bad')
    check('Mirror-Fallback s.to → serienstream.to: aufgelöst', Boolean(res), true)
    check('Mirror-Fallback: canonicalUrl zeigt auf serienstream.to', res?.canonicalUrl, 'https://serienstream.to/serie/breaking-bad')
    check('Mirror-Fallback: alle Staffeln + Filme-Tab enthalten', res?.seasons?.map((s) => `${s.number}:${s.isMovies ? 'F' : 'S'}`).join(','), '1:S,2:S,0:F')
    check('Mirror-Fallback: Genres inkl. Extra erfasst', res?.genres?.join(','), 'Drama,Crime')
    check('Mirror-Fallback: FSK erfasst', res?.ageRating, 'FSK 16')
    check('Mirror-Fallback: Cover absolut auf serienstream.to', res?.coverUrl, 'https://serienstream.to/media/images/breaking-bad.jpg')
  } finally {
    globalThis.fetch = realFetch
  }
}

// 1.3.11: Generic URL metadata (OpenGraph + JSON-LD + canonical)
{
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    if (String(url) === 'https://example.org/show/arcane') {
      return new Response(
        `<!DOCTYPE html><html><head>
          <link rel="canonical" href="https://example.org/shows/arcane" />
          <meta property="og:title" content="Arcane" />
          <meta property="og:image" content="https://cdn.example.org/arcane.jpg" />
          <meta property="og:description" content="Zwei Schwestern in Piltover und Zhaun." />
          <script type="application/ld+json">{"@type":"TVSeries","name":"Arcane","genre":["Animation","Action"],"numberOfSeasons":2,"numberOfEpisodes":18}</script>
        </head><body></body></html>`,
        { status: 200, headers: { 'Content-Type': 'text/html' } },
      )
    }
    return new Response('404', { status: 404 })
  }
  try {
    const meta = await extractGenericUrlMetadata('https://example.org/show/arcane')
    check('Generic Metadata: Titel aus OG/JSON-LD', meta?.seriesTitle, 'Arcane')
    check('Generic Metadata: Canonical URL', meta?.canonicalUrl, 'https://example.org/shows/arcane')
    check('Generic Metadata: Cover', meta?.coverUrl, 'https://cdn.example.org/arcane.jpg')
    check('Generic Metadata: Genres', meta?.genres?.join(','), 'Animation,Action')
    check('Generic Metadata: Staffeln aus JSON-LD', meta?.seasons?.length, 2)
  } finally {
    globalThis.fetch = realFetch
  }
}

// 1.3.11: Release calendar parsers (AniWorld JSON, AniList JSON, LiveChart HTML, iCalendar .ics)
{
  const aniCal = parseAniworldCalendarJson(
    {
      '2026-12-24': [
        {
          title: 'Overgeared',
          season: 1,
          episode: 12,
          time: '18:00',
          url: '/anime/overgeared/staffel-1/episode-12',
          cover_url: '/media/og.jpg',
          language_id: 3,
          released: false,
        },
        {
          title: 'Overgeared',
          season: 1,
          episode: 12,
          time: '19:30',
          url: '/anime/overgeared/staffel-1/episode-12',
          cover_url: '/media/og.jpg',
          language_id: 1,
          released: true,
        },
      ],
    },
    'https://aniworld.to',
    'aniworld',
  )
  check('Kalender AniWorld: 2 Einträge geparst', aniCal.length, 2)
  check('Kalender AniWorld: Sprache & URL korrekt', `${aniCal[0].langCode} ${aniCal[0].url}`, 'ger_sub https://aniworld.to/anime/overgeared/staffel-1/episode-12')
  check('Kalender AniWorld: Serien-Zusammenfassung dedupliziert', summarizeCalendarSeries(aniCal).length, 1)

  const alCal = parseAnilistScheduleJson([
    {
      id: 77,
      airingAt: 1798135200,
      episode: 5,
      media: {
        id: 500,
        title: { romaji: 'Sousou no Frieren 2', english: 'Frieren Season 2' },
        coverImage: { large: 'https://s4.anilist.co/frieren.jpg' },
        siteUrl: 'https://anilist.co/anime/500',
      },
    },
  ])
  check('Kalender AniList: Eintrag geparst', alCal.length, 1)
  check('Kalender AniList: Titel & Folge', `${alCal[0].title} E${alCal[0].episode}`, 'Frieren Season 2 E5')

  const lcCal = parseLiveChartHtml(
    `<div class="lc-timetable-timeslot" data-timestamp="1798135200">
      <div class="lc-timetable-anime-block" data-anime-item-id="42" data-preferred-title-english="Solo Leveling S3">
        <a href="/anime/42">Solo Leveling S3</a>
        <span class="lc-tt-release-label">EP 4</span>
      </div>
    </div>`,
    'https://www.livechart.me',
  )
  check('Kalender LiveChart: Eintrag geparst', lcCal.length, 1)
  check('Kalender LiveChart: Titel & Episode', `${lcCal[0].title} E${lcCal[0].episode}`, 'Solo Leveling S3 E4')

  const icsCal = parseIcalFeed(
    [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:ev-1',
      'DTSTART:20261224T183000Z',
      'SUMMARY:Overgeared S01E12',
      'URL:https://aniworld.to/anime/overgeared/staffel-1/episode-12',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n'),
    'https://example.org/releases.ics',
  )
  check('Kalender .ics: Event geparst', icsCal.length, 1)
  check('Kalender .ics: S01E12 aus SUMMARY erkannt', `${icsCal[0].season}:${icsCal[0].episode}`, '1:12')
}

// 1.3.11: Honest blocked-hoster reporting (`reportBlocked: true`) when every hoster hits a verification gate
{
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u === 'https://aniworld.to/anime/gated-test/staffel-1/episode-1') {
      return new Response(
        `<h1 class="episode-title"><span class="episode-title__context">Gated Test · Staffel 1 · Episode 1</span><span class="episode-title__main">Pilot</span></h1>
         <button class="hb-host-item" data-link-id="1" data-play-url="/r?t=only_gated" data-provider-name="VOE" data-language-label="Deutsch · Untertitel" data-language-id="3"></button>`,
        { status: 200, headers: { 'Content-Type': 'text/html' } },
      )
    }
    return new Response(`<form id="player-prepare-form"><div class="cf-turnstile"></div></form>`, { status: 200, headers: { 'Content-Type': 'text/html' } })
  }
  try {
    const blocked = await extractAniworld('https://aniworld.to/anime/gated-test/staffel-1/episode-1', { reportBlocked: true })
    check('AniWorld Gate: reportBlocked meldet ehrliche Schutzprüfung', blocked?.blocked, true)
  } finally {
    globalThis.fetch = realFetch
  }
}

// Certificates are always checked. A network that inspects HTTPS is handled by trusting what the
// system trusts, never by switching the check off (it was off in 1.1.17 to 1.2.3 by mistake).
{
  const { readdirSync, readFileSync } = await import('node:fs')
  const files = [
    ...readdirSync(new URL('../api/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => `api/${f}`),
    ...readdirSync(new URL('../desktop/', import.meta.url)).filter((f) => f.endsWith('.mjs')).map((f) => `desktop/${f}`),
  ]
  const offenders = files.filter((f) => /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED/.test(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')))
  if (offenders.length > 0) {
    console.error(`FAIL  Zertifikatsprüfung ausgeschaltet in: ${offenders.join(', ')}`)
    failures += 1
  } else {
    console.log('ok    Zertifikate werden überall geprüft (kein rejectUnauthorized: false)')
  }
}

if (typeof server.closeAllConnections === 'function') {
  server.closeAllConnections()
}
await new Promise((resolve) => server.close(resolve))

if (failures > 0) {
  console.error(`\nFEHLER: ${failures} Test(s) fehlgeschlagen!`)
  process.exitCode = 1
} else {
  console.log('\nOK: Alle Extractor-Tests bestanden! VOE, FileMoon, Vidmoly, Dood, Streamtape, Vidoza, AniWorld und Podcast/RSS funktionieren einwandfrei.')
  process.exitCode = 0
}
