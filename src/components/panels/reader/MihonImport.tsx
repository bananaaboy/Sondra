/**
 * „Aus Mihon übernehmen“: the chapters Mihon knows as read become „gelesen“
 * here. The backup is found in the library's own folder (`autobackup/…`) or
 * picked as a file; it is read on this device and nothing leaves it.
 */

import { useRef, useState } from 'react'

import { backupPaths, backupProblem, parseBackup, standsFromBackup, type BackupResult } from '../../../lib/mihonBackup'
import { readStands, saveStands, type Library, type MangaRoot } from '../../../lib/manga'
import { Button } from '../../ui/primitives'

export function MihonImport({ root, library, onDone }: { root: MangaRoot; library: Library; onDone: () => void }) {
  const found = backupPaths(root.paths).slice(0, 3)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<BackupResult | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const picker = useRef<HTMLInputElement>(null)

  const run = async (read: () => Promise<Blob>) => {
    setBusy(true)
    setProblem(null)
    setResult(null)
    try {
      const bytes = new Uint8Array(await (await read()).arrayBuffer())
      const outcome = standsFromBackup(library, await parseBackup(bytes), readStands())
      if (outcome.marked > 0) {
        saveStands(outcome.stands)
        onDone()
      }
      setResult(outcome)
    } catch (error) {
      setProblem(backupProblem(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <details className="max-w-[44em] rounded-card ring-1 ring-inset ring-line">
      <summary className="press cursor-pointer rounded-card px-[16px] py-[12px] text-small font-medium text-ink">Aus Mihon übernehmen — was Sie dort gelesen haben</summary>
      <div className="flex flex-col gap-[12px] px-[16px] pb-[16px] text-small leading-[1.55] text-prose">
        <p className="m-0 max-w-none">
          Eine Sicherung von Mihon weiss, welche Kapitel Sie gelesen haben. Sondra markiert sie hier als „gelesen“ — Serien nach dem Titel, Kapitel nach Name oder Nummer. Was Sie hier schon gelesen
          haben, bleibt unberührt. Die Datei wird nur auf diesem Gerät gelesen.
        </p>
        {found.length > 0 ? (
          <div className="flex flex-col gap-[6px]">
            <p className="m-0 text-micro text-muted">In Ihrem Ordner gefunden (die neueste zuerst):</p>
            <div className="flex flex-wrap gap-[8px]">
              {found.map((path) => (
                <Button key={path} size="sm" variant="quiet" disabled={busy} onClick={() => void run(() => root.blob(path))}>
                  {path.split('/').pop()}
                </Button>
              ))}
            </div>
          </div>
        ) : (
          <p className="m-0 text-micro text-muted">Im Ordner liegt keine Sicherung (Mihon legt sie unter autobackup ab). Sie können eine Datei wählen.</p>
        )}
        <div>
          <input
            ref={picker}
            type="file"
            accept=".tachibk,.gz,.proto"
            className="hidden"
            aria-hidden
            tabIndex={-1}
            onChange={(event) => (event.target.files?.[0] && void run(async () => event.target.files![0]), (event.target.value = ''))}
          />
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => picker.current?.click()}>
            Sicherung wählen …
          </Button>
        </div>
        {busy ? (
          <p role="status" className="m-0">
            Liest die Sicherung …
          </p>
        ) : null}
        {result ? (
          <p role="status" className="m-0 text-ink">
            {result.marked > 0
              ? `${result.marked.toLocaleString('de-DE')} Kapitel als gelesen markiert, in ${result.matched} von ${result.inBackup} Serien der Sicherung, die in Ihrer Bibliothek liegen.`
              : result.matched === 0
                ? `Keine der ${result.inBackup} Serien der Sicherung liegt in dieser Bibliothek.`
                : `Die ${result.matched} passenden Serien haben hier schon alles, was die Sicherung als gelesen kennt.`}
          </p>
        ) : null}
        {problem ? (
          <p role="alert" className="m-0 font-medium text-ink">
            <span aria-hidden className="mr-[8px] inline-block size-[8px] rounded-pill align-middle ring-2 ring-inset ring-ink" />
            {problem}
          </p>
        ) : null}
        <p className="m-0 max-w-none text-micro leading-[1.5] text-muted">
          Das Format der Sicherung ist nach Mihons Quelltext umgesetzt, aber noch an keiner echten Sicherung geprüft. Erkennt Sondra Ihre nicht, steht das hier.
        </p>
      </div>
    </details>
  )
}
