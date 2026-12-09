/**
 * Which files are films and which are sound, by their ending — one list for the player, the folder tab, the session
 * and the devices (1.3.0: „Abspielen soll mehr Videoformate unterstützen“). The browser plays a handful of these
 * itself; for the rest the player makes a stand-in with FFmpeg (`playable.ts`): repacked, only the sound converted,
 * or the picture encoded again. Every ending here has a demuxer in the FFmpeg core that ships with Sondra
 * (checked with `-demuxers` against `@ffmpeg/core` 0.12), and the codecs that usually live in them have decoders
 * there (MPEG-1/2/4, DivX/Xvid, WMV 1–3, VC-1, RealVideo, Theora, DV, ProRes, H.264/5, VP6–9, AV1; WMA, AC-3,
 * DTS, TrueHD, APE, WavPack, Musepack, RealAudio, AMR …).
 */

export const VIDEO_EXTENSIONS = [
  // Everyday
  'mp4', 'm4v', 'mov', 'qt', 'mkv', 'mk3d', 'webm', 'avi', 'divx', 'xvid', 'wmv', 'asf', 'flv', 'f4v',
  // Phones and cameras
  '3gp', '3g2', 'mts', 'm2ts', 'm2t', 'mod', 'tod', 'dv', 'dif', 'mxf',
  // TV, DVD and broadcast
  'ts', 'trp', 'tp', 'mpg', 'mpeg', 'mpe', 'm1v', 'm2v', 'mpv', 'vob', 'wtv', 'nsv', 'nuv',
  // Open and older formats
  'ogv', 'ogm', 'nut', 'rm', 'rmvb', 'amv', 'ivf', 'y4m', 'h264', '264', 'h265', '265', 'hevc', 'mjpeg', 'mjpg', 'gxf', 'smk', 'bik',
] as const

export const AUDIO_EXTENSIONS = [
  'mp3', 'm4a', 'm4b', 'm4r', 'aac', 'wav', 'w64', 'flac', 'ogg', 'oga', 'opus', 'spx', 'wma', 'aiff', 'aif', 'aifc',
  'alac', 'mka', 'ac3', 'eac3', 'dts', 'thd', 'mlp', 'ape', 'wv', 'tta', 'tak', 'mpc', 'mp2', 'mp1', 'amr', 'awb',
  '3ga', 'caf', 'au', 'snd', 'ra', 'voc', 'dsf', 'shn', 'oma', 'gsm',
] as const

const asPattern = (list: readonly string[]) => new RegExp(`\\.(${list.join('|')})$`, 'i')

export const VIDEO_PATTERN = asPattern(VIDEO_EXTENSIONS)
export const AUDIO_PATTERN = asPattern(AUDIO_EXTENSIONS)
export const MEDIA_PATTERN = asPattern([...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS])

/** For `<input accept>`: the MIME families and every ending, because many of them come without a MIME type. */
export const MEDIA_ACCEPT = ['video/*', 'audio/*', ...VIDEO_EXTENSIONS.map((e) => `.${e}`), ...AUDIO_EXTENSIONS.map((e) => `.${e}`)].join(',')
