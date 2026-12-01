/**
 * „Aus Google Drive lesen“ — the reader's second source, beside a folder on
 * this device. Three things on one block: what Sondra needs from Google (said
 * before anything is asked), the sign-in with its own read-only permission,
 * and a folder picker over Drive. How the files get into Drive (Mihon's sync,
 * Drive for desktop, an upload) is not Sondra's business; it reads the folder
 * that was chosen, the way it reads one on the device.
 *
 * The set-up guide is for whoever runs this copy of Sondra: Google wants a
 * project, a consent screen and two clients. It is shown open while nothing is
 * set up and folded away afterwards, with the values to copy.
 */

import { useCallback, useEffect, useRef, useState } from 'react'

import {
  cancelReadSignIn,
  connectRead,
  disconnectRead,
  findFolders,
  listChildren,
  ownReadClient,
  readClientId,
  readRedirectUri,
  READ_IN_APP,
  readProblem,
  reconnectRead,
  refreshReadStatus,
  rememberedDriveFolder,
  setOwnReadClient,
  sharedFolders,
  useDriveRead,
  type DriveEntry,
  type DriveFolderChoice,
} from '../../../lib/driveRead'
import { Button, TextInput } from '../../ui/primitives'

export function CopyValue({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-[8px] gap-y-[4px]">
      <span className="text-micro text-muted">{label}</span>
      <code className="value min-w-0 break-all rounded-nav bg-raised px-[8px] py-[4px] text-micro text-ink ring-1 ring-inset ring-line">{value}</code>
      <button
        type="button"
        className="press rounded-nav px-[8px] py-[4px] text-micro font-medium text-ink underline decoration-rule hover:decoration-ink"
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(() => {
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1500)
          })
        }}
      >
        {copied ? 'Kopiert' : 'Kopieren'}
      </button>
    </div>
  )
}

/** What Sondra asks Google for, in the words Google will show, and what it does not do. */
function Needs({ folded }: { folded: boolean }) {
  const list = (
    <ul className="m-0 flex list-none flex-col gap-[4px] p-0 text-small leading-[1.55] text-prose">
      <li className="max-w-none">
        <span className="font-medium text-ink">Eine Erlaubnis nur zum Lesen:</span> „Dateien in Google Drive ansehen und herunterladen“. Sondra ändert, verschiebt oder löscht dort nichts und lädt
        nichts hoch.
      </li>
      <li className="max-w-none">
        <span className="font-medium text-ink">Eine eigene Anmeldung,</span> getrennt von „Drive“ in der Kopfzeile. Die speichert nur, was Sondra selbst ablegt, und bleibt, wie sie ist.
      </li>
      <li className="max-w-none">
        <span className="font-medium text-ink">Die Kapitel müssen in Ihrem Drive liegen.</span> Wie sie dorthin kommen — Mihon, ein Sync-Programm, Drive für Desktop —, richten Sie dort ein; Sondra
        findet sie danach im Ordner.
      </li>
    </ul>
  )
  // Once connected the answer is known; it stays one click away.
  if (folded) {
    return (
      <details className="rounded-nav ring-1 ring-inset ring-line">
        <summary className="press cursor-pointer rounded-nav px-[12px] py-[10px] text-small font-medium text-ink">Was Sondra dafür braucht</summary>
        <div className="px-[12px] pb-[12px]">{list}</div>
      </details>
    )
  }
  return (
    <div className="flex flex-col gap-[6px]">
      <h4 className="m-0 text-small font-semibold text-ink">Was Sondra dafür braucht</h4>
      {list}
    </div>
  )
}

/** Google's set-up, step by step, with the values to paste. */
function Guide({ open }: { open: boolean }) {
  const origin = typeof location === 'undefined' ? '' : location.origin
  return (
    <details open={open} className="rounded-nav ring-1 ring-inset ring-line">
      <summary className="press cursor-pointer rounded-nav px-[12px] py-[10px] text-small font-medium text-ink">Einrichten (einmalig, in der Google Cloud Console)</summary>
      <div className="flex flex-col gap-[12px] px-[12px] pb-[14px] text-small leading-[1.55] text-prose">
        <p className="m-0 max-w-none">
          Google gibt Lesezugriff auf alle Dateien nur an Programme, die ein Google-Projekt dafür haben. Das ist ein einmaliger Weg über die{' '}
          <a className="text-ink underline decoration-rule hover:decoration-ink" href="https://console.cloud.google.com/" target="_blank" rel="noreferrer">
            Google Cloud Console
          </a>
          ; er kostet nichts.
        </p>
        <ol className="m-0 flex list-decimal flex-col gap-[8px] pl-[20px]">
          <li className="max-w-none">
            <span className="font-medium text-ink">Projekt:</span> ein neues anlegen (oder das von Sondras Drive nehmen) und unter „APIs und Dienste → Bibliothek“ die{' '}
            <span className="font-medium text-ink">Google Drive API</span> aktivieren.
          </li>
          <li className="max-w-none">
            <span className="font-medium text-ink">Zustimmungsbildschirm</span> („Google Auth Platform“): Typ „Extern“, Name „Sondra“. Bei „Bereiche“{' '}
            <code className="value">…/auth/drive.readonly</code> hinzufügen. Zwei Wege:
            <ul className="mt-[4px] flex list-disc flex-col gap-[4px] pl-[20px]">
              <li className="max-w-none">
                <span className="font-medium text-ink">Test:</span> Ihr Konto unter „Testnutzer“ eintragen. Einfach, aber Google lässt die Anmeldung dann nach 7 Tagen ablaufen.
              </li>
              <li className="max-w-none">
                <span className="font-medium text-ink">In Produktion:</span> kein Ablauf. Solange Google die App nicht geprüft hat, zeigt es „Nicht bestätigt“ (Erweitert → Weiter) und lässt bis zu 100
                Konten zu.
              </li>
            </ul>
          </li>
          <li className="max-w-none">
            <span className="font-medium text-ink">Client „Webanwendung“</span> (für die Website) unter „Clients“ anlegen, mit diesen beiden Werten:
            <div className="mt-[6px] flex flex-col gap-[6px]">
              <CopyValue label="Autorisierter JavaScript-Ursprung" value={origin} />
              <CopyValue label="Autorisierte Weiterleitungs-URI" value={readRedirectUri()} />
            </div>
          </li>
          <li className="max-w-none">
            <span className="font-medium text-ink">Client „Desktop-App“</span> (für die Windows-App): Typ „Desktop-App“, keine weiteren Angaben.
          </li>
          <li className="max-w-none">
            <span className="font-medium text-ink">Eintragen:</span> die Werte der Clients gehören <em>nicht</em> in dieses Feld, sondern in die Bereitstellung —
            <ul className="mt-[4px] flex list-disc flex-col gap-[4px] pl-[20px]">
              <li className="max-w-none">
                Website (Vercel → Environment Variables): <code className="value">GOOGLE_READ_CLIENT_ID</code> und <code className="value">GOOGLE_READ_CLIENT_SECRET</code> des Web-Clients, dann neu
                bereitstellen.
              </li>
              <li className="max-w-none">
                Windows-App (GitHub → Variables/Secrets): <code className="value">GOOGLE_READ_CLIENT_ID</code> (Variable) und <code className="value">GOOGLE_READ_CLIENT_SECRET</code> (Secret) des
                Desktop-Clients; sie wirken ab dem nächsten Bau.
              </li>
              <li className="max-w-none">Das Secret des Web-Clients bleibt auf dem Server; die Seite bekommt nur die Client-ID.</li>
            </ul>
          </li>
        </ol>
      </div>
    </details>
  )
}

/** A client of one's own, for a copy of Sondra that was built without the reader's client. */
function OwnClient() {
  const [value, setValue] = useState(ownReadClient())
  const [saved, setSaved] = useState(false)
  if (READ_IN_APP) return null
  return (
    <details className="rounded-nav ring-1 ring-inset ring-line">
      <summary className="press cursor-pointer rounded-nav px-[12px] py-[10px] text-small font-medium text-ink">Eigene Client-ID eintragen</summary>
      <div className="flex flex-col gap-[8px] px-[12px] pb-[14px] text-small leading-[1.55] text-prose">
        <p className="m-0 max-w-none">
          Nur für diesen Browser: die Client-ID eines „Webanwendung“-Clients aus Ihrem eigenen Google-Projekt (Schritt 3 oben). Ohne Server-Secret gilt die Anmeldung eine Stunde, danach melden Sie
          sich mit einem Klick neu an.
        </p>
        <div className="flex flex-wrap items-center gap-[8px]">
          <TextInput
            aria-label="Client-ID"
            className="min-w-[240px] flex-1"
            placeholder="123456789-abc.apps.googleusercontent.com"
            autoComplete="off"
            spellCheck={false}
            value={value}
            onChange={(event) => (setValue(event.target.value), setSaved(false))}
          />
          <Button
            size="sm"
            variant="quiet"
            onClick={() => {
              setOwnReadClient(value)
              setSaved(true)
            }}
          >
            Übernehmen
          </Button>
        </div>
        {saved ? (
          <p className="m-0 text-micro text-muted" role="status">
            {value.trim() ? 'Gespeichert. Jetzt verbinden.' : 'Entfernt.'}
          </p>
        ) : null}
      </div>
    </details>
  )
}

const MIHON_NAMES = ['Mihon', 'Tachiyomi', 'Komikku', 'Manga', 'Manhwa']
/** A folder with these inside is what Mihon wrote. */
const looksLikeMihon = (children: DriveEntry[]) => children.some((child) => child.folder && /^(downloads|local)$/i.test(child.name))

/** The folder picker over Drive: where to start, down into folders, „Diesen Ordner lesen“. */
function DrivePicker({ busy, onPick }: { busy: boolean; onPick: (folder: DriveFolderChoice) => void }) {
  const [trail, setTrail] = useState<DriveFolderChoice[]>([{ id: 'root', name: 'Meine Ablage' }])
  const [children, setChildren] = useState<DriveEntry[] | null>(null)
  const [suggested, setSuggested] = useState<DriveEntry[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const here = trail[trail.length - 1]

  useEffect(() => {
    const control = new AbortController()
    setChildren(null)
    setProblem(null)
    listChildren(here.id, control.signal).then(
      (list) => setChildren(list),
      (error) => {
        if ((error as Error)?.name !== 'AbortError') setProblem(readProblem(error))
      },
    )
    return () => control.abort()
  }, [here.id])

  // Where Mihon's folder probably is, offered before anything is browsed.
  useEffect(() => {
    if (trail.length !== 1) return
    const control = new AbortController()
    void Promise.all([findFolders(MIHON_NAMES, control.signal).catch(() => []), sharedFolders(control.signal).catch(() => [])]).then(([found, shared]) => {
      const seen = new Set<string>()
      setSuggested(
        [...found, ...shared.filter((entry) => MIHON_NAMES.some((name) => entry.name.toLowerCase().includes(name.toLowerCase())))]
          .filter((entry) => !seen.has(entry.id) && !!seen.add(entry.id))
          .slice(0, 8),
      )
    })
    return () => control.abort()
  }, [trail.length])

  const folders = (children ?? []).filter((entry) => entry.folder).sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }))
  const files = (children ?? []).filter((entry) => !entry.folder).length
  // What is listed below anyway needs no second button.
  const suggestions = suggested.filter((entry) => !folders.some((folder) => folder.id === entry.id))

  return (
    <div className="flex flex-col gap-[10px]">
      <nav aria-label="Ordner in Drive" className="flex flex-wrap items-center gap-x-[4px] gap-y-[2px] text-small">
        {trail.map((step, index) => (
          <span key={step.id} className="flex items-center gap-[4px]">
            {index > 0 ? (
              <span aria-hidden className="text-muted">
                /
              </span>
            ) : null}
            {index === trail.length - 1 ? (
              <span className="font-semibold text-ink">{step.name}</span>
            ) : (
              <button type="button" className="press rounded-nav px-[4px] text-prose underline decoration-rule hover:decoration-ink" onClick={() => setTrail(trail.slice(0, index + 1))}>
                {step.name}
              </button>
            )}
          </span>
        ))}
      </nav>

      {trail.length === 1 && suggestions.length > 0 ? (
        <div className="flex flex-col gap-[6px]">
          <p className="m-0 text-micro text-muted">Gefunden — das könnte Ihr Mihon-Ordner sein:</p>
          <div className="flex flex-wrap gap-[6px]">
            {suggestions.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className="press rounded-pill bg-raised px-[12px] py-[6px] text-small text-ink ring-1 ring-inset ring-rule hover:bg-panel-soft"
                onClick={() => setTrail([...trail, { id: entry.id, name: entry.name }])}
              >
                {entry.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {problem ? (
        <p role="alert" className="m-0 text-small font-medium text-ink">
          <span aria-hidden className="mr-[8px] inline-block size-[8px] rounded-pill align-middle ring-2 ring-inset ring-ink" />
          {problem}
        </p>
      ) : children === null ? (
        <p role="status" className="m-0 text-small text-prose">
          Liest „{here.name}“ …
        </p>
      ) : (
        <>
          {looksLikeMihon(children) ? (
            <p className="m-0 text-small text-prose">
              Das sieht nach einem Mihon-Ordner aus: <span className="font-medium text-ink">downloads</span> und <span className="font-medium text-ink">local</span> sind darin.
            </p>
          ) : null}
          {folders.length === 0 ? (
            <p className="m-0 text-small text-muted">
              Keine Unterordner
              {files > 0 ? `, ${files} ${files === 1 ? 'Datei' : 'Dateien'}` : ''}.
            </p>
          ) : (
            <ul className="m-0 flex max-h-[260px] list-none flex-col overflow-y-auto p-0">
              {folders.map((entry) => (
                <li key={entry.id} className="max-w-none border-b border-line">
                  <button
                    type="button"
                    className="press flex w-full min-w-0 items-center gap-[8px] px-[4px] py-[8px] text-left text-small text-ink hover:bg-panel-soft"
                    onClick={() => setTrail([...trail, { id: entry.id, name: entry.name }])}
                  >
                    <span aria-hidden className="text-muted">
                      ▸
                    </span>
                    <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <div className="flex flex-wrap items-center gap-[8px]">
        <Button disabled={busy || here.id === 'root'} onClick={() => onPick(here)}>
          „{here.name}“ lesen
        </Button>
        {here.id === 'root' ? <span className="text-micro text-muted">Wählen Sie zuerst den Ordner, der Ihre Mangas enthält.</span> : null}
      </div>
    </div>
  )
}

/**
 * The block in the reader's empty state. `onPick` reads the chosen folder and
 * answers when it is done; the panel shows the progress.
 */
export function DriveSource({ busy, onPick }: { busy: boolean; onPick: (folder: DriveFolderChoice) => void }) {
  const read = useDriveRead()
  const remembered = rememberedDriveFolder()
  const [choosing, setChoosing] = useState(false)
  const tried = useRef(false)

  const reconnect = useCallback(async () => {
    await refreshReadStatus()
    if (useDriveRead.getState().linked) await reconnectRead()
  }, [])
  useEffect(() => {
    if (tried.current) return
    tried.current = true
    void reconnect()
  }, [reconnect])

  const configured = read.configured && (READ_IN_APP || readClientId() !== '')

  return (
    <section aria-label="Aus Google Drive lesen" className="flex min-w-0 flex-col gap-[14px] rounded-card bg-panel-soft p-[16px]">
      <div className="flex flex-col gap-[2px]">
        <h3 className="m-0 text-body font-semibold text-ink">Aus Google Drive lesen</h3>
        <p className="m-0 text-small leading-[1.55] text-prose">Liegen Ihre Kapitel in Drive, liest Sondra sie von dort — Seite für Seite, ohne den Ordner zu laden.</p>
      </div>

      <Needs folded={configured && read.connected} />

      {read.problem ? (
        <p role="alert" className="m-0 text-small font-medium text-ink">
          <span aria-hidden className="mr-[8px] inline-block size-[8px] rounded-pill align-middle ring-2 ring-inset ring-ink" />
          {read.problem}
        </p>
      ) : null}

      {!configured ? (
        <p className="m-0 text-small leading-[1.55] text-prose">
          <span className="font-medium text-ink">Hier ist der Lesezugang noch nicht eingerichtet.</span> Dafür braucht Sondra ein Google-Projekt — die Anleitung unten führt hindurch.
        </p>
      ) : read.connected ? (
        <>
          <div className="flex flex-wrap items-center gap-[8px]">
            <span className="flex items-center gap-[8px] text-small text-ink">
              <span aria-hidden className="inline-block size-[8px] rounded-pill bg-ink" />
              Mit Drive verbunden (nur lesen)
            </span>
            <Button size="sm" variant="ghost" onClick={() => void disconnectRead()}>
              Trennen
            </Button>
          </div>
          {remembered && !choosing ? (
            <div className="flex flex-wrap items-center gap-[8px]">
              <Button disabled={busy} onClick={() => onPick(remembered)}>
                „{remembered.name}“ aus Drive öffnen
              </Button>
              <Button variant="quiet" disabled={busy} onClick={() => setChoosing(true)}>
                Anderen Ordner wählen
              </Button>
            </div>
          ) : (
            <DrivePicker busy={busy} onPick={onPick} />
          )}
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-[8px]">
          {read.signingIn ? (
            <>
              <Button disabled>Wartet auf Google …</Button>
              <Button variant="quiet" onClick={cancelReadSignIn}>
                Abbrechen
              </Button>
            </>
          ) : (
            <Button onClick={() => void connectRead()}>Mit Drive verbinden</Button>
          )}
          {read.linked && !read.signingIn ? <span className="text-micro text-muted">Die Anmeldung ist abgelaufen oder wurde zurückgezogen.</span> : null}
        </div>
      )}

      {configured && !read.lasting && !read.connected ? <p className="m-0 text-micro leading-[1.5] text-muted">Die Anmeldung gilt hier eine Stunde; danach genügt ein Klick.</p> : null}

      <Guide open={!configured} />
      <OwnClient />
    </section>
  )
}
