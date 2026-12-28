/**
 * One picture from another address, fetched here and handed on as a picture and nothing else: the Windows app's own
 * server (`desktop/pictures.mjs`) and the function `api/cover.js` give the same answer.
 */

import { harmlessType } from './_gate.js'
import { readUpTo } from './_net.js'

const AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

/** `{ status: 200, type, bytes }`, or only the status that says why not. `fetchFrom` looks at every hop (`_net.js`). */
export async function pictureFrom(raw, fetchFrom, limit) {
  let target
  try {
    target = new URL(raw)
  } catch {
    return { status: 400 }
  }
  if (target.protocol !== 'https:' || target.username || target.password) return { status: 400 }
  try {
    const answer = await fetchFrom(target.href, { headers: { 'User-Agent': AGENT, Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9,*/*;q=0.5' }, timeout: 20_000 })
    const type = harmlessType(answer.headers.get('content-type'))
    if (!answer.ok || !type.startsWith('image/')) {
      void answer.body?.cancel?.().catch(() => undefined)
      return { status: answer.ok ? 415 : 502 }
    }
    const bytes = await readUpTo(answer.body, limit)
    return bytes ? { status: 200, type, bytes } : { status: 413 }
  } catch {
    return { status: 502 }
  }
}
