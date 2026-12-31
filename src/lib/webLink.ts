/**
 * An address that came from somewhere else — a calendar, a source, a list out of Drive, another device — as one to open
 * (1.3.18): a page on the web, or nothing. `javascript:`, `data:` or `file:` in such a field is no link.
 */
export function webLink(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  try {
    const url = new URL(raw.trim())
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}
/** Opens it in a tab of its own that knows nothing of this one. */
export function openLink(raw: unknown): void {
  const address = webLink(raw)
  if (address) window.open(address, '_blank', 'noopener,noreferrer')
}
