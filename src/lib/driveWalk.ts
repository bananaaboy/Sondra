/**
 * A folder tree in Google Drive, read by names (1.3.9: „es braucht eine Methode, wo alles schneller vom Drive geladen
 * wird“). Drive answers a question about one folder in 100–300 ms, whatever is in it, and a library has a folder per
 * series: asked one by one, 300 series were 300 waits. Drive takes several folders in one question („in this one or in
 * that one“), so a level of the tree goes out in a few questions, side by side.
 *
 * Level by level, and each level put together in the order of its folders: which of two folders of the same name comes
 * first must not hang on which answer came first.
 */

/** Folders in one question. Drive's question has a length limit; 40 ids stay far below it. */
export const WALK_TOGETHER = 40
/** Questions at once — Drive answers a handful side by side without complaint. */
export const WALK_PARALLEL = 6

export interface WalkFolder {
  id: string
  path: string
}

export interface WalkOptions<T> {
  start: WalkFolder[]
  /** One page of what lies in these folders. */
  list: (ids: string[], pageToken: string) => Promise<{ entries: T[]; next?: string }>
  /** The folders an entry is in, as Drive says it (missing where the person may not see them). */
  parentsOf: (entry: T) => string[] | undefined
  /** Takes an entry; a folder to go into is answered with its id and path. `false` ends the walk. */
  take: (entry: T, path: string) => WalkFolder | false | null
  /** Called with every answer: how many entries came with it. */
  onAnswer?: (entries: number) => void
}

/** `ids in parents`, for Drive's `q`. */
export const inParents = (ids: string[], quote: (value: string) => string): string =>
  ids.length === 1 ? `${quote(ids[0])} in parents` : `(${ids.map((id) => `${quote(id)} in parents`).join(' or ')})`

export async function walkDrive<T>({ start, list, parentsOf, take, onAnswer }: WalkOptions<T>): Promise<void> {
  const everything = async (ids: string[]): Promise<T[]> => {
    const all: T[] = []
    let pageToken = ''
    do {
      const page = await list(ids, pageToken)
      all.push(...page.entries)
      onAnswer?.(page.entries.length)
      pageToken = page.next ?? ''
    } while (pageToken)
    return all
  }

  /** What lies in each of these folders, in their order. */
  const ask = async (ids: string[]): Promise<Map<string, T[]>> => {
    const byParent = new Map<string, T[]>(ids.map((id) => [id, []]))
    // Alone it needs no telling apart — and „Meine Ablage“ is asked for as `root` but answers with its real id.
    if (ids.length === 1) return byParent.set(ids[0], await everything(ids))
    for (const entry of await everything(ids)) {
      const parent = parentsOf(entry)?.find((id) => byParent.has(id))
      // A folder someone shared may not say what its files are in: then each of them is asked about by itself.
      if (!parent) {
        const single = new Map<string, T[]>()
        for (const id of ids) single.set(id, await everything([id]))
        return single
      }
      byParent.get(parent)!.push(entry)
    }
    return byParent
  }

  /** Folders already read: a shortcut may lead back to one of them. */
  const seen = new Set<string>()
  let level = start
  while (level.length > 0) {
    const fresh = level.filter(({ id }) => !seen.has(id) && seen.add(id))
    const size = Math.min(WALK_TOGETHER, Math.max(1, Math.ceil(fresh.length / WALK_PARALLEL)))
    const groups: WalkFolder[][] = []
    for (let i = 0; i < fresh.length; i += size) groups.push(fresh.slice(i, i + size))
    const answers: Map<string, T[]>[] = new Array(groups.length)
    let at = 0
    await Promise.all(
      Array.from({ length: Math.min(WALK_PARALLEL, groups.length) }, async () => {
        while (at < groups.length) {
          const mine = at
          at += 1
          answers[mine] = await ask(groups[mine].map(({ id }) => id))
        }
      }),
    )
    const next: WalkFolder[] = []
    for (const [index, group] of groups.entries()) {
      for (const folder of group) {
        for (const entry of answers[index].get(folder.id) ?? []) {
          const into = take(entry, folder.path)
          if (into === false) return
          if (into) next.push(into)
        }
      }
    }
    level = next
  }
}
