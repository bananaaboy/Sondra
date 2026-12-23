/** Where a photo was taken, read and taken out again — the picture itself byte for byte the same. */
// @ts-expect-error plain JavaScript, shared with the browser scenario
import { exif, join, segment, text } from './photo-fixture.mjs'
import { photoFacts, placeText, stripPhoto } from '../src/lib/photoPrivacy'

let failed = 0
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) failed += 1
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : ` — ${detail}`}`)
}
const has = (bytes: Uint8Array, word: string) => Buffer.from(bytes).includes(Buffer.from(word, 'latin1'))
const near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) < 0.0002

const xmp = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="47,22.614N" exif:GPSLongitude="8,32.502E" photoshop:City="Zug" dc:format="image/jpeg"><Iptc4xmpCore:Location>Seestrasse</Iptc4xmpCore:Location><dc:title>Bleibt</dc:title></rdf:Description></rdf:RDF></x:xmpmeta>`
const iptc = join('8BIM', [4, 4, 0, 0, 0, 0, 0, 24], [0x1c, 2, 90, 0, 6], 'Luzern', [0x1c, 2, 120, 0, 8], 'Ein Text')
const scan = join([0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0], [1, 2, 0xff, 0, 3, 0xff, 0xd0, 4, 5, 6], [0xff, 0xd9])
const quant = segment(0xdb, new Uint8Array(65).fill(7))
const icc = segment(0xe2, 'ICC_PROFILE\0', [1, 1], 'FARBEN')
const film = join([0, 0, 0, 30], [0xa9], 'xyz', [0, 18, 0x15, 0xc7], '+47.3769+008.5417/')
const jpeg = join([0xff, 0xd8], segment(0xe0, 'JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0]), segment(0xe1, 'Exif\0\0', exif(true)), segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0', xmp), segment(0xed, 'Photoshop 3.0\0', iptc), icc, segment(0xfe, 'Notiz'), quant, scan)

console.log('JPEG')
{
  const facts = photoFacts(jpeg)
  check('Ort, Zeit, Kamera und Seriennummer gelesen', near(facts.place?.lat, 47.3769) && near(facts.place?.lon, -8.5417) && facts.taken === '2026-08-14 17:03' && facts.camera === 'Acme Kamera 7' && facts.personal, JSON.stringify(facts))
  check('Der Ort in Worten', facts.placeName === 'Zug, Seestrasse', String(facts.placeName))
  check('Als Satz', placeText({ lat: 47.3769, lon: -8.5417 }) === '47,3769° N, 8,5417° W', placeText({ lat: 47.3769, lon: -8.5417 }))
  const clean = stripPhoto(jpeg, 'place')
  const after = photoFacts(clean)
  check('Nur der Standort: weg, der Rest bleibt', !after.place && !after.placeName && after.taken === facts.taken && after.camera === facts.camera, JSON.stringify(after))
  check('…auch im privaten Block, in XMP und IPTC', !['Zuerich', 'GPSLatitude', 'Zug', 'Seestrasse', 'Luzern'].some((word) => has(clean, word)))
  check('…und was nichts mit dem Ort zu tun hat, steht noch da', ['Bleibt', 'Ein Text', 'FARBEN', 'Notiz'].every((word) => has(clean, word)))
  check('…gleich lang, die Bilddaten unverändert', clean.length === jpeg.length && has(clean, Buffer.from(join(quant, scan)).toString('latin1')))
  const bare = stripPhoto(jpeg, 'all')
  const left = photoFacts(bare)
  check('Alle Angaben: nur Drehung und Farbprofil bleiben', !left.any && !left.taken && !left.camera && has(bare, 'FARBEN') && !has(bare, 'Acme') && !has(bare, 'Notiz') && !has(bare, 'SN-1'), JSON.stringify(left))
  check('…die Drehung steht noch da', has(bare, String.fromCharCode(0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6)))
  check('…und die Bilddaten sind dieselben', has(bare, Buffer.from(join(quant, scan)).toString('latin1')) && bare.at(-1) === 0xd9)
  const big = join([0xff, 0xd8], segment(0xe1, 'Exif\0\0', exif(false)), quant, scan)
  check('Andere Byte-Reihenfolge', near(photoFacts(big).place?.lat, 47.3769) && photoFacts(stripPhoto(big, 'place')).place === null)
  const second = join([0xff, 0xd8], quant, scan, [0xff, 0xd8], segment(0xe1, 'Exif\0\0', exif(true)), quant, scan, film)
  check('Angehängtes (Vorschau, kurzer Film) verrät den Ort auch', near(photoFacts(second).place?.lat, 47.3769))
  const tidy = stripPhoto(second, 'place')
  check('…und danach nicht mehr', photoFacts(tidy).place === null && !has(tidy, '+47.3769') && tidy.length === second.length)
  check('…bei „alle Angaben“ fällt es ganz weg', stripPhoto(second, 'all').length === 2 + quant.length + scan.length)
  const plain = join([0xff, 0xd8], quant, scan)
  check('Ein Bild ohne Angaben bleibt Byte für Byte gleich', Buffer.from(stripPhoto(plain, 'all')).equals(Buffer.from(plain)) && !photoFacts(plain).any)
}

console.log('PNG, WebP, HEIC')
{
  const crcOf = (bytes: Uint8Array) => {
    let c = 0xffffffff
    for (const byte of bytes) {
      c ^= byte
      for (let k = 0; k < 8; k += 1) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1
    }
    return (c ^ 0xffffffff) >>> 0
  }
  const be = (value: number) => [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]
  const chunk = (type: string, body: Uint8Array) => join(be(body.length), type, body, be(crcOf(join(type, body))))
  const png = join([0x89], 'PNG\r\n\x1a\n', chunk('IHDR', new Uint8Array(13)), chunk('eXIf', exif(false)), chunk('iTXt', join('XML:com.adobe.xmp\0\0\0\0\0', xmp)), chunk('tEXt', text('Raw profile type exif\0abc')), chunk('IDAT', text('BILD')), chunk('IEND', new Uint8Array(0)))
  check('PNG: Ort gelesen', near(photoFacts(png).place?.lat, 47.3769))
  const sound = (bytes: Uint8Array) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset)
    let at = 8
    while (at < bytes.length) {
      const length = view.getUint32(at)
      if (view.getUint32(at + 8 + length) !== crcOf(bytes.subarray(at + 4, at + 8 + length))) return false
      at += 12 + length
    }
    return at === bytes.length
  }
  const clean = stripPhoto(png, 'place')
  check('PNG: Standort weg, jede Prüfsumme stimmt', photoFacts(clean).place === null && photoFacts(clean).camera === 'Acme Kamera 7' && sound(clean) && !has(clean, 'Raw profile'))
  const bare = stripPhoto(png, 'all')
  check('PNG: alles weg bis auf die Drehung', sound(bare) && !photoFacts(bare).any && has(bare, 'eXIf') && has(bare, 'BILD'))
  const le = (value: number) => be(value).reverse()
  const riff = (...chunks: Uint8Array[]) => {
    const body = join('WEBP', ...chunks)
    return join('RIFF', le(body.length), body)
  }
  const part = (type: string, body: Uint8Array) => join(type, le(body.length), body, body.length & 1 ? [0] : [])
  const webp = riff(part('VP8X', Uint8Array.from([0x0c, 0, 0, 0, 1, 0, 0, 1, 0, 0])), part('VP8 ', text('BILDDATEN')), part('EXIF', exif(true)), part('XMP ', text(xmp)))
  check('WebP: Ort gelesen und entfernt', near(photoFacts(webp).place?.lat, 47.3769) && photoFacts(stripPhoto(webp, 'place')).place === null)
  const small = stripPhoto(webp, 'all')
  check('WebP: alles weg, Grösse und Kennzeichen stimmen', new DataView(small.buffer).getUint32(4, true) === small.length - 8 && small[20] === 0x08 && has(small, 'BILDDATEN') && !photoFacts(small).any)
  const box = (type: string, ...parts: (Uint8Array | number[] | string)[]) => {
    const body = join(...parts)
    return join(be(body.length + 8), type, body)
  }
  const item = join(be(6), 'Exif\0\0', exif(false, 1))
  const heic = (offset: number) =>
    join(
      box('ftyp', 'heic', [0, 0, 0, 0], 'mif1heic'),
      box('meta', [0, 0, 0, 0], box('iinf', [0, 0, 0, 0, 0, 2], box('infe', [2, 0, 0, 0, 0, 1, 0, 0], 'hvc1\0'), box('infe', [2, 0, 0, 0, 0, 2, 0, 0], 'Exif\0')), box('iloc', [0, 0, 0, 0, 0x44, 0, 0, 2], [0, 1, 0, 0, 0, 1], be(offset), be(4), [0, 2, 0, 0, 0, 1], be(offset + 4), be(item.length))),
      box('mdat', 'BILD', item),
    )
  const file = heic(heic(0).length - item.length - 4)
  check('HEIC: Ort gelesen', near(photoFacts(file).place?.lat, 47.3769), JSON.stringify(photoFacts(file)))
  const heicClean = stripPhoto(file, 'place')
  check('HEIC: Standort weg, nichts verschiebt sich', photoFacts(heicClean).place === null && photoFacts(heicClean).taken === '2026-08-14 17:03' && heicClean.length === file.length)
  check('HEIC: alles weg', !photoFacts(stripPhoto(file, 'all')).any && !has(stripPhoto(file, 'all'), 'Acme'))
}

console.log('Kaputtes')
{
  let calm = true
  for (let cut = 0; cut < jpeg.length; cut += 7) {
    try {
      photoFacts(jpeg.slice(0, cut))
    } catch {
      calm = false
    }
  }
  check('Abgeschnittene Dateien: kein Absturz', calm)
  const bent = jpeg.slice()
  for (let at = 30; at < 700; at += 13) bent[at] = 0xff
  photoFacts(bent)
  let said = ''
  try {
    stripPhoto(text('kein Bild'), 'place')
  } catch (error) {
    said = String(error)
  }
  check('Was kein Foto ist, wird gesagt', /kennt Sondra die Angaben nicht/.test(said))
}
console.log(failed ? `\n${failed} fehlgeschlagen` : '\nalles in Ordnung')
process.exit(failed ? 1 : 0)
