/**
 * Builds Sondra as an installed desktop app: Electron window, NSIS installer.
 *
 *   npm run build:desktop            →   release/Sondra-Setup-<version>.exe  (on Windows)
 *                                         release/Sondra-Portable-<version>.exe
 *   npm run build:desktop -- --dir   →   release/<platform>-unpacked/        (any OS, for testing)
 *   npm run build:desktop -- --store →   release/Sondra-Store-<version>.appx (on Windows)
 *
 * `--arm64` builds either for Windows on Arm instead: Sondra-Setup-arm64-…,
 * Sondra-Portable-arm64-… and Sondra-Store-arm64-….
 *
 * The portable build is one .exe that starts without installing anything
 * (electron-builder's „portable“ target: it unpacks itself into a temporary
 * folder on every start). It is made from the same unpacked app as the
 * setup, not packaged a second time, and keeps its data beside itself
 * (desktop/electron.mjs). It has no updater of its own and no latest.yml. The page, FFmpeg and the models are WebAssembly
 * and the same for both; only Electron differs. One latest.yml lists both
 * setups (the workflow merges them, x64 first), and the updater picks the
 * one whose name carries its own architecture.
 *
 * `--store` builds the Microsoft Store package: MSIX (electron-builder's
 * „appx“ target), which the Store signs and hosts itself. The setup cannot go
 * to the Store unsigned (policy 10.2.9); the package can. Its identity comes
 * from Partner Center („Produktidentität“) through SONDRA_STORE_IDENTITY_NAME,
 * SONDRA_STORE_PUBLISHER and SONDRA_STORE_PUBLISHER_NAME; without them the
 * package is built with test values that the Store will refuse — good for
 * checking the build, not for submitting.
 *
 * The installer installs for all users (one UAC prompt; `/S` runs it without
 * any UI, as the Microsoft Store requires), shows LIZENZ.txt before
 * installing, and adds a start-menu entry and a desktop shortcut. An NSIS
 * installer needs a Windows build machine (or wine); `.github/workflows/
 * desktop.yml` builds it on windows-latest and test-starts the installed app.
 *
 * The app carries what the website serves, minus the files that only make
 * sense on a deployment (`_headers`, `staticwebapp.config.json`) and the
 * yt-dlp bridge script, which the desktop app does not ship or start.
 * Nothing is removed from the repository by this.
 *
 * Electron lives in `desktop/package.json`, not in the root one, so the
 * website's install on Vercel does not download a 100 MB browser it never
 * runs.
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { build } from 'esbuild'

import { makeStoreTiles } from './store-tiles.mjs'

const DESKTOP = path.resolve('desktop')
const STAGE = path.join(DESKTOP, '.stage')
const RESOURCES = path.join(DESKTOP, '.build')
const SITE = path.join(DESKTOP, '.site')
const onlyDir = process.argv.includes('--dir')
const forStore = process.argv.includes('--store')
const arm = process.argv.includes('--arm64')
const archFlag = arm ? '--arm64' : '--x64'
const archTag = arm ? '-arm64' : ''

/**
 * Not part of the app: deployment config, the yt-dlp bridge, and the service
 * worker. The worker exists to add isolation headers a static host cannot set
 * and to keep the site usable offline; the app's own server sets the headers
 * and is on this machine anyway. Left in, it sits between the window and that
 * server, and a fetch that fails inside it reaches the window as ERR_FAILED —
 * the likeliest source of the one reported on start.
 */
const LEFT_OUT = new Set(['_headers', 'staticwebapp.config.json', 'sondra-ytdlp.mjs', 'coi-serviceworker.js'])

function step(message) {
  console.log(`· ${message}`)
}

if (!fs.existsSync('dist/index.html')) {
  console.error('dist/ fehlt. Zuerst `npm run build` (oder gleich `npm run build:desktop`).')
  process.exit(1)
}
if (!fs.existsSync(path.join(DESKTOP, 'node_modules/electron-builder'))) {
  console.error('Electron fehlt. Einmal `npm ci --prefix desktop` ausführen.')
  process.exit(1)
}

fs.rmSync(STAGE, { recursive: true, force: true })
fs.rmSync(RESOURCES, { recursive: true, force: true })
fs.rmSync(SITE, { recursive: true, force: true })
fs.mkdirSync(STAGE, { recursive: true })
fs.mkdirSync(RESOURCES, { recursive: true })

/* -- 1. the main process, as one CommonJS file ------------------------------ */

step('Hauptprozess bündeln')
await build({
  entryPoints: ['desktop/electron.mjs'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  // The Google client for Drive (a „Desktop app“ client, whose secret Google
  // does not count as one in an installed program). Without it the app says
  // Drive is not set up.
  // Two strings, inlined where they are read; an object here would come
  // wrapped in a lazy initialiser.
  define: {
    SONDRA_GOOGLE_CLIENT_ID_BUILT: JSON.stringify(process.env.SONDRA_GOOGLE_CLIENT_ID ?? ''),
    SONDRA_GOOGLE_CLIENT_SECRET_BUILT: JSON.stringify(process.env.SONDRA_GOOGLE_CLIENT_SECRET ?? ''),
    SONDRA_GOOGLE_READ_CLIENT_ID_BUILT: JSON.stringify(process.env.SONDRA_GOOGLE_READ_CLIENT_ID ?? ''),
    SONDRA_GOOGLE_READ_CLIENT_SECRET_BUILT: JSON.stringify(process.env.SONDRA_GOOGLE_READ_CLIENT_SECRET ?? ''),
  },
  outfile: path.join(STAGE, 'main.cjs'),
  logLevel: 'warning',
})
// The preload runs sandboxed and may only require 'electron': copied as is.
fs.copyFileSync('desktop/preload.cjs', path.join(STAGE, 'preload.cjs'))

const root = JSON.parse(fs.readFileSync('package.json', 'utf8'))
fs.writeFileSync(
  path.join(STAGE, 'package.json'),
  JSON.stringify(
    {
      name: 'sondra',
      productName: 'Sondra',
      version: root.version,
      description: 'Ton, Video und Bilder bearbeiten — lokal auf diesem Rechner.',
      // Windows shows this as the publisher in Apps & Features, and the
      // Microsoft Store checks it against the publisher name of the account.
      author: 'Lizge',
      main: 'main.cjs',
    },
    null,
    2,
  ),
)

/* -- 2. the site ------------------------------------------------------------ */

step('Oberfläche kopieren')
// Beside the app archive, not inside it: electron-builder copies .site to
// resources/site as plain files. Inside app.asar the site made one 93 MB file
// that a virus scanner reads end to end whenever the app opens it — on every
// start, before the first byte of the page. As plain files, only what the
// page actually asks for is opened, and the archive holds one small script.
fs.cpSync('dist', SITE, {
  recursive: true,
  filter: (source) => !LEFT_OUT.has(path.basename(source)),
})

/* -- 3. installer resources ------------------------------------------------- */

// NSIS shows the licence as-is; a byte-order mark is what makes it read the
// umlauts as UTF-8 rather than as the system code page.
fs.writeFileSync(path.join(RESOURCES, 'LIZENZ.txt'), '\uFEFF' + fs.readFileSync('desktop/LIZENZ.txt', 'utf8'))
fs.copyFileSync('public/icon-512.png', path.join(RESOURCES, 'icon.png'))

// Third-party licences next to the installed app: the GPL notice for the
// FFmpeg core lives in desktop/lizenzen (its npm package ships none), the
// rest come from node_modules. Electron adds its own and Chromium's.
const licences = path.join(RESOURCES, 'lizenzen')
fs.cpSync('desktop/lizenzen', licences, { recursive: true })
for (const [name, file] of [
  ['react.txt', 'node_modules/react/LICENSE'],
  ['transformers.js.txt', 'node_modules/@huggingface/transformers/LICENSE'],
  ['tone.txt', 'node_modules/tone/LICENSE.md'],
  ['wavesurfer.js.txt', 'node_modules/wavesurfer.js/LICENSE'],
  ['zustand.txt', 'node_modules/zustand/LICENSE'],
]) {
  fs.copyFileSync(file, path.join(licences, name))
}

/**
 * SondraStore.exe (desktop/store/SondraStore.cs): the Store's purchase API for donations, compiled with the C#
 * compiler of the .NET Framework — on every Windows 10 and 11. WinRT comes in through the Windows SDK's Windows.winmd
 * (the build machine has the SDK; the program it makes needs nothing but Windows) and the Framework's WinRT bridge;
 * the facades are looked for in the Framework folder and, where the runner has them, in the reference assemblies.
 */
function compileStoreHelper(outDir) {
  const windows = process.env.SystemRoot || 'C:\\Windows'
  const frameworks = ['Framework64', 'Framework'].map((name) => path.join(windows, 'Microsoft.NET', name, 'v4.0.30319'))
  const csc = frameworks.map((dir) => path.join(dir, 'csc.exe')).find((file) => fs.existsSync(file))
  if (!csc) throw new Error('csc.exe des .NET Framework nicht gefunden — SondraStore.exe lässt sich nicht bauen.')
  // The one Windows.winmd of the Windows SDK, not the split files in System32\WinMetadata: the Framework's WinRT bridge
  // (await on IAsyncOperation) and the statics of StoreContext are bound to the assembly „Windows“, which only the
  // union file is (tried on the runner: with the split files csc knew neither GetAwaiter nor GetForCurrentUser).
  const kits = path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Windows Kits', '10', 'UnionMetadata')
  const versions = fs.existsSync(kits)
    ? fs
        .readdirSync(kits)
        .filter((name) => /^\d+(\.\d+)+$/.test(name) && fs.existsSync(path.join(kits, name, 'Windows.winmd')))
        .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    : []
  const union = versions.length ? path.join(kits, versions[0], 'Windows.winmd') : path.join(kits, 'Windows.winmd')
  if (!fs.existsSync(union)) throw new Error(`Windows.winmd des Windows SDK nicht gefunden (${kits}) — SondraStore.exe lässt sich nicht bauen.`)
  console.log(`  Windows-Metadaten: ${union}`)
  const metadata = [union]
  const referenceRoot = path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Reference Assemblies', 'Microsoft', 'Framework', '.NETFramework')
  const places = [
    ...frameworks,
    ...['v4.8.1', 'v4.8', 'v4.7.2'].map((version) => path.join(referenceRoot, version, 'Facades')),
  ]
  const facades = ['System.Runtime.WindowsRuntime.dll', 'System.Runtime.dll', 'System.Runtime.InteropServices.WindowsRuntime.dll', 'System.Threading.Tasks.dll']
    .map((name) => places.map((dir) => path.join(dir, name)).find((file) => fs.existsSync(file)))
    .filter(Boolean)
  fs.mkdirSync(outDir, { recursive: true })
  const out = path.join(outDir, 'SondraStore.exe')
  execFileSync(
    csc,
    ['/nologo', '/target:exe', '/platform:anycpu', '/optimize+', `/out:${out}`, ...[...metadata, ...facades].map((file) => `/r:${file}`), path.join(DESKTOP, 'store', 'SondraStore.cs')],
    { stdio: 'inherit' },
  )
  console.log(`  SondraStore.exe: ${fs.statSync(out).size} Bytes`)
}

/* -- 4. electron-builder ---------------------------------------------------- */

const builder = path.join(DESKTOP, 'node_modules/electron-builder/cli.js')
// Never publish from the build — once, a second flag turns it into a list
// that electron-builder no longer reads as "never". The workflow publishes
// the tested installer, together with the latest.yml the updater reads.
if (forStore) {
  step('Store-Paket (MSIX) bauen')
  makeStoreTiles('public/icon-512.png', path.join(RESOURCES, 'appx'))
  // Copied out of Partner Center, a value often arrives with its XML around
  // it (Name="…") or with quotes and a trailing space; the manifest wants the
  // bare value.
  const bare = (value) =>
    (value ?? '')
      .trim()
      .replace(/^[A-Za-z]+\s*=\s*(?=["'])/, '')
      .replace(/^["']|["']$/g, '')
      .trim()
  const identity = {
    identityName: bare(process.env.SONDRA_STORE_IDENTITY_NAME),
    publisher: bare(process.env.SONDRA_STORE_PUBLISHER),
    publisherDisplayName: bare(process.env.SONDRA_STORE_PUBLISHER_NAME),
  }
  const missing = [
    ['STORE_IDENTITY_NAME', identity.identityName],
    ['STORE_PUBLISHER', identity.publisher],
    ['STORE_PUBLISHER_NAME', identity.publisherDisplayName],
  ].filter(([, value]) => !value).map(([name]) => name)
  if (identity.publisher && !identity.publisher.startsWith('CN=')) {
    throw new Error(`STORE_PUBLISHER muss mit „CN=“ beginnen (Package/Identity/Publisher aus Partner Center), ist aber „${identity.publisher.slice(0, 12)}…“.`)
  }
  if (missing.length) {
    const message = `Store-Identität unvollständig, es fehlt: ${missing.join(', ')}. Testwerte eingesetzt — dieses Paket nimmt der Store nicht an.`
    console.warn(`  ${message}`)
    // A visible annotation on the run's summary page, not only in the log.
    if (process.env.GITHUB_ACTIONS) console.log(`::warning title=Store-Paket mit Testwerten::${message}`)
    identity.identityName ||= 'Lizge.Sondra'
    identity.publisher ||= 'CN=00000000-0000-0000-0000-000000000000'
    identity.publisherDisplayName ||= 'Lizge'
  } else {
    console.log(`  Store-Identität: ${identity.identityName}`)
  }
  step('SondraStore.exe (Spenden über den Store) bauen')
  const helperDir = path.join(DESKTOP, '.store')
  fs.rmSync(helperDir, { recursive: true, force: true })
  compileStoreHelper(helperDir)
  const own = JSON.parse(fs.readFileSync(path.join(DESKTOP, 'package.json'), 'utf8')).build
  const config = {
    ...own,
    win: { ...own.win, target: [{ target: 'appx', arch: [arm ? 'arm64' : 'x64'] }], artifactName: `Sondra-Store${archTag}-\${version}.\${ext}` },
    appx: {
      ...identity,
      applicationId: 'Sondra',
      displayName: process.env.SONDRA_STORE_DISPLAY_NAME || 'Sondra Studio',
      languages: ['de-DE'],
      // The tiles are opaque green; a transparent plate would let Windows
      // paint the user's accent colour round the edges.
      backgroundColor: '#0f3e1c',
    },
    // The donation helper, beside the site; only the Store build has it.
    extraResources: [...(own.extraResources ?? []), { from: '.store', to: 'store' }],
    // „Öffnen mit“, the MSIX way: the package declares what it can open and
    // Windows lists it, without it becoming anyone's default.
    fileAssociations: [
      { ext: 'sondra', name: 'sondra.projekt', description: 'Sondra-Projekt' },
      { ext: ['mp3', 'wav', 'flac', 'ogg', 'opus', 'm4a', 'aac', 'aif', 'aiff', 'wma'], name: 'sondra.ton', description: 'Ton' },
      { ext: ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi'], name: 'sondra.video', description: 'Video' },
      { ext: ['png', 'jpg', 'jpeg', 'webp', 'gif'], name: 'sondra.bild', description: 'Bild' },
      // A shared Merkliste: nobody else's extension, so a double click opens it here.
      { ext: 'sondra-liste', name: 'sondra.liste', description: 'Geteilte Merkliste' },
    ],
    // The Store updates the package; there is nothing for electron-updater to read.
    publish: null,
  }
  delete config.nsis
  const configFile = path.join(RESOURCES, 'store.json')
  fs.writeFileSync(configFile, JSON.stringify(config, null, 2))
  execFileSync(process.execPath, [builder, '--win', 'appx', archFlag, '--config', configFile, '--publish', 'never'], { cwd: DESKTOP, stdio: 'inherit' })
} else {
  step(onlyDir ? 'App-Ordner bauen' : 'Installer bauen')
  const args = onlyDir
    ? ['--dir']
    : [
        '--win',
        'nsis',
        archFlag,
        // The arm64 setup is built with NSIS 3.12, which knows Windows on Arm
        // natively; x64 stays on the version it has shipped with.
        ...(arm ? ['-c.win.artifactName=Sondra-Setup-arm64-${version}.${ext}', '-c.toolsets.nsis=1.2.1'] : []),
      ]
  // 7-Zip from version 23 on picks an ARM64 branch filter for Arm64 programs
  // by itself, and the installer's extraction plugin is older than that
  // filter: it unpacked nothing and the setup still reported success. A
  // fixed BCJ filter is one every extractor knows; on Arm code it simply
  // gains little.
  const env = arm ? { ...process.env, ELECTRON_BUILDER_7Z_FILTER: 'BCJ' } : process.env
  execFileSync(process.execPath, [builder, ...args, '--publish', 'never'], { cwd: DESKTOP, stdio: 'inherit', env })

  if (!onlyDir) {
    step('Portable Fassung bauen')
    const unpacked = path.resolve('release', arm ? 'win-arm64-unpacked' : 'win-unpacked')
    // latest.yml is how installed apps find their update, and it must keep
    // naming the setup; the portable build has no business in it.
    const updateInfo = path.resolve('release', 'latest.yml')
    const kept = fs.existsSync(updateInfo) ? fs.readFileSync(updateInfo) : null
    execFileSync(
      process.execPath,
      [
        builder,
        '--win',
        'portable',
        archFlag,
        '--prepackaged',
        unpacked,
        `-c.portable.artifactName=Sondra-Portable${archTag}-\${version}.\${ext}`,
        ...(arm ? ['-c.toolsets.nsis=1.2.1'] : []),
        '--publish',
        'never',
      ],
      { cwd: DESKTOP, stdio: 'inherit', env },
    )
    if (kept && !fs.readFileSync(updateInfo).equals(kept)) {
      fs.writeFileSync(updateInfo, kept)
      console.log('  latest.yml des Setups wiederhergestellt')
    }
  }
}
