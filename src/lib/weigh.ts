/** What a stored value weighs, near enough: its bytes, its text, everything inside it (`storageUse.ts`). */
export function weigh(value: unknown, depth = 0): number {
  if (value === null || value === undefined) return 0
  if (typeof value === 'string') return value.length
  if (typeof value !== 'object') return 8
  if (typeof Blob !== 'undefined' && value instanceof Blob) return value.size
  if (value instanceof ArrayBuffer) return value.byteLength
  if (ArrayBuffer.isView(value)) return value.byteLength
  if (depth > 6) return 0
  if (Array.isArray(value)) return value.reduce((sum: number, entry) => sum + weigh(entry, depth + 1), 0)
  return Object.entries(value).reduce((sum, [key, entry]) => sum + key.length + weigh(entry, depth + 1), 0)
}
