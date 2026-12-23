/**
 * A page of an EPUB, built anew (1.3.10): the file is parsed in a document of its own — nothing in it runs or loads
 * there —, walked, and only what is on the list below is made again, without its attributes. So no script, no
 * handler, no form, no frame, no address of the book's choosing reaches Sondra's page; a picture is asked from the
 * book itself, and a link outward opens only when it is clicked.
 */
import { readLooks, resolveInBook, type Book, type BookLook } from './epub'

const SAME = new Set('p div h1 h2 h3 h4 h5 h6 blockquote ul ol li dl dt dd hr br em i strong b u s small sub sup code pre q cite abbr ruby rt rp table thead tbody tfoot tr td th caption figure figcaption mark del ins span kbd samp var'.split(' '))
const AS: Record<string, string> = { section: 'div', article: 'div', aside: 'div', header: 'div', footer: 'div', main: 'div', nav: 'div', center: 'div', address: 'div', details: 'div', summary: 'p', tt: 'code', strike: 's', big: 'span', font: 'span', time: 'span', dfn: 'em' }
/** Gone with everything in them. The rest that is not listed leaves its text. */
const GONE = new Set('script style head title iframe frame frameset object embed applet form input button select textarea option audio video source track canvas template noscript link meta base dialog slot portal'.split(' '))

export interface BookPageNode {
  node: DocumentFragment
  /** Lets go of the pictures of this page. */
  release(): void
}

function parse(markup: string): Document {
  const parser = new DOMParser()
  // XHTML knows five names; a book written with &nbsp; would fail as a whole. A name is looked up, never run.
  const plain = markup.replace(/&([a-z][a-z0-9]*);/gi, (whole, name: string) => (/^(?:amp|lt|gt|quot|apos)$/.test(name) ? whole : (parser.parseFromString(whole, 'text/html').body.textContent ?? '')))
  const strict = parser.parseFromString(plain, 'application/xhtml+xml')
  if (!strict.querySelector('parsererror')) return strict
  // Not well formed: read as HTML is, where <title/> would swallow the page.
  return parser.parseFromString(plain.replace(/<(title|script|style|a|span|div|p|i|b|em|strong)\b([^>]*)\/>/gi, '<$1$2></$1>'), 'text/html')
}

function wear(node: HTMLElement, look: BookLook): void {
  if (look.italic !== undefined) node.style.fontStyle = look.italic ? 'italic' : 'normal'
  if (look.bold !== undefined) node.style.fontWeight = look.bold ? '700' : '400'
  if (look.align) node.style.textAlign = look.align
  if (look.align === 'center' || look.flat) node.style.textIndent = '0'
  if (look.caps) node.style.fontVariantCaps = 'small-caps'
  if (look.underline || look.strike) node.style.textDecoration = [look.underline && 'underline', look.strike && 'line-through'].filter(Boolean).join(' ')
  if (look.raised) {
    node.style.verticalAlign = look.raised
    node.style.fontSize = '0.75em'
  }
}

/** `onPicture` is told when a picture has come: the page's length may have changed. */
export function buildPage(book: Book, section: number, looks: Map<string, BookLook>, onPicture: () => void): BookPageNode {
  const source = parse(book.markup(section))
  const node = document.createDocumentFragment()
  const urls: string[] = []
  let gone = false
  const show = (href: string, alt: string): HTMLElement => {
    const image = document.createElement('img')
    image.alt = alt
    image.draggable = false
    void book
      .picture(section, href)
      .then((blob) => {
        if (gone) return
        if (!blob) return image.replaceWith(document.createTextNode(alt ? `[${alt}]` : ''))
        const url = URL.createObjectURL(blob)
        urls.push(url)
        image.onload = image.onerror = onPicture
        image.src = url
      })
      .catch(() => image.remove())
    return image
  }

  const walk = (from: Node, into: Node, depth: number): void => {
    if (depth > 200) return
    for (const child of Array.from(from.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE) {
        into.appendChild(document.createTextNode(child.nodeValue ?? ''))
        continue
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue
      const element = child as Element
      const name = element.localName.toLowerCase()
      if (GONE.has(name)) continue
      const classes = (element.getAttribute('class') ?? '').toLowerCase().split(/\s+/).filter(Boolean)
      let look: BookLook = { ...looks.get(name) }
      for (const each of classes) look = { ...look, ...looks.get(`.${each}`), ...looks.get(`${name}.${each}`) }
      if (look.hidden) continue
      if (name === 'img' || name === 'image') {
        const href = element.getAttribute('src') ?? element.getAttribute('href') ?? element.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? element.getAttribute('xlink:href')
        if (href) into.appendChild(show(href, element.getAttribute('alt') ?? ''))
        continue
      }
      if (name === 'svg') {
        for (const image of Array.from(element.querySelectorAll('image'))) walk({ childNodes: [image] } as unknown as Node, into, depth + 1)
        continue
      }
      const id = element.getAttribute('id') ?? (name === 'a' ? element.getAttribute('name') : null)
      let made: HTMLElement | null = null
      if (name === 'a') {
        const href = element.getAttribute('href') ?? ''
        const at = href ? resolveInBook(book.sections[section].path, href) : null
        const target = at ? book.sections.findIndex((entry) => entry.path === at.path) : -1
        made = document.createElement(target >= 0 || /^(?:https?|mailto):/i.test(href) ? 'a' : 'span')
        if (target >= 0) {
          made.setAttribute('href', '#')
          made.dataset.section = String(target)
          if (at?.anchor) made.dataset.anchor = at.anchor
        } else if (made.localName === 'a') {
          made.setAttribute('href', href)
          made.setAttribute('target', '_blank')
          made.setAttribute('rel', 'noopener noreferrer nofollow')
        }
      } else if (SAME.has(name)) made = document.createElement(name)
      else if (AS[name]) made = document.createElement(AS[name])
      if (made) {
        // Never as an id: a book could otherwise take the name of something on Sondra's page.
        if (id) made.dataset.id = id
        wear(made, look)
        const lang = element.getAttribute('lang') ?? element.getAttribute('xml:lang')
        if (lang && /^[a-z0-9-]{1,20}$/i.test(lang)) made.lang = lang
        const dir = element.getAttribute('dir')
        if (dir === 'rtl' || dir === 'ltr') made.dir = dir
        for (const count of ['colspan', 'rowspan', 'start']) {
          const value = Number(element.getAttribute(count))
          if (value > 0 && value < 1000) made.setAttribute(count, String(value))
        }
        if (name === 'center') made.style.textAlign = 'center'
        into.appendChild(made)
      }
      walk(element, made ?? into, depth + 1)
    }
  }
  walk(source.body ?? source.documentElement, node, 0)
  return {
    node,
    release() {
      gone = true
      for (const url of urls) URL.revokeObjectURL(url)
    },
  }
}

export const looksOf = (book: Book): Map<string, BookLook> => readLooks(book.css)
