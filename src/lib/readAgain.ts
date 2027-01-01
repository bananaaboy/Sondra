/**
 * A large value that is being written anew cannot be read for a moment („Failed to read large IndexedDB value“ in
 * Chromium — a second tab starting while the first one saves). That is no missing copy: a moment later it is there.
 */
const PAUSES = [120, 400, 1200]

/** `read` answers null when it failed, otherwise what it found — also that there is nothing. */
export async function readAgain<T>(read: () => Promise<{ found: T } | null>, otherwise: T, pauses: readonly number[] = PAUSES): Promise<T> {
  for (const pause of [...pauses, null]) {
    const answer = await read()
    if (answer) return answer.found
    if (pause !== null) await new Promise((resolve) => setTimeout(resolve, pause))
  }
  return otherwise
}
