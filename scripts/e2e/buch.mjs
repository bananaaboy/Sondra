// Books in „Lesen“ (EPUB): opened as single files and from the start page, turned and scrolled, the place kept to the
// sentence, contents, links and their way back, bookmarks — and nothing a book brings along runs or reaches the network.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'
import { makeEpub, prose } from '../epub-fixture.mjs'

const browser = await launch()
const errors = []
const evil = `<p class="mitte" id="kopf" onclick="window.__boese=1">Mitte</p><script>window.__boese=2</script><p>Vor <img src="https://boese.example/spion.png" onerror="window.__boese=3" alt="Spion"/> nach.</p>
<iframe src="https://boese.example/"></iframe><form action="https://boese.example/"><input name="x"/></form><p style="background:url(https://boese.example/bg.png)"><a href="javascript:window.__boese=4">Klick</a> und <a href="https://example.org/">hinaus</a>.</p>
<p>Siehe <a href="kapitel%203.xhtml#note1">die Anmerkung</a>.</p><p><img src="../bilder/vorne.png" alt="Vorne"/></p>`
const book = (title, seed) =>
  makeEpub({
    title,
    css: '.mitte { text-align: center; background: url(https://boese.example/css.png) } @import url("https://boese.example/a.css");',
    chapters: [
      ['Der Anfang', `<h1>Der Anfang</h1>${prose(30, seed)}<h2 id="mitte">Mittendrin</h2>${prose(10, seed + 1)}`],
      ['Böse Seite', evil + prose(3, seed + 2)],
      ['Anmerkungen', `${prose(12, seed + 3)}<p id="note1">Erste Anmerkung, ganz hinten.</p>`],
    ],
  })
const files = [
  { name: 'Wind Band 1.epub', mimeType: 'application/epub+zip', buffer: book('Wind 1', 1) },
  { name: 'Wind Band 2.epub', mimeType: 'application/epub+zip', buffer: book('Wind 2', 11) },
]
const wanted = []
const visit = async (viewport, options = {}) => {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block', ...options })
  await context.route(/boese\.example/, (route) => (wanted.push(route.request().url()), route.abort()))
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (error) => {
    if (!harmless(error)) errors.push(String(error))
  })
  return { context, page }
}
/** The first words on the page now, from the letters that lie in the window. */
const firstWords = (page) =>
  page.evaluate(() => {
    const box = document.querySelector('[data-book-stage]').getBoundingClientRect()
    const walker = document.createTreeWalker(document.querySelector('.book-text'), NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    while (walker.nextNode()) {
      const text = walker.currentNode.data
      for (let at = 0; at < text.length; at += 1) {
        range.setStart(walker.currentNode, at)
        range.setEnd(walker.currentNode, at + 1)
        const rect = range.getClientRects()[0]
        if (rect && rect.width > 0 && rect.left >= box.left - 1 && rect.left < box.right && rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1) return text.slice(at, at + 40)
      }
    }
    return null
  })
const counted = async (page) => Number((await page.locator('[data-book-page]').innerText()).split('/')[0])
const settle = (page) => page.waitForTimeout(450)

/* -- on a desk ------------------------------------------------------------------------------------------- */
{
  const { context, page } = await visit({ width: 1280, height: 860 })
  await page.goto(`${BASE}#lesen`)
  await page.getByRole('button', { name: 'Einzelne Dateien öffnen' }).waitFor()
  await page.locator('[data-lesen-files]').setInputFiles(files)
  await page.getByRole('button', { name: 'Lesen: Band 1' }).waitFor({ timeout: 15_000 })
  check('Zwei Bände geöffnet: eine Serie, gleich auf ihrer Seite, mit Bänden statt Kapiteln', (await page.getByRole('heading', { name: 'Wind', exact: true }).count()) === 1 && (await page.getByRole('region', { name: 'Bände' }).count()) === 1)
  check('…ohne Comick und ohne Leserichtung', (await page.getByRole('button', { name: 'Tracking' }).count()) === 0)
  await page.getByRole('button', { name: 'Lesen: Band 1' }).click()
  const reader = page.locator('[data-book-reader]')
  await reader.locator('.book-text h1').waitFor({ timeout: 15_000 })
  await settle(page)
  await page.screenshot({ path: `${OUT}buch-seite.png` })
  check('Das Buch steht in zwei Spalten, eine Seite hoch', await page.evaluate(() => getComputedStyle(document.querySelector('.book-text')).columnCount === '2' && document.querySelector('.book-text').scrollHeight <= document.querySelector('[data-book-stage]').clientHeight + 2))
  const first = await firstWords(page)
  await page.keyboard.press('ArrowRight')
  await settle(page)
  const second = await firstWords(page)
  check('Pfeil rechts blättert weiter', first?.startsWith('Der Anfang') && second !== first, `${first} → ${second}`)
  await page.keyboard.press('ArrowRight')
  await settle(page)
  const third = await firstWords(page)
  await page.keyboard.press('ArrowLeft')
  await settle(page)
  check('…und zurück auf genau dieselbe Seite', (await firstWords(page)) === second && third !== second)
  check('Die gezählte Seite wächst mit', (await counted(page)) >= 2, String(await counted(page)))

  // The place holds the sentence when the type grows.
  await reader.locator('[data-book-look]').click()
  const size = page.getByRole('slider', { name: 'Schriftgrösse' })
  const before = await firstWords(page)
  await size.fill('28')
  await settle(page)
  const grown = await page.evaluate((words) => {
    const stage = document.querySelector('[data-book-stage]').getBoundingClientRect()
    const walker = document.createTreeWalker(document.querySelector('.book-text'), NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const at = walker.currentNode.data.indexOf(words)
      if (at < 0) continue
      const range = document.createRange()
      range.setStart(walker.currentNode, at)
      range.setEnd(walker.currentNode, at + 1)
      const rect = range.getClientRects()[0]
      return rect.left >= stage.left - 1 && rect.left < stage.right
    }
    return false
  }, before)
  check('Grössere Schrift: derselbe Satz bleibt auf der Seite', grown, before)
  await reader.getByRole('button', { name: 'Dunkel' }).click()
  check('Dunkles Papier gilt für das Buch, nicht für Sondra', await page.evaluate(() => getComputedStyle(document.querySelector('[data-book-reader]')).backgroundColor === 'rgb(10, 17, 13)' && getComputedStyle(document.documentElement).colorScheme === 'light'))
  await page.screenshot({ path: `${OUT}buch-schrift.png` })
  await reader.getByRole('button', { name: 'Hell' }).click()
  await size.fill('19')
  await page.keyboard.press('Escape')

  // Contents, and a link with its way back.
  await reader.locator('[data-book-toc]').click()
  const toc = reader.locator('[data-book-panel="toc"]')
  check('Inhalt: vier Einträge aus dem Buch', (await toc.locator('li').count()) === 4)
  await toc.getByRole('button', { name: /Mittendrin/ }).click()
  await settle(page)
  check('Sprung an eine Stelle mitten im Kapitel', await page.evaluate(() => {
    const rect = [...document.querySelectorAll('.book-text h2')].find((node) => node.textContent === 'Mittendrin').getBoundingClientRect()
    return rect.left >= 0 && rect.left < innerWidth
  }))
  await reader.locator('[data-book-toc]').click()
  await toc.getByRole('button', { name: /Böse Seite/ }).click()
  await settle(page)
  const text = await page.evaluate(() => document.querySelector('.book-text').innerHTML)
  check('Aus dem Buch kommt nur Text: kein Skript, kein Rahmen, kein Formular, keine Adresse', !/script|iframe|<form|<input|onclick|onerror|javascript:|boese/i.test(text), text.slice(0, 300))
  check('…und nichts davon lief', (await page.evaluate(() => window.__boese)) === undefined)
  check('Die Mitte bleibt die Mitte', await page.evaluate(() => getComputedStyle(document.querySelector('.book-text p')).textAlign === 'center'))
  check('Das Bild aus dem Buch steht da', await page.waitForFunction(() => [...document.querySelectorAll('.book-text img')].some((image) => image.naturalWidth === 10), null, { timeout: 5000 }).then(() => true, () => false))
  check('Ein Link nach aussen öffnet ein eigenes Fenster, ohne Herkunft', (await reader.getByRole('link', { name: 'hinaus' }).getAttribute('rel'))?.includes('noopener') === true)
  const here = await counted(page)
  await reader.getByRole('link', { name: 'die Anmerkung' }).click()
  await settle(page)
  check('Ein Link im Buch führt zur Anmerkung', await page.evaluate(() => {
    const rect = [...document.querySelectorAll('.book-text p')].find((node) => node.textContent.startsWith('Erste Anmerkung')).getBoundingClientRect()
    return rect.left >= 0 && rect.left < innerWidth
  }))
  const stand = () => page.evaluate(() => Object.values({ ...JSON.parse(localStorage.getItem('sondra:lesen:stand') ?? '{}'), ...JSON.parse(localStorage.getItem('sondra:lesen:hier') ?? '{}') })[0])
  await page.waitForTimeout(500)
  check('…ohne dass das Buch damit als gelesen gilt, auch wenn sie auf der letzten Seite steht', (await stand())?.page === here - 1, JSON.stringify(await stand()))
  await reader.locator('[data-book-back]').click()
  await settle(page)
  check('…und „Zurück zu Seite …“ zurück', (await counted(page)) === here && (await reader.locator('[data-book-back]').count()) === 0)

  // A bookmark, with its words.
  await page.keyboard.press('b')
  await reader.locator('[data-book-toc]').click()
  check('Lesezeichen mit den ersten Worten der Seite', /Mitte/.test(await toc.getByRole('heading', { name: 'Lesezeichen' }).locator('xpath=..').innerText()))
  await page.screenshot({ path: `${OUT}buch-inhalt.png` })
  await page.keyboard.press('Escape')

  // Left and opened again: the same sentence.
  const words = await firstWords(page)
  await page.waitForTimeout(500)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Weiterlesen: Band 1' }).click()
  await reader.locator('.book-text p').first().waitFor()
  await settle(page)
  check('Wieder geöffnet: derselbe Satz', (await firstWords(page)) === words, `${words} / ${await firstWords(page)}`)

  // To the end, and on into the next volume.
  await page.keyboard.press('End')
  await settle(page)
  await page.keyboard.press('ArrowRight')
  await reader.locator('[data-book-end]').waitFor()
  await page.screenshot({ path: `${OUT}buch-ende.png` })
  await reader.getByRole('button', { name: 'Weiter mit Band 2' }).click()
  await page.waitForFunction(() => document.querySelector('.book-text')?.textContent.includes('Absatz 11-1'), null, { timeout: 10_000 })
  check('Am Ende geht es mit Band 2 weiter', true)
  await page.waitForTimeout(500)
  await page.keyboard.press('Escape')
  const stands = await page.evaluate(() => ({ ...JSON.parse(localStorage.getItem('sondra:lesen:stand') ?? '{}'), ...JSON.parse(localStorage.getItem('sondra:lesen:hier') ?? '{}') }))
  const done = Object.entries(stands).find(([key]) => key.endsWith('band 1'))?.[1]
  const begun = Object.entries(stands).find(([key]) => key.endsWith('band 2'))?.[1]
  check('Band 1 gilt als gelesen, Band 2 als angefangen', done?.page === done?.total - 1 && begun?.page === 0 && begun.total > 1, JSON.stringify(stands))

  // Scrolled instead of turned.
  await page.getByRole('button', { name: 'Weiterlesen: Band 2' }).click()
  await reader.locator('[data-book-look]').click()
  await reader.getByRole('button', { name: 'Scrollen' }).click()
  await page.keyboard.press('Escape')
  await settle(page)
  const stage = reader.locator('[data-book-stage]')
  for (let i = 0; i < 40 && (await reader.locator('[data-part="2"]').count()) === 0; i += 1) {
    await stage.evaluate((box) => box.scrollBy(0, box.clientHeight * 2))
    await page.waitForTimeout(60)
  }
  check('Scrollen: die nächsten Kapitel hängen sich darunter', (await reader.locator('[data-part]').count()) === 3)
  await stage.evaluate((box) => box.scrollTo(0, box.scrollHeight))
  await settle(page)
  check('…und am Ende ist das Buch gelesen', (await counted(page)) === Number((await page.locator('[data-book-page]').innerText()).split('/')[1]))
  await reader.locator('[data-book-look]').click()
  await reader.getByRole('button', { name: 'Blättern' }).click()
  await context.close()
}

/* -- on a phone, chosen on the start page ----------------------------------------------------------------- */
{
  const { context, page } = await visit({ width: 390, height: 844 }, { hasTouch: true, isMobile: true })
  await page.goto(BASE)
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Datei auswählen' }).first().tap()
  await (await chooser).setFiles({ name: 'Feld.epub', mimeType: 'application/epub+zip', buffer: book('Feld', 21) })
  await page.getByRole('button', { name: 'Lesen: Feld' }).waitFor({ timeout: 15_000 })
  check('Ein Buch auf der Startseite gewählt öffnet „Lesen“', page.url().endsWith('#lesen'), page.url())
  await page.getByRole('button', { name: 'Lesen: Feld' }).tap()
  const reader = page.locator('[data-book-reader]')
  await reader.locator('.book-text h1').waitFor({ timeout: 15_000 })
  await settle(page)
  const first = await firstWords(page)
  await page.touchscreen.tap(360, 420)
  await settle(page)
  const second = await firstWords(page)
  check('Handy: ein Tipp rechts blättert, die Leisten gehen', second !== first && (await reader.locator('[data-book-toc]').count()) === 0, `${first} → ${second}`)
  await page.screenshot({ path: `${OUT}buch-handy.png` })
  const cdp = await context.newCDPSession(page)
  const drag = async (from, to) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from, y: 500 }] })
    for (let i = 1; i <= 6; i += 1) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from + ((to - from) * i) / 6, y: 500 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await settle(page)
  }
  await drag(80, 330)
  check('Handy: nach rechts gewischt geht es zurück', (await firstWords(page)) === first, await firstWords(page))
  await page.touchscreen.tap(195, 420)
  await settle(page)
  check('Handy: ein Tipp in die Mitte holt die Leisten', (await reader.locator('[data-book-toc]').count()) === 1)
  await reader.locator('[data-book-look]').tap()
  await settle(page)
  await page.screenshot({ path: `${OUT}buch-handy-schrift.png` })
  check('Handy: nichts ragt aus dem Bild', await page.evaluate(() => [...document.querySelectorAll('[data-book-reader] aside *, [data-book-reader] .drop *')].every((node) => { const rect = node.getBoundingClientRect(); return rect.width === 0 || (rect.left >= -1 && rect.right <= innerWidth + 1) })))
  await context.close()
}

check('Nichts aus dem Buch fragte im Netz', wanted.length === 0, wanted.join(' '))
check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
