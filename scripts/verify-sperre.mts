// The PIN's vault (`src/lib/vault.ts`) under Node, with a Storage of its own: sealing, the shim, a wrong PIN, the
// waiting after wrong tries, bytes, and taking the PIN away.
class MemoryStorage {
  #map = new Map<string, string>()
  get length() {
    return this.#map.size
  }
  key(i: number) {
    return [...this.#map.keys()][i] ?? null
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
}
const g = globalThis as Record<string, unknown>
g.Storage = MemoryStorage
const store = new MemoryStorage()
g.window = { localStorage: store }
g.localStorage = store

const vault = await import('../src/lib/vault')
let failed = 0
const check = (label: string, ok: boolean, detail = '') => {
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`)
}
// Read past the shim: the methods as they were before it.
const plainGet = MemoryStorage.prototype.getItem
const plainRemove = MemoryStorage.prototype.removeItem
const rawGet = (key: string) => plainGet.call(store, key)

vault.installVaultShim()
localStorage.setItem('sondra:saved_links', '[{"title":"Frieren"}]')
localStorage.setItem('sondra:theme', 'dark')
check('Ohne PIN bleibt alles, wie es ist', rawGet('sondra:saved_links') === '[{"title":"Frieren"}]' && vault.vaultOpen())

await vault.setPin('1234')
check('Mit PIN: versiegelt, was es schützt', rawGet('sondra:saved_links')!.startsWith('§S1:') && !rawGet('sondra:saved_links')!.includes('Frieren'))
check('… und lässt den Rest', rawGet('sondra:theme') === 'dark')
check('… gelesen wird durch den Shim im Klartext', localStorage.getItem('sondra:saved_links') === '[{"title":"Frieren"}]')
localStorage.setItem('sondra:lesen:stand', '{"a":1}')
check('Neues wird gleich versiegelt', rawGet('sondra:lesen:stand')!.startsWith('§S1:') && localStorage.getItem('sondra:lesen:stand') === '{"a":1}')
const meta = rawGet('sondra:sperre')!
check('Weder der PIN noch ein Schlüssel stehen da', !meta.includes('1234') && JSON.parse(meta).rounds === 600_000)
const bytes = new Uint8Array([83, 81, 76, 105, 116, 101, 1, 2, 3])
const sealed = vault.sealBytes(bytes)
check('Bytes: versiegelt und zurück', sealed.length > bytes.length + 40 && vault.openBytes(sealed)?.join() === bytes.join())
check('Zweimal dasselbe ergibt zwei verschiedene Siegel', vault.sealText('x') !== vault.sealText('x'))

check('Ein falscher PIN öffnet nichts', !(await vault.unlock('9999')))
for (let i = 0; i < 4; i++) await vault.unlock('0000')
check('Nach fünf falschen wartet die nächste Probe', vault.waitBeforeTry() > 25_000)
plainRemove.call(store, 'sondra:sperre:fehl')
check('Der richtige PIN öffnet', await vault.unlock('1234'))
check('Ein manipuliertes Siegel öffnet sich nicht', vault.openText(rawGet('sondra:saved_links')!.slice(0, -4) + 'AAAA') === null)

check('PIN entfernen braucht den richtigen PIN', !(await vault.removePin('1235')))
check('PIN entfernt: alles wieder im Klartext', (await vault.removePin('1234')) && rawGet('sondra:saved_links') === '[{"title":"Frieren"}]' && rawGet('sondra:lesen:stand') === '{"a":1}' && !vault.vaultSet())

/* -- Scope, method and pattern (1.3.9) ----------------------------------------------------------------------- */
localStorage.setItem('sondra:download_history', '[1]')
await vault.setPin('14789', 0, { method: 'pattern' })
check('Vorgabe: nur die Reiter — der Verlauf des Downloaders bleibt offen', JSON.parse(rawGet('sondra:sperre')!).scope === 'tabs' && rawGet('sondra:download_history') === '[1]' && rawGet('sondra:saved_links')!.startsWith('§S1:'))
check('Ein Muster öffnet, ein anderes nicht', (await vault.unlock('14789')) && !(await vault.unlock('14780')))
plainRemove.call(store, 'sondra:sperre:fehl')
await vault.setVaultScope('all')
check('„Alles“ versiegelt auch ihn', rawGet('sondra:download_history')!.startsWith('§S1:') && localStorage.getItem('sondra:download_history') === '[1]')
await vault.setVaultScope('tabs')
check('… und zurück liegt er wieder offen', rawGet('sondra:download_history') === '[1]')
vault.gateTabs()
check('Wieder gesperrt: die Reiter zeigen nichts, geschrieben wird weiter', vault.tabsHidden() && vault.vaultWritable())
check('… bis das Muster kommt', (await vault.unlock('14789')) && !vault.tabsHidden())

/* -- Part by part (1.3.10) --------------------------------------------------------------------------------------- */
check('Vorgabe der Bereiche: Merkliste, Galerie, Ordner, Geräte', JSON.stringify(JSON.parse(rawGet('sondra:sperre')!).areas ?? vault.DEFAULT_AREAS) === JSON.stringify(['lists', 'gallery', 'folder', 'devices']))
await vault.setVaultAreas(['downloads'])
check('Nur „Herunterladen“ gewählt: der Verlauf ist versiegelt, die Merkliste offen', rawGet('sondra:download_history')!.startsWith('§S1:') && !rawGet('sondra:saved_links')!.startsWith('§S1:'))
vault.gateTabs()
check('Gesperrt ist genau das', vault.areaClosed('downloads') && !vault.areaClosed('lists') && !vault.areaClosed('player'))
await vault.unlock('14789')
await vault.setVaultAreas([...vault.DEFAULT_AREAS])
check('… und zurück: die Merkliste wieder versiegelt, der Verlauf offen', rawGet('sondra:saved_links')!.startsWith('§S1:') && rawGet('sondra:download_history') === '[1]')
check('Der Tresor fragt selbst: nach dem Entsperren ist er noch zu', vault.privateHidden())
check('… ein falsches Muster öffnet ihn nicht, das richtige schon', !(await vault.openPrivate('14780')) && (await vault.openPrivate('14789')) && !vault.privateHidden())
vault.lockAtOnce()
check('Sofort sperren schliesst beides', vault.areaClosed('lists') && vault.privateHidden())
plainRemove.call(store, 'sondra:sperre:fehl')
await vault.unlock('14789')

const { fileKey, sealPiece, openPiece } = await import('../src/lib/vaultFiles')
{
  const key = (await fileKey('der Tresor'))!
  const text = new TextEncoder().encode('Ein Stück eines Films')
  const sealed = await sealPiece(key, text, 'datei-1/0')
  check('Ein Stück: verschlüsselt und zurück', !new TextDecoder().decode(sealed).includes('Film') && new TextDecoder().decode(await openPiece(key, sealed, 'datei-1/0')) === 'Ein Stück eines Films')
  check('… an einer anderen Stelle geht es nicht auf (vertauscht heisst abgelehnt)', await openPiece(key, sealed, 'datei-1/1').then(() => false, () => true))
}
const { onItsFace } = await import('../src/lib/lockNow')
check('Auf dem Bildschirm liegend: Android zählt nach unten negativ, iPhone positiv', onItsFace(-9.7, false) && !onItsFace(9.7, false) && onItsFace(9.7, true) && !onItsFace(-9.7, true))
check('… schräg in der Hand ist nicht hingelegt', !onItsFace(-6, false) && !onItsFace(null, false))
await vault.removePin('14789')

const { extendPattern, strokePattern, dotPlace } = await import('../src/lib/lockPattern')
check('Muster: der übersprungene Punkt zählt mit', extendPattern('1', 3) === '123' && extendPattern('21', 3) === '213')
check('Muster: kein Punkt zweimal', extendPattern('123', 2) === '123')
check('Muster: ein schneller Zug verliert keinen Punkt', strokePattern('1', dotPlace(1), dotPlace(7)) === '147')

if (failed) {
  console.log(`${failed} Prüfung(en) fehlgeschlagen.`)
  process.exit(1)
}
console.log('Alles grün.')
