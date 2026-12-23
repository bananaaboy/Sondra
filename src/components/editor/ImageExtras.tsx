/** Three tools of the picture editor that work on the file rather than on the settings: enlarge, read, take details out. */
import { useEffect, useRef, useState } from 'react'

import { saveBytes } from '../../lib/download'
import { photoFacts, placeText, stripPhoto, type PhotoFacts, type Strip } from '../../lib/photoPrivacy'
import { enlarge, EnlargingStopped, fits, type Drawn, type Enlarging } from '../../lib/upscale'
import { createZip, uniqueEntryNames } from '../../lib/zip'
import type { Asset } from '../../state/store'
import { Button, Notice, Progress } from '../ui/primitives'
import { ChoiceRow, ToolHeading } from './EditorShell'

const stemOf = (name: string) => name.replace(/\.[^.]+$/, '')
const inWords = (seconds: number) => (seconds < 90 ? `noch rund ${Math.max(1, Math.round(seconds))} Sekunden` : `noch rund ${Math.round(seconds / 60)} Minuten`)

export function EnlargeTool({ bitmap, name, lossy, onDone }: { bitmap: ImageBitmap | null; name: string; lossy: boolean; onDone: (blob: Blob, name: string) => void }) {
  const [scale, setScale] = useState<2 | 4>(2)
  const [drawn, setDrawn] = useState<Drawn>(lossy ? 'photo' : 'drawing')
  const [step, setStep] = useState<{ fraction: number; left: number | null } | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const running = useRef<Enlarging | null>(null)
  useEffect(() => () => running.current?.stop(), [])
  const size = bitmap ? { width: bitmap.width * scale, height: bitmap.height * scale } : null
  const room = bitmap ? fits(bitmap.width, bitmap.height, scale) : false

  const start = async () => {
    if (!bitmap) return
    setFailure(null)
    setStep({ fraction: 0, left: null })
    try {
      running.current = enlarge(await createImageBitmap(bitmap), { scale, drawn, lossy }, (fraction, left) => setStep({ fraction, left }))
      const { blob } = await running.current.done
      onDone(blob, `${stemOf(name)} (${scale}×).${blob.type === 'image/jpeg' ? 'jpg' : 'png'}`)
    } catch (error) {
      if (!(error instanceof EnlargingStopped)) setFailure(error instanceof Error ? error.message : String(error))
    } finally {
      running.current = null
      setStep(null)
    }
  }
  return (
    <>
      <ToolHeading title="Vergrössern" hint="Zeichnet Kanten und Linien neu, statt die Punkte nur breiter zu ziehen." />
      <ChoiceRow value={scale} columns={2} onChange={setScale} options={[{ value: 2, label: 'Doppelt' }, { value: 4, label: 'Vierfach' }]} />
      <ChoiceRow
        value={drawn}
        columns={2}
        onChange={setDrawn}
        options={[
          { value: 'drawing', label: 'Zeichnung', title: 'Anime, Manga, Grafik, Bildschirmfoto: klare Linien' },
          { value: 'photo', label: 'Foto', title: 'Zurückhaltender, damit Haut und Blätter nicht gemalt aussehen' },
        ]}
      />
      {size ? (
        <div className="value rounded-nav bg-panel-soft px-[12px] py-[8px] text-small text-prose" data-enlarge-size>
          {bitmap?.width} × {bitmap?.height} → {size.width} × {size.height} px
        </div>
      ) : null}
      {step ? (
        <div className="flex flex-col gap-[8px]" role="status">
          <Progress value={step.fraction} label={step.left === null ? 'Rechnet' : inWords(step.left)} />
          <Button size="sm" variant="quiet" onClick={() => running.current?.stop()}>
            Abbrechen
          </Button>
        </div>
      ) : (
        <Button size="sm" disabled={!bitmap || !room} onClick={() => void start()}>
          Vergrössern
        </Button>
      )}
      {bitmap && !room ? (
        <p className="m-0 text-small leading-[1.45] text-prose">
          Das Ergebnis wäre für dieses Gerät zu gross. {scale === 4 && fits(bitmap.width, bitmap.height, 2) ? 'Doppelt geht.' : 'Schneiden Sie zuerst einen Ausschnitt aus und übernehmen Sie ihn in die Sitzung.'}
        </p>
      ) : null}
      {failure ? <Notice tone="error">{failure}</Notice> : null}
      <p className="m-0 text-small leading-[1.45] text-prose">
        Rechnet auf diesem Gerät, das Ergebnis kommt als neues Bild in die Sitzung. Auf einem Handy oder ohne Grafikkarte kann es Minuten dauern. Was im Bild nicht zu erkennen ist, bleibt geraten.
      </p>
    </>
  )
}

export function FactsTool({ asset, images }: { asset: Asset; images: Asset[] }) {
  const [facts, setFacts] = useState<PhotoFacts | null>(null)
  const [note, setNote] = useState<{ text: string; failed?: boolean } | null>(null)
  useEffect(() => {
    setNote(null)
    setFacts(photoFacts(asset.bytes))
  }, [asset])
  const save = (what: Strip) => {
    try {
      saveBytes(stripPhoto(asset.bytes, what), asset.name, asset.mime)
      setNote({ text: what === 'all' ? 'Gespeichert, ohne jede Angabe.' : 'Gespeichert, ohne Standort.' })
    } catch (error) {
      setNote({ text: error instanceof Error ? error.message : String(error), failed: true })
    }
  }
  const saveMany = () => {
    const files: { name: string; data: Uint8Array }[] = []
    const left: string[] = []
    for (const one of images) {
      try {
        files.push({ name: one.name, data: stripPhoto(one.bytes, 'place') })
      } catch {
        left.push(one.name)
      }
    }
    if (files.length > 0) saveBytes(createZip(uniqueEntryNames(files)), 'Bilder-ohne-Standort.zip', 'application/zip')
    setNote({ text: `${files.length} ${files.length === 1 ? 'Bild' : 'Bilder'} ohne Standort gespeichert.${left.length ? ` Nicht dabei, weil Sondra ihre Angaben nicht kennt: ${left.join(', ')}.` : ''}`, failed: left.length > 0 })
  }
  if (!facts) return null
  const place = facts.place || facts.placeName
  const rows: [string, string][] = [
    ...(place ? ([['Standort', [facts.placeName, facts.place ? placeText(facts.place) : null].filter(Boolean).join(' · ')]] as [string, string][]) : []),
    ...(facts.taken ? ([['Aufgenommen', facts.taken]] as [string, string][]) : []),
    ...(facts.camera ? ([['Gerät', facts.camera]] as [string, string][]) : []),
    ...(facts.personal ? ([['Persönlich', 'Seriennummer oder Name']] as [string, string][]) : []),
  ]
  return (
    <>
      <ToolHeading title="Angaben im Foto" hint="Was die Datei ausser dem Bild noch verrät." />
      {rows.length > 0 ? (
        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-[12px] gap-y-[6px] rounded-nav bg-panel-soft px-[12px] py-[10px] text-small" data-photo-facts>
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-prose">{label}</dt>
              <dd className={`m-0 min-w-0 break-words text-ink ${label === 'Persönlich' ? '' : 'value'}`}>{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="m-0 text-small leading-[1.45] text-prose" data-photo-facts>
          {facts.format === null ? 'In dieser Art Datei kennt Sondra die Angaben nicht.' : facts.any ? 'Kein Standort und keine Kamera, nur technische Angaben.' : 'Nichts: kein Standort, keine Zeit, keine Kamera.'}
        </p>
      )}
      <div className="flex flex-col gap-[8px]">
        <Button size="sm" disabled={!place} onClick={() => save('place')}>
          Ohne Standort speichern
        </Button>
        {facts.format !== null && facts.format !== 'tiff' ? (
          <Button size="sm" variant="quiet" disabled={!facts.any && !place} onClick={() => save('all')}>
            Ohne alle Angaben speichern
          </Button>
        ) : null}
        {images.length > 1 ? (
          <Button size="sm" variant="quiet" onClick={saveMany}>
            Alle {images.length} ohne Standort als ZIP
          </Button>
        ) : null}
      </div>
      {note ? (
        <p role="status" className={`m-0 text-small leading-[1.45] ${note.failed ? 'font-semibold text-ink' : 'text-prose'}`}>
          {note.text}
        </p>
      ) : null}
      <p className="m-0 text-small leading-[1.45] text-prose">
        Das Bild selbst bleibt Punkt für Punkt gleich, Drehung und Farbprofil bleiben. Was Sie unter „Speichern“ neu schreiben, trägt ohnehin keine Angaben mehr.
      </p>
    </>
  )
}
