/** EPUB (`lib/epub.ts`) without a browser: the package, contents, places, protection; and books in the library (`lib/manga.ts`). */
import { makeEpub, PNG, prose, storedZip } from './epub-fixture.mjs'
import { countChars, EpubError, lookOf, openEpub, PAGE_CHARS, readLooks, readNav, readNcx, resolveInBook } from '../src/lib/epub'
import { bookVolume, buildLibrary, chapterLabel, isBook, openChapter } from '../src/lib/manga'
import { blobSource } from '../src/lib/zipRead'

let failed = 0
const check = (name: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failed += 1
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || detail === '' ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)
}
const open = (bytes: Buffer) => openEpub(blobSource(new Blob([new Uint8Array(bytes)])))
const code = (work: Promise<unknown>) => work.then(() => 'ok', (error) => (error instanceof EpubError ? error.code : String(error)))

console.log('Das Buch')
const chapters: [string, string][] = [
  ['Kapitel eins', `<h1>Kapitel eins</h1>${prose(12, 1)}<h2 id="mitte">Mitte</h2>${prose(4, 2)}`],
  ['Kapitel &amp; zwei', prose(20, 3)],
  ['Leer', '  '],
  ['Nur ein Bild', '<img src="../bilder/vorne.png" alt=""/>'],
]
for (const ncx of [false, true]) {
  const epub = await open(makeEpub({ title: 'Wind &amp; Feld', chapters, ncx }))
  const book = await epub.book()
  const kind = ncx ? 'EPUB 2 (ncx)' : 'EPUB 3 (nav)'
  check(`${kind}: Titel, Autor, Sprache`, book.title === 'Wind & Feld' && book.author === 'Anna Muster' && book.lang === 'de', [book.title, book.author, book.lang])
  check(`${kind}: leere Seiten fallen weg, eine mit Bild nicht`, book.sections.length === 3 && book.sections[2].title === 'Nur ein Bild', book.sections)
  check(`${kind}: Inhalt mit Ebenen und Sprungstelle`, book.toc.length === 4 && book.toc[1].title === 'Mittendrin' && book.toc[1].depth === 1 && book.toc[1].anchor === 'mitte' && book.toc[1].section === 0 && book.toc[2].title === 'Kapitel & zwei' && book.toc[2].section === 1, book.toc)
  check(`${kind}: die Seiten zählen den Text`, book.pages === Math.max(2, Math.ceil(book.chars / PAGE_CHARS)) && book.sections[1].start === book.sections[0].chars, [book.pages, book.chars])
  check(`${kind}: ein Bild von der Seite aus gefunden`, (await book.picture(2, '../bilder/vorne.png'))?.size === PNG.length)
  check(`${kind}: ein Bild aus dem Netz nie`, (await book.picture(2, 'https://example.org/x.png')) === null && (await book.picture(2, '//example.org/x.png')) === null)
  check(`${kind}: Titelbild`, (await epub.cover())?.type === 'image/png')
}
const plain = await open(makeEpub({ chapters: [['A', '<p>x</p><svg><image xlink:href="../bilder/vorne.png"/></svg>']], cover: false }))
check('ohne genanntes Titelbild das erste Bild im Buch', (await plain.cover())?.size === PNG.length)

console.log('Was nicht geht, wird gesagt')
check('kein ZIP', (await code(open(Buffer.from('nichts dergleichen')))) === 'not-epub')
check('ein ZIP ohne Buch', (await code(open(storedZip({ 'a.txt': 'a' })))) === 'not-epub')
check('Kopierschutz', (await code(open(makeEpub({ chapters, encrypted: ['OEBPS/text/kapitel%201.xhtml'] })))) === 'protected')
check('verwürfelte Schriften sind keiner', (await code(open(makeEpub({ chapters, encrypted: ['OEBPS/schrift.otf'] })).then((epub) => epub.book()))) === 'ok')
check('ohne Text', (await code(open(makeEpub({ chapters: [['Leer', ' ']] })).then((epub) => epub.book()))) === 'empty')

console.log('Einzelnes')
check('Zeichen zählen: ohne Kopf, Skript und Stil', countChars('<html><head><title>Titel</title></head><body><script>var x</script><p>Ab&nbsp;c</p><style>p{}</style></body></html>') === 4)
check('Pfade: aufwärts, Leerzeichen, Anker', resolveInBook('a/b/c.xhtml', '../d%20e.png#x')?.path === 'a/d e.png' && resolveInBook('a/b.xhtml', '#n')?.path === 'a/b.xhtml' && resolveInBook('a/b.xhtml', '../../../x')?.path === 'x')
check('Adressen nach aussen sind keine Pfade', resolveInBook('a', 'javascript:alert(1)') === null && resolveInBook('a', 'data:text/html,x') === null)
check('ein Inhalt ohne Angabe der Art', readNav('<nav><ol><li><a href="x.html">X <b>y</b></a></li></ol></nav>')[0]?.title === 'X y')
check('ein leerer Inhalt', readNav('').length === 0 && readNcx('<ncx/>').length === 0)
const looks = readLooks('@import url("http://boese.example/x.css"); /* p{} */ p.mitte, .Zentriert { text-align: center; background: url(http://boese.example) } em { font-style: normal } .k { font-variant: small-caps } body p > a { font-weight: bold } @media print { .d { display:none } }')
check('Aussehen: nur, was etwas bedeutet', looks.get('p.mitte')?.align === 'center' && looks.get('.zentriert')?.align === 'center' && looks.get('em')?.italic === false && looks.get('.k')?.caps === true && !JSON.stringify([...looks]).includes('boese') && ![...looks.keys()].some((key) => key.includes('>')), [...looks])
check('…auch direkt am Element', lookOf('font-weight:700;text-indent:0;color:red').bold === true && lookOf('text-indent:0pt').flat === true && lookOf('font-weight:normal').bold === false)

console.log('In der Bibliothek')
const volumes = { 'Overlord, Vol. 3 (Light Novel).epub': ['Overlord', 3], 'Frieren - Band 02 - Aufbruch.epub': ['Frieren', 2], 'Spice_and_Wolf_v01.epub': ['Spice and Wolf', 1], 'Dune.epub': ['Dune', null], '1984.epub': ['1984', null], 'Vol 2.epub': ['', 2], 'Buchhandel.epub': ['Buchhandel', null], 'Re:Zero #12.5.epub': ['Re:Zero', 12.5] } as const
for (const [name, [stem, number]] of Object.entries(volumes)) {
  const got = bookVolume(name)
  check(`„${name}“`, got.stem === stem && got.number === number, got)
}
const library = buildLibrary(['Romane/Fahrenheit 451.epub', 'Romane/Mushoku 2.epub', 'Romane/Mushoku 1.epub', 'Romane/Mushoku 10.epub', 'Berserk/Chapter 1.cbz', 'Berserk/Berserk Band 1.epub', 'Tanya/Band 1.epub', 'Tanya/Band 2.epub', 'Dune.epub'], 'Lesen')
const titles = library.series.map((series) => `${series.title}:${series.chapters.length}`).sort()
check('Bände zusammen, jedes andere Buch für sich', titles.join('|') === ['Berserk (Buch):1', 'Berserk:1', 'Dune:1', 'Fahrenheit 451:1', 'Mushoku:3', 'Tanya:2'].join('|'), titles)
const mushoku = library.series.find((series) => series.title === 'Mushoku')!
check('…in ihrer Reihenfolge, als Bände benannt', mushoku.chapters.map((chapter, index) => chapterLabel(chapter, index).label).join() === 'Band 1,Band 2,Band 10' && isBook(mushoku), mushoku.chapters)
check('ein einzelnes heisst, wie es heisst', chapterLabel(library.series.find((series) => series.title === 'Fahrenheit 451')!.chapters[0], 0).label === 'Fahrenheit 451')
check('nichts davon gilt als unlesbar', library.unsupported === 0)
const bytes = makeEpub({ chapters })
const root = { name: 'x', paths: ['a.epub'], truncated: false, byteSource: async () => blobSource(new Blob([new Uint8Array(bytes)])), blob: async () => new Blob() }
check('das Titelbild kommt für die Kachel', (await (await openChapter(root, buildLibrary(['a.epub']).series[0].chapters[0])).load(0)).type === 'image/png')

console.log(failed ? `\n${failed} fehlgeschlagen` : '\nalles in Ordnung')
process.exit(failed ? 1 : 0)
