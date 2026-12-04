/**
 * Paths of chapters Sondra downloaded on the phone, in one form everywhere: `downloads/<Quelle>/<Titel>/<Datei>`
 * — as the app lists them (`MihonFolder`), serves them under `/__app/mihon/` and as they lie in „Sondra/Lesen“ in
 * Drive. Pure, so `verify:reader` checks it without a browser.
 */

/** A path from the app's kept list, always with `downloads/` in front (the app writes it so). */
export function keptPath(path: string): string {
  const bare = path.replace(/^\/+/, '')
  return bare.startsWith('downloads/') ? bare : `downloads/${bare}`
}

/**
 * Files of „Sondra/Lesen“ in Drive by their path below it. Until 4.12.2026 the page sent chapters to
 * `downloads/downloads/…` (the app's path with a second `downloads/` in front); those count as `downloads/…`, so a
 * title is one series and not two. Where a file lies in both places, the one in the right folder wins.
 */
export function mihonDrivePaths<T extends { path: string }>(files: T[]): Map<string, T> {
  const byPath = new Map<string, T>()
  const doubled = /^downloads\/downloads\//
  for (const file of files) if (!doubled.test(file.path)) byPath.set(file.path, file)
  for (const file of files) {
    if (!doubled.test(file.path)) continue
    const path = file.path.replace(doubled, 'downloads/')
    if (!byPath.has(path)) byPath.set(path, file)
  }
  return byPath
}
