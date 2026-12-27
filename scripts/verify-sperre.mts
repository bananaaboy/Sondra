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
  clear() {
    this.#map.clear()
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
const plainSet = MemoryStorage.prototype.setItem
const rawGet = (key: string) => plainGet.call(store, key)

vault.installVaultShim()
localStorage.setItem('sondra:saved_links', '[{"title":"Frieren"}]')
localStorage.setItem('sondra:theme', 'dark')
check('Ohne PIN bleibt alles, wie es ist', rawGet('sondra:saved_links') === '[{"title":"Frieren"}]' && vault.vaultOpen())

await vault.setPin('1234')
check('Mit PIN: versiegelt, was es schützt', rawGet('sondra:saved_links')!.startsWith('§S') && !rawGet('sondra:saved_links')!.includes('Frieren'))
check('… und lässt den Rest', rawGet('sondra:theme') === 'dark')
check('… gelesen wird durch den Shim im Klartext', localStorage.getItem('sondra:saved_links') === '[{"title":"Frieren"}]')
localStorage.setItem('sondra:lesen:stand', '{"a":1}')
check('Neues wird gleich versiegelt', rawGet('sondra:lesen:stand')!.startsWith('§S') && localStorage.getItem('sondra:lesen:stand') === '{"a":1}')
const meta = rawGet('sondra:sperre')!
// Without the times in it: „1798351234…“ holds the PIN's digits by chance.
const saysOf = JSON.stringify(JSON.parse(meta), (_, value) => (typeof value === 'number' && value > 1e12 ? 0 : value))
check('Weder der PIN noch ein Schlüssel stehen da', !saysOf.includes('1234') && JSON.parse(meta).rounds === 600_000)
const bytes = new Uint8Array([83, 81, 76, 105, 116, 101, 1, 2, 3])
const sealed = vault.sealBytes(bytes)
check('Bytes: versiegelt und zurück', sealed.length > bytes.length + 40 && vault.openBytes(sealed)?.join() === bytes.join())
check('Zweimal dasselbe ergibt zwei verschiedene Siegel', vault.sealText('x') !== vault.sealText('x'))

check('Ein falscher PIN öffnet nichts', !(await vault.unlock('9999')))
for (let i = 0; i < 4; i++) await vault.unlock('0000')
check('Nach fünf falschen wartet die nächste Probe', vault.waitBeforeTry() > 25_000)
plainRemove.call(store, 'sondra:sperre:fehl')
check('Der richtige PIN öffnet', await vault.unlock('1234'))
check('Ein manipuliertes Siegel öffnet sich nicht', vault.openText(rawGet('sondra:saved_links')!.slice(0, -4) + '㐀㐁㐂㐃') === null)

check('PIN entfernen braucht den richtigen PIN', !(await vault.removePin('1235')))
check('PIN entfernt: alles wieder im Klartext', (await vault.removePin('1234')) && rawGet('sondra:saved_links') === '[{"title":"Frieren"}]' && rawGet('sondra:lesen:stand') === '{"a":1}' && !vault.vaultSet())

/* -- Scope, method and pattern (1.3.9) ----------------------------------------------------------------------- */
localStorage.setItem('sondra:download_history', '[1]')
await vault.setPin('14789', 0, { method: 'pattern' })
check('Vorgabe: nur die Reiter — der Verlauf des Downloaders bleibt offen', JSON.parse(rawGet('sondra:sperre')!).scope === 'tabs' && rawGet('sondra:download_history') === '[1]' && rawGet('sondra:saved_links')!.startsWith('§S'))
check('Ein Muster öffnet, ein anderes nicht', (await vault.unlock('14789')) && !(await vault.unlock('14780')))
plainRemove.call(store, 'sondra:sperre:fehl')
await vault.setVaultScope('all')
check('„Alles“ versiegelt auch ihn', rawGet('sondra:download_history')!.startsWith('§S') && localStorage.getItem('sondra:download_history') === '[1]')
await vault.setVaultScope('tabs')
check('… und zurück liegt er wieder offen', rawGet('sondra:download_history') === '[1]')
vault.gateTabs()
check('Wieder gesperrt: die Reiter zeigen nichts, geschrieben wird weiter', vault.tabsHidden() && vault.vaultWritable())
check('… bis das Muster kommt', (await vault.unlock('14789')) && !vault.tabsHidden())

/* -- Part by part (1.3.10) --------------------------------------------------------------------------------------- */
check('Vorgabe der Bereiche: Merkliste, Galerie, Ordner, Geräte', JSON.stringify(JSON.parse(rawGet('sondra:sperre')!).areas ?? vault.DEFAULT_AREAS) === JSON.stringify(['lists', 'gallery', 'folder', 'devices']))
await vault.setVaultAreas(['downloads'])
check('Nur „Herunterladen“ gewählt: der Verlauf ist versiegelt, die Merkliste offen', rawGet('sondra:download_history')!.startsWith('§S') && !rawGet('sondra:saved_links')!.startsWith('§S'))
vault.gateTabs()
check('Gesperrt ist genau das', vault.areaClosed('downloads') && !vault.areaClosed('lists') && !vault.areaClosed('player'))
await vault.unlock('14789')
await vault.setVaultAreas([...vault.DEFAULT_AREAS])
check('… und zurück: die Merkliste wieder versiegelt, der Verlauf offen', rawGet('sondra:saved_links')!.startsWith('§S') && rawGet('sondra:download_history') === '[1]')
check('Der Tresor fragt selbst: nach dem Entsperren ist er noch zu', vault.privateHidden())
check('… ein falsches Muster öffnet ihn nicht, das richtige schon', !(await vault.openPrivate('14780')) && (await vault.openPrivate('14789')) && !vault.privateHidden())
vault.lockAtOnce()
check('Sofort sperren schliesst beides', vault.areaClosed('lists') && vault.privateHidden())
plainRemove.call(store, 'sondra:sperre:fehl')
await vault.unlock('14789')

const { fileKey, sealPiece, openPiece } = await import('../src/lib/vaultFiles')
{
  const key = (await fileKey())!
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

/* -- This device's own key (1.3.13) ---------------------------------------------------------------------------------- */
{
  const { dense, undense } = await import('../src/lib/sealing')
  const sizes = [0, 1, 2, 13, 14, 15, 16, 29, 30, 31, 1000, 32_771]
  check('Dichter Text: jede Länge kommt Byte für Byte zurück', sizes.every((n) => {
    const bytes = crypto.getRandomValues(new Uint8Array(n))
    const back = undense(dense(bytes))
    return back.length === n && back.every((b, i) => b === bytes[i])
  }))
  check('… und braucht gut die halbe Zeichenzahl', dense(new Uint8Array(30_000)).length === 16_001)
}
// The app's store, as Windows has it: what it wraps, only it opens. Here a stand-in that turns the bytes around.
const turned = (text: string) => [...text].reverse().join('')
let locked = false
;(g.window as Record<string, unknown>).sondraApp = {
  deviceKey: async (action: string, value: string) => (locked ? { ok: false } : { ok: true, value: action === 'wrap' ? `w:${turned(value)}` : turned(value.slice(2)) }),
}
const lying = () => Array.from({ length: store.length }, (_, i) => store.key(i)!).filter((key) => key.startsWith('sondra:'))
// What 1.3.12 left: readable, everywhere.
for (const key of lying()) plainRemove.call(store, key)
const before: Record<string, string> = {
  'sondra:saved_links': '[{"title":"Frieren"}]',
  'sondra:comick': '{"token":"geheim-comick"}',
  'sondra:anilist:settings': '{"token":"geheim-anilist"}',
  'sondra:download_prefs': '{"mode":"drive"}',
  'sondra:theme': 'dark',
}
// Past the shim, as an older page would have written them.
for (const [key, value] of Object.entries(before)) plainSet.call(store, key, value)
check('Geräteschlüssel: angelegt beim Start', (await vault.startDeviceKey()) === 'ready' && vault.deviceKeyKind() === 'windows')
check('… alles von früher ist versiegelt', ['sondra:saved_links', 'sondra:comick', 'sondra:anilist:settings', 'sondra:download_prefs'].every((key) => rawGet(key)!.startsWith('§G2:')))
check('… und nichts davon mehr lesbar', !lying().some((key) => /Frieren|geheim|drive/.test(rawGet(key) ?? '') && key !== 'sondra:theme'))
check('… nur das Thema bleibt offen (es wird vor allem anderen gelesen)', rawGet('sondra:theme') === 'dark')
check('… die Seite liest alles wie zuvor', Object.entries(before).every(([key, value]) => localStorage.getItem(key) === value))
localStorage.setItem('sondra:suche', 'neu')
check('Neues wird gleich versiegelt', rawGet('sondra:suche')!.startsWith('§G2:') && localStorage.getItem('sondra:suche') === 'neu')
check('Kopien daneben: Text und Datenbank', vault.sealText('x').startsWith('§G1:') && vault.openText(vault.sealText('x')) === 'x' && new TextDecoder().decode(vault.sealBytes(new Uint8Array(200)).subarray(0, 13)) === 'SondraGeraet1')
await vault.setPin('482916')
check('Mit einer Sperre: ihre Bereiche unter ihrem Schlüssel, der Rest unter dem des Geräts', rawGet('sondra:saved_links')!.startsWith('§S2:') && rawGet('sondra:download_prefs')!.startsWith('§G2:'))
check('… auch die Angaben der Sperre: wer den Speicher kopiert, kann nicht einmal probieren', rawGet('sondra:sperre')!.startsWith('§G1:'))
check('… und wieder ohne', (await vault.removePin('482916')) && rawGet('sondra:saved_links')!.startsWith('§G2:') && localStorage.getItem('sondra:saved_links') === before['sondra:saved_links'])
// The next start, and one on another computer.
check('Der nächste Start öffnet denselben Schlüssel', (await vault.startDeviceKey()) === 'ready' && localStorage.getItem('sondra:comick') === before['sondra:comick'])
locked = true
const was = lying().map((key) => rawGet(key)).join()
check('Anderer Computer: verloren wird gesagt', (await vault.startDeviceKey()) === 'lost')
check('… und nichts überschrieben', lying().map((key) => rawGet(key)).join() === was)
locked = false
check('… danach öffnet es wieder', (await vault.startDeviceKey()) === 'ready')
// Emptied while Sondra is open: what IndexedDB holds is sealed with the same key, and so is what is written next.
localStorage.clear()
check('Speicher geleert: nur der Weg zum Schlüssel bleibt', lying().join() === 'sondra:geraeteschluessel' && localStorage.getItem('sondra:comick') === null, lying().join())
localStorage.setItem('sondra:suche', 'danach')
check('… und was danach geschrieben wird, öffnet der nächste Start', (await vault.startDeviceKey()) === 'ready' && localStorage.getItem('sondra:suche') === 'danach')

/* -- The account's lists in Drive (`driveSeal.ts`) and a lock set anew elsewhere (1.3.13) -------------------- */
{
  const { DriveSealed, fromDrive, isDriveSealed, toDrive } = await import('../src/lib/driveSeal')
  const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
  const plain = new TextEncoder().encode('{"title":"Frieren"}')
  check('Drive ohne Sperre: wie bisher', text(await toDrive(plain)) === text(plain) && (await fromDrive(plain)).by === null)
  await vault.setPin('482916')
  check('… mit einer Sperre nur hier auch (die anderen Geräte könnten es nicht lesen)', !isDriveSealed(await toDrive(plain)))
  vault.markShared(100)
  const inDrive = await toDrive(plain)
  check('Mit einer Sperre für alle Geräte: verschlüsselt', isDriveSealed(inDrive) && !text(inDrive).includes('Frieren'))
  const back = await fromDrive(inDrive)
  check('… und lesbar für dieses', text(back.plain) === text(plain) && back.by !== null)
  const bent = inDrive.slice()
  bent[bent.length - 3] ^= 1
  check('… verändert nicht mehr', await fromDrive(bent).then(() => false, (error: unknown) => error instanceof DriveSealed))
  const own = vault.lockToShare()!
  check('Die Sperre nennt ihren Schlüssel, ohne etwas von ihm zu sagen', /^[0-9a-f]{16}$/.test(own.kid ?? ''))
  check('Eine Änderung derselben Sperre wird übernommen', (await vault.takeSharedChange({ ...own }, 200)) === 'taken' && vault.vaultSettings()?.shared === 200)
  const lying = rawGet('sondra:sperre')
  check('Eine neue Sperre mit einem anderen Schlüssel nicht: sonst wäre hier alles verloren', (await vault.takeSharedChange({ ...own, kid: '0123456789abcdef', wrapped: 'AAAA' }, 300)) === 'other' && vault.vaultSettings()?.shared === null && vault.lockToShare()?.wrapped === own.wrapped, String(lying).slice(0, 8))
  check('… die eigene öffnet weiter', await vault.checkPin('482916'))
  await vault.removePin('482916')
  check('Sperre entfernt: was in Drive noch verschlüsselt liegt, liest dieses Gerät weiter', text((await fromDrive(inDrive)).plain) === text(plain))
  check('… und schreibt es wieder lesbar', !isDriveSealed(await toDrive(plain)))
  localStorage.removeItem('sondra:drive:siegel')
  check('Ein Gerät ohne die Sperre sagt, woran es liegt', await fromDrive(inDrive).then(() => false, (error: unknown) => error instanceof DriveSealed))
}

if (failed) {
  console.log(`${failed} Prüfung(en) fehlgeschlagen.`)
  process.exit(1)
}
console.log('Alles grün.')
