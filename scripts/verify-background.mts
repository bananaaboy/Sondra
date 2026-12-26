/**
 * Going on with the window closed (desktop/background.mjs) and downloads for later (src/lib/downloadPlan.ts), without
 * a desktop: Electron's window, tray, dialog and power blocker are stand-ins that write down what they were told.
 *
 *   npm run verify:background
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createJsonFile, createSealer } from '../desktop/files.mjs'

import { createBackground, workLine } from '../desktop/background.mjs'

process.env.TZ = 'Europe/Zurich'
let failures = 0
function check(label: string, ok: boolean, detail: unknown = '') {
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FEHL'}  ${label}${ok || detail === '' ? '' : ` — ${JSON.stringify(detail)}`}`)
}

const store = new Map<string, string>()
;(globalThis as Record<string, unknown>).localStorage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value), removeItem: (key: string) => void store.delete(key) }
const { addPlan, dueNow, missed, movePlan, nextAt, readPlans, removePlan, untilText, usePlans, whenText } = await import('../src/lib/downloadPlan.ts')

/* -- The window ------------------------------------------------------------------------------------------------- */
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'sondra-hintergrund-'))
const file = path.join(folder, 'hintergrund.json')
interface Answer {
  response: number
  checkboxChecked: boolean
}
function app({ answer = { response: 2, checkboxChecked: false } as Answer, trayFails = false } = {}) {
  const did: string[] = []
  let visible = true
  let minimized = false
  const window = {
    isVisible: () => visible,
    isMinimized: () => minimized,
    show: () => void (visible = true),
    hide: () => void ((visible = false), did.push('hide')),
    focus: () => did.push('focus'),
    restore: () => void (minimized = false),
    minimize: () => void ((minimized = true), did.push('minimize')),
    webContents: { send: (_channel: string, state: string) => did.push(`state:${state}`) },
  }
  const trays: { tip: string; menu: { label?: string; click?: () => void }[]; click?: () => void; gone: boolean }[] = []
  class Tray {
    here = { tip: '', menu: [] as { label?: string; click?: () => void }[], click: undefined as (() => void) | undefined, gone: false }
    constructor() {
      if (trayFails) throw new Error('no tray')
      trays.push(this.here)
    }
    on(_name: string, click: () => void) {
      this.here.click = click
    }
    setToolTip(tip: string) {
      this.here.tip = tip
    }
    setContextMenu(menu: typeof this.here.menu) {
      this.here.menu = menu
    }
    destroy() {
      this.here.gone = true
    }
  }
  const blockers = new Set<number>()
  let questions = 0
  const background = createBackground({
    file: createJsonFile(file, createSealer()),
    window: () => window,
    icon: () => null,
    Tray,
    Menu: { buildFromTemplate: (menu: unknown) => menu },
    dialog: { showMessageBox: async (_window: unknown, asked: { message: string }) => (questions++, did.push(asked.message), answer) },
    powerSaveBlocker: { start: () => (blockers.add(blockers.size + 1), blockers.size), stop: (id: number) => blockers.delete(id) },
    notify: (title: string) => did.push(`notify:${title}`),
    quit: () => did.push('quit'),
  })
  /** Presses the window's X; true when the window really closed. */
  const close = async () => {
    let held = false
    background.onClose({ preventDefault: () => (held = true) })
    await new Promise((done) => setTimeout(done, 5))
    return !held
  }
  return { background, did, trays, blockers, close, questions: () => questions, visible: () => visible }
}
const night = new Date(2026, 11, 24, 2, 0).getTime()

let sondra = app()
check('Läuft nichts, schliesst das Fenster wie bisher', (await sondra.close()) && sondra.trays.length === 0)

sondra = app()
sondra.background.handle('work', { active: 2, percent: 45.4 })
check('Lädt etwas, wird gefragt; „Abbrechen“ lässt alles, wie es ist', !(await sondra.close()) && sondra.did.join() === 'Es läuft noch ein Download.' && sondra.visible())

sondra = app({ answer: { response: 1, checkboxChecked: false } })
sondra.background.handle('work', { active: 1 })
await sondra.close()
let free = false
sondra.background.onHeldBack({ preventDefault: () => (free = true) })
check('„Beenden“ beendet, auch gegen das Zurückhalten der Seite', sondra.did.includes('quit') && free && (await sondra.close()))

sondra = app({ answer: { response: 0, checkboxChecked: false } })
sondra.background.handle('work', { active: 2, percent: 45.4 })
await sondra.close()
check('„Weiterlaufen lassen“: Fenster zu, die Seite weiss es, das Symbol steht neben der Uhr', !sondra.visible() && sondra.did.includes('state:closed') && sondra.trays.length === 1 && sondra.trays[0].tip === 'Sondra · Lädt 2 Downloads · 45 %', sondra.trays)
check('…beim ersten Mal sagt eine Meldung, wo Sondra jetzt ist', sondra.did.includes('notify:Sondra läuft weiter'))
sondra.background.handle('work', { active: 0 })
check('…das Symbol sagt, was gerade läuft', sondra.trays[0].tip === 'Sondra · Bereit')
sondra.trays[0].click?.()
check('Ein Klick darauf bringt das Fenster zurück, das Symbol geht', sondra.visible() && sondra.did.includes('state:restored') && sondra.trays[0].gone)

sondra = app({ answer: { response: 0, checkboxChecked: true } })
sondra.background.handle('work', { planned: 3, at: night, wake: true })
check('Bis zu einem geplanten Download schläft der Computer nicht', sondra.blockers.size === 1)
await sondra.close()
check('Auch ein Plan lässt fragen', sondra.did[0] === 'Es sind noch Downloads geplant.' && !sondra.did.some((what) => what.startsWith('notify:')))
sondra.background.handle('work', { planned: 0, at: 0 })
check('…ist er weg, darf er wieder schlafen', sondra.blockers.size === 0)
check('„Immer so machen“ wird behalten', JSON.parse(fs.readFileSync(file, 'utf8')).mode === 'keep')

sondra = app()
sondra.background.start()
check('„Weiterlaufen“ gilt nach dem Neustart, das Symbol steht von Anfang an da', sondra.background.handle('state').mode === 'keep' && sondra.trays.length === 1)
check('…und Schliessen fragt nicht mehr', !(await sondra.close()) && sondra.questions() === 0 && !sondra.visible())
sondra.trays[0].menu.find((entry) => entry.label === 'Beenden')?.click?.()
check('…„Beenden“ am Symbol beendet', sondra.did.includes('quit') && (await sondra.close()))
sondra = app()
sondra.background.quitting()
check('Windows fährt herunter oder ein Update kommt: nichts hält es auf', await sondra.close())

sondra = app({ trayFails: true })
await sondra.close()
check('Ohne Symbol neben der Uhr verschwindet das Fenster nicht, es geht in die Taskleiste', sondra.visible() && sondra.did.includes('minimize'))
check('Eine unbekannte Wahl ändert nichts', sondra.background.handle('set', 'weg').mode === 'keep' && sondra.background.handle('set', 'quit').mode === 'quit')
sondra.background.handle('work', { active: Number.NaN, percent: -3, planned: 1e9, at: 'x' })
check('Unsinn aus der Seite wird zu nichts', workLine({ active: 0, percent: -1, planned: 0, at: 0 }) === 'Bereit' && sondra.blockers.size === 0)
check('Die Zeile nennt heute, morgen, sonst das Datum', workLine({ active: 0, planned: 1, at: night }, new Date(2026, 11, 23, 21)) === 'Ein Download morgen um 02:00' && workLine({ active: 0, planned: 2, at: night }, new Date(2026, 11, 24, 1)) === '2 Downloads heute um 02:00' && workLine({ active: 0, planned: 2, at: night }, new Date(2026, 11, 20)) === '2 Downloads am 24.12. um 02:00')
fs.rmSync(folder, { recursive: true, force: true })

/* -- The plans -------------------------------------------------------------------------------------------------- */
const evening = new Date(2026, 11, 23, 21, 0)
check('02:00 am Abend ist morgen, 23:30 ist heute', nextAt('02:00', evening) === night && nextAt('23:30', evening) === new Date(2026, 11, 23, 23, 30).getTime())
check('Genau jetzt heisst morgen, keine Zeit heisst nichts', nextAt('21:00', evening) === new Date(2026, 11, 24, 21, 0).getTime() && nextAt('', evening) === null && nextAt('24:10', evening) === null)
check('Über die Zeitumstellung bleibt 03:30 halb vier', new Date(nextAt('03:30', new Date(2027, 2, 27, 22, 0)) ?? 0).getHours() === 3 && new Date(nextAt('03:30', new Date(2027, 2, 27, 22, 0)) ?? 0).getDate() === 28)
check('In Worten', whenText(night, evening) === 'morgen um 02:00' && untilText(night, evening.getTime()) === 'in 5 Std.' && untilText(evening.getTime() + 40 * 60_000, evening.getTime()) === 'in 40 Min.' && untilText(night, night - 9000) === 'gleich')

const way = { audioOnly: false, audioFormat: 'mp3', language: 'ger_dub', videoPref: '720p', audioPref: 'high' }
const item = (name: string) => ({ url: `https://beispiel.test/${name}`, title: name })
addPlan({ at: night, items: [item('a'), item('b')], way, after: 'none', wake: true })
addPlan({ at: night, items: [item('b'), item('c')], way, after: 'shutdown', wake: true })
check('Zur selben Minute und auf dieselbe Art ist es ein Plan, nichts doppelt', usePlans.getState().plans.length === 1 && usePlans.getState().plans[0].items.map((one) => one.title).join() === 'a,b,c' && usePlans.getState().plans[0].after === 'shutdown')
addPlan({ at: night - 60_000, items: [item('d')], way, after: 'none', wake: false })
const [first, second] = usePlans.getState().plans
check('Der frühere steht vorn, und so liegt es auch gespeichert', first.items[0].title === 'd' && readPlans(store.get('sondra:download_plan') ?? null).length === 2)
check('Fällig ist der früheste, dessen Zeit da ist', dueNow([first, second], night - 61_000) === null && dueNow([first, second], night)?.id === first.id)
check('Nach einer Viertelstunde beginnt nichts mehr von selbst', dueNow([second], night + 16 * 60_000) === null && missed(second, night + 16 * 60_000) && !missed(second, night + 14 * 60_000))
movePlan(second.id, night + 3_600_000)
removePlan(first.id)
check('Verschieben und Entfernen', usePlans.getState().plans.length === 1 && usePlans.getState().plans[0].at === night + 3_600_000)
check('Gelesen wird nur, was ein Plan ist', readPlans('{"a":1}').length === 0 && readPlans('[{"id":"x","at":5,"items":[{"url":"javascript:alert(1)","title":"x"}]}]').length === 0 && readPlans('kaputt').length === 0 && readPlans('[{"id":"x","at":5,"after":"rm -rf","items":[{"url":"https://a.test/1"}]}]')[0]?.after === 'none')

console.log(failures ? `\n${failures} fehlgeschlagen` : '\nalles in Ordnung')
process.exit(failures ? 1 : 0)
