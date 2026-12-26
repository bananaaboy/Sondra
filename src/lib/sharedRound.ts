/**
 * One small JSON file in Drive that every device of the account reads, merges and writes back (1.3.8): the
 * Kalender's own entries, where each film was left („Weiter bei“) and Wrapped's journal. The same round as the
 * profiles' (`profilesDrive.ts`): read, merge (the module of each thing says how — always so that the order of
 * devices does not matter), put the result in place here when it differs, write back only when the file does not
 * already hold exactly that. A file under the name that is not Sondra's is never overwritten.
 *
 * Free of Drive itself (`SharedIo`), so it runs under Node: `npm run verify:shared`. `driveShared.ts` gives it
 * Drive and watches for changes.
 */

export type SharedId = 'kalender' | 'weiter' | 'tagebuch'

export interface SharedDoc<T> {
  id: SharedId
  path: string[]
  file: string
  /** This device's copy, as the file would hold it. */
  local(): T
  /** What the file holds, checked; null when it is not one of these. */
  check(raw: unknown): T | null
  /** Two copies as one; the same whichever comes first. */
  merge(a: T, b: T): T
  /** Puts a merged copy in place here (without that counting as a change of the person's). */
  apply(value: T): void
  /** Nothing worth a file yet: no file is made for it. */
  empty(value: T): boolean
}

export interface SharedIo {
  /** The file's text; null when there is none. */
  read(path: string[], file: string): Promise<string | null>
  /** The file just read holds the right thing in the wrong way — readable though it should be sealed, or the reverse. */
  liesWrong?(): Promise<boolean>
  write(path: string[], file: string, text: string): Promise<void>
}

export class SharedUnreadable extends Error {
  constructor(file: string) {
    super(`In Drive liegt unter dem Namen „${file}“ eine Datei, die Sondra nicht lesen kann. Sie wird nicht überschrieben.`)
    this.name = 'SharedUnreadable'
  }
}

/** The way a copy is compared: merged with itself, so order inside it does not count as a difference. */
const canonical = <T>(doc: SharedDoc<T>, value: T) => JSON.stringify(doc.merge(value, value))

export interface RoundResult {
  /** Something came from the other devices and is here now. */
  received: boolean
  /** The file was written. */
  wrote: boolean
}

/** One round of one file. Throws `SharedUnreadable` for a file that is not Sondra's, and what Drive throws. */
export async function sharedRound<T>(doc: SharedDoc<T>, io: SharedIo): Promise<RoundResult> {
  const text = await io.read(doc.path, doc.file)
  let remote: T | null = null
  if (text !== null) {
    try {
      remote = doc.check(JSON.parse(text))
    } catch {
      remote = null
    }
    if (remote === null) throw new SharedUnreadable(doc.file)
  }
  const local = doc.local()
  const merged = remote === null ? doc.merge(local, local) : doc.merge(local, remote)
  const mergedKey = JSON.stringify(merged)
  const received = mergedKey !== canonical(doc, local)
  if (received) doc.apply(merged)
  const write = remote === null ? !doc.empty(merged) : mergedKey !== canonical(doc, remote) || ((await io.liesWrong?.()) ?? false)
  if (write) await io.write(doc.path, doc.file, mergedKey)
  return { received, wrote: write }
}
