import type { StudioStream } from './studio'

/** True when a stream is an HLS playlist to be put together here. */
export function isHlsStream(stream: Pick<StudioStream, 'isHls' | 'mime' | 'ext'>): boolean {
  return (
    Boolean(stream.isHls) ||
    /^application\/(?:vnd\.apple\.mpegurl|x-mpegurl)/i.test(stream.mime) ||
    stream.ext.toLowerCase() === 'm3u8'
  )
}

/**
 * Pictures that come without sound get the sound track lying beside them (1.3.9). A site may offer nothing with both
 * in it — YouTube for many videos —, and the first in the list was then a silent film, without a word about it.
 */
export function withSound<T extends { streams: StudioStream[] }>(result: T): T {
  const sounds = result.streams.filter((s) => !s.hasVideo && s.hasAudio && !isHlsStream(s))
  if (sounds.length === 0) return result
  return {
    ...result,
    streams: result.streams.map((stream) => {
      if (!stream.hasVideo || stream.hasAudio || stream.job || isHlsStream(stream)) return stream
      const webm = stream.ext === 'webm'
      // The same family first: those two copy into one file as they are.
      const sound = [...sounds].sort((a, b) => Number((b.ext === 'webm') === webm) - Number((a.ext === 'webm') === webm) || (b.bytes ?? 0) - (a.bytes ?? 0))[0]
      const ext = webm && sound.ext === 'webm' ? 'webm' : 'mp4'
      return {
        ...stream,
        hasAudio: true,
        ext,
        mime: `video/${ext}`,
        bytes: stream.bytes !== null && sound.bytes !== null ? stream.bytes + sound.bytes : null,
        // Each half as it was, its own size included.
        sound,
        picture: stream,
      }
    }),
  }
}
