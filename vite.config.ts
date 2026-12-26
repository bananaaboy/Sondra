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

/**
 * RAR without `new Function`: the glue around the unRAR WebAssembly (emscripten's embind, 2022) writes the source of
 * small wrapper functions and evaluates it. The page's content policy forbids evaluating text — that is what keeps
 * foreign code out —, so the two places are the same functions as closures here, the way emscripten itself builds
 * them with `-sDYNAMIC_EXECUTION=0`. If a new version of the package looks different, the build stops.
 */
function unrarWithoutEval(): Plugin {
  const swap = (code: string, name: string, next: string, closure: string) => {
    const from = code.indexOf(`function ${name}(`)
    const to = code.indexOf(`function ${next}(`, from)
    if (from < 0 || to < 0) throw new Error(`node-unrar-js: ${name} nicht gefunden — unrarWithoutEval in vite.config.ts anpassen.`)
    return code.slice(0, from) + closure + code.slice(to)
  }
  return {
    name: 'sondra:unrar-without-eval',
    transform(code, id) {
      if (!/node-unrar-js[\\/]esm[\\/]js[\\/]unrar\.js/.test(id)) return null
      let out = swap(
        code,
        'createNamedFunction',
        'extendError',
        'function createNamedFunction(name,body){var named=function(){return body.apply(this,arguments)};Object.defineProperty(named,"name",{value:makeLegalFunctionName(name)});return named}',
      )
      out = swap(
        out,
        'craftInvokerFunction',
        '__embind_register_class_function',
        `function craftInvokerFunction(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc){
          var count=argTypes.length-2;
          if(count<0)throwBindingError("argTypes array size mismatch! Must at least get return value and 'this' types!");
          var isMethod=argTypes[1]!==null&&classType!==null;
          var stack=argTypes.slice(1).some(function(type){return type!==null&&type.destructorFunction===undefined});
          return function(){
            if(arguments.length!==count)throwBindingError("function "+humanName+" called with "+arguments.length+" arguments, expected "+count+" args!");
            var destructors=stack?[]:null;
            var wired=isMethod?[argTypes[1].toWireType(destructors,this)]:[];
            for(var i=0;i<count;++i)wired.push(argTypes[i+2].toWireType(destructors,arguments[i]));
            var rv=cppInvokerFunc.apply(null,[cppTargetFunc].concat(wired));
            if(stack)runDestructors(destructors);
            else for(var k=0;k<wired.length;++k){var type=argTypes[k+(isMethod?1:2)];if(type.destructorFunction!==null)type.destructorFunction(wired[k])}
            if(argTypes[0].name!=="void")return argTypes[0].fromWireType(rv);
          };
        }`,
      )
      if (/new Function|new_\(Function/.test(out)) throw new Error('node-unrar-js: es wird weiter Text ausgewertet — unrarWithoutEval in vite.config.ts anpassen.')
      return { code: out, map: null }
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
      unrarWithoutEval(),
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
