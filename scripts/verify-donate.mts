/**
 * Donations without Windows: the page's reading of the Store helper's answers (src/lib/donate.ts) and the main
 * process's door to it (desktop/storeDonate.mjs) with a stand-in for SondraStore.exe. The helper itself is compiled
 * and started in the Store package by the Desktop workflow; a real purchase is not part of any test.
 *
 *   npm run verify:donate
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { cleanLink, donationProblem, formatLike, linkFor, nameAmounts, planDonation, priceValue, readAmount, readDonations, readPurchase, type Donation } from '../src/lib/donate'
// @ts-expect-error — plain ESM of the desktop app, no types
import { createDonations, handleNumber, lastAnswer, STORE_ID } from '../desktop/storeDonate.mjs'

let failed = 0
function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : ` — ${detail}`}`)
  if (!ok) failed += 1
}

/* -- prices ------------------------------------------------------------------------------------------------------ */

check('CHF 3.00', priceValue('CHF 3.00') === 3)
check('3,00 €', priceValue('3,00 €') === 3)
check('€1.50', priceValue('€1.50') === 1.5)
check('CHF 1’000.50', priceValue('CHF 1’000.50') === 1000.5, String(priceValue('CHF 1’000.50')))
check('1.000,50 €', priceValue('1.000,50 €') === 1000.5, String(priceValue('1.000,50 €')))
check('$10', priceValue('$10') === 10)
check('¥500', priceValue('¥500') === 500)
check('kein Preis zuletzt', priceValue('') === Number.POSITIVE_INFINITY)

/* -- the list ---------------------------------------------------------------------------------------------------- */

const list = readDonations({
  ok: true,
  products: [
    { id: '9NBLGGH4R315', title: 'Grosse Spende', description: 'Danke', price: 'CHF 10.00' },
    { id: '9NBLGGH4R316', title: 'Kleine\u0007 Spende', description: '', price: 'CHF 1.00' },
    { id: 'kaputt', title: 'Falsche ID', price: 'CHF 2.00' },
    { id: '9NBLGGH4R3150', title: 'Zu lang', price: 'CHF 2.50' },
    { id: '9NBLGGH4R317', title: '', price: 'CHF 3.00' },
    null,
    'Text',
  ],
})
check('Liste gelesen', list.ok)
if (list.ok) {
  check('falsche IDs und Müll fallen weg', list.items.length === 3, String(list.items.length))
  check('kleinster Betrag zuerst', list.items.map((item) => item.price).join('|') === 'CHF 1.00|CHF 3.00|CHF 10.00', list.items.map((item) => item.price).join('|'))
  check('Steuerzeichen entfernt', list.items[0].title === 'Kleine  Spende', JSON.stringify(list.items[0].title))
  check('leerer Titel heisst Spende', list.items[1].title === 'Spende')
}
const refused = readDonations({ ok: false, reason: 'store', detail: '0x80072EFD' })
check('Ablehnung des Stores', !refused.ok && refused.reason === 'store')
check('keine Antwort', !readDonations(null).ok)
const empty = readDonations({ ok: true, products: [] })
check('leere Liste', empty.ok && empty.items.length === 0)

/* -- purchases --------------------------------------------------------------------------------------------------- */

check('gespendet', readPurchase({ ok: true, status: 'done', fulfilled: true }).status === 'done')
check('abgebrochen', readPurchase({ ok: true, status: 'cancelled' }).status === 'cancelled')
const error = readPurchase({ ok: false, reason: 'network' })
check('Netzfehler', error.status === 'error' && error.reason === 'network')
check('Unsinn ist ein Fehler', readPurchase({ ok: true, status: 'gratis' }).status === 'error')
check('jeder Grund hat einen Satz', ['network', 'server', 'store', 'busy', 'timeout', 'helper', 'x'].every((reason) => donationProblem(reason).length > 10))

/* -- links ------------------------------------------------------------------------------------------------------- */

check('https gilt', cleanLink(' https://example.org/spenden ') === 'https://example.org/spenden')
check('http nicht', cleanLink('http://example.org') === null)
check('javascript: nicht', cleanLink('javascript:alert(1)') === null)
check('leer nicht', cleanLink('') === null && cleanLink(undefined) === null)

/* -- names --------------------------------------------------------------------------------------------------------- */

const named = nameAmounts([1, 3, 5, 10, 20, 50]).map((entry) => entry.name)
check('Namen nach Betrag', named.join('|') === 'Ein Kaffee|Eine Folge|Ein Filmabend|Eine Staffel|Die ganze Serie|Das ganze Studio', named.join('|'))
const close = nameAmounts([1, 2, 3]).map((entry) => entry.name)
check('zwei kleine Beträge: der grössere nimmt den nächsten Namen', close.join('|') === 'Ein Kaffee|Eine Folge|Ein Filmabend', close.join('|'))
const many = nameAmounts([1, 2, 3, 4, 5, 6, 7, 8])
check('nie zweimal derselbe Name', new Set(many.map((entry) => entry.name)).size === many.length)
check('jeder Name hat einen Satz', many.every((entry) => entry.line.length > 5))

/* -- an amount of one's own ------------------------------------------------------------------------------------------ */

const tier = (id: string, price: string): Donation => ({ id, title: '', description: '', price })
const tiers = [tier('9NBLGGH4R301', 'CHF 1.00'), tier('9NBLGGH4R303', 'CHF 3.00'), tier('9NBLGGH4R305', 'CHF 5.00'), tier('9NBLGGH4R310', 'CHF 10.00')]
const prices = (plan: ReturnType<typeof planDonation>) => plan?.steps.map((step) => step.price).join(' + ') ?? 'keiner'
const eightPlan = planDonation(tiers, 8)
check("8 = 5 + 3, zwei Schritte", eightPlan?.exact === true && eightPlan.total === 8 && prices(eightPlan) === "CHF 5.00 + CHF 3.00", prices(eightPlan))
const six = planDonation(tiers, 6)
check('6 = 5 + 1 (oder 3 + 3), zwei Schritte', six?.exact === true && six.steps.length === 2, prices(six))
const twentyThree = planDonation(tiers, 23)
check('23 = 10 + 10 + 3, die wenigsten Schritte', twentyThree?.exact === true && prices(twentyThree) === 'CHF 10.00 + CHF 10.00 + CHF 3.00', prices(twentyThree))
const half = planDonation(tiers, 7.5)
check('7.50 geht nicht genau: 7.00', half?.exact === false && half.total === 7, `${half?.total}`)
check('kleiner als die kleinste Stufe: kein Plan', planDonation(tiers, 0.5) === null)
check('zu viele Schritte: der nächste kleinere Betrag', (planDonation([tier('9NBLGGH4R301', 'CHF 1.00')], 9)?.total ?? 0) === 6)
const euros = planDonation([tier('9NBLGGH4R302', '2,00 €'), tier('9NBLGGH4R305', '5,00 €')], 9)
check('Euro mit Komma: 9 = 5 + 2 + 2', euros?.exact === true && euros.steps.length === 3, prices(euros))
check('Format wie die Store-Preise (CHF)', formatLike('CHF 3.00', 8) === 'CHF 8.00', formatLike('CHF 3.00', 8))
check('Format wie die Store-Preise (€)', formatLike('3,00 €', 7.5) === '7,50 €', formatLike('3,00 €', 7.5))
check('Format wie die Store-Preise ($)', formatLike('$3.00', 12) === '$12.00', formatLike('$3.00', 12))
check('Betrag lesen', readAmount('7') === 7 && readAmount('7,50') === 7.5 && readAmount(' 12.5 ') === 12.5)
check('Unsinn ist kein Betrag', [ '', 'abc', '-3', '0', '1e3', '7.555', '99999'].every((text) => Number.isNaN(readAmount(text))))

/* -- a link that takes the amount ------------------------------------------------------------------------------------ */

check('{betrag} bleibt im Link', cleanLink('https://paypal.me/sondra/{betrag}') === 'https://paypal.me/sondra/{betrag}')
check('zweimal {betrag} nicht', cleanLink('https://x.example/{betrag}/{betrag}') === null)
check('Betrag eingesetzt', linkFor('https://paypal.me/sondra/{betrag}', 7) === 'https://paypal.me/sondra/7' && linkFor('https://x.example/?a={betrag}', 7.5) === 'https://x.example/?a=7.50')

/* -- the main process's door ------------------------------------------------------------------------------------- */

check('Store-ID', STORE_ID.test('9NBLGGH4R315') && !STORE_ID.test('9nblggh4r315') && !STORE_ID.test('9NBLGGH4R315 & calc'))
const eight = Buffer.alloc(8)
eight.writeBigUInt64LE(0x0003_0a2cn)
check('Fenster-Handle 64 Bit', handleNumber(eight) === String(0x0003_0a2c))
const four = Buffer.alloc(4)
four.writeUInt32LE(4242)
check('Fenster-Handle 32 Bit', handleNumber(four) === '4242')
check('letzte JSON-Zeile', lastAnswer('Rauschen\r\n{"ok":true,"a":1}\r\n{"ok":true,"a":2}\r\n')?.a === 2)
check('keine JSON-Zeile', lastAnswer('nichts\n[1,2]') === null)

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sondra-spende-'))
const helper = path.join(dir, 'SondraStore.exe')
fs.writeFileSync(helper, '')
const owner = { isDestroyed: () => false, getNativeWindowHandle: () => eight }
const calls: string[][] = []
type Done = (error: (Error & { killed?: boolean; code?: number }) | null, stdout: string) => void
const answers: Record<string, (args: string[], done: Done) => void> = {
  products: (_args, done) => done(null, '{"ok":true,"products":[{"id":"9NBLGGH4R315","title":"Kaffee","description":"","price":"CHF 3.00"}]}\n'),
  buy: (_args, done) => setTimeout(() => done(null, '{"ok":true,"status":"done","fulfilled":true}\n'), 30),
}
const fake = (file: string, args: string[], _options: unknown, done: Done) => {
  check('ruft genau den Helfer', file === helper)
  calls.push(args)
  answers[args[0]](args, done)
}
const lines: string[] = []
const door = createDonations({ helper, store: true, window: () => owner, log: (line: string) => lines.push(line), run: fake })
const status = await door.handle('status')
check('Status: da', status.available === true && status.store === true)
const products = await door.handle('products')
check('Liste durchgereicht', products.ok === true && products.products.length === 1)
check('falsche ID kommt nicht zum Helfer', (await door.handle('buy', ['../../x'])).reason === 'bad-id' && calls.length === 1)
const first = door.handle('buy', ['9NBLGGH4R315'])
const second = await door.handle('buy', ['9NBLGGH4R315'])
check('ein Kauf zugleich', second.reason === 'busy', JSON.stringify(second))
const bought = await first
check('Kauf durchgereicht', bought.ok === true && bought.status === 'done')
check('Handle als Zahl', calls[1]?.[0] === 'buy' && calls[1]?.[2] === String(0x0003_0a2c), JSON.stringify(calls[1]))
check('protokolliert ohne Zahlungsdaten', lines.some((line) => line.includes('9NBLGGH4R315 → done')), lines.join(' / '))

answers.products = (_args, done) => done(Object.assign(new Error('weg'), { killed: true }), '')
check('Zeitüberschreitung', (await door.handle('products')).reason === 'timeout')
answers.products = (_args, done) => done(Object.assign(new Error('kaputt'), { code: 3 }), 'kein JSON')
check('Helfer ohne Antwort', (await door.handle('products')).reason === 'helper')

const outside = createDonations({ helper, store: false, window: () => owner, run: fake })
check('ausserhalb des Stores nicht da', (await outside.handle('status')).available === false && (await outside.handle('products')).reason === 'unavailable')
const without = createDonations({ helper: path.join(dir, 'fehlt.exe'), store: true, window: () => owner, run: fake })
const missing = await without.handle('status')
check('ohne Helfer nicht da, aber Store', missing.available === false && missing.store === true)
const closed = createDonations({ helper, store: true, window: () => null, run: fake })
check('ohne Fenster kein Kauf', (await closed.handle('buy', ['9NBLGGH4R315'])).reason === 'no-window')
fs.rmSync(dir, { recursive: true, force: true })

/* -- the helper's source ----------------------------------------------------------------------------------------- */

// Code only: the comments may name what C# 5 lacks.
const source = fs.readFileSync('desktop/store/SondraStore.cs', 'utf8').replace(/\/\/.*$/gm, '')
check('C# 5: kein $"…"', !/\$"/.test(source))
check('C# 5: kein ?.', !/\w\?\./.test(source))
check('C# 5: kein nameof', !/\bnameof\(/.test(source))
check('meldet jede Spende erfüllt', (source.match(/ReportConsumableFulfillmentAsync/g) ?? []).length >= 2)
check('der Kontext ist StoreContext.GetDefault()', source.includes('StoreContext.GetDefault()') && !source.includes('GetForCurrentUser'))
check('nur Verbrauchsartikel', source.includes('"UnmanagedConsumable"') && !source.includes('"Durable"'))

if (failed) {
  console.error(`\n${failed} Prüfung(en) fehlgeschlagen.`)
  process.exit(1)
}
console.log('\nSpenden: alles geprüft.')
