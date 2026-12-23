/**
 * Reading the text in a picture, on this device (Tesseract, as WebAssembly).
 *
 * The recognizer and its languages come from Sondra's own address, one to three megabytes a language, when they are
 * first used — never from the CDN the library would ask by itself — and stay in the browser after that. The picture
 * leaves nothing.
 */

import coreUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'
import workerUrl from 'tesseract.js/dist/worker.min.js?url'
import chi from '@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz?url'
import deu from '@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz?url'
import eng from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url'
import fra from '@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz?url'
import ita from '@tesseract.js-data/ita/4.0.0_best_int/ita.traineddata.gz?url'
import jpn from '@tesseract.js-data/jpn/4.0.0_best_int/jpn.traineddata.gz?url'
import jpnVert from '@tesseract.js-data/jpn_vert/4.0.0_best_int/jpn_vert.traineddata.gz?url'
import kor from '@tesseract.js-data/kor/4.0.0_best_int/kor.traineddata.gz?url'
import spa from '@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz?url'

const FILES = { deu, eng, fra, ita, spa, jpn, jpn_vert: jpnVert, kor, chi_sim: chi }
export type TextLanguage = keyof typeof FILES
/** Megabytes as they are fetched, once. */
export const TEXT_LANGUAGES: { id: TextLanguage; label: string; mb: number }[] = [
  { id: 'deu', label: 'Deutsch', mb: 1.3 },
  { id: 'eng', label: 'Englisch', mb: 3 },
  { id: 'fra', label: 'Französisch', mb: 0.7 },
  { id: 'ita', label: 'Italienisch', mb: 1.7 },
  { id: 'spa', label: 'Spanisch', mb: 2.1 },
  { id: 'jpn', label: 'Japanisch', mb: 2 },
  { id: 'jpn_vert', label: 'Japanisch, senkrecht', mb: 2 },
  { id: 'kor', label: 'Koreanisch', mb: 1.6 },
  { id: 'chi_sim', label: 'Chinesisch', mb: 1.7 },
]
/** The recognizer itself, once. */
export const READER_MB = 1.6

const KEY = 'sondra:text:sprachen'
export function textLanguages(): TextLanguage[] {
  try {
    const kept = (JSON.parse(localStorage.getItem(KEY) ?? 'null') as string[] | null)?.filter((id): id is TextLanguage => id in FILES)
    if (kept?.length) return kept.slice(0, 3)
  } catch {
    // Then the browser's own.
  }
  const own = ({ de: 'deu', fr: 'fra', it: 'ita', es: 'spa', ja: 'jpn', ko: 'kor', zh: 'chi_sim' } as Record<string, TextLanguage>)[navigator.language.slice(0, 2)]
  return own ? [own, 'eng'] : ['eng']
}
export const keepTextLanguages = (ids: TextLanguage[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids))
  } catch {
    // Only the choice for next time.
  }
}

/** One picture, prepared: letters of some thirty pixels read best, and a dark page reads as a light one. */
async function prepare(blob: Blob): Promise<Uint8Array> {
  const picture = await createImageBitmap(blob)
  const scale = Math.min(3, Math.max(1, 1600 / Math.max(picture.width, picture.height)), Math.sqrt(12_000_000 / (picture.width * picture.height)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(picture.width * scale))
  canvas.height = Math.max(1, Math.round(picture.height * scale))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Der Browser stellt keine Zeichenfläche bereit.')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  const data = context.getImageData(0, 0, canvas.width, canvas.height)
  let light = 0
  for (let at = 0; at < data.data.length; at += 4) {
    const grey = data.data[at] * 0.3 + data.data[at + 1] * 0.59 + data.data[at + 2] * 0.11
    data.data[at] = data.data[at + 1] = data.data[at + 2] = grey
    light += grey
  }
  if (light / (data.data.length / 4) < 90) for (let at = 0; at < data.data.length; at += 4) data.data[at] = data.data[at + 1] = data.data[at + 2] = 255 - data.data[at]
  context.putImageData(data, 0, 0)
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!png) throw new Error('Das Bild ist zu gross für diesen Browser.')
  return new Uint8Array(await png.arrayBuffer())
}

export interface ReadText {
  text: string
  /** 0–100, how sure the recognizer is of its words. */
  sure: number
}
const CJK = '\u3000-\u30ff\u3400-\u9fff\uff00-\uffef'
/** Between Chinese and Japanese characters there are no spaces, though the recognizer writes some. */
export const tidyText = (text: string) =>
  text
    .replace(new RegExp(`(?<=[${CJK}])[ \\t]+(?=[${CJK}])`, 'g'), '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
/** Lines of one paragraph become one line; a word cut at the end of a line is whole again. */
export const joinLines = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((part) =>
      part
        .replace(/(\p{L})[-‐¬]\n(\p{Ll})/gu, '$1$2')
        .replace(new RegExp(`(?<=[${CJK}])\\n(?=[${CJK}])`, 'g'), '')
        .replace(/\s*\n\s*/g, ' ')
        .trim(),
    )
    .join('\n\n')

export interface Reading {
  done: Promise<ReadText>
  stop: () => void
}
export class ReadingStopped extends Error {}

/**
 * The recognizer's own worker, spoken to directly. The library's `createWorker` cannot take languages that are already
 * here (7.0.0 names them by their bytes when it starts the engine) and leaves its caller waiting when a step fails.
 */
class Recognizer {
  private readonly worker = new Worker(workerUrl)
  private waiting: { resolve: (data: unknown) => void; reject: (error: Error) => void } | null = null
  onProgress: (fraction: number) => void = () => {}
  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<{ status: string; data: unknown }>) => {
      if (data.status === 'progress') {
        const now = data.data as { status?: string; progress?: number }
        if (now.status === 'recognizing text') this.onProgress(now.progress ?? 0)
      } else if (data.status === 'resolve') this.waiting?.resolve(data.data)
      else this.waiting?.reject(new Error(String(data.data)))
    }
    this.worker.onerror = (event) => (event.preventDefault(), this.waiting?.reject(new Error('worker')))
  }
  /** One step after the other; the worker answers each once. */
  step<T>(action: string, payload: unknown, seconds = 0): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = seconds ? window.setTimeout(() => reject(new Error('worker')), seconds * 1000) : 0
      this.waiting = {
        resolve: (data) => (window.clearTimeout(timer), resolve(data as T)),
        reject: (error) => (window.clearTimeout(timer), reject(error)),
      }
      this.worker.postMessage({ workerId: 'sondra', jobId: action, action, payload })
    })
  }
  end = () => this.worker.terminate()
}
/** Tesseract's own numbers: how a picture is laid out, and the engine the languages here are made for. */
const LAYOUT = { page: '3', upright: '5', places: '11' }
const LSTM = 1

export function readTextIn(blob: Blob, languages: TextLanguage[], onProgress: (step: 'loading' | 'reading', fraction: number) => void): Reading {
  let recognizer: Recognizer | null = null
  let stopped = false
  let refuse: (error: Error) => void = () => {}
  const run = async (): Promise<ReadText> => {
    onProgress('loading', 0)
    let got = 0
    const one = <T,>(part: T) => (onProgress('loading', (got += 1) / (languages.length + 2)), part)
    const [image, langs] = await Promise.all([
      prepare(blob).then(one),
      Promise.all(
        languages.map(async (code) => {
          const answer = await fetch(FILES[code])
          if (!answer.ok) throw new Error('language')
          return one({ code, data: new Uint8Array(await answer.arrayBuffer()) })
        }),
      ),
    ])
    if (stopped) throw new ReadingStopped()
    const made = (recognizer = new Recognizer())
    // Two minutes for the engine: it is fetched here the first time, and one that cannot start says nothing.
    await made.step('load', { options: { lstmOnly: true, corePath: new URL(coreUrl, window.location.href).href, logging: false } }, 120)
    await made.step('loadLanguage', { langs, options: { cacheMethod: 'none', gzip: true, lstmOnly: true } })
    await made.step('initialize', { langs: languages.join('+'), oem: LSTM, config: {} })
    let pass = 0
    made.onProgress = (fraction) => onProgress('reading', pass === 0 ? fraction : 0.5 + fraction / 2)
    const read = async (layout: string): Promise<ReadText> => {
      await made.step('setParameters', { params: { tessedit_pageseg_mode: layout } })
      const { text, confidence } = await made.step<{ text: string; confidence: number }>('recognize', { image, options: {}, output: { text: true } })
      return { text: tidyText(text), sure: text.trim() ? confidence : 0 }
    }
    onProgress('reading', 0)
    const first = await read(languages.every((code) => code === 'jpn_vert') ? LAYOUT.upright : LAYOUT.page)
    // A panel or a sign is no page: single places are looked for then, and the better reading counts.
    if (first.text.length >= 12 && first.sure >= 60) return first
    pass = 1
    const second = await read(LAYOUT.places)
    const worth = (found: ReadText) => found.sure * Math.sqrt(found.text.replace(/\s/g, '').length)
    return worth(second) > worth(first) ? { ...second, text: second.text.replace(/\n\n/g, '\n') } : first
  }
  const done = new Promise<ReadText>((resolve, reject) => {
    refuse = reject
    run()
      .then(resolve, (error: unknown) => {
        if (error instanceof ReadingStopped) return reject(error)
        const said = error instanceof Error ? error.message : String(error)
        reject(new Error(/^(language|worker)$|fetch|network|importScripts/i.test(said) ? 'Die Texterkennung liess sich nicht laden. Prüfen Sie die Verbindung — sie kommt beim ersten Mal von Sondra selbst.' : `Der Text liess sich nicht lesen${said ? `: ${said}` : '.'}`))
      })
      .finally(() => recognizer?.end())
  })
  return {
    done,
    stop: () => {
      stopped = true
      recognizer?.end()
      refuse(new ReadingStopped())
    },
  }
}
