/**
 * Text that belongs to a moment (1.3.10): subtitles and lyrics as plain lines with a start and an end.
 *
 * One subtitle is drawn by the browser from its WebVTT. Two at once, and lyrics that run along, Sondra draws itself —
 * from these lines. Pure functions, so `verify:timed-text` runs them under Node.
 */

export interface TextLine {
  start: number
  end: number
  text: string
}

/** The text of a file, whatever it was saved as: UTF-8 or UTF-16 by its mark, UTF-8 if it is that, else Windows-1252. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: ' ', quot: '"', lrm: '', rlm: '' }
/** Markup out, entities in: what is left is shown as text and never as HTML. */
const plain = (text: string) =>
  text
    .replace(/<[^>]*>/g, '')
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/&(\w+);/g, (whole, name: string) => ENTITIES[name] ?? whole)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')

const seconds = (stamp: string): number => {
  const parts = stamp.replace(',', '.').split(':').map(Number)
  return parts.reduce((sum, part) => sum * 60 + part, 0)
}

const TIMES = /((?:\d{1,3}:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d{1,3}:)?\d{1,2}:\d{2}[.,]\d{1,3})/

/** WebVTT, or SubRip: both are blocks with one line of times. */
export function readCues(text: string): TextLine[] {
  const found: TextLine[] = []
  for (const block of text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const rows = block.split('\n')
    const at = rows.findIndex((row) => TIMES.test(row))
    if (at < 0) continue
    const [, from, to] = TIMES.exec(rows[at])!
    const line = { start: seconds(from), end: seconds(to), text: plain(rows.slice(at + 1).join('\n')) }
    if (line.text && line.end > line.start) found.push(line)
  }
  return found.sort((a, b) => a.start - b.start)
}

/** How long a last line stands, and how long any line stands when the next is far away. */
const LONGEST = 12

/**
 * LRC: `[01:23.45] words`, one or more stamps before a line; `[offset:+250]` moves all of it (milliseconds, positive
 * is earlier); word stamps `<01:23.45>` fall away. An empty line ends the one before it.
 */
export function readLrc(text: string): TextLine[] {
  const rows: { start: number; text: string }[] = []
  let offset = 0
  for (const row of text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)) {
    const shift = /^\s*\[offset:\s*([+-]?\d+)\s*\]/i.exec(row)
    if (shift) {
      offset = Number(shift[1]) / 1000
      continue
    }
    const stamps = /^\s*((?:\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]\s*)+)(.*)$/.exec(row)
    if (!stamps) continue
    for (const [, stamp] of stamps[1].matchAll(/\[(\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?)\]/g)) {
      const [m, s, f] = stamp.split(/[:.]/)
      rows.push({ start: Number(m) * 60 + Number(s) + (f ? Number(`0.${f}`) : 0), text: plain(stamps[2]) })
    }
  }
  rows.sort((a, b) => a.start - b.start)
  return rows
    .map((row, index) => {
      const next = rows.slice(index + 1).find((later) => later.start > row.start)
      const start = Math.max(0, row.start - offset)
      return { start, end: Math.min(start + LONGEST, next ? Math.max(0, next.start - offset) : start + LONGEST), text: row.text }
    })
    .filter((line) => line.text && line.end > line.start)
}

const two = (value: number) => String(Math.floor(value)).padStart(2, '0')
const stampVtt = (time: number) => {
  const ms = Math.round(time * 1000)
  return `${two(ms / 3_600_000)}:${two((ms / 60_000) % 60)}:${two((ms / 1000) % 60)}.${String(ms % 1000).padStart(3, '0')}`
}
export const toVttText = (lines: TextLine[]): string =>
  `WEBVTT\n\n${lines.map((line) => `${stampVtt(line.start)} --> ${stampVtt(line.end)}\n${line.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}`).join('\n\n')}\n`

/** LRC to keep beside the song; a silence longer than two seconds after a line gets an empty line, so it ends there. */
export function toLrc(lines: TextLine[]): string {
  const stamp = (time: number) => {
    const cs = Math.round(time * 100)
    return `[${two(cs / 6000)}:${two((cs / 100) % 60)}.${String(cs % 100).padStart(2, '0')}]`
  }
  return `${lines
    .flatMap((line, index) => {
      const next = lines[index + 1]
      const row = `${stamp(line.start)}${line.text.replace(/\n/g, ' ')}`
      return !next || next.start - line.end > 2 ? [row, stamp(line.end)] : [row]
    })
    .join('\n')}\n`
}

export function readTimedText(name: string, text: string): TextLine[] {
  return /\.lrc$/i.test(name) ? readLrc(text) : readCues(text)
}

/** What stands on the picture at a moment: every line that is on. */
export const linesAt = (lines: TextLine[], time: number): TextLine[] => lines.filter((line) => line.start <= time && time < line.end)

/** Where a song is: the last line that has begun, -1 before the first. */
export function lineAt(lines: TextLine[], time: number): number {
  let low = 0
  let high = lines.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (lines[middle].start <= time) low = middle + 1
    else high = middle
  }
  return low - 1
}
