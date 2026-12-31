/**
 * Pure calendar rules, priority resolution, mutual exclusion, persistence, legacy `sondra:schnee` migration,
 * and backward-compatible `snow.ts` wrapper for Festtage (`src/lib/festtage.ts` + `src/lib/snow.ts`) under Node.
 *
 *   npx esbuild scripts/verify-festtage.mts --bundle --platform=node --format=esm --outfile=node_modules/.verify-festtage.mjs && node node_modules/.verify-festtage.mjs
 */

import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

process.env.TZ = 'Europe/Berlin'

class MemoryStorage {
  #map = new Map<string, string>()
  get length() {
    return this.#map.size
  }
  key(index: number) {
    return [...this.#map.keys()][index] ?? null
  }
  getItem(key: string) {
    return this.#map.has(key) ? this.#map.get(key)! : null
  }
  setItem(key: string, value: string) {
    this.#map.set(key, String(value))
  }
  removeItem(key: string) {
    this.#map.delete(key)
  }
  clear() {
    this.#map.clear()
  }
}

const store = new MemoryStorage()
;(globalThis as { localStorage?: unknown }).localStorage = store

const initMode = process.env.VERIFY_FESTTAGE_INIT ?? ''
if (initMode === 'legacy-always') {
  store.setItem('sondra:schnee', 'always')
} else if (initMode === 'legacy-off') {
  store.setItem('sondra:schnee', 'off')
} else if (initMode === 'corrupt-json') {
  store.setItem('sondra:festtage', '{broken json')
} else if (initMode === 'corrupt-json-legacy') {
  store.setItem('sondra:festtage', '{broken json')
  store.setItem('sondra:schnee', 'always')
} else if (initMode === 'saved-multi-always') {
  store.setItem('sondra:festtage', JSON.stringify({ ostern: 'always', weihnachten: 'always', schnee: 'season' }))
}

const festtage = await import('../src/lib/festtage')
const snow = await import('../src/lib/snow')
const scene = await import('../src/lib/festScene')

let failures = 0
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FEHL'}  ${label}${ok ? '' : `  erwartet ${JSON.stringify(expected)}, war ${JSON.stringify(actual)}`}`)
}

if (initMode) {
  const choices = festtage.useFesttage.getState().choices
  const snowChoice = snow.useSnow.getState().choice
  if (initMode === 'legacy-always') {
    check('Migration sondra:schnee="always": nur schnee auf always, Rest off', choices, festtage.applyFesttagChoice(festtage.defaultFesttageMap(), 'schnee', 'always'))
    check('Migration sondra:schnee="always": useSnow ist "always"', snowChoice, 'always')
  } else if (initMode === 'legacy-off') {
    check('Migration sondra:schnee="off": schnee auf off, Rest season', choices, { ...festtage.defaultFesttageMap(), schnee: 'off' })
    check('Migration sondra:schnee="off": useSnow ist "off"', snowChoice, 'off')
  } else if (initMode === 'corrupt-json') {
    check('Kaputtes JSON in sondra:festtage fällt auf Standard zurück', choices, festtage.defaultFesttageMap())
  } else if (initMode === 'corrupt-json-legacy') {
    check('Kaputtes JSON in sondra:festtage fällt auf Legacy sondra:schnee zurück', choices, festtage.applyFesttagChoice(festtage.defaultFesttageMap(), 'schnee', 'always'))
  } else if (initMode === 'saved-multi-always') {
    check('Gespeichertes sondra:festtage mit mehreren always behält nur den ersten', choices, festtage.applyFesttagChoice(festtage.defaultFesttageMap(), 'ostern', 'always'))
  }
  if (failures > 0) {
    console.error(`\n${failures} Init-Prüfung(en) fehlgeschlagen (${initMode}).`)
    process.exit(1)
  }
  process.exit(0)
}

/* -- Metadata & Swiss spelling ------------------------------------------------------------------- */

check('FESTTAG_IDS hat genau 7 Festtage in Jahresreihenfolge', festtage.FESTTAG_IDS, [
  'neujahr',
  'valentin',
  'ostern',
  'bundesfeier',
  'halloween',
  'schnee',
  'weihnachten',
])
check('FESTTAGE stimmt in Reihenfolge und Anzahl mit FESTTAG_IDS überein', festtage.FESTTAGE.map((entry) => entry.id), festtage.FESTTAG_IDS)
check(
  'Keine Texte enthalten ein Eszett',
  festtage.FESTTAGE.every((entry) => !`${entry.title}${entry.period}${entry.summary}`.includes('\u00df')) &&
    !festtage.festtagPeriodLabel('ostern', 2026).includes('\u00df'),
  true,
)

/* -- Easter calculation & period labels ---------------------------------------------------------- */

check('Ostersonntag 2025 ist der 20. April', festtage.easterSunday(2025), { month: 4, day: 20 })
check('Ostersonntag 2026 ist der 5. April', festtage.easterSunday(2026), { month: 4, day: 5 })
check('Ostersonntag 2027 ist der 28. März', festtage.easterSunday(2027), { month: 3, day: 28 })
check('Ostersonntag 2028 ist der 16. April', festtage.easterSunday(2028), { month: 4, day: 16 })
check('Ostersonntag 2024 ist der 31. März (Monatswechsel)', festtage.easterSunday(2024), { month: 3, day: 31 })

check('Ostern Zeitraum 2026 (April)', festtage.festtagPeriodLabel('ostern', 2026), 'Karfreitag – Ostermontag (3.–6. April)')
check('Ostern Zeitraum 2027 (März)', festtage.festtagPeriodLabel('ostern', 2027), 'Karfreitag – Ostermontag (26.–29. März)')
check('Ostern Zeitraum 2024 (Monatsübergang März/April)', festtage.festtagPeriodLabel('ostern', 2024), 'Karfreitag – Ostermontag (29. März – 1. April)')
check('Ostern Zeitraum 2029 (Monatsübergang März/April)', festtage.festtagPeriodLabel('ostern', 2029), 'Karfreitag – Ostermontag (30. März – 2. April)')
check('Fester Festtag behält period', festtage.festtagPeriodLabel('bundesfeier', 2026), '1. August')

/* -- Calendar windows ---------------------------------------------------------------------------- */

const d = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12, 0, 0)

check('Neujahr: 30.12. nein, 31.12.–2.1. ja, 3.1. nein', [
  festtage.isFesttagInSeason('neujahr', d(2026, 12, 30)),
  festtage.isFesttagInSeason('neujahr', d(2026, 12, 31)),
  festtage.isFesttagInSeason('neujahr', d(2027, 1, 1)),
  festtage.isFesttagInSeason('neujahr', d(2027, 1, 2)),
  festtage.isFesttagInSeason('neujahr', d(2027, 1, 3)),
], [false, true, true, true, false])

check('Valentinstag: nur 14. Februar', [
  festtage.isFesttagInSeason('valentin', d(2026, 2, 13)),
  festtage.isFesttagInSeason('valentin', d(2026, 2, 14)),
  festtage.isFesttagInSeason('valentin', d(2026, 2, 15)),
], [false, true, false])

check('Ostern 2026: Karfreitag 3.4. bis Ostermontag 6.4.', [
  festtage.isFesttagInSeason('ostern', d(2026, 4, 2)),
  festtage.isFesttagInSeason('ostern', d(2026, 4, 3)),
  festtage.isFesttagInSeason('ostern', d(2026, 4, 4)),
  festtage.isFesttagInSeason('ostern', d(2026, 4, 5)),
  festtage.isFesttagInSeason('ostern', d(2026, 4, 6)),
  festtage.isFesttagInSeason('ostern', d(2026, 4, 7)),
], [false, true, true, true, true, false])

check('Ostern 2024 über Monatsgrenze (29.3.–1.4.) und 2027 über Zeitumstellung (26.–29.3.)', [
  festtage.isFesttagInSeason('ostern', d(2024, 3, 29)),
  festtage.isFesttagInSeason('ostern', d(2024, 4, 1)),
  festtage.isFesttagInSeason('ostern', d(2024, 4, 2)),
  festtage.isFesttagInSeason('ostern', d(2027, 3, 26)),
  festtage.isFesttagInSeason('ostern', d(2027, 3, 28)),
  festtage.isFesttagInSeason('ostern', d(2027, 3, 29)),
], [true, true, false, true, true, true])

check('1. August: nur 1. August', [
  festtage.isFesttagInSeason('bundesfeier', d(2026, 7, 31)),
  festtage.isFesttagInSeason('bundesfeier', d(2026, 8, 1)),
  festtage.isFesttagInSeason('bundesfeier', d(2026, 8, 2)),
], [false, true, false])

check('Halloween: 29.–31. Oktober', [
  festtage.isFesttagInSeason('halloween', d(2026, 10, 28)),
  festtage.isFesttagInSeason('halloween', d(2026, 10, 29)),
  festtage.isFesttagInSeason('halloween', d(2026, 10, 30)),
  festtage.isFesttagInSeason('halloween', d(2026, 10, 31)),
  festtage.isFesttagInSeason('halloween', d(2026, 11, 1)),
], [false, true, true, true, false])

check('Schnee: 1.–31. Dezember', [
  festtage.isFesttagInSeason('schnee', d(2026, 11, 30)),
  festtage.isFesttagInSeason('schnee', d(2026, 12, 1)),
  festtage.isFesttagInSeason('schnee', d(2026, 12, 31)),
  festtage.isFesttagInSeason('schnee', d(2027, 1, 1)),
], [false, true, true, false])

check('Weihnachten: 24.–26. Dezember', [
  festtage.isFesttagInSeason('weihnachten', d(2026, 12, 23)),
  festtage.isFesttagInSeason('weihnachten', d(2026, 12, 24)),
  festtage.isFesttagInSeason('weihnachten', d(2026, 12, 25)),
  festtage.isFesttagInSeason('weihnachten', d(2026, 12, 26)),
  festtage.isFesttagInSeason('weihnachten', d(2026, 12, 27)),
], [false, true, true, true, false])

/* -- Priority & fallback ------------------------------------------------------------------------- */

const defaults = festtage.defaultFesttageMap()
check('25.12. inSeasonFesttage sortiert nach Priorität: weihnachten vor schnee', festtage.inSeasonFesttage(d(2026, 12, 25)), ['weihnachten', 'schnee'])
check('31.12. inSeasonFesttage sortiert nach Priorität: neujahr vor schnee', festtage.inSeasonFesttage(d(2026, 12, 31)), ['neujahr', 'schnee'])
check('15.06. inSeasonFesttage leer', festtage.inSeasonFesttage(d(2026, 6, 15)), [])

check('25.12. aktiv mit Standard: weihnachten', festtage.activeFesttag(defaults, d(2026, 12, 25)), 'weihnachten')
check('25.12. weihnachten off -> Rückfall auf schnee', festtage.activeFesttag({ ...defaults, weihnachten: 'off' }, d(2026, 12, 25)), 'schnee')
check('25.12. beide off -> null', festtage.activeFesttag({ ...defaults, weihnachten: 'off', schnee: 'off' }, d(2026, 12, 25)), null)

check('31.12. aktiv mit Standard: neujahr', festtage.activeFesttag(defaults, d(2026, 12, 31)), 'neujahr')
check('31.12. neujahr off -> Rückfall auf schnee', festtage.activeFesttag({ ...defaults, neujahr: 'off' }, d(2026, 12, 31)), 'schnee')
check('31.12. beide off -> null', festtage.activeFesttag({ ...defaults, neujahr: 'off', schnee: 'off' }, d(2026, 12, 31)), null)

/* -- Pure transitions & normalization ------------------------------------------------------------ */

check('normalizeFesttageMap: unbekannte Werte werden season', festtage.normalizeFesttageMap({ valentin: 'off', schnee: 'komisch' }), {
  ...defaults,
  valentin: 'off',
})
check('normalizeFesttageMap: nur der erste always in FESTTAG_IDS-Reihenfolge bleibt', festtage.normalizeFesttageMap({
  valentin: 'always',
  halloween: 'always',
  schnee: 'season',
}), {
  neujahr: 'off',
  valentin: 'always',
  ostern: 'off',
  bundesfeier: 'off',
  halloween: 'off',
  schnee: 'off',
  weihnachten: 'off',
})

const afterFirstAlways = festtage.applyFesttagChoice(defaults, 'halloween', 'always')
check('applyFesttagChoice always setzt alle anderen 6 auf off', afterFirstAlways, {
  neujahr: 'off',
  valentin: 'off',
  ostern: 'off',
  bundesfeier: 'off',
  halloween: 'always',
  schnee: 'off',
  weihnachten: 'off',
})

const afterSecondAlways = festtage.applyFesttagChoice(afterFirstAlways, 'ostern', 'always')
check('Zweiter Festtag auf always setzt ersten auf off', afterSecondAlways, {
  neujahr: 'off',
  valentin: 'off',
  ostern: 'always',
  bundesfeier: 'off',
  halloween: 'off',
  schnee: 'off',
  weihnachten: 'off',
})

const afterSeasonDemotes = festtage.applyFesttagChoice(afterSecondAlways, 'weihnachten', 'season')
check('Anderer Festtag auf Zur Zeit stuft bestehenden always auf Zur Zeit zurück', afterSeasonDemotes, {
  neujahr: 'off',
  valentin: 'off',
  ostern: 'season',
  bundesfeier: 'off',
  halloween: 'off',
  schnee: 'off',
  weihnachten: 'season',
})

const afterOff = festtage.applyFesttagChoice(defaults, 'valentin', 'off')
check('applyFesttagChoice off lässt alle anderen unberührt', afterOff, { ...defaults, valentin: 'off' })
check('activeFesttag mit always schlägt Saison', festtage.activeFesttag(afterSecondAlways, d(2026, 12, 25)), 'ostern')

/* -- Store actions & persistence sync ------------------------------------------------------------ */

check('Startzustand ohne Speicher: alles saisonal', festtage.allFesttageSeasonal(festtage.useFesttage.getState().choices), true)

festtage.setAllFesttage('off')
check('setAllFesttage("off"): allFesttageOff ist true', festtage.allFesttageOff(festtage.useFesttage.getState().choices), true)
check('setAllFesttage("off"): sondra:festtage geschrieben und sondra:schnee auf "off"', [
  store.getItem('sondra:festtage') !== null,
  store.getItem('sondra:schnee'),
  snow.useSnow.getState().choice,
], [true, 'off', 'off'])

festtage.setAllFesttage('season')
check('setAllFesttage("season"): allFesttageSeasonal ist true', festtage.allFesttageSeasonal(festtage.useFesttage.getState().choices), true)
check('setAllFesttage("season"): entfernt sondra:festtage und sondra:schnee', [
  store.getItem('sondra:festtage'),
  store.getItem('sondra:schnee'),
  snow.useSnow.getState().choice,
], [null, null, 'december'])

festtage.setFesttagChoice('schnee', 'always')
check('setFesttagChoice("schnee", "always") synchronisiert sondra:schnee="always" und useSnow', [
  store.getItem('sondra:schnee'),
  snow.useSnow.getState().choice,
  festtage.useFesttage.getState().choices.weihnachten,
], ['always', 'always', 'off'])

festtage.setFesttagChoice('ostern', 'always')
check('setFesttagChoice("ostern", "always") setzt sondra:schnee="off" und useSnow="off"', [
  store.getItem('sondra:schnee'),
  snow.useSnow.getState().choice,
  festtage.useFesttage.getState().choices.ostern,
], ['off', 'off', 'always'])

festtage.setAllFesttage('season')
festtage.setFesttagChoice('valentin', 'off')
check('schnee="season" bei anderem Festtag="off" entfernt sondra:schnee, behält sondra:festtage', [
  store.getItem('sondra:festtage') !== null,
  store.getItem('sondra:schnee'),
], [true, null])

/* -- Backward-compatible snow.ts exports --------------------------------------------------------- */

let snowEvents = 0
const unsubSnow = snow.useSnow.subscribe(() => {
  snowEvents += 1
})

snow.setSnow('always')
check('setSnow("always") wirkt auf useFesttage, useSnow und localStorage', [
  snow.useSnow.getState().choice,
  festtage.useFesttage.getState().choices.schnee,
  festtage.useFesttage.getState().choices.neujahr,
  store.getItem('sondra:schnee'),
  snowEvents > 0,
], ['always', 'always', 'off', 'always', true])

snow.setSnow('off')
check('setSnow("off") setzt schnee auf off und benachrichtigt useSnow', [
  snow.useSnow.getState().choice,
  festtage.useFesttage.getState().choices.schnee,
  store.getItem('sondra:schnee'),
], ['off', 'off', 'off'])

snow.setSnow('december')
unsubSnow()
check('setSnow("december") stuft schnee zurück auf season', [
  snow.useSnow.getState().choice,
  festtage.useFesttage.getState().choices.schnee,
  store.getItem('sondra:schnee'),
], ['december', 'season', null])

check('snowing() liefert im Dezember true für december, im Juli false, immer true für always', [
  snow.snowing('december', d(2026, 12, 10)),
  snow.snowing('december', d(2026, 7, 10)),
  snow.snowing('always', d(2026, 7, 10)),
  snow.snowing('off', d(2026, 12, 10)),
], [true, false, true, false])

/* -- Where everything hangs and stands (1.3.18) ------------------------------------------------------- */

const problems: string[] = []
for (const id of festtage.FESTTAG_IDS) {
  for (const tall of [390, 844, 1200]) {
    for (let w = 280; w <= 3840; w += 20) {
      const plan = scene.frieze(id, w, tall)
      const at = `${id} ${w}×${tall}`
      const sorted = [...plan.hangers].sort((a, b) => a.x - b.x)
      if (sorted.length < 2) problems.push(`${at}: nur ${sorted.length} Anhänger`)
      if (sorted.some((one) => one.x - one.size / 2 < 0 || one.x + one.size / 2 > w)) problems.push(`${at}: über den Rand`)
      if (sorted.some((one, i) => i > 0 && one.x - one.size / 2 < sorted[i - 1].x + sorted[i - 1].size / 2 - 1)) problems.push(`${at}: übereinander`)
      if (sorted.some((one) => one.y + one.drop + one.size > plan.height)) problems.push(`${at}: tiefer als das Band`)
      if (sorted.some((one) => one.size < 11)) problems.push(`${at}: zu klein`)
      if (Math.abs(plan.swags[plan.swags.length - 1].x1 - w) > 0.5 || plan.swags[0].x0 !== 0) problems.push(`${at}: Girlande nicht von Rand zu Rand`)
      if (plan.height > (tall < 480 ? 62 : w < 640 ? 76 : 100)) problems.push(`${at}: Band ${plan.height} px hoch`)
      const { figures } = scene.ground(id, w - 32)
      if (figures.some((one) => one.x < -0.5 || one.x + one.w > w - 32 + 0.5)) problems.push(`${at}: Figur ausserhalb`)
    }
  }
}
check('Girlande und Szene passen auf jede Breite von 280 bis 3840', problems.slice(0, 6), [])
check('Ein Handy bekommt höchstens 14 Flocken, ein grosser Monitor höchstens 38', [scene.weatherCount(390, 844) <= 14, scene.weatherCount(3840, 2160) <= 38], [true, true])
check('Das Jahr auf den Wimpeln: im Dezember das nächste, sonst dieses', [scene.greetedYear(d(2026, 12, 31)), scene.greetedYear(d(2027, 1, 1)), scene.greetedYear(d(2027, 7, 1))], [2027, 2027, 2027])

/* -- Fresh module init checks (legacy migration & corrupt JSON) ---------------------------------- */

const selfPath = fileURLToPath(import.meta.url)
for (const caseName of ['legacy-always', 'legacy-off', 'corrupt-json', 'corrupt-json-legacy', 'saved-multi-always']) {
  const out = execFileSync(process.execPath, [selfPath], {
    env: { ...process.env, VERIFY_FESTTAGE_INIT: caseName },
    encoding: 'utf8',
  })
  process.stdout.write(out)
}

if (failures > 0) {
  console.error(`\n${failures} Prüfung(en) fehlgeschlagen.`)
  process.exit(1)
}
console.log('\nAlles grün.')
