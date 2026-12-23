/** Small EPUBs written by hand, for `verify:epub` and the scenario „buch“: a ZIP that stores, a package, pages. */
const table = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (bytes) => {
  let c = 0xffffffff
  for (const byte of bytes) c = table[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export function storedZip(files) {
  const locals = []
  const central = []
  let offset = 0
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content)
    const path = Buffer.from(name)
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0)
    head.writeUInt16LE(20, 4)
    head.writeUInt16LE(0x0800, 6)
    head.writeUInt32LE(crc32(data), 14)
    head.writeUInt32LE(data.length, 18)
    head.writeUInt32LE(data.length, 22)
    head.writeUInt16LE(path.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 4)
    entry.writeUInt16LE(20, 6)
    entry.writeUInt16LE(0x0800, 8)
    entry.writeUInt32LE(crc32(data), 16)
    entry.writeUInt32LE(data.length, 20)
    entry.writeUInt32LE(data.length, 24)
    entry.writeUInt16LE(path.length, 28)
    entry.writeUInt32LE(offset, 42)
    locals.push(head, path, data)
    central.push(entry, path)
    offset += 30 + path.length + data.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(files).length, 8)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, directory, end])
}

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAOCAIAAACZwRr8AAAAE0lEQVR4nGPg9lLCgxhGpQebNAAiS0EVR5QwOgAAAABJRU5ErkJggg==', 'base64')

const WORDS = 'Der Wind ging über die Felder und niemand sprach davon was am Morgen geschehen war denn alle wussten es schon lange und warteten auf den Abend'.split(' ')
/** Paragraphs of running text; `seed` makes each chapter its own. */
export const prose = (count, seed = 0) =>
  Array.from({ length: count }, (_, p) => {
    const words = Array.from({ length: 45 }, (_, w) => w % 4 === 3 ? `Nr${seed}x${p}x${w}` : WORDS[(w * 7 + p * 3 + seed * 5) % WORDS.length])
    return `<p>Absatz ${seed}-${p + 1} ${words.join(' ')}.</p>`
  }).join('\n')

const page = (title, body) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${title}</title><link rel="stylesheet" href="../stil.css"/></head><body>${body}</body></html>`

/** An EPUB 3 of `chapters` ([title, body]); `ncx` writes the table of contents the old way instead. */
export function makeEpub({ title = 'Das Buch', author = 'Anna Muster', chapters, css = '', ncx = false, cover = true, extra = {}, encrypted = [] }) {
  const items = chapters.map((_, i) => `<item id="k${i}" href="text/kapitel%20${i + 1}.xhtml" media-type="application/xhtml+xml"/>`)
  const refs = chapters.map((_, i) => `<itemref idref="k${i}"/>`)
  const list = chapters.map(([name], i) => `<li><a href="text/kapitel%20${i + 1}.xhtml">${name}</a>${i === 0 ? '<ol><li><a href="text/kapitel%201.xhtml#mitte">Mittendrin</a></li></ol>' : ''}</li>`)
  return storedZip({
    mimetype: 'application/epub+zip',
    'META-INF/container.xml': '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    ...(encrypted.length ? { 'META-INF/encryption.xml': `<encryption xmlns:enc="http://www.w3.org/2001/04/xmlenc#">${encrypted.map((uri) => `<enc:EncryptedData><enc:CipherData><enc:CipherReference URI="${uri}"/></enc:CipherData></enc:EncryptedData>`).join('')}</encryption>` } : {}),
    'OEBPS/content.opf': `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title><dc:creator>${author}</dc:creator><dc:language>de</dc:language>${cover ? '<meta name="cover" content="bild"/>' : ''}</metadata><manifest>${
      ncx ? '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>' : '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
    }<item id="css" href="stil.css" media-type="text/css"/><item id="bild" href="bilder/vorne.png" media-type="image/png"/>${items.join('')}</manifest><spine>${refs.join('')}</spine></package>`,
    ...(ncx
      ? { 'OEBPS/toc.ncx': `<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>${chapters.map(([name], i) => `<navPoint id="n${i}"><navLabel><text>${name}</text></navLabel><content src="text/kapitel%20${i + 1}.xhtml"/>${i === 0 ? '<navPoint id="m"><navLabel><text>Mittendrin</text></navLabel><content src="text/kapitel%201.xhtml#mitte"/></navPoint>' : ''}</navPoint>`).join('')}</navMap></ncx>` }
      : { 'OEBPS/nav.xhtml': page('Inhalt', `<nav epub:type="toc"><h1>Inhalt</h1><ol>${list.join('')}</ol></nav>`) }),
    'OEBPS/stil.css': css,
    'OEBPS/bilder/vorne.png': PNG,
    ...Object.fromEntries(chapters.map(([name, body], i) => [`OEBPS/text/kapitel ${i + 1}.xhtml`, page(name, body)])),
    ...extra,
  })
}
