/** Books handed to Sondra from outside „Lesen“ — dropped on the page, opened with the app —, kept until it takes them. */
const waiting: File[] = []
const listeners = new Set<(files: File[]) => void>()

export const isBookFile = (file: File): boolean => /\.epub$/i.test(file.name) || file.type === 'application/epub+zip'

export function offerBooks(files: File[]): void {
  if (listeners.size === 0) waiting.push(...files)
  for (const listener of listeners) listener(files)
}

export function onBooks(listener: (files: File[]) => void): () => void {
  listeners.add(listener)
  if (waiting.length > 0) listener(waiting.splice(0))
  return () => listeners.delete(listener)
}
