// What follows a finished series (AniList, answered here), the goal of the week on the start page, and
// Einstellungen → Speicher: measured, cleaned up, and nothing gone that was not named.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

const browser = await launch()
const errors = []
const monday = (() => {
  const day = new Date()
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - ((day.getDay() + 6) % 7)).getTime() + 1000
})()
const LIST = [
  {
    id: 'frieren',
    kind: 'series',
    title: 'Frieren',
    status: 'done',
    season: 1,
    episode: 3,
    seasons: [{ number: 1, episodes: 3, watched: [1, 2, 3] }],
    history: [1, 2, 3].map((episode) => ({ id: `h${episode}`, season: 1, episode, at: episode === 1 ? monday - 86_400_000 : monday + episode * 1000 })),
    addedAt: 1,
    updatedAt: 1,
  },
]
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
await context.addInitScript((list) => {
  if (!localStorage.getItem('sondra:saved_links')) localStorage.setItem('sondra:saved_links', JSON.stringify(list))
}, LIST)
const node = (id, format, episodes, status, title) => ({ id, type: 'ANIME', format, status, episodes, seasonYear: 2026, startDate: { year: 2027, month: 1, day: 16 }, title: { romaji: title, english: null }, coverImage: null })
const asked = []
let answers = 'ok'
await context.route('https://graphql.anilist.co/**', async (route) => {
  const { variables } = route.request().postDataJSON()
  asked.push(variables)
  if (answers === 'offline') return route.abort()
  const media = variables.search
    ? { ...node(1, 'TV', 3, 'FINISHED', 'Frieren'), relations: { edges: [{ relationType: 'SEQUEL', node: node(2, 'TV', 10, 'NOT_YET_RELEASED', 'Frieren 2') }] } }
    : { ...node(2, 'TV', 10, 'NOT_YET_RELEASED', 'Frieren 2'), relations: { edges: [] } }
  return route.fulfill({ json: { data: { Media: media } }, headers: { 'access-control-allow-origin': '*' } })
})
const page = await context.newPage()
page.on('pageerror', (error) => {
  if (!harmless(error)) errors.push(String(error))
})
const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('sondra:saved_links') ?? '[]'))

/* -- the goal of the week -------------------------------------------------------------------------- */
await page.goto(BASE)
await page.locator('[data-week-goal="none"]').click()
const goal = page.getByRole('dialog', { name: 'Wochenziel' })
await goal.waitFor()
await goal.getByRole('textbox', { name: 'Folgen in der Woche' }).fill('3')
await goal.getByRole('textbox', { name: 'Kapitel in der Woche' }).fill('0')
await goal.getByRole('button', { name: 'Übernehmen' }).click()
const line = page.locator('section[data-week-goal]')
await line.waitFor()
check('Wochenziel: zwei Folgen dieser Woche zählen, die von davor nicht', (await line.locator('[data-week-count="Folgen"]').innerText()).trim() === '2 von 3', await line.innerText())
check('…ohne Ziel für Kapitel steht dort keins', (await line.locator('[data-week-count="Kapitel"]').count()) === 0)
await page.waitForTimeout(500)
await page.screenshot({ path: `${OUT}ziele-start.png` })
await line.getByRole('button', { name: 'Ändern' }).click()
await goal.getByRole('button', { name: 'Folgen: eins weniger' }).click()
await goal.getByRole('button', { name: 'Übernehmen' }).click()
check('Ziel erreicht: die Zeile sagt es', await page.locator('section[data-week-goal="done"]').getByText('Wochenziel erreicht').waitFor({ timeout: 4000 }).then(() => true, () => false))
await page.reload()
check('Das Ziel bleibt nach dem Neuladen', await page.locator('section[data-week-goal="done"]').waitFor({ timeout: 8000 }).then(() => true, () => false))
await line.getByRole('button', { name: 'Ändern' }).click()
await goal.getByRole('button', { name: 'Kein Ziel mehr' }).click()
check('„Kein Ziel mehr“ nimmt die Zeile weg', await page.locator('[data-week-goal="none"]').waitFor({ timeout: 4000 }).then(() => true, () => false))

/* -- what follows --------------------------------------------------------------------------------- */
await page.goto(`${BASE}#merkliste`)
await page.getByText('Frieren').first().click()
const offer = page.locator('[data-sequel]')
await offer.waitFor()
check('Fertige Serie: „Fortsetzung suchen“, und noch wurde nichts gefragt', asked.length === 0 && (await offer.getByRole('button', { name: 'Fortsetzung suchen' }).count()) === 1)
answers = 'offline'
await offer.getByRole('button', { name: 'Fortsetzung suchen' }).click()
check('Ohne Verbindung sagt es das', await offer.getByText('AniList war nicht zu erreichen').waitFor({ timeout: 5000 }).then(() => true, () => false))
answers = 'ok'
await offer.getByRole('button', { name: 'Noch einmal suchen' }).click()
await offer.getByText('Frieren 2').waitFor()
const said = await offer.innerText()
check('Gefunden: Staffel 2, Folgen, angekündigt mit Datum', /Staffel 2/.test(said) && /10 Folgen/.test(said) && /16\. Januar 2027/.test(said), said)
check('Gefragt wurde nur nach dem Titel', JSON.stringify(asked.at(-1)) === '{"search":"Frieren"}', JSON.stringify(asked))
await page.screenshot({ path: `${OUT}ziele-fortsetzung.png` })
await offer.getByRole('button', { name: 'Vormerken' }).click()
await page.waitForTimeout(400)
const [item] = await saved()
check('Vorgemerkt: Staffel 2 mit zehn Folgen, unter „Später“, Gesehenes bleibt', item.status === 'later' && item.season === 2 && item.episode === 1 && item.seasons[1]?.episodes === 10 && item.seasons[0].watched.length === 3, JSON.stringify(item))

/* -- Einstellungen → Speicher ----------------------------------------------------------------------- */
await page.goto(BASE)
await page.evaluate(async () => {
  const cache = await caches.open('transformers-cache')
  await cache.put('https://huggingface.co/whisper/model.onnx', new Response(new Uint8Array(3_000_000), { headers: { 'content-length': '3000000' } }))
})
await page.locator('header [data-settings-button]').click()
const sheet = page.getByRole('dialog', { name: 'Einstellungen' })
await sheet.locator('[data-settings-nav="speicher"]').click()
const model = sheet.locator('[data-storage="modelle"]')
await model.waitFor({ timeout: 15_000 })
check('Speicher: das Sprachmodell steht mit seiner Grösse da', Number(await model.getAttribute('data-bytes')) === 3_000_000, await model.innerText())
check('…und eine Summe', /\d/.test(await sheet.locator('[data-storage-sum]').innerText()))
check('Merkliste und Stände lassen sich hier nicht löschen', (await sheet.locator('[data-storage="daten"]').getByRole('button').count()) === 0)
await page.waitForTimeout(600)
await page.screenshot({ path: `${OUT}ziele-speicher.png` })
await model.getByRole('button', { name: 'Löschen …' }).click()
check('Löschen fragt nach und sagt, was dann ist', await model.getByText('Beim nächsten Gebrauch werden sie neu geladen.').isVisible())
await model.getByRole('button', { name: 'Abbrechen' }).click()
check('Abbrechen lässt es liegen', await page.evaluate(() => caches.has('transformers-cache')))
await model.getByRole('button', { name: 'Löschen …' }).click()
await model.getByRole('button', { name: 'Löschen', exact: true }).click()
await model.waitFor({ state: 'detached', timeout: 10_000 })
check('Gelöscht: das Modell ist weg, die Merkliste noch da', !(await page.evaluate(() => caches.has('transformers-cache'))) && (await saved()).length === 1)

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
