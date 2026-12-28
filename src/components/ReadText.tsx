/**
 * The text in a picture: read on this device, shown to correct, copied or saved.
 *
 * Used in the picture tool, on a picture of the gallery and on a part cut out in the reader.
 */
import { useEffect, useRef, useState } from 'react'

import { saveBytes } from '../lib/download'
import { joinLines, keepTextLanguages, readTextIn, READER_MB, ReadingStopped, textLanguages, TEXT_LANGUAGES, type Reading, type TextLanguage } from '../lib/ocr'
import { Button, Dialog, Notice, Progress } from './ui/primitives'

export function ReadText({ source, name, stacked = false }: { source: () => Promise<Blob>; name: string; stacked?: boolean }) {
  const [languages, setLanguages] = useState(textLanguages)
  const [step, setStep] = useState<{ what: 'loading' | 'reading'; fraction: number } | null>(null)
  const [found, setFound] = useState<{ text: string; sure: number } | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [copied, setCopied] = useState<boolean | null>(null)
  const reading = useRef<Reading | null>(null)
  useEffect(() => () => reading.current?.stop(), [])

  const choose = (id: TextLanguage) =>
    setLanguages((now) => {
      const next = now.includes(id) ? now.filter((one) => one !== id) : [...now, id].slice(-3)
      if (next.length > 0) keepTextLanguages(next)
      return next
    })
  const start = async () => {
    setFailure(null)
    setFound(null)
    setCopied(null)
    setStep({ what: 'loading', fraction: 0 })
    try {
      reading.current = readTextIn(await source(), languages, (what, fraction) => setStep({ what, fraction }))
      setFound(await reading.current.done)
    } catch (error) {
      if (!(error instanceof ReadingStopped)) setFailure(error instanceof Error ? error.message : String(error))
    } finally {
      reading.current = null
      setStep(null)
    }
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(found?.text ?? '')
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  const size = TEXT_LANGUAGES.filter((one) => languages.includes(one.id)).reduce((sum, one) => sum + one.mb, READER_MB)

  return (
    <div className="flex min-w-0 flex-col gap-[12px]" data-read-text>
      <div role="group" aria-label="Sprache im Bild" className="flex flex-wrap gap-[6px]">
        {TEXT_LANGUAGES.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={languages.includes(id)}
            disabled={step !== null}
            onClick={() => choose(id)}
            className={`press min-h-[36px] rounded-pill px-[13px] text-small leading-none disabled:opacity-40 ${languages.includes(id) ? 'bg-ink font-semibold text-on-ink' : 'text-ink ring-1 ring-inset ring-rule hover:bg-panel-soft'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {step ? (
        <div className="flex flex-col gap-[8px]" role="status">
          <Progress value={step.fraction} label={step.what === 'loading' ? 'Lädt die Texterkennung' : 'Liest den Text'} />
          <Button size="sm" variant="quiet" className="self-start" onClick={() => reading.current?.stop()}>
            Abbrechen
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-[12px] gap-y-[6px]">
          <Button size="sm" variant={found ? 'quiet' : 'primary'} disabled={languages.length === 0} onClick={() => void start()}>
            {found ? 'Noch einmal lesen' : 'Text lesen'}
          </Button>
          {languages.length === 0 ? <span className="text-small text-prose">Wählen Sie die Sprache, die im Bild steht.</span> : null}
        </div>
      )}
      {failure ? <Notice tone="error">{failure}</Notice> : null}
      {found && !found.text ? (
        <Notice tone="warn" title="Kein Text gefunden">
          Stimmt die Sprache? Ein Ausschnitt nur mit dem Text hilft oft. Handschrift und verzierte Schrift liest Sondra kaum.
        </Notice>
      ) : null}
      {found?.text ? (
        <>
          <textarea
            aria-label="Text aus dem Bild"
            value={found.text}
            onChange={(event) => (setFound({ ...found, text: event.target.value }), setCopied(null))}
            rows={stacked ? 8 : 12}
            className="w-full resize-y rounded-nav bg-canvas px-[12px] py-[10px] font-sans text-body leading-[1.5] text-ink ring-1 ring-inset ring-rule"
          />
          <p className="m-0 max-w-none text-small text-prose" role="status">
            {copied ? 'Kopiert.' : copied === false ? 'Der Browser lässt das Kopieren nicht zu. Markieren Sie den Text und kopieren Sie ihn von Hand.' : found.sure < 70 ? `Nur zu ${Math.round(found.sure)} % sicher — bitte mit dem Bild vergleichen.` : `Zu ${Math.round(found.sure)} % sicher. Sie können den Text hier verbessern.`}
          </p>
          <div className="flex flex-wrap gap-[8px]">
            <Button size="sm" onClick={() => void copy()}>
              Kopieren
            </Button>
            <Button size="sm" variant="quiet" disabled={!/[^\n]\n[^\n]/.test(found.text)} onClick={() => (setFound({ ...found, text: joinLines(found.text) }), setCopied(null))}>
              Zeilen verbinden
            </Button>
            <Button size="sm" variant="quiet" onClick={() => saveBytes(new TextEncoder().encode(found.text), `${name.replace(/\.[^.]+$/, '')}.txt`, 'text/plain')}>
              Als Textdatei
            </Button>
          </div>
        </>
      ) : null}
      <p className="m-0 max-w-none text-small text-prose">
        Gelesen wird auf diesem Gerät, das Bild geht nirgendwohin. Beim ersten Mal lädt Sondra dafür rund {size.toLocaleString('de-DE', { maximumFractionDigits: 0 })} MB.
      </p>
    </div>
  )
}

export function ReadTextDialog({ blob, name, onClose }: { blob: Blob | null; name: string; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!blob) return setUrl(null)
    const made = URL.createObjectURL(blob)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [blob])
  return (
    <Dialog open={blob !== null} onClose={onClose} title="Text aus dem Bild" size="lg" shape="squircle">
      {blob ? (
        <div className="grid items-start gap-[20px] sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          {url ? <img src={url} alt={name} className="mx-auto max-h-[60vh] max-w-full rounded-card bg-panel-soft object-contain max-sm:max-h-[28vh]" /> : null}
          <ReadText source={() => Promise.resolve(blob)} name={name} />
        </div>
      ) : null}
    </Dialog>
  )
}
