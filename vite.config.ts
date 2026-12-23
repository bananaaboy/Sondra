import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * SharedArrayBuffer — required by the multi-threaded FFmpeg core and by the
 * threaded WASM backend of onnxruntime-web — is only exposed to documents that
 * are *cross-origin isolated*. That requires two response headers.
 *
 * `credentialless` is used instead of `require-corp` so that the Downloader can
 * still pull in cross-origin media that does not send a CORP header. Browsers
 * without `credentialless` support simply stay non-isolated, and the app falls
 * back to the single-threaded cores at runtime (see src/lib/capabilities.ts).
 */
const CROSS_ORIGIN_ISOLATION = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
}

function crossOriginIsolation(): Plugin {
  return {
    name: 'sondra:cross-origin-isolation',
    configureServer(server) {
      server.middlewares.use((_req, res, next) => {
        Object.entries(CROSS_ORIGIN_ISOLATION).forEach(([k, v]) => res.setHeader(k, v))
        next()
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use((_req, res, next) => {
        Object.entries(CROSS_ORIGIN_ISOLATION).forEach(([k, v]) => res.setHeader(k, v))
        next()
      })
    },
  }
}

/**
 * `offline.json`: every file this build put under assets/. The service worker
 * reads it to keep the whole app — every tool, not only the ones opened on the
 * first visit — and to drop what earlier builds left in its cache. The
 * WebAssembly cores — and pdf.js — are listed apart: they are cached when a
 * device first uses one, not all up front.
 */
function offlineList(): Plugin {
  return {
    name: 'sondra:offline-list',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).filter((name) => name.startsWith('assets/') && !name.endsWith('.map'))
      // Also apart: what only reading a PDF needs (pdf.js and its worker, 1.7 MB), reading text in pictures (the
      // recognizer and its languages, 20 MB) and enlarging them (the model).
      const apart = (name: string) => /\.(wasm|onnx|gz)$/.test(name) || /^assets\/(pdf|pdf\.worker\.min|worker\.min|tesseract-core[\w.-]*)-[\w-]+\.m?js$/.test(name)
      this.emitFile({
        type: 'asset',
        fileName: 'offline.json',
        source: JSON.stringify({
          keep: files.filter((name) => !apart(name)),
          onDemand: files.filter(apart),
        }),
      })
    },
  }
}

/**
 * `/.well-known/assetlinks.json`: the website vouches for the Android app
 * (`android/`), so Android opens links to sondra.lizge.ch in it without
 * asking. Written only when `ANDROID_CERT_SHA256` names the signing key's
 * fingerprint(s) — the Android workflow prints it —, comma-separated.
 */
function assetLinks(fingerprints: string): Plugin {
  const list = fingerprints
    .split(/[\s,]+/)
    .map((entry) => entry.trim().toUpperCase())
    .filter((entry) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(entry))
  return {
    name: 'sondra:asset-links',
    apply: 'build',
    generateBundle() {
      if (list.length === 0) return
      this.emitFile({
        type: 'asset',
        fileName: '.well-known/assetlinks.json',
        source: JSON.stringify(
          [
            {
              relation: ['delegate_permission/common.handle_all_urls'],
              target: { namespace: 'android_app', package_name: 'ch.lizge.sondra', sha256_cert_fingerprints: list },
            },
          ],
          null,
          2,
        ),
      })
    },
  }
}

/**
 * The deployment's server-side secrets never reach the page. Whatever the
 * page's code holds is in the JavaScript every visitor loads — a value marked
 * secret in Vercel or GitHub included — so the build stops if one turns up in
 * any file it writes, rather than publishing it.
 */
const SERVER_SECRETS = [
  'GOOGLE_CLIENT_SECRET',
  'VITE_GOOGLE_CLIENT_SECRET',
  'VERCEL_GOOGLE_CLIENT_SECRET',
  'GOOGLE_DRIVE_CLIENT_SECRET',
  // The reader's own Google client (read access to a Drive folder): its secret stays with the server and the app's main process.
  'GOOGLE_READ_CLIENT_SECRET',
  'VITE_GOOGLE_READ_CLIENT_SECRET',
  'SONDRA_SECRET',
  'SONDRA_PROVIDER_KEY',
]

function noServerSecrets(env: Record<string, string>): Plugin {
  const secrets = SERVER_SECRETS.map((name) => [name, (env[name] || process.env[name] || '').trim()] as const).filter(
    ([, value]) => value.length >= 8,
  )
  return {
    name: 'sondra:no-server-secrets',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        const text = file.type === 'chunk' ? file.code : typeof file.source === 'string' ? file.source : Buffer.from(file.source).toString('latin1')
        const found = secrets.find(([, value]) => text.includes(value))
        if (found) this.error(`${found[0]} stünde in ${file.fileName} und damit öffentlich auf der Website. Nur der Server darf es lesen.`)
      }
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const clientId =
    env.VITE_GOOGLE_CLIENT_ID ||
    env.GOOGLE_CLIENT_ID ||
    env.VERCEL_GOOGLE_CLIENT_ID ||
    env.GOOGLE_DRIVE_CLIENT_ID ||
    process.env.VITE_GOOGLE_CLIENT_ID ||
    process.env.GOOGLE_CLIENT_ID ||
    process.env.VERCEL_GOOGLE_CLIENT_ID ||
    process.env.GOOGLE_DRIVE_CLIENT_ID ||
    ''

  // The reader's client id — a second, separate Google client — is public like the first, and read the same way: with or without `VITE_`.
  // Comick's OAuth client for Sondra: a public client (PKCE, no secret), so the id may stand in the page.
  const comickClientId = env.VITE_COMICK_CLIENT_ID || env.COMICK_CLIENT_ID || process.env.VITE_COMICK_CLIENT_ID || process.env.COMICK_CLIENT_ID || ''
  // Where a donation goes outside the Store build (src/lib/donate.ts): a public https address, set or not.
  const spendenUrl = env.VITE_SPENDEN_URL || env.SPENDEN_URL || process.env.VITE_SPENDEN_URL || process.env.SPENDEN_URL || ''
  const spendenCurrency = env.VITE_SPENDEN_WAEHRUNG || env.SPENDEN_WAEHRUNG || process.env.VITE_SPENDEN_WAEHRUNG || process.env.SPENDEN_WAEHRUNG || ''
  const readClientId = env.VITE_GOOGLE_READ_CLIENT_ID || env.GOOGLE_READ_CLIENT_ID || process.env.VITE_GOOGLE_READ_CLIENT_ID || process.env.GOOGLE_READ_CLIENT_ID || ''

  return {
    // Relative base so the static build runs from any path, including
    // project sub-paths such as https://user.github.io/sondra/.
    base: './',
    // The client id is public, and the only Google value the page gets. The
    // secret stays with `api/google-token.js`.
    define: {
      'import.meta.env.VITE_GOOGLE_CLIENT_ID': JSON.stringify(clientId),
      'import.meta.env.GOOGLE_CLIENT_ID': JSON.stringify(clientId),
      'import.meta.env.VITE_GOOGLE_READ_CLIENT_ID': JSON.stringify(readClientId),
      'import.meta.env.VITE_COMICK_CLIENT_ID': JSON.stringify(comickClientId),
      'import.meta.env.VITE_SPENDEN_URL': JSON.stringify(spendenUrl),
      'import.meta.env.VITE_SPENDEN_WAEHRUNG': JSON.stringify(spendenCurrency),
    },
    plugins: [
      react(),
      tailwindcss(),
      crossOriginIsolation(),
      offlineList(),
      assetLinks(env.ANDROID_CERT_SHA256 || process.env.ANDROID_CERT_SHA256 || ''),
      noServerSecrets(env),
    ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  worker: { format: 'es' },
  optimizeDeps: {
    // These ship their own workers and .wasm payloads; pre-bundling rewrites
    // the URLs they resolve at runtime and breaks them.
    exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util', 'onnxruntime-web'],
  },
  build: {
    target: 'es2022',
    // Never inline an asset as a data: URI. The multi-threaded FFmpeg core
    // spawns its pthread worker from `ffmpeg-core.worker.js`, which is small
    // enough to fall under the default inline limit — and a worker created
    // from a data: URL gets an opaque origin, so its import of the core is
    // blocked and the whole load fails.
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          audio: ['wavesurfer.js', 'tone'],
        },
      },
    },
  },
  }
})
