// The runtimes for models under the page's own rules (1.3.13). Only Sondra's own files may run as script; that kept
// Whisper from starting, whose library made a script of its own out of the runtime. No model comes from the network
// here, a tiny one stands in: for „Spuren trennen“ it hands the sound back four times over, for „Untertitel“ it lies
// under the address of the speech model — and whatever becomes of it, the runtime has to have started.
import { BASE, OUT, check, finish, harmless, launch } from './lib.mjs'

/** [1, 2, n] in, [1, 4, 2, n] out: the sound, four times. */
const MODEL = Buffer.from(
  'CAg6jgEKFgoCaW4KAmF4EgF1IglVbnNxdWVlemUKJgoBdQoBdQoBdQoBdRIDb3V0IgZDb25jYXQqCwoEYXhpcxgBoAECEgR2aWVyKgsIARAHOgEBQgJheFoZCgJpbhITChEIARINCgIIAQoCCAIKAxIBbmIeCgNvdXQSFwoVCAESEQoCCAEKAggECgIIAgoDEgFuQgQKABAN',
  'base64',
)
/** Four seconds, stereo. */
const wav = (() => {
  const rate = 44_100
  const frames = rate * 4
  const out = Buffer.alloc(44 + frames * 4)
  out.write('RIFF', 0); out.writeUInt32LE(36 + frames * 4, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22); out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 4, 28)
  out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(frames * 4, 40)
  for (let i = 0; i < frames; i += 1) {
    out.writeInt16LE(Math.round(Math.sin(i / 20) * 9000), 44 + i * 4)
    out.writeInt16LE(Math.round(Math.sin(i / 33) * 9000), 46 + i * 4)
  }
  return out
})()

const browser = await launch()
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
const errors = []
/** What the page or one of its workers was not allowed to run. */
const refused = []
const said = []
const asked = []
context.on('console', (message) => {
  if (/Content Security Policy|unsafe-eval/.test(message.text())) refused.push(message.text().slice(0, 200))
  else if (message.type() === 'error' || message.type() === 'warning') said.push(message.text().slice(0, 200))
})
const json = (value) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(value) })
await context.route(/huggingface\.co|hf\.co/, (route) => {
  const url = new URL(route.request().url())
  asked.push(url.pathname)
  if (url.pathname.endsWith('.onnx')) return route.fulfill({ status: 200, contentType: 'application/octet-stream', headers: { 'access-control-allow-origin': '*' }, body: MODEL })
  if (url.pathname.endsWith('/config.json')) return route.fulfill(json({ model_type: 'whisper', architectures: ['WhisperForConditionalGeneration'], is_encoder_decoder: true, d_model: 8, encoder_layers: 1, decoder_layers: 1, encoder_attention_heads: 1, decoder_attention_heads: 1, vocab_size: 4 }))
  if (url.pathname.endsWith('/tokenizer.json')) return route.fulfill(json({ version: '1.0', added_tokens: [], normalizer: null, pre_tokenizer: null, post_processor: null, decoder: null, model: { type: 'BPE', vocab: { a: 0, b: 1, c: 2, d: 3 }, merges: [] } }))
  if (url.pathname.endsWith('/preprocessor_config.json')) return route.fulfill(json({ feature_extractor_type: 'WhisperFeatureExtractor', processor_class: 'WhisperProcessor', feature_size: 80, sampling_rate: 16000, hop_length: 160, chunk_length: 30, n_fft: 400, n_samples: 480000, nb_max_frames: 3000 }))
  if (url.pathname.endsWith('.json')) return route.fulfill(json({ tokenizer_class: 'WhisperTokenizer' }))
  return route.abort()
})
const page = await context.newPage()
page.on('pageerror', (e) => harmless(e) || errors.push(String(e)))
const panel = page.locator('[role="tabpanel"]:visible')

// --- Ein eigenes Trennmodell -------------------------------------------------
await page.goto(`${BASE}#spuren-trennen`)
await panel.locator('input[type=file]').first().waitFor({ state: 'attached', timeout: 15_000 })
await page.locator('input[type=file]:not([accept=".onnx"])').first().setInputFiles({ name: 'ton.wav', mimeType: 'audio/wav', buffer: wav })
await panel.locator('input[accept=".onnx"]').waitFor({ state: 'attached', timeout: 15_000 })
await panel.locator('input[accept=".onnx"]').setInputFiles({ name: 'vier.onnx', mimeType: 'application/octet-stream', buffer: MODEL })
await panel.getByRole('button', { name: 'Anderes Modell' }).waitFor({ timeout: 10_000 })
check('Das eigene Modell liegt bereit', true)
await panel.getByRole('button', { name: 'Spuren trennen', exact: true }).last().click()
const done = await panel.getByText(/Übernehmen/).first().waitFor({ timeout: 60_000 }).then(() => true, () => false)
await page.screenshot({ path: `${OUT}/modelle-1.png`, fullPage: true })
const log = (await panel.innerText()).replace(/\s+/g, ' ')
check('Spuren trennen läuft mit dem eigenen Modell durch', done && !/konnte nicht geladen/.test(log), log.slice(0, 400))
check('… ohne dass ein Skript abgelehnt wurde', refused.length === 0, refused.join(' | '))

// --- Whisper -----------------------------------------------------------------
refused.length = 0
said.length = 0
await page.evaluate(() => { location.hash = '#untertitel' })
await panel.getByRole('button', { name: 'Text erkennen' }).click({ timeout: 15_000 })
await panel.getByText(/nicht geklappt|gescheitert|nicht erkannt|Fehler/i).first().waitFor({ timeout: 90_000 }).catch(() => {})
await page.screenshot({ path: `${OUT}/modelle-2.png`, fullPage: true })
const outcome = (await panel.innerText()).replace(/\s+/g, ' ')
check('Das Sprachmodell wurde geholt', asked.some((path) => path.endsWith('.onnx')), asked.join(' '))
check('Die Laufzeit von Whisper darf starten', refused.length === 0, refused.join(' | '))
check('… und ist gestartet (das Ersatzmodell versteht nichts)', !/no available backend|Failed to fetch dynamically/i.test(`${outcome} ${said.join(' ')}`), `${outcome.slice(-500)} · ${said.join(' | ').slice(0, 600)}`)

check('Keine Fehler in der Seite', errors.length === 0, errors.join(' | '))
await browser.close()
finish()
