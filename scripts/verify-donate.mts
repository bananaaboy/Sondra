/**
 * Donations: how the setting `SPENDEN_URL` becomes a way to donate (src/lib/donate.ts) — one page, a page that takes
 * the amount (`{betrag}`), or a list of Stripe Payment Links (`5=https://…, frei=https://…`) — the names of the
 * amounts and a typed amount of one's own. No payment is part of any test.
 *
 *   npm run verify:donate
 */

import { cleanLink, donationSetting, DONATIONS_PAUSED, linkFor, MAX_LINKS, nameAmounts, readAmount, readDonationSetting } from '../src/lib/donate'

let failed = 0
function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : ` — ${detail}`}`)
  if (!ok) failed += 1
}

/* -- links ------------------------------------------------------------------------------------------------------- */

check('https gilt', cleanLink(' https://example.org/spenden ') === 'https://example.org/spenden')
check('http nicht', cleanLink('http://example.org') === null)
check('javascript: nicht', cleanLink('javascript:alert(1)') === null)
check('leer nicht', cleanLink('') === null && cleanLink(undefined) === null)
check('kein Passwort in der Adresse', cleanLink('https://a:b@example.org/') === null)

/* -- on hiatus --------------------------------------------------------------------------------------------------- */

check('Spenden ruhen (1.3.9)', DONATIONS_PAUSED === true)
check('… auch mit gesetzter Adresse kein Weg', readDonationSetting(donationSetting(undefined, 'https://buy.stripe.com/test_abc')) === null)
check('… wieder an: die Adresse des Baus gilt', readDonationSetting(donationSetting(undefined, 'https://buy.stripe.com/test_abc', false))?.kind === 'page')

/* -- the setting ------------------------------------------------------------------------------------------------- */

const page = readDonationSetting('https://buy.stripe.com/test_abc')
check('eine Adresse: eine Seite', page?.kind === 'page' && page.url === 'https://buy.stripe.com/test_abc', JSON.stringify(page))
const template = readDonationSetting('https://paypal.me/sondra/{betrag}', 'EUR')
check('mit {betrag}: Beträge hier', template?.kind === 'template' && template.currency === 'EUR', JSON.stringify(template))
check('nichts: kein Weg', readDonationSetting('') === null && readDonationSetting(undefined) === null && readDonationSetting('  ') === null)
check('http: kein Weg', readDonationSetting('http://buy.stripe.com/x') === null)

const list = readDonationSetting(
  '10=https://buy.stripe.com/zehn, 2=https://buy.stripe.com/zwei;\n5=https://buy.stripe.com/fuenf\nfrei=https://buy.stripe.com/frei',
)
check('Liste: gelesen', list?.kind === 'links', JSON.stringify(list))
if (list?.kind === 'links') {
  check('Liste: kleinster Betrag zuerst', list.amounts.map((entry) => entry.value).join(',') === '2,5,10', JSON.stringify(list.amounts))
  check('Liste: jeder Betrag seine Seite', list.amounts[1].url === 'https://buy.stripe.com/fuenf')
  check('Liste: frei ist der eigene Betrag', list.free === 'https://buy.stripe.com/frei')
  check('Liste: Währung CHF als Vorgabe', list.currency === 'CHF')
}
const comma = readDonationSetting('7.50=https://buy.stripe.com/a, 3=https://buy.stripe.com/b')
check('Rappen mit Punkt', comma?.kind === 'links' && comma.amounts[1].value === 7.5, JSON.stringify(comma))
const query = readDonationSetting('5=https://buy.stripe.com/a?prefilled_promo_code=X')
check('eine Adresse mit „=“ darin', query?.kind === 'links' && query.amounts[0].url.endsWith('prefilled_promo_code=X'), JSON.stringify(query))
const onlyFree = readDonationSetting('frei=https://buy.stripe.com/frei')
check('nur frei: eine Seite', onlyFree?.kind === 'page' && onlyFree.url === 'https://buy.stripe.com/frei', JSON.stringify(onlyFree))
const noFree = readDonationSetting('5=https://buy.stripe.com/a')
check('ohne frei: kein eigener Betrag', noFree?.kind === 'links' && noFree.free === null)
check('ein schlechter Eintrag: keine Liste', readDonationSetting('5=https://buy.stripe.com/a, 10=http://buy.stripe.com/b') === null)
check('Unsinn in der Liste: keine Liste', readDonationSetting('5=https://buy.stripe.com/a, zehn=https://buy.stripe.com/b') === null)
check('derselbe Betrag zweimal: keine Liste', readDonationSetting('5=https://buy.stripe.com/a, 5=https://buy.stripe.com/b') === null)
check('zweimal frei: keine Liste', readDonationSetting('frei=https://buy.stripe.com/a, frei=https://buy.stripe.com/b') === null)
check('{betrag} in der Liste: keine Liste', readDonationSetting('5=https://x.example/{betrag}') === null)
check('Komma als Dezimalzeichen geht nicht (das Komma trennt)', readDonationSetting('7,50=https://buy.stripe.com/a') === null)
check('null ist kein Betrag', readDonationSetting('0=https://buy.stripe.com/a') === null)
const tooMany = Array.from({ length: MAX_LINKS + 1 }, (_, index) => `${index + 1}=https://buy.stripe.com/${index}`).join(',')
check(`mehr als ${MAX_LINKS} Beträge: keine Liste`, readDonationSetting(tooMany) === null)

/* -- names ------------------------------------------------------------------------------------------------------- */

const named = nameAmounts([1, 3, 5, 10, 20, 50]).map((entry) => entry.name)
check('Namen nach Betrag', named.join('|') === 'Ein Kaffee|Eine Folge|Ein Filmabend|Eine Staffel|Die ganze Serie|Das ganze Studio', named.join('|'))
const close = nameAmounts([1, 2, 3]).map((entry) => entry.name)
check('zwei kleine Beträge: der grössere nimmt den nächsten Namen', close.join('|') === 'Ein Kaffee|Eine Folge|Ein Filmabend', close.join('|'))
const many = nameAmounts([1, 2, 3, 4, 5, 6, 7, 8])
check('nie zweimal derselbe Name', new Set(many.map((entry) => entry.name)).size === many.length)
check('jeder Name hat einen Satz', many.every((entry) => entry.line.length > 5))

/* -- an amount of one's own ---------------------------------------------------------------------------------------- */

check('Betrag lesen', readAmount('7') === 7 && readAmount('7,50') === 7.5 && readAmount(' 12.5 ') === 12.5)
check('Unsinn ist kein Betrag', ['', 'abc', '-3', '0', '1e3', '7.555', '99999'].every((text) => Number.isNaN(readAmount(text))))
check('{betrag} bleibt im Link', cleanLink('https://paypal.me/sondra/{betrag}') === 'https://paypal.me/sondra/{betrag}')
check('zweimal {betrag} nicht', cleanLink('https://x.example/{betrag}/{betrag}') === null)
check(
  'Betrag eingesetzt',
  linkFor('https://paypal.me/sondra/{betrag}', 7) === 'https://paypal.me/sondra/7' && linkFor('https://x.example/?a={betrag}', 7.5) === 'https://x.example/?a=7.50',
)

if (failed) {
  console.error(`\n${failed} Prüfung(en) fehlgeschlagen.`)
  process.exit(1)
}
console.log('\nSpenden: alles geprüft.')
