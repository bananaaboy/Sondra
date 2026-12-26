/**
 * Going on with the window closed (1.3.10): Sondra stays beside the clock, and what runs — downloads, planned
 * downloads, reminders, the look for new episodes — runs on in the hidden page.
 *
 * What closing means is the person's: `ask` (the start: a question only while something loads or is planned),
 * `keep` (always go on) or `quit`. It is kept in the app's data folder, because the window is closed after the page
 * can no longer be asked. A film stops: nobody wants to hear one whose window they just closed.
 *
 * Electron's parts are handed in, so `scripts/verify-background.mts` can run all of it without a desktop.
 */

export const MODES = ['ask', 'keep', 'quit']

/** One line for the tip and the menu: what is going on behind the closed window. */
export function workLine(work, now = new Date()) {
  const parts = []
  if (work.active > 0) parts.push(`Lädt ${work.active === 1 ? 'einen Download' : `${work.active} Downloads`}${work.percent >= 0 ? ` · ${work.percent} %` : ''}`)
  if (work.planned > 0) {
    const at = new Date(work.at)
    const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
    const day = at.toDateString() === now.toDateString() ? 'heute' : new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toDateString() === at.toDateString() ? 'morgen' : `am ${at.getDate()}.${at.getMonth() + 1}.`
    parts.push(`${work.planned === 1 ? 'Ein Download' : `${work.planned} Downloads`} ${day} um ${time}`)
  }
  return parts.join(' — ') || 'Bereit'
}

const count = (value) => (Number.isFinite(value) && value > 0 ? Math.min(9999, Math.floor(value)) : 0)

/**
 * @param {object} parts
 * @param {{ read: () => any, write: (value: any) => void }} parts.file  where the choice is kept (`files.mjs`)
 * @param {() => any} parts.window
 * @param {() => any} parts.icon  the picture beside the clock
 * @param {any} parts.Tray
 * @param {any} parts.Menu
 * @param {any} parts.dialog
 * @param {any} parts.powerSaveBlocker
 * @param {(title: string, body: string) => void} parts.notify
 * @param {() => void} parts.quit
 * @param {(hidden: boolean) => void} [parts.onHidden]  before the window goes and as it comes back
 * @param {(message: string) => void} [parts.log]
 */
export function createBackground({ file, window, icon, Tray, Menu, dialog, powerSaveBlocker, notify, quit, onHidden = () => {}, log = () => {} }) {
  let kept = { mode: 'ask', told: false }
  /** Read when first needed: what seals the file is ready only once the app is. */
  let looked = false
  const recall = () => {
    if (looked) return
    looked = true
    const read = file.read()
    kept = { mode: MODES.includes(read?.mode) ? read.mode : 'ask', told: read?.told === true }
  }
  let work = { active: 0, percent: -1, planned: 0, at: 0, wake: false }
  let tray = null
  let blocker = null
  let quitting = false
  let asking = false

  const save = (change) => {
    recall()
    kept = { ...kept, ...change }
    try {
      file.write(kept)
    } catch (failure) {
      log(`Hintergrund: Wahl nicht gespeichert (${failure?.message ?? failure})`)
    }
  }
  const leave = () => {
    quitting = true
    quit()
  }
  const hidden = () => Boolean(window() && !window().isVisible())
  /** Beside the clock while the window is closed, or always when Sondra is meant to go on. */
  const draw = () => {
    recall()
    if (!hidden() && kept.mode !== 'keep') {
      tray?.destroy()
      tray = null
      return
    }
    try {
      if (!tray) {
        tray = new Tray(icon())
        tray.on('click', open)
      }
      const line = workLine(work)
      tray.setToolTip(`Sondra · ${line}`.slice(0, 120))
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: 'Sondra öffnen', click: open },
          { label: line, enabled: false },
          { type: 'separator' },
          { label: 'Beenden', click: leave },
        ]),
      )
    } catch (failure) {
      log(`Hintergrund: kein Symbol neben der Uhr (${failure?.message ?? failure})`)
      tray = null
    }
  }
  /** The window, from wherever it is. */
  function open() {
    const here = window()
    if (!here) return false
    if (here.isMinimized()) here.restore()
    const was = !here.isVisible()
    here.show()
    here.focus()
    if (was) {
      onHidden(false)
      here.webContents.send('sondra:window-state', 'restored')
    }
    draw()
    return true
  }
  const hide = () => {
    const here = window()
    if (!here) return
    onHidden(true)
    here.webContents.send('sondra:window-state', 'closed')
    here.hide()
    draw()
    // Without the icon nobody could get back in: then the window stays, small, in the taskbar.
    if (!tray) {
      here.show()
      here.minimize()
      return
    }
    log(`Fenster zu, Sondra läuft weiter: ${workLine(work)}`)
    if (!kept.told) {
      save({ told: true })
      notify('Sondra läuft weiter', 'Das Symbol steht neben der Uhr. Ein Klick öffnet Sondra, mit der rechten Maustaste beenden Sie es.')
    }
  }
  const ask = async () => {
    asking = true
    try {
      const running = work.active > 0
      const { response, checkboxChecked } = await dialog.showMessageBox(window(), {
        type: 'question',
        title: 'Sondra schliessen',
        message: running ? 'Es läuft noch ein Download.' : 'Es sind noch Downloads geplant.',
        detail: `${workLine(work)}.\n\nSondra kann neben der Uhr weiterlaufen, das Fenster ist dann zu. „Beenden“ ${running ? 'bricht ab, was gerade lädt' : 'heisst: zur geplanten Zeit lädt nichts'}.`,
        buttons: ['Weiterlaufen lassen', 'Beenden', 'Abbrechen'],
        defaultId: 0,
        cancelId: 2,
        checkboxLabel: 'Immer so machen',
        checkboxChecked: false,
        noLink: true,
      })
      if (response === 2) return
      if (checkboxChecked) save({ mode: response === 0 ? 'keep' : 'quit' })
      if (response === 0) hide()
      else leave()
    } finally {
      asking = false
    }
  }

  return {
    /** For the window's `close`: goes on beside the clock, asks, or lets it close. */
    onClose(event) {
      if (quitting || !window()) return
      recall()
      const busy = work.active > 0 || work.planned > 0
      if (kept.mode === 'quit' || (kept.mode === 'ask' && !busy)) {
        // The page would hold a window back while it loads (`beforeunload`); the choice was made here.
        quitting = true
        return
      }
      event.preventDefault()
      if (kept.mode === 'keep') hide()
      else if (!asking) void ask()
    },
    /** For `will-prevent-unload`: once Sondra is meant to end, the page has no say. */
    onHeldBack(event) {
      if (quitting) event.preventDefault()
    },
    /** Windows ends, an update is installed, „Beenden“. */
    quitting() {
      quitting = true
    },
    open,
    hidden,
    /** The page's door. */
    handle(action, value) {
      recall()
      if (action === 'set' && MODES.includes(value)) {
        save({ mode: value })
        draw()
      } else if (action === 'work' && value && typeof value === 'object') {
        const planned = count(value.planned)
        const at = Number.isFinite(value.at) ? value.at : 0
        work = {
          active: count(value.active),
          percent: Number.isFinite(value.percent) && value.percent >= 0 ? Math.min(100, Math.round(value.percent)) : -1,
          planned: at > 0 ? planned : 0,
          at,
          wake: value.wake === true,
        }
        // Until a planned start the computer may not fall asleep; the screen may.
        const wake = work.wake && work.planned > 0
        try {
          if (wake && blocker === null) blocker = powerSaveBlocker.start('prevent-app-suspension')
          else if (!wake && blocker !== null) {
            powerSaveBlocker.stop(blocker)
            blocker = null
          }
        } catch (failure) {
          log(`Hintergrund: Wach halten ging nicht (${failure?.message ?? failure})`)
        }
        if (tray) draw()
      }
      return { available: true, mode: kept.mode }
    },
    /** When the app is up: the icon stands there from the start if Sondra is to go on. */
    start: draw,
    end() {
      tray?.destroy()
      tray = null
    },
  }
}
