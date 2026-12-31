// The Merkliste's statistics: the year in review from dated episodes, with a
// seeded list — the year of today and the one before, so it never goes stale.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
const year = new Date().getFullYear()
const at = (y, m, d) => new Date(y, m - 1, d, 12).getTime()
// Fixed times: three separate `Date.now()` could fall a millisecond apart and reorder „Zuletzt“ (Nana before Frieren).
const seededAt = Date.now()
const items = [
  { id: 'c', title: 'Nachholen', url: '', season: 1, episode: 1, status: 'later', updatedAt: seededAt },
  {
    id: 'a', title: 'Frieren', url: '', season: 1, episode: 5, status: 'watching', updatedAt: seededAt, episodeDuration: 25,
    history: [
      { id: '1', season: 1, episode: 1, at: at(year, 3, 1) },
      { id: '2', season: 1, episode: 2, at: at(year, 3, 2) },
      { id: '3', season: 1, episode: 3, at: at(year, 3, 3) },
      { id: '4', season: 1, episode: 4, at: at(year - 1, 11, 9) },
    ],
  },
  {
    id: 'b', title: 'Nana', url: '', season: 1, episode: 3, status: 'watching', updatedAt: seededAt - 1000, episodeDuration: 20,
    history: [{ id: '5', season: 1, episode: 1, at: at(year, 3, 3) }, { id: '6', season: 1, episode: 2, at: at(year, 7, 20) }],
  },
]
await context.addInitScript((seed) => localStorage.setItem('sondra:saved_links', JSON.stringify(seed)), items)
const page = await context.newPage()
const errors = []
page.on('pageerror', (e) => {
  if (!harmless(e)) errors.push(String(e))
})
await page.goto(`${BASE}#merkliste`)
// What is not needed every day stands behind „Mehr“ in the list's header.
const fromMore = async (on, name) => {
  await on.getByRole('button', { name: 'Mehr', exact: true }).click()
  await on.getByRole('button', { name }).click()
}
await fromMore(page, 'Statistiken')
const dialog = page.getByRole('dialog')
await dialog.waitFor()
const heading = dialog.getByRole('heading', { name: `Rückblick ${year}` })
await heading.waitFor({ timeout: 10_000 })
const text = await dialog.innerText()
check('Rückblick: das Jahr und seine Folgen (5)', /Rückblick/.test(text) && /Folgen\s*5/.test(text.replace(/\n+/g, ' ')), text.replace(/\s+/g, ' ').slice(text.indexOf('Rückblick'), text.indexOf('Rückblick') + 140))
check('Rückblick: die Reihenfolge der Serien (Frieren vor Nana)', text.indexOf('Frieren') > -1 && text.indexOf('Frieren') < text.indexOf('Nana', text.indexOf('Frieren')))
check('Rückblick: das Vorjahr steht zur Wahl', (await dialog.getByRole('radio', { name: String(year - 1) }).count()) === 1)
await dialog.getByRole('radio', { name: String(year - 1) }).click()
await dialog.getByRole('heading', { name: `Rückblick ${year - 1}` }).waitFor({ timeout: 5000 })
check('Rückblick: das Vorjahr zeigt seine eine Folge', /Folgen\s*1\b/.test((await dialog.innerText()).replace(/\n+/g, ' ')))
check('Rückblick: sagt, seit wann Daten da sind', /Mit Datum festgehalten seit dem/.test(await dialog.innerText()))
await page.screenshot({ path: `${OUT}rueckblick.png` })
await dialog.getByRole('button', { name: 'Schliessen' }).first().click().catch(() => page.keyboard.press('Escape'))

// Share. The list holds covers (a drawn poster each), so pictures can travel in the link.
await page.keyboard.press('Escape')
const seeded = (context) =>
  context.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', '1')
    const poster = (hue) => {
      const canvas = document.createElement('canvas')
      canvas.width = 200
      canvas.height = 300
      const g = canvas.getContext('2d')
      const gradient = g.createLinearGradient(0, 0, 200, 300)
      gradient.addColorStop(0, `hsl(${hue},70%,35%)`)
      gradient.addColorStop(1, `hsl(${hue + 70},70%,70%)`)
      g.fillStyle = gradient
      g.fillRect(0, 0, 200, 300)
      g.fillStyle = '#fff'
      g.beginPath()
      g.arc(100, 120, 50, 0, Math.PI * 2)
      g.fill()
      return canvas.toDataURL('image/webp', 0.8)
    }
    const list = JSON.parse(localStorage.getItem('sondra:saved_links') ?? '[]')
    localStorage.setItem('sondra:saved_links', JSON.stringify(list.map((item, n) => (item.title === 'Frieren' || item.title === 'Nana' ? { ...item, cover: poster(n * 120), url: 'https://geheim.example/x' } : item))))
  })
await seeded(context)
await page.reload()
await page.getByText('Nana', { exact: true }).first().waitFor({ timeout: 15_000 })
// One series: „Empfehlen“ on its page, with a small picture.
await page.getByText('Frieren', { exact: true }).first().click()
await fromMore(page, 'Empfehlen')
const rec = page.getByRole('dialog')
await rec.getByText('„Frieren“ empfehlen').waitFor({ timeout: 10_000 })
await page.waitForFunction(() => /#g=/.test(document.querySelector('dialog[open] input[readonly]')?.value ?? ''), null, { timeout: 15_000 })
const recLink = await rec.getByRole('textbox', { name: 'Link', exact: true }).inputValue()
const recText = (await rec.innerText()).replace(/\s+/g, ' ')
check('Empfehlen: nur diese Serie ist gewählt, mit Bild, ein Link', /1 von 3 gewählt/.test(recText) && /1 von 1 mit Bild/.test(recText) && /Ein Link/.test(recText), recText.slice(recText.indexOf('1 von'), recText.indexOf('1 von') + 160))
check('Empfehlen: der Link ist kurz und verrät nichts', recLink.length < 2000 && !recLink.includes('geheim'), `${recLink.length} Zeichen`)
await page.screenshot({ path: `${OUT}empfehlen.png` })
await rec.getByRole('button', { name: 'Schliessen', exact: true }).last().click()

// The whole list: what is chosen by default, the ways to hand it over.
await page.keyboard.press('Escape')
await page.locator('[role="tabpanel"]').getByRole('button', { name: 'Serien', exact: true }).click()
await fromMore(page, 'Liste teilen')
const share = page.getByRole('dialog')
await share.waitFor()
await share.getByLabel(/Ihr Name/).fill('Mia')
await page.waitForFunction(() => /#g=/.test(document.querySelector('dialog[open] input[readonly]')?.value ?? ''), null, { timeout: 15_000 })
const link = await share.getByRole('textbox', { name: 'Link', exact: true }).inputValue()
const shareText = (await share.innerText()).replace(/\s+/g, ' ')
check('Teilen: Am Schauen ist gewählt (2 von 3), der Link trägt die Liste im Hash, ohne Adressen der Folgen', /2 von 3 gewählt/.test(shareText) && /#g=/.test(link) && link.length < 2000 && !link.includes('geheim'), `${link.length} Zeichen`)
check('Teilen: die Bilder gehen mit (Winzig)', /2 von 2 mit Bild/.test(shareText), shareText.slice(shareText.indexOf('Winzig'), shareText.indexOf('Winzig') + 120))
await page.screenshot({ path: `${OUT}teilen.png` })
// As text, anybody reads it.
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin })
await share.getByRole('button', { name: 'Als Text kopieren' }).click()
await share.getByText(/Als Text kopiert/).waitFor({ timeout: 5000 })
const copiedText = await page.evaluate(() => navigator.clipboard.readText().then((text) => text.replaceAll('\r\n', '\n')))
check('Teilen: als Text — Kopfzeile, eine Zeile je Serie, der Link darunter', /^Serien von Mia \(2\):\n• Frieren – S1E5\n• Nana – S1E3\n\nIn Sondra öffnen: https?:\/\/\S+#g=/.test(copiedText), copiedText.slice(0, 120))
// As a QR code, made here.
await share.getByRole('button', { name: 'QR-Code zeigen' }).click()
const qr = share.getByRole('img', { name: /QR-Code/ })
await qr.waitFor({ timeout: 15_000 })
const modules = await qr.locator('path').getAttribute('d')
check('Teilen: ein QR-Code wird gezeichnet', (modules?.length ?? 0) > 200 && (await qr.evaluate((node) => node.getBoundingClientRect().width)) > 200, `${modules?.length} Zeichen Pfad`)
await page.screenshot({ path: `${OUT}teilen-qr.png` })
// As a file.
const [download] = await Promise.all([page.waitForEvent('download'), share.getByRole('button', { name: 'Als Datei speichern' }).click()])
const filePath = `${OUT}liste.sondra-liste`
await download.saveAs(filePath)
check('Teilen: die Datei heisst .sondra-liste', /\.sondra-liste$/.test(download.suggestedFilename()), download.suggestedFilename())

const guestContext = async (own) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  await context.addInitScript((seed) => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1')
      localStorage.setItem('sondra:saved_links', JSON.stringify(seed))
    }
  }, own)
  return context
}
const mineOf = [
  { id: 'x', title: 'NANA', url: '', season: 1, episode: 1, status: 'watching', updatedAt: Date.now() },
  { id: 'y', title: 'Eigene', url: '', season: 1, episode: 1, status: 'watching', updatedAt: Date.now() },
]
{
  const other = await guestContext(mineOf)
  const guest = await other.newPage()
  guest.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })
  await guest.goto(link.replace(/^https?:\/\/[^/]+\//, BASE))
  const shared = guest.getByRole('dialog')
  await shared.getByText('Serien von Mia').waitFor({ timeout: 15_000 })
  const sharedText = (await shared.innerText()).replace(/\s+/g, ' ')
  check('Empfangen: der Gast sieht den Namen und den Vergleich — beide 1, nur bei ihm 1, nur bei Mia 1', /Beide haben 1/.test(sharedText) && /nur bei Ihnen 1/.test(sharedText) && /nur bei Mia 1/.test(sharedText), sharedText.slice(0, 200))
  check('Empfangen: angeboten wird nur, was neu ist (Frieren), mit seinem Bild', /Neu für Sie/.test(sharedText) && /Frieren/.test(sharedText) && (await shared.locator('img').count()) === 1 && /^data:image\//.test((await shared.locator('img').first().getAttribute('src')) ?? ''), sharedText.slice(sharedText.indexOf('Neu für Sie'), sharedText.indexOf('Neu für Sie') + 100))
  await guest.screenshot({ path: `${OUT}teilen-gast.png` })
  await shared.getByRole('radio', { name: 'als Später' }).click()
  await shared.getByRole('button', { name: /1 Eintrag zu meinen Serien/ }).click()
  await shared.getByText(/1 hinzugefügt/).waitFor({ timeout: 5000 })
  const stored = await guest.evaluate(() => JSON.parse(localStorage.getItem('sondra:saved_links') ?? '[]').map((item) => [item.title, item.status ?? 'watching', /^data:image\//.test(item.cover ?? '')]))
  check('Empfangen: Frieren steht danach als Später auf der Liste, mit dem kleinen Bild; Nana nicht doppelt', stored.length === 3 && stored.some(([title, status, cover]) => title === 'Frieren' && status === 'later' && cover), JSON.stringify(stored))
  await other.close()
}
// The same list as a file, dropped into a page that knows nothing of it.
{
  const other = await guestContext([])
  const guest = await other.newPage()
  guest.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })
  await guest.goto(BASE)
  await guest.locator('input[type=file]:not([webkitdirectory])').first().setInputFiles(filePath)
  const shared = guest.getByRole('dialog')
  await shared.getByText('Serien von Mia').waitFor({ timeout: 15_000 })
  check('Datei: sie öffnet dasselbe Fenster, mit beiden Serien', /Frieren/.test(await shared.innerText()) && /Nana/.test(await shared.innerText()))
  await other.close()
}

// A list too long for one link comes in parts, which find each other as they are opened.
{
  const long = Array.from({ length: 90 }, (_, n) => ({
    id: `l${n}`, title: `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)} ${n}`, url: '', season: 1, episode: 1 + (n % 9), status: 'watching', updatedAt: Date.now(),
  }))
  const sender = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  await sender.addInitScript((seed) => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1')
      localStorage.setItem('sondra:saved_links', JSON.stringify(seed))
    }
  }, long)
  await sender.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin })
  const big = await sender.newPage()
  await big.goto(`${BASE}#merkliste`)
  await fromMore(big, 'Liste teilen')
  const bigDialog = big.getByRole('dialog')
  await bigDialog.getByRole('button', { name: /Alle \d+ Links kopieren/ }).waitFor({ timeout: 20_000 })
  const label = await bigDialog.getByRole('button', { name: /Alle \d+ Links kopieren/ }).innerText()
  const count = Number(/\d+/.exec(label)[0])
  await bigDialog.getByRole('button', { name: /Alle \d+ Links kopieren/ }).click()
  const all = (await big.evaluate(() => navigator.clipboard.readText().then((text) => text.replaceAll('\r\n', '\n')))).split('\n\n')
  check(`Teile: eine lange Liste kommt in ${count} Links, jeder höchstens 2000 Zeichen`, count > 1 && all.length === count && all.every((entry) => entry.length <= 2000), `${count} Teile, ${all.map((entry) => entry.length).join('+')}`)
  await big.screenshot({ path: `${OUT}teilen-teile.png` })
  // Opened one after the other, each in a fresh tab, in a mixed order.
  const receiver = await guestContext([])
  const order = [...all.keys()].reverse()
  let last
  for (const [step, index] of order.entries()) {
    last = await receiver.newPage()
    last.on('pageerror', (e) => {
      if (!harmless(e)) errors.push(String(e))
    })
    await last.goto(all[index].replace(/^https?:\/\/[^/]+\//, BASE))
    if (step < order.length - 1) {
      await last.getByText(/Teil .* von \d+ ist da/).waitFor({ timeout: 15_000 })
      check(`Teile: nach ${step + 1} von ${count} wird gewartet und gesagt, wie weit es ist`, true)
    }
  }
  await last.getByText('Geteilte Serien').waitFor({ timeout: 15_000 })
  await last.getByRole('button', { name: '90 Einträge zu meinen Serien' }).waitFor({ timeout: 15_000 })
  check('Teile: mit dem letzten Teil ist die ganze Liste da (90 Einträge)', true)
  await receiver.close()
  await sender.close()
}

// Links of the first version — JSON — still open.
{
  const other = await guestContext([])
  const guest = await other.newPage()
  const v1 = await guest.evaluate(async () => {
    const stream = new Blob([JSON.stringify({ v: 1, name: 'Alt', items: [{ title: 'Alte Serie', status: 'done', rating: 4, season: 1, episode: 3, seen: 12 }] })]).stream().pipeThrough(new CompressionStream('deflate-raw'))
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  })
  await guest.goto(`${BASE}#geteilt=${v1}`)
  const shared = guest.getByRole('dialog')
  await shared.getByText('Serien von Alt').waitFor({ timeout: 15_000 })
  check('Alt: ein Link der ersten Fassung öffnet sich weiter', /Alte Serie/.test(await shared.innerText()))
  await other.close()
}

// A broken link says so and breaks nothing.
const broken = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
const bad = await broken.newPage()
bad.on('pageerror', (e) => {
  if (!harmless(e)) errors.push(String(e))
})
await bad.goto(`${BASE}#g=AAAAAAAA`)
await bad.getByText('Das ist nicht lesbar').waitFor({ timeout: 10_000 })
check('Teilen: ein kaputter Link wird gesagt, die Seite bleibt heil', true)
await broken.close()

// Many at once (4.12.2026): Ctrl and Shift take series, the dock changes them in one write.
{
  const bulk = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  await bulk.addInitScript((seed) => {
    if (!sessionStorage.getItem('seeded')) localStorage.setItem('sondra:saved_links', JSON.stringify(seed)), sessionStorage.setItem('seeded', '1')
  }, items)
  const desk = await bulk.newPage()
  desk.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })
  await desk.goto(`${BASE}#merkliste`)
  const card = (name) => desk.locator('main [data-pick]', { hasText: name }).first()
  await card('Frieren').waitFor({ timeout: 15_000 })
  await card('Frieren').getByRole('button').first().click({ modifiers: ['Control'] })
  const dock = desk.locator('[data-bulk-dock]')
  check('Mehrfach: Strg + Klick wählt eine Serie, statt sie zu öffnen', (await dock.getByText('1 ausgewählt').count()) === 1 && (await desk.getByRole('button', { name: 'Serie entfernen' }).count()) === 0)
  await card('Nachholen').locator('button').first().click({ modifiers: ['Shift'] })
  await dock.getByText('3 ausgewählt').waitFor({ timeout: 5000 }).catch(() => undefined)
  check('Mehrfach: Umschalt + Klick nimmt alles dazwischen', (await dock.getByText('3 ausgewählt').count()) === 1 && (await desk.locator('main [data-chosen]').count()) === 3)
  await card('Nana').getByRole('button').first().click({ modifiers: ['Control'] })
  await dock.getByText('2 ausgewählt').waitFor({ timeout: 5000 }).catch(() => undefined)
  check('Mehrfach: Strg + Klick nimmt eine wieder weg', (await dock.getByText('2 ausgewählt').count()) === 1)
  // 1.3.17: each action is a button of the dock; what needs a choice opens it there.
  const choose = async (action, value) => {
    await dock.locator(`[data-bulk="${action}"]`).click()
    await dock.locator(`[data-bulk-choice="${value}"]`).click()
  }
  await choose('state', 'paused')
  check('Mehrfach: die Leiste sagt, was geschah', /^2 Serien: Pausiert\./.test(await dock.locator('[data-bulk-said]').innerText()), await dock.locator('[data-bulk-said]').innerText())
  await dock.locator('[data-bulk-said]').getByRole('button', { name: 'Rückgängig' }).click()
  check('Mehrfach: „Rückgängig“ gibt jeder ihren Stand zurück', JSON.stringify(await desk.evaluate(() => JSON.parse(localStorage.getItem('sondra:saved_links')).map((item) => item.status))) === JSON.stringify(items.map((item) => item.status)))
  await choose('state', 'paused')
  await choose('stars', '4')
  await dock.locator('[data-bulk="tag"]').click()
  await dock.getByLabel('Schlagwort zu den ausgewählten hinzufügen').fill('Wochenende')
  await dock.getByLabel('Schlagwort zu den ausgewählten hinzufügen').press('Enter')
  const stored = async () => desk.evaluate(() => Object.fromEntries(JSON.parse(localStorage.getItem('sondra:saved_links') ?? '[]').map((item) => [item.title, [item.status, item.rating ?? 0, (item.tags ?? []).join(',')]])))
  const after = await stored()
  check(
    'Mehrfach: Stand, Bewertung und Schlagwort gelten für die beiden gewählten, nicht für die dritte',
    JSON.stringify(after) === JSON.stringify({ Nachholen: ['paused', 4, 'Wochenende'], Frieren: ['paused', 4, 'Wochenende'], Nana: ['watching', 0, ''] }),
    JSON.stringify(after),
  )
  check('Mehrfach: die Auswahl bleibt, auch wenn die Serien die Gruppe wechseln', (await desk.locator('main section[aria-label="Pausiert"] [data-chosen]').count()) === 2)
  await dock.locator('[data-bulk="tag"]').click()
  await dock.getByRole('button', { name: '#Wochenende von den ausgewählten entfernen' }).click()
  check('Mehrfach: ein Schlagwort lässt sich auch wieder wegnehmen', !/Wochenende/.test(JSON.stringify(await stored())))
  await dock.locator('[data-bulk="stars"]').click()
  await desk.keyboard.press('Escape')
  // It folds up before it goes.
  await dock.locator('[data-bulk-panel]').waitFor({ state: 'detached', timeout: 2_000 }).catch(() => undefined)
  check('Mehrfach: Escape schliesst zuerst, was in der Leiste offen ist', (await dock.locator('[data-bulk-panel]').count()) === 0 && (await dock.getByText('2 ausgewählt').count()) === 1)
  await desk.keyboard.press('Escape')
  await dock.getByText('ausgewählt').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)
  check('Mehrfach: Escape beendet das Auswählen; was zuletzt geschah, steht noch da', (await dock.locator('[data-bulk]').count()) === 0 && (await dock.locator('[data-bulk-said]').count()) === 1 && (await desk.locator('main [data-chosen]').count()) === 0)
  // Ctrl+A takes every series shown; removing asks once and can be undone.
  await card('Nana').getByRole('button').first().click({ modifiers: ['Control'] })
  await desk.keyboard.press('Control+a')
  check('Mehrfach: Strg+A nimmt alle gezeigten', (await dock.getByText('3 ausgewählt').count()) === 1)
  await card('Nana').getByRole('button').first().click({ modifiers: ['Control'] })
  await dock.getByRole('button', { name: 'Entfernen …' }).click()
  await dock.getByRole('button', { name: '2 entfernen' }).click()
  check('Mehrfach: Entfernen nimmt genau die gewählten weg', JSON.stringify(Object.keys(await stored())) === JSON.stringify(['Nana']))
  await dock.locator('[data-bulk-said]').filter({ hasText: '2 Serien' }).getByRole('button', { name: 'Rückgängig' }).click()
  check('Mehrfach: „Rückgängig“ bringt beide zurück, an ihren Platz', JSON.stringify(Object.keys(await stored())) === JSON.stringify(['Nachholen', 'Frieren', 'Nana']))
  // Without a key: „Auswählen“ in the bar over the list, then a tap takes.
  await desk.locator('[data-pick-start]').click()
  await card('Frieren').getByRole('button').first().click()
  check('Mehrfach: nach „Auswählen“ nimmt ein Tipp, statt zu öffnen', (await dock.getByText('1 ausgewählt').count()) === 1)
  await desk.screenshot({ path: `${OUT}merkliste-mehrfach.png` })
  await dock.getByRole('button', { name: 'Fertig' }).click()
  await bulk.close()
}

/* -- 1.3.3: the archive — a rule of this device and by hand; nothing is deleted ------------------------------------ */
{
  const arch = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
  const old = seededAt - 40 * 86_400_000
  const seed = [
    ...items,
    { id: 'd', title: 'Mob Psycho', url: '', season: 1, episode: 12, status: 'done', updatedAt: old, lastOpenedAt: old },
  ]
  await arch.addInitScript((seed) => {
    if (sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', '1')
    localStorage.setItem('sondra:saved_links', JSON.stringify(seed))
  }, seed)
  const desk = await arch.newPage()
  desk.on('pageerror', (e) => {
    if (!harmless(e)) errors.push(String(e))
  })
  await desk.goto(`${BASE}#merkliste`)
  const panel = desk.locator('[role="tabpanel"]')
  await panel.getByText('Mob Psycho').first().waitFor({ timeout: 15_000 })
  check('Archiv: ohne Regel steht die fertige Serie in der Liste, keine Pille „Archiv“', (await panel.locator('[data-pill="archive"]').count()) === 0)
  await panel.getByRole('button', { name: 'Mehr', exact: true }).click()
  await desk.getByRole('button', { name: 'Archiv …' }).click()
  const rules = desk.locator('[data-archive-rules="merk"]')
  await rules.waitFor()
  await rules.getByRole('radiogroup', { name: 'Fertig geschaut' }).getByRole('radio', { name: 'Nach 30 Tagen' }).click()
  await rules.getByText('1 Serie im Archiv.').waitFor({ timeout: 5000 }).catch(() => undefined)
  check('Archiv: „Fertig seit 30 Tagen“ nimmt die fertige Serie ins Archiv (und sagt es)', /1 Serie im Archiv/.test(await rules.innerText()), await rules.innerText())
  check('… die Regel gilt auf diesem Gerät', JSON.parse((await desk.evaluate(() => localStorage.getItem('sondra:archiv'))) ?? '{}').merk?.done === 30)
  await rules.getByRole('button', { name: 'Archiv zeigen' }).click()
  await panel.locator('[data-archive-note]').waitFor({ timeout: 5000 })
  check('Archiv: die Pille zeigt nur das Archivierte', (await panel.getByText('Mob Psycho').count()) >= 1 && (await panel.getByText('Frieren', { exact: true }).count()) === 0)
  await panel.locator('[data-pill="all"]').click()
  check('Archiv: unter „Alle“ steht sie nicht mehr', (await panel.getByText('Mob Psycho').count()) === 0 && (await panel.getByText('Frieren', { exact: true }).count()) >= 1)
  check('… und gelöscht ist nichts', (await desk.evaluate(() => JSON.parse(localStorage.getItem('sondra:saved_links') ?? '[]').length)) === 4)
  // By hand: Frieren into the archive from its page, then taken out again.
  await panel.getByText('Frieren', { exact: true }).first().click()
  await panel.getByRole('button', { name: 'Mehr', exact: true }).click()
  await desk.getByRole('button', { name: 'Archivieren' }).click()
  await panel.locator('[data-archived]').waitFor({ timeout: 5000 })
  check('Archiv von Hand: die Serienseite sagt „Im Archiv — von Hand archiviert“', /von Hand archiviert/.test(await panel.locator('[data-archived]').innerText()))
  await panel.locator('[data-archived]').getByRole('button', { name: 'Zurückholen' }).click()
  await panel.locator('[data-archived]').waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)
  check('… „Zurückholen“ holt sie zurück', (await panel.locator('[data-archived]').count()) === 0)
  // The head: one tinted block with the figures as words (1.3.3), no row of big numbers.
  await desk.goBack().catch(() => undefined)
  await panel.locator('[data-page-head]').waitFor({ timeout: 5000 })
  check('Der Kopf: ein getönter Block mit den Zahlen als Zeile', /am Schauen/.test(await panel.locator('[data-page-facts]').innerText()))
  await desk.screenshot({ path: `${OUT}merkliste-kopf.png` })
  // Five views, in the bar over the list since 1.3.12 (behind „Mehr“ before) — and the choice stays.
  const pickView = (name) => panel.getByRole('radio', { name }).click()
  // 1.3.5: Kacheln — all together, the cover fills the tile, a plate carries name and +1.
  await pickView('Als Kacheln')
  await panel.locator('[data-merk-tiles]').waitFor({ timeout: 5000 }).catch(() => undefined)
  check('Ansicht „Als Kacheln“: alle Serien als Kachel mit Platte, ohne Regale', (await panel.locator('[data-merk-tiles] [data-kachel]').count()) === 3 && (await panel.locator('[data-merk-tiles] section').count()) === 0)
  {
    const box = await panel.locator('[data-merk-tiles] [data-kachel]').first().boundingBox()
    check('Kachel: 4:5, nicht das Poster 2:3', !!box && Math.abs(box.width / box.height - 0.8) < 0.03)
  }
  await desk.screenshot({ path: `${OUT}merkliste-kacheln.png` })
  await pickView('Kompakt')
  await panel.locator('[data-merk-compact]').waitFor({ timeout: 5000 }).catch(() => undefined)
  check('Ansicht „Kompakt“: jede Serie eine Zeile, keine breiten Karten', (await panel.locator('[data-merk-compact] [data-pick]').count()) === 3 && (await panel.locator('[data-merk-compact] .group').count()) === 3)
  await desk.screenshot({ path: `${OUT}merkliste-kompakt.png` })
  await pickView('Als Liste')
  await panel.locator('[data-merk-list]').waitFor({ timeout: 5000 }).catch(() => undefined)
  check('Ansicht „Als Liste“: je Serie eine Zeile mit Balken', (await panel.locator('[data-merk-list] li').count()) === 3 && (await panel.locator('[data-merk-list] li [role="progressbar"]').count()) === 3)
  // The order and the filters are a menu of the bar; what is on stands beside it and takes itself away.
  await panel.getByRole('button', { name: 'Filter', exact: true }).click()
  await desk.getByRole('button', { name: 'Nur offene Folgen', exact: true }).click()
  await desk.keyboard.press('Escape')
  const chip = panel.getByRole('button', { name: 'Filter „Nur offene Folgen“ entfernen' })
  await chip.waitFor({ timeout: 5000 }).catch(() => undefined)
  check('„Filter“: „Nur offene Folgen“ steht als Pille da', (await chip.count()) === 1)
  await chip.click()
  check('… und nimmt sich mit einem Klick weg', (await chip.count()) === 0 && (await panel.locator('[data-merk-list] li').count()) === 3)
  await pickView('Als Tabelle')
  const table = panel.locator('[data-merk-table]')
  await table.waitFor({ timeout: 5000 })
  const names = async () => table.locator('tbody tr').evaluateAll((rows) => rows.map((row) => row.querySelector('td button')?.textContent?.trim()))
  check('Ansicht „Als Tabelle“: eine Zeile je Serie, mit Spalten', (await table.locator('tbody tr').count()) === 3 && (await table.locator('thead th').count()) === 7)
  await table.getByRole('button', { name: /^Titel/ }).click()
  const az = await names()
  check('Tabelle: „Titel“ ordnet von A bis Z', JSON.stringify(az) === JSON.stringify([...az].sort((a, b) => a.localeCompare(b, 'de'))), az.join(', '))
  await table.getByRole('button', { name: /^Titel/ }).click()
  const za = await names()
  check('… ein zweiter Klick dreht es um', JSON.stringify(za) === JSON.stringify([...az].reverse()), za.join(', '))
  await desk.screenshot({ path: `${OUT}merkliste-tabelle.png` })
  await table.locator('tbody tr').first().locator('td').nth(3).click()
  await table.waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)
  check('Tabelle: ein Klick auf die Zeile öffnet die Serie', (await table.count()) === 0 && Boolean(await desk.evaluate(() => window.history.state?.merkliste)))
  check('Die Ansicht bleibt (gemerkt)', (await desk.evaluate(() => localStorage.getItem('sondra:merkliste:ansicht'))) === 'tabelle')
  await arch.close()
}

check('Keine Fehler auf der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
