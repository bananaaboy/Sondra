/**
 * Comic formats beyond ZIP: .cbr (RAR) and .pdf, read in the browser.
 *
 * Both libraries are fetched when a chapter of that kind is opened, never
 * before (`import()` below): they are big, most people never meet the formats,
 * and „nothing stands before the page“. They are not fetched from anywhere but
 * Sondra's own files — the unrar .wasm and the pdf.js worker are built in; no
 * CDN, no font or cMap server.
 *
 * RAR: `node-unrar-js` (MIT), which is the official unRAR source compiled to
 * WebAssembly. UnRAR source code may be used in any software to handle RAR
 * archives without limitations free of charge, but cannot be used to develop
 * RAR (WinRAR) compatible archiver and to re-create RAR compression algorithm,
 * which is proprietary. Distribution of modified UnRAR source code in separate
 * form or as a part of other software is permitted, provided that full text of
 * this paragraph, starting from "UnRAR source code" words, is included in
 * license, or in documentation if license is not available, and in source code
 * comments of resulting package. (License text: public/lizenzen/unrar-Lizenz.txt.)
 *
 * PDF: `pdfjs-dist` (Apache-2.0); each page is drawn on a canvas and handed on
 * as an image, so the reader treats it like any other page.
 */

import type { ByteSource } from './zipRead'

export type ArchiveKind = 'zip' | 'rar' | 'pdf' | 'unknown'

export type ArchiveErrorCode = 'too-large' | 'encrypted' | 'corrupt' | 'failed'

export class ArchiveError extends Error {
  constructor(
    public code: ArchiveErrorCode,
    message?: string,
  ) {
    super(message ?? code)
  }
}

export function archiveProblem(error: ArchiveError): string {
  switch (error.code) {
    case 'too-large':
      return 'Diese Datei ist zu gross, um sie im Browser zu lesen.'
    case 'encrypted':
      return 'Die Datei ist mit einem Passwort geschützt.'
    case 'corrupt':
      return 'Die Datei ist beschädigt oder unvollständig.'
    default:
      return 'Sondra konnte diese Datei nicht lesen.'
  }
}

/** The first bytes say what a file is, whatever its name: many .cbr files are ZIPs, a few .cbz files RAR. */
export async function sniffArchive(source: ByteSource): Promise<ArchiveKind> {
  const head = await source.read(0, Math.min(8, source.size))
  const at = (...bytes: number[]) => bytes.every((byte, index) => head[index] === byte)
  if (at(0x50, 0x4b, 0x03, 0x04) || at(0x50, 0x4b, 0x05, 0x06) || at(0x50, 0x4b, 0x07, 0x08)) return 'zip'
  if (at(0x52, 0x61, 0x72, 0x21, 0x1a, 0x07)) return 'rar'
  if (at(0x25, 0x50, 0x44, 0x46)) return 'pdf'
  return 'unknown'
}

/** RAR and PDF are read whole: past this a phone's tab would not hold them. */
export const WHOLE_FILE_LIMIT = 600 * 1024 * 1024

async function wholeFile(source: ByteSource): Promise<Uint8Array> {
  if (source.size > WHOLE_FILE_LIMIT) throw new ArchiveError('too-large')
  return source.read(0, source.size)
}

/* -- RAR ------------------------------------------------------------------------------------------ */

export interface OpenedArchive {
  /** Pages in the archive's own order of names: the caller sorts. */
  names: string[]
  read(name: string): Promise<Uint8Array>
}

let unrarWasm: Promise<ArrayBuffer> | null = null

export async function openRar(source: ByteSource): Promise<OpenedArchive> {
  const data = await wholeFile(source)
  const [{ createExtractorFromData }, wasmUrl] = await Promise.all([import('node-unrar-js'), import('node-unrar-js/esm/js/unrar.wasm?url').then((module) => module.default)])
  unrarWasm ??= fetch(wasmUrl).then((response) => response.arrayBuffer())
  const wasmBinary = await unrarWasm.catch((failure) => {
    unrarWasm = null
    throw failure
  })
  const buffer = data.byteOffset === 0 && data.byteLength === data.buffer.byteLength ? (data.buffer as ArrayBuffer) : (data.slice().buffer as ArrayBuffer)
  let extractor: Awaited<ReturnType<typeof createExtractorFromData>>
  try {
    extractor = await createExtractorFromData({ wasmBinary, data: buffer })
  } catch (failure) {
    throw rarFailure(failure)
  }
  let names: string[]
  try {
    names = [...extractor.getFileList().fileHeaders].filter((header) => !header.flags.directory).map((header) => header.name.replace(/\\/g, '/'))
  } catch (failure) {
    throw rarFailure(failure)
  }
  return {
    names,
    async read(name) {
      try {
        // The archive may name its files with either slash; ask for the name as it is written.
        const wanted = names.indexOf(name)
        const header = [...extractor.getFileList().fileHeaders].filter((entry) => !entry.flags.directory)[wanted]
        const { files } = extractor.extract({ files: [header.name] })
        for (const file of files) if (file.extraction) return file.extraction
      } catch (failure) {
        throw rarFailure(failure)
      }
      throw new ArchiveError('corrupt')
    },
  }
}

function rarFailure(failure: unknown): ArchiveError {
  const text = String((failure as { reason?: string; message?: string })?.reason ?? (failure as Error)?.message ?? failure).toLowerCase()
  if (/password|encrypt|crc|bad_password/.test(text)) return new ArchiveError(/password|encrypt/.test(text) ? 'encrypted' : 'corrupt')
  return new ArchiveError('failed', text)
}

/* -- PDF ------------------------------------------------------------------------------------------ */

export interface OpenedPdf {
  count: number
  /** One page as an image. */
  render(index: number, maxWidth: number): Promise<Blob>
  destroy(): void
}

export async function openPdf(source: ByteSource): Promise<OpenedPdf> {
  const data = await wholeFile(source)
  // The legacy build: it carries what older WebViews and browsers lack (the Android app runs on whichever WebView the phone has).
  const [pdfjs, workerUrl] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url').then((module) => module.default)])
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  const task = pdfjs.getDocument({ data, useWorkerFetch: false })
  let doc: Awaited<typeof task.promise>
  try {
    // Nothing is fetched from a server: the fonts and cMaps a PDF might ask for stay unavailable (comics are pictures).
    doc = await task.promise
  } catch (failure) {
    const name = String((failure as { name?: string })?.name ?? '')
    throw new ArchiveError(name === 'PasswordException' ? 'encrypted' : name === 'InvalidPDFException' ? 'corrupt' : 'failed', String(failure))
  }
  return {
    count: doc.numPages,
    async render(index, maxWidth) {
      const page = await doc.getPage(index + 1)
      const base = page.getViewport({ scale: 1 })
      // As wide as the screen can use, never more than a canvas holds.
      const scale = Math.max(0.5, Math.min(4, maxWidth / base.width, 12_000_000 / (base.width * base.height) ** 0.5 / 1000))
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(viewport.width))
      canvas.height = Math.max(1, Math.floor(viewport.height))
      const context = canvas.getContext('2d')
      if (!context) throw new ArchiveError('failed', 'no canvas')
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvasContext: context, canvas, viewport }).promise
      page.cleanup()
      return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new ArchiveError('failed', 'no image'))), 'image/jpeg', 0.92))
    },
    destroy() {
      void task.destroy()
    },
  }
}
