/**
 * EPUB (1.3.10): novels and light novels in „Lesen“. An EPUB is a ZIP of small web pages, a list of their order
 * (the package) and a table of contents; `openEpub` reads those with the same random access as a CBZ (`zipRead.ts`),
 * so a book in Drive is not fetched whole for its cover.
 *
 * What a book brings is never trusted: its pages are taken apart and built anew from a list of allowed elements
 * (`bookPage.ts`), its stylesheets are read for a handful of meanings (italic, centred …) and not applied, its
 * scripts and anything it would fetch from the network are dropped. Everything here is text work without a DOM and
 * runs under Node: `npm run verify:epub`.
 */
import { openZip, type ByteSource, type OpenedZip, type ZipEntryInfo } from './zipRead'

export type EpubErrorCode = 'not-epub' | 'protected' | 'empty' | 'too-large'
export class EpubError extends Error {
  constructor(public code: EpubErrorCode) {
    super(code)
    this.name = 'EpubError'
  }
}
export const epubProblem = (error: EpubError): string =>
  error.code === 'protected'
    ? 'Dieses Buch ist kopiergeschützt (DRM). Sondra öffnet nur Bücher ohne Kopierschutz.'
    : error.code === 'empty'
      ? 'In diesem Buch steht kein Text, den Sondra lesen kann.'
      : error.code === 'too-large'
        ? 'Dieses Buch ist zu gross, um es hier zu öffnen.'
        : 'Diese Datei ist kein lesbares EPUB.'

/** Characters of one page as it is counted — a manuscript page. The same on every screen and at every size of type. */
export const PAGE_CHARS = 1500
/** The text of all chapters together, unpacked; a long novel has two or three. */
const TEXT_MAX = 80 * 1024 * 1024

export interface BookSection {
  /** The page's file inside the book. */
  path: string
  /** From the table of contents, where it names this page. */
  title: string | null
  /** Characters before it, and in it. */
  start: number
  chars: number
}
export interface TocEntry {
  title: string
  section: number
  anchor: string | null
  depth: number
}
export interface Book {
  title: string
  author: string
  lang: string
  sections: BookSection[]
  toc: TocEntry[]
  chars: number
  /** Pages of `PAGE_CHARS` characters; at least two, so that opening a book is not having read it. */
  pages: number
  /** The page's own markup, as it stands in the file. */
  markup(section: number): string
  /** Every stylesheet of the book, one after the other. */
  css: string
  /** A picture the page at `section` names. Null for one that is not in the book. */
  picture(section: number, href: string): Promise<Blob | null>
}

/* -- Text work ------------------------------------------------------------------------------------------------- */

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', shy: '\u00ad', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', bdquo: '„', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', sbquo: '‚', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', eacute: 'é', egrave: 'è', agrave: 'à' }
export const decodeEntities = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (name[0] !== '#') return NAMED[name] ?? whole
    const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code < 0xe000) ? String.fromCodePoint(code) : ''
  })
const INSIDE = `((?:[^>"']|"[^"]*"|'[^']*')*)`
const tagsOf = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<(?:[\\w-]+:)?${name}\\b${INSIDE}>`, 'gi'))].map((match) => attributesOf(match[1]))
function attributesOf(text: string): Record<string, string> {
  const found: Record<string, string> = {}
  for (const match of text.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) found[match[1].toLowerCase()] = decodeEntities(match[2] ?? match[3] ?? '')
  return found
}
const textOf = (xml: string) => decodeEntities(xml.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
const elementText = (xml: string, name: string) => textOf(new RegExp(`<(?:[\\w-]+:)?${name}\\b${INSIDE}>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'i').exec(xml)?.[2] ?? '')

/** Characters a page shows: the measure of how far one is. Near enough; the reader maps its own count onto it. */
export function countChars(markup: string): number {
  const body = markup.replace(/<!--[\s\S]*?-->/g, '').replace(/<(head|script|style|title)\b[\s\S]*?<\/\1\s*>/gi, '')
  return textOf(body).length
}

/** A path as a page or the package names it, from the folder it stands in. Null for an address outside the book. */
export function resolveInBook(from: string, href: string): { path: string; anchor: string | null } | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return null
  const [file, anchor] = href.split('#', 2)
  let clean = file.split('?')[0]
  try {
    clean = decodeURIComponent(clean)
  } catch {
    // A stray % in a name: taken as it is.
  }
  const parts = clean.startsWith('/') ? [] : from.split('/').slice(0, -1)
  if (clean === '') return { path: from, anchor: anchor || null }
  for (const part of clean.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return { path: parts.join('/'), anchor: anchor || null }
}

/* -- The table of contents --------------------------------------------------------------------------------------- */

interface RawEntry {
  title: string
  href: string
  depth: number
}

/** EPUB 3: the `<nav epub:type="toc">` of the navigation page; lists inside lists are its levels. */
export function readNav(markup: string): RawEntry[] {
  const navs = [...markup.matchAll(new RegExp(`<nav\\b${INSIDE}>([\\s\\S]*?)</nav>`, 'gi'))]
  const toc = navs.find((nav) => /type\s*=\s*["'][^"']*\btoc\b/i.test(nav[1])) ?? navs[0]
  if (!toc) return []
  const found: RawEntry[] = []
  let depth = -1
  for (const match of toc[2].matchAll(new RegExp(`<(/?)ol\\b[^>]*>|<a\\b${INSIDE}>([\\s\\S]*?)</a>`, 'gi'))) {
    if (match[2] === undefined) depth += match[1] ? -1 : 1
    else {
      const title = textOf(match[3])
      const href = attributesOf(match[2]).href
      if (title && href) found.push({ title, href, depth: Math.max(0, depth) })
    }
  }
  return found
}

/** EPUB 2: the .ncx, nested `navPoint`s. */
export function readNcx(xml: string): RawEntry[] {
  const map = /<(?:[\w-]+:)?navMap\b[\s\S]*?<\/(?:[\w-]+:)?navMap>/i.exec(xml)?.[0] ?? ''
  const found: RawEntry[] = []
  let depth = -1
  let title = ''
  for (const match of map.matchAll(new RegExp(`<(/?)(?:[\\w-]+:)?(navPoint|text|content)\\b${INSIDE}>([^<]*)`, 'gi'))) {
    const name = match[2].toLowerCase()
    if (name === 'navpoint') depth += match[1] ? -1 : 1
    else if (name === 'text' && !match[1]) title = decodeEntities(match[4]).replace(/\s+/g, ' ').trim()
    else if (name === 'content' && !match[1]) {
      const { src } = attributesOf(match[3])
      if (title && src) found.push({ title, href: src, depth: Math.max(0, depth) })
    }
  }
  return found
}

/* -- The package -------------------------------------------------------------------------------------------------- */

interface Item {
  id: string
  path: string
  type: string
  properties: string
}

const PICTURE_TYPE: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp' }
const extensionOf = (path: string) => path.slice(path.lastIndexOf('.') + 1).toLowerCase()

export interface OpenedEpub {
  /** The cover the book names, else its first picture; null for a book without one. */
  cover(): Promise<Blob | null>
  book(): Promise<Book>
}

export async function openEpub(source: ByteSource): Promise<OpenedEpub> {
  let zip: OpenedZip
  try {
    zip = await openZip(source)
  } catch {
    throw new EpubError('not-epub')
  }
  const entries = new Map<string, ZipEntryInfo>(zip.entries.filter((entry) => !entry.directory).map((entry) => [entry.name, entry]))
  const lower = new Map([...entries.keys()].map((name) => [name.toLowerCase(), name]))
  // Some books spell a file in the package differently from the archive; Windows made them, and never noticed.
  const entryOf = (path: string) => entries.get(path) ?? entries.get(lower.get(path.toLowerCase()) ?? '')
  const text = async (path: string): Promise<string | null> => {
    const entry = entryOf(path)
    if (!entry) return null
    const bytes = await zip.read(entry)
    // UTF-16 is allowed and says so with its first two bytes; anything else is UTF-8.
    const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
    return new TextDecoder(wide).decode(bytes)
  }

  const container = await text('META-INF/container.xml')
  const packagePath = (container && tagsOf(container, 'rootfile')[0]?.['full-path']) || [...entries.keys()].find((name) => /\.opf$/i.test(name))
  const opf = packagePath ? await text(packagePath) : null
  if (!packagePath || !opf) throw new EpubError('not-epub')

  const items = new Map<string, Item>()
  for (const raw of tagsOf(opf, 'item')) {
    const at = raw.href ? resolveInBook(packagePath, raw.href) : null
    if (raw.id && at) items.set(raw.id, { id: raw.id, path: at.path, type: raw['media-type'] ?? '', properties: raw.properties ?? '' })
  }
  const all = [...items.values()]
  const isPage = (item: Item | undefined): item is Item => Boolean(item && (/x?html/i.test(item.type) || /\.x?html?$/i.test(item.path)) && entryOf(item.path))
  const order = tagsOf(opf, 'itemref')
    .filter((ref) => ref.linear !== 'no')
    .map((ref) => items.get(ref.idref))
    .filter(isPage)
  const isPicture = (path: string) => extensionOf(path) in PICTURE_TYPE && Boolean(entryOf(path))
  const picture = async (path: string): Promise<Blob | null> => {
    const entry = entryOf(path)
    const type = PICTURE_TYPE[extensionOf(path)]
    return entry && type ? new Blob([(await zip.read(entry)) as Uint8Array<ArrayBuffer>], { type }) : null
  }

  // Only fonts scrambled (which is common and harmless — Sondra uses its own) is no protection; scrambled pages are.
  const encryption = await text('META-INF/encryption.xml')
  if (encryption) {
    const locked = new Set(tagsOf(encryption, 'CipherReference').map((raw) => resolveInBook('', raw.uri ?? '')?.path))
    if (order.some((item) => locked.has(item.path))) throw new EpubError('protected')
  }

  return {
    async cover() {
      const named =
        all.find((item) => /\bcover-image\b/.test(item.properties)) ??
        items.get(tagsOf(opf, 'meta').find((meta) => meta.name === 'cover')?.content ?? '') ??
        all.find((item) => /cover/i.test(item.path) && isPicture(item.path))
      if (named && isPicture(named.path)) return picture(named.path)
      for (const page of order.slice(0, 3)) {
        const markup = (await text(page.path)) ?? ''
        const href = tagsOf(markup, 'img')[0]?.src ?? tagsOf(markup, 'image')[0]?.['xlink:href'] ?? tagsOf(markup, 'image')[0]?.href
        const at = href ? resolveInBook(page.path, href) : null
        if (at && isPicture(at.path)) return picture(at.path)
      }
      return null
    },
    async book() {
      if (order.reduce((sum, item) => sum + (entryOf(item.path)?.size ?? 0), 0) > TEXT_MAX) throw new EpubError('too-large')
      const pages = await Promise.all(order.map((item) => text(item.path)))
      const sections: BookSection[] = []
      const markups: string[] = []
      let chars = 0
      order.forEach((item, index) => {
        const markup = pages[index] ?? ''
        const count = countChars(markup)
        // A page of nothing — some makers leave them between chapters — is no page; one with a picture is.
        if (count === 0 && !/<(?:img|(?:svg:)?image)\b/i.test(markup)) return
        // A picture alone takes a little room of its own, so it can be a place to stop at.
        const weight = Math.max(count, 200)
        sections.push({ path: item.path, title: null, start: chars, chars: weight })
        markups.push(markup)
        chars += weight
      })
      if (sections.length === 0) throw new EpubError('empty')

      const nav = all.find((item) => /\bnav\b/.test(item.properties))
      const ncx = all.find((item) => /dtbncx/i.test(item.type)) ?? all.find((item) => /\.ncx$/i.test(item.path))
      const where = new Map(sections.map((section, index) => [section.path, index]))
      const place = (raw: RawEntry[], from: string): TocEntry[] =>
        raw.flatMap((entry) => {
          const at = resolveInBook(from, entry.href)
          const section = at ? where.get(at.path) : undefined
          return at && section !== undefined ? [{ title: entry.title, section, anchor: at.anchor, depth: entry.depth }] : []
        })
      let toc = nav ? place(readNav((await text(nav.path)) ?? ''), nav.path) : []
      if (toc.length === 0 && ncx) toc = place(readNcx((await text(ncx.path)) ?? ''), ncx.path)
      for (const entry of toc) if (!entry.anchor || sections[entry.section].title === null) sections[entry.section].title ??= entry.title

      const sheets = await Promise.all(all.filter((item) => /css/i.test(item.type) || /\.css$/i.test(item.path)).slice(0, 20).map((item) => text(item.path)))
      return {
        title: elementText(opf, 'title'),
        author: elementText(opf, 'creator'),
        lang: elementText(opf, 'language').slice(0, 20),
        sections,
        toc,
        chars,
        pages: Math.max(2, Math.ceil(chars / PAGE_CHARS)),
        markup: (index) => markups[index] ?? '',
        css: sheets.filter(Boolean).join('\n').slice(0, 2_000_000),
        async picture(index, href) {
          const at = resolveInBook(sections[index]?.path ?? '', href)
          return at ? picture(at.path) : null
        },
      }
    },
  }
}

/* -- What a stylesheet means -------------------------------------------------------------------------------------------- */

/** The few things of a book's look that carry meaning; nothing else of it is used, and no address in it is ever fetched. */
export interface BookLook {
  italic?: boolean
  bold?: boolean
  align?: 'center' | 'right' | 'left'
  caps?: boolean
  underline?: boolean
  strike?: boolean
  raised?: 'super' | 'sub'
  /** No first-line indent. */
  flat?: boolean
  hidden?: boolean
}

export function lookOf(declarations: string): BookLook {
  const look: BookLook = {}
  for (const part of declarations.split(';')) {
    const at = part.indexOf(':')
    if (at < 0) continue
    const name = part.slice(0, at).trim().toLowerCase()
    const value = part.slice(at + 1).replace(/!important/i, '').trim().toLowerCase()
    if (name === 'font-style') look.italic = value === 'italic' || value.startsWith('oblique')
    else if (name === 'font-weight') look.bold = value === 'bold' || value === 'bolder' || Number(value) >= 600
    else if (name === 'text-align') {
      if (value === 'center' || value === 'right' || value === 'left') look.align = value
    } else if (name === 'font-variant' || name === 'font-variant-caps') look.caps = value.includes('small-caps')
    else if (name === 'text-decoration' || name === 'text-decoration-line') {
      look.underline = value.includes('underline')
      look.strike = value.includes('line-through')
    } else if (name === 'vertical-align') {
      if (value === 'super' || value === 'sub') look.raised = value
    } else if (name === 'text-indent') look.flat = /^0(?:\D|$)/.test(value) || value.startsWith('-')
    else if (name === 'display') look.hidden = value === 'none'
  }
  return look
}

/** Rules for one element, one class, or both (`p.center`): what nearly every book is made of. The rest is left out. */
export function readLooks(css: string): Map<string, BookLook> {
  const looks = new Map<string, BookLook>()
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@(?:import|charset|namespace)[^;]*;/gi, '')
  for (const match of flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const look = lookOf(match[2])
    if (Object.keys(look).length === 0) continue
    for (const raw of match[1].split(',')) {
      const selector = raw.trim().toLowerCase()
      if (/^(?:[a-z][a-z0-9]*)?(?:\.[\w-]+)?$/.test(selector) && selector) looks.set(selector, { ...looks.get(selector), ...look })
    }
  }
  return looks
}
