/**
 * Mirroring an Android phone: its screen in a window of its own, with its
 * sound, and this computer's keyboard and mouse wired to it.
 *
 * What scrcpy does, without installing anything and with the explaining done
 * on the page: five steps to get a phone ready, one button to connect, then a
 * block of the tab, and on a button a window of its own. The technical side is
 * `lib/phoneMirror.ts`, the view and the window of its own are `phone/MirrorView.tsx`; this file is
 * the page around them — the steps, the state of the connection, the help.
 */

import { useEffect, useMemo, useRef, useState } from 'react'

import { saveBytes } from '../../lib/download'
import {
  mirrorSupport,
  startMirror,
  MirrorError,
  type MirrorFailure,
  type MirrorQuality,
  type MirrorSession,
  type MirrorStep,
} from '../../lib/phoneMirror'
import { Button, Notice, Reveal, Select, Toggle } from '../ui/primitives'
import { MirrorView } from './phone/MirrorView'
import { ToolHead } from '../PageHead'
import { ShapeLoader, ShapeMark } from '../ShapeArt'
import { shapePath, type ShapeName } from '../../lib/shapes'

const SETTINGS_KEY = 'sondra:spiegeln'

interface Settings {
  quality: MirrorQuality
  sound: boolean
}

function rememberedSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null')
    if (saved && typeof saved === 'object') return { quality: saved.quality === 'sharp' ? 'sharp' : 'smooth', sound: saved.sound !== false }
    // The first fassung stored just the word.
    if (localStorage.getItem(SETTINGS_KEY) === 'sharp') return { quality: 'sharp', sound: true }
  } catch {
    /* only a preference */
  }
  return { quality: 'smooth', sound: true }
}

const STEPS: Array<{ title: string; text: string; where: 'Am Handy' | 'Hier' }> = [
  {
    where: 'Am Handy',
    title: 'Entwickleroptionen einschalten',
    text: 'Einstellungen → „Über das Telefon“ → siebenmal auf „Build-Nummer“ tippen (bei Samsung unter „Softwareinformationen“). Das Handy meldet: „Sie sind jetzt Entwickler“.',
  },
  {
    where: 'Am Handy',
    title: 'USB-Debugging einschalten',
    text: 'Einstellungen → System → Entwickleroptionen → „USB-Debugging“. Ohne diesen Schalter sieht der Browser das Handy nicht.',
  },
  {
    where: 'Am Handy',
    title: 'Mit einem Datenkabel anschliessen',
    text: 'Ein reines Ladekabel überträgt keine Daten. Fragt das Handy nach dem USB-Modus, wählen Sie „Dateien übertragen“.',
  },
  { where: 'Hier', title: 'Auf „Handy verbinden“ klicken', text: 'Der Browser zeigt eine Liste. Wählen Sie Ihr Handy und klicken Sie auf „Verbinden“.' },
  {
    where: 'Am Handy',
    title: 'Zulassen',
    text: 'Das Handy fragt „USB-Debugging zulassen?“. Haken bei „Immer von diesem Computer zulassen“ setzen, dann „Zulassen“. Danach erscheint das Fenster mit dem Bild.',
  },
]

/** How far the connection has come, as the number of steps that are done. */
const DONE_AFTER: Record<MirrorStep, number> = { select: 3, connect: 4, allow: 4, push: 5, start: 5 }

const STEP_TEXT: Record<MirrorStep, string> = {
  select: 'Wählen Sie Ihr Handy in der Liste des Browsers',
  connect: 'Verbindung zum Handy wird aufgebaut',
  allow: 'Tippen Sie jetzt am Handy auf „Zulassen“',
  push: 'Das Programm für das Bild wird aufs Handy gelegt',
  start: 'Das Bild wird gestartet',
}

const FAILURE_TEXT: Record<MirrorFailure, string> = {
  cancelled: 'Es wurde kein Handy gewählt. Klicken Sie noch einmal auf „Handy verbinden“.',
  busy: 'Ein anderes Programm benutzt das Handy gerade. Beenden Sie adb, Android Studio, scrcpy und Programme des Herstellers (etwa Smart Switch), ziehen Sie das Kabel einmal ab und versuchen Sie es noch einmal.',
  refused: 'Das Handy hat den Computer nicht zugelassen. Stecken Sie das Kabel neu ein, klicken Sie auf „Handy verbinden“ und tippen Sie am Handy auf „Zulassen“.',
  server: 'Das Handy hat das Bild nicht gestartet. Möglich ist ein sehr altes Android (gebraucht wird Android 5 oder neuer) oder ein gesperrter Bildschirm: entsperren Sie das Handy und versuchen Sie es noch einmal.',
  'server-file': 'Die mitgelieferte Datei für das Handy ist beschädigt. Laden Sie Sondra neu; bleibt es so, melden Sie es bitte.',
  unknown: 'Die Verbindung ist fehlgeschlagen. Prüfen Sie Kabel und USB-Debugging und versuchen Sie es noch einmal.',
}

const UNSUPPORTED_TEXT = {
  'android-app': 'Diese Funktion gibt es in der Android-App nicht: ein Handy kann hier kein anderes Handy spiegeln. Öffnen Sie Sondra an einem Computer.',
  'no-usb': 'Dieser Browser kann kein Handy über USB ansprechen. Öffnen Sie Sondra in Edge oder Chrome am Computer oder in der Windows-App.',
  'no-video': 'Dieser Browser kann das Bild des Handys nicht entschlüsseln. Aktualisieren Sie Edge oder Chrome und versuchen Sie es noch einmal.',
} as const

/* -- pieces ------------------------------------------------------------------------------------- */

/** A computer and a phone, and the cable between them: what the page does, in one picture. */
function Illustration() {
  // Computer and phone each on their shape, the cable between them (redrawn in the shapes, 1.3.16).
  return (
    <div role="img" aria-label="Ein Computer, ein Handy und das Kabel dazwischen" className="relative flex items-center justify-between py-[6px]">
      <svg aria-hidden viewBox="0 0 100 40" preserveAspectRatio="none" className="absolute inset-x-[30%] top-1/2 h-[40px] w-[40%] -translate-y-1/2 text-ink" fill="none">
        <path d="M0 14C30 14 24 34 50 34S72 12 100 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="1 7" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="relative grid size-[150px] place-items-center">
        <span className="absolute inset-0 rotate-[8deg] bg-canvas" style={{ clipPath: shapePath('clover') }} />
        <span className="absolute size-[72%] rotate-[-10deg] bg-panel-strong" style={{ clipPath: shapePath('cookie9') }} />
        <span className="absolute size-[52%] bg-ink" style={{ clipPath: shapePath('squircle') }} />
        <svg viewBox="0 0 24 24" className="relative size-[24%] text-on-ink" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 5h18v11H3zM8.5 19.5h7M12 16v3.5" />
        </svg>
      </span>
      <span className="relative grid size-[112px] place-items-center">
        <span className="absolute inset-0 rotate-[-6deg] bg-canvas" style={{ clipPath: shapePath('gem') }} />
        <span className="absolute size-[72%] rotate-[14deg] bg-panel-strong" style={{ clipPath: shapePath('burst') }} />
        <span className="absolute size-[52%] bg-ink" style={{ clipPath: shapePath('cookie4') }} />
        <svg viewBox="0 0 24 24" className="relative size-[26%] text-on-ink" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M7.5 3h9v18h-9zM11 18h2" />
        </svg>
      </span>
    </div>
  )
}

function Check() {
  return (
    <svg viewBox="0 0 16 16" className="h-[14px] w-[14px]" fill="none" aria-hidden>
      <path d="M3.5 8.4l3 3 6-6.4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

const STEP_SHAPES: ShapeName[] = ['cookie9', 'clover', 'cookie5', 'gem', 'burst']

function Steps({ done, active }: { done: number; active: number | null }) {
  return (
    <ol className="flex flex-col">
      {STEPS.map((step, index) => {
        const finished = index < done
        const current = index === active
        return (
          <li key={step.title} className="grid grid-cols-[44px_minmax(0,1fr)] gap-x-[16px] border-t border-line py-[16px] first:border-t-0 first:pt-0">
            <span
              aria-hidden
              className={`value relative grid size-[44px] place-items-center text-body font-semibold transition-colors duration-[var(--dur-base)] ${finished || current ? 'text-on-ink' : 'text-ink'}`}
            >
              {/* Each step has its shape; the one it is at turns to ink, a finished one opens into a flower. */}
              <span
                className={`shape-morph absolute inset-0 ${finished || current ? 'bg-ink' : 'bg-panel-mid'} ${current ? 'rotate-[30deg] scale-[1.08]' : ''}`}
                style={{ clipPath: shapePath(finished ? 'flower' : STEP_SHAPES[index % STEP_SHAPES.length]) }}
              />
              <span className="relative">{finished ? <Check /> : index + 1}</span>
            </span>
            <div className="min-w-0">
              <p className="flex flex-wrap items-baseline gap-x-[10px] text-body font-semibold leading-[1.35] text-ink">
                {step.title}
                <span className="text-micro font-normal text-muted">{step.where}</span>
              </p>
              <p className="mt-[4px] max-w-[60ch] text-small leading-[1.55] text-prose">{step.text}</p>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function Help() {
  return (
    <ul className="flex max-w-[68ch] flex-col gap-[10px] text-small leading-[1.55] text-prose">
      <li>
        <span className="font-semibold text-ink">Das Handy steht nicht in der Liste.</span> Anderes Kabel und anderen USB-Anschluss
        versuchen, USB-Debugging prüfen, das Handy entsperren.
      </li>
      <li>
        <span className="font-semibold text-ink">„Ein anderes Programm benutzt das Handy“.</span> Es kann nur ein Programm zugleich auf das Handy
        zugreifen. Beenden Sie adb, Android Studio, scrcpy und Programme des Herstellers. Wer adb benutzt, gibt in der Konsole{' '}
        <code className="value">adb kill-server</code> ein.
      </li>
      <li>
        <span className="font-semibold text-ink">Windows gibt das Handy nicht frei.</span> Hier hilft meist der USB-Treiber des
        Herstellers (oder der „Google USB Driver“). Das ist ein Erfahrungswert, kein Teil der Anleitung des Browsers.
      </li>
      <li>
        <span className="font-semibold text-ink">Die Tasten schreiben falsche Buchstaben (y und z vertauscht).</span> Das Handy behandelt Sondra als
        USB-Tastatur und wendet sein eigenes Tastaturlayout an. Einstellungen → System → Tastatur → Physische Tastatur → Layout „Deutsch“ wählen.
      </li>
      <li>
        <span className="font-semibold text-ink">Kein Ton.</span> Den Ton gibt es ab Android 11. Das Handy selbst bleibt dabei stumm, solange es
        auf den Computer überträgt.
      </li>
      <li>
        <span className="font-semibold text-ink">Das Bild bleibt schwarz.</span> Banking-Apps und andere geschützte Fenster erlauben keine
        Aufnahme; Android zeigt sie hier schwarz. Das ist keine Störung.
      </li>
      <li>
        <span className="font-semibold text-ink">Der Zulassen-Dialog kommt nicht.</span> Ziehen Sie das Kabel ab, wählen Sie in den
        Entwickleroptionen „USB-Debugging-Autorisierungen widerrufen“ und verbinden Sie noch einmal.
      </li>
    </ul>
  )
}

const CONTROLS: Array<[string, string]> = [
  ['Klicken, Ziehen, Mausrad', 'tippen, wischen, scrollen'],
  ['Rechtsklick', 'Zurück'],
  ['Mittelklick', 'Start'],
  ['Tastatur', 'ins Fenster klicken, dann geht jede Taste ans Handy'],
  ['Strg + Alt + Esc', 'gibt die Tastatur an die Seite zurück'],
]

type Stage = { kind: 'idle' } | { kind: 'working'; step: MirrorStep } | { kind: 'running'; name: string }

/**
 * The tests of this tool bring a phone of their own: there is no ADB device in
 * a test run. A page sets this before it loads; nothing sets it otherwise.
 */
type Starter = typeof startMirror
const testStarter = (): Starter | undefined => (globalThis as { __sondraMirrorTest?: Starter }).__sondraMirrorTest

export function PhoneMirrorPanel() {
  const support = useRef(mirrorSupport()).current
  // One canvas for the whole life of the page: the decoder draws on it, and the
  // window — in the page or of its own — only holds it.
  const canvas = useMemo(() => document.createElement('canvas'), [])
  const sessionRef = useRef<MirrorSession | null>(null)
  const abortRef = useRef<(() => void) | null>(null)
  const [stage, setStage] = useState<Stage>({ kind: 'idle' })
  const [settings, setSettings] = useState(rememberedSettings)
  const [failure, setFailure] = useState<{ failure: MirrorFailure; detail: string } | null>(null)
  const [ended, setEnded] = useState<string | null>(null)
  const [shape, setShape] = useState({ width: 9, height: 16 })
  const [keyboard, setKeyboard] = useState<'uhid' | 'sdk'>('uhid')
  const [audio, setAudio] = useState<'on' | 'off' | 'unavailable'>('off')
  const [muted, setMuted] = useState(false)
  const [inOwnWindow, setInOwnWindow] = useState(false)

  // Leaving the tool lets go of the phone: the cable is the phone's, not ours.
  useEffect(
    () => () => {
      const session = sessionRef.current
      sessionRef.current = null
      void session?.stop()
      abortRef.current?.()
    },
    [],
  )

  const update = (next: Partial<Settings>) => {
    const merged = { ...settings, ...next }
    setSettings(merged)
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged))
    } catch {
      /* only a preference */
    }
  }

  const connect = async () => {
    setFailure(null)
    setEnded(null)
    setStage({ kind: 'working', step: 'select' })
    try {
      // Straight from the click: the browser opens its picker only then.
      const session = await (testStarter() ?? startMirror)({
        canvas,
        quality: settings.quality,
        sound: settings.sound,
        onStep: (step) => setStage({ kind: 'working', step }),
        onAbort: (abort) => {
          abortRef.current = abort
        },
      })
      abortRef.current = null
      sessionRef.current = session
      setShape(session.size)
      setKeyboard(session.keyboard)
      setAudio(session.audio)
      setMuted(false)
      session.onSize(setShape)
      session.onKeyboard(setKeyboard)
      session.onAudio(setAudio)
      setStage({ kind: 'running', name: session.deviceName })
      void session.closed.then((reason) => {
        if (sessionRef.current !== session) return
        sessionRef.current = null
        void session.stop()
        setEnded(reason)
        setStage({ kind: 'idle' })
      })
    } catch (error) {
      abortRef.current = null
      const known = error instanceof MirrorError ? error : new MirrorError('unknown', String(error))
      setFailure({ failure: known.failure, detail: known.detail })
      setStage({ kind: 'idle' })
    }
  }

  const stop = async () => {
    const session = sessionRef.current
    sessionRef.current = null
    setStage({ kind: 'idle' })
    await session?.stop()
  }

  const shoot = async () => {
    const blob = await sessionRef.current?.screenshot()
    if (!blob) return
    const now = new Date()
    const pad = (value: number) => String(value).padStart(2, '0')
    saveBytes(blob, `Handy ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}.png`, 'image/png')
  }

  const running = stage.kind === 'running'
  const working = stage.kind === 'working'

  return (
    <div className="flex flex-col gap-[24px]">
      <ToolHead panel="phone" title="Handy spiegeln" line="Der Bildschirm Ihres Android-Handys hier, mit Ton; Maus und Tastatur dieses Computers steuern es. Das Bild läuft nur über das USB-Kabel, nichts wird hochgeladen." />
      {!support.ok ? (
        <div>
          <Notice tone="warn" title="Hier nicht möglich">
            {UNSUPPORTED_TEXT[support.why]}
          </Notice>
        </div>
      ) : (
        <>
          <div className={`grid gap-[32px] lg:gap-[48px] ${running ? 'lg:grid-cols-[minmax(0,1fr)_auto]' : 'lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]'}`}>
            <div className="min-w-0">
              {running ? (
                <div className="rounded-card bg-panel-soft p-[20px] ring-1 ring-inset ring-line/70">
                  <p className="flex items-center gap-[10px] text-body font-semibold text-ink" role="status">
                    <ShapeMark shape="flower" tint="bg-ink" className="size-[16px]" />
                    Verbunden mit {stage.name}
                  </p>
                  <p className="mt-[8px] max-w-[56ch] text-small leading-[1.55] text-prose">
                    {inOwnWindow
                      ? 'Das Handy steht in einem eigenen Fenster: Sie können es überall auf dem Bildschirm hinstellen, auch auf einen zweiten Bildschirm. Schließen Sie das Fenster, kommt das Handy zurück in diese Seite.'
                      : 'Das Handy steht hier in der Seite. Soll es frei auf dem Bildschirm stehen, öffnen Sie es über das Symbol oben im Handy-Block in einem eigenen Fenster.'}
                  </p>
                  <dl className="mt-[16px] grid max-w-[560px] grid-cols-[minmax(0,180px)_1fr] gap-x-[16px] gap-y-[8px] border-t border-line pt-[16px] text-small">
                    {CONTROLS.map(([what, does]) => (
                      <div key={what} className="contents">
                        <dt className="font-semibold text-ink">{what}</dt>
                        <dd className="text-prose">{does}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-[16px] max-w-[56ch] text-small leading-[1.55] text-muted">
                    {keyboard === 'uhid'
                      ? 'Die Tastatur ist als USB-Tastatur am Handy angemeldet (UHID, wie scrcpy --keyboard=uhid): Tastenkombinationen und gehaltene Tasten gehen wie an einer echten Tastatur.'
                      : 'Das Handy hat die USB-Tastatur abgelehnt; Buchstaben und die wichtigsten Tasten gehen als Eingabe durch, Tastenkombinationen nicht.'}
                    {audio === 'unavailable' ? ' Ton gibt es erst ab Android 11.' : ''}
                  </p>
                  <div className="mt-[20px] flex flex-wrap gap-[8px]">
                    <Button size="sm" onClick={() => void stop()}>
                      Beenden
                    </Button>
                  </div>
                </div>
              ) : (
                <Steps done={working ? DONE_AFTER[stage.step] : 0} active={working ? DONE_AFTER[stage.step] : null} />
              )}
            </div>

            {/* While the phone is connected it stands where this card stood. */}
            {running ? (
              <MirrorView
                canvas={canvas}
                session={sessionRef.current}
                name={stage.name}
                shape={shape}
                keyboard={keyboard}
                audio={audio}
                muted={muted}
                onMuted={(value) => {
                  setMuted(value)
                  sessionRef.current?.setMuted(value)
                }}
                onStop={() => void stop()}
                onShot={() => void shoot()}
                onOwnWindow={setInOwnWindow}
              />
            ) : (
            <aside className="flex min-w-0 flex-col gap-[20px] self-start rounded-card bg-panel-soft p-[24px] ring-1 ring-inset ring-line/70 lg:mt-[8px]">
              <Illustration />
              <div className="flex flex-col gap-[12px]">
                <Button onClick={() => void connect()} disabled={working || running} className="w-full">
                  {running ? 'Verbunden' : working ? 'Wird verbunden …' : 'Handy verbinden'}
                </Button>
                {working ? (
                  <div className="flex items-center justify-between gap-[12px]" role="status">
                    <p className="flex min-w-0 items-center gap-[12px] text-small leading-[1.45] text-ink">
                      <ShapeLoader size={28} />
                      {STEP_TEXT[stage.step]}
                    </p>
                    <Button variant="ghost" size="sm" onClick={() => abortRef.current?.()}>
                      Abbrechen
                    </Button>
                  </div>
                ) : null}
              </div>
              <div className="grid gap-[14px] border-t border-line pt-[16px]">
                <Toggle
                  label="Ton übertragen"
                  hint="Ab Android 11. Das Handy bleibt dann stumm."
                  checked={settings.sound}
                  onChange={(value) => update({ sound: value })}
                />
                <label className="flex flex-col gap-[6px] text-small text-ink">
                  Bildqualität
                  <Select value={settings.quality} disabled={working || running} onChange={(event) => update({ quality: event.target.value === 'sharp' ? 'sharp' : 'smooth' })}>
                    <option value="smooth">Flüssig · empfohlen</option>
                    <option value="sharp">Scharf · Originalgröße, mehr Last</option>
                  </Select>
                </label>
              </div>
              <p className="border-t border-line pt-[16px] text-micro leading-[1.5] text-muted">
                Das Programm, das auf dem Handy das Bild liefert, ist scrcpy von Genymobile; es liegt nur für die Dauer der Verbindung auf dem Handy. Der Schlüssel,
                mit dem sich dieser Computer dem Handy ausweist, bleibt in diesem Browser.
              </p>
            </aside>
            )}
          </div>

          {failure && failure.failure !== 'cancelled' ? (
            <Notice tone="warn" title="Das hat nicht geklappt">
              <p>{FAILURE_TEXT[failure.failure]}</p>
              {failure.detail ? (
                <Reveal label="Technische Einzelheiten">
                  <pre className="value max-h-[200px] overflow-auto whitespace-pre-wrap text-micro text-prose">{failure.detail}</pre>
                </Reveal>
              ) : null}
            </Notice>
          ) : null}
          {failure && failure.failure === 'cancelled' ? <Notice title="Kein Handy gewählt">{FAILURE_TEXT.cancelled}</Notice> : null}
          {ended ? <Notice title="Das Bild ist beendet">{ended} Klicken Sie auf „Handy verbinden“, um es wieder zu starten.</Notice> : null}

          <Reveal label="Wenn es nicht klappt" defaultOpen={Boolean(failure && failure.failure !== 'cancelled')}>
            <Help />
          </Reveal>

        </>
      )}
    </div>
  )
}
