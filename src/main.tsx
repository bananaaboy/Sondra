import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import './styles/theme.css'
import { installVaultShim, rewriteSmallStorage, sealOldCopies, setCopyHolders, settleSmallStorage, startDeviceKey, vaultOpen, vaultSettings } from './lib/vault'
import { painted, watchCover } from './lib/privacyCover'
import { watchScrolling } from './lib/scrolling'
import { watchExits } from './lib/exits'

// Before any module reads the Merkliste or „Lesen“: guarded keys are sealed and opened from here on (1.2.21, PIN).
installVaultShim()
setCopyHolders(() => Promise.all([import('./lib/gallery'), import('./lib/mangaCache'), import('./lib/lesenStore'), import('./lib/sondraDb'), import('./lib/sessionStore'), import('./lib/adbKey')]))
watchCover()
watchScrolling()
watchExits()

const container = document.getElementById('root')
if (!container) throw new Error('#root fehlt')
const root = createRoot(container)

/** The rest of Sondra, fetched only once the data may be read. */
async function boot(): Promise<void> {
  const [{ default: App }, { useSession }, { getProjectToolState, setProjectToolState }, { useFolder }] = await Promise.all([
    import('./App'),
    import('./state/store'),
    import('./lib/project'),
    import('./lib/folderLibrary'),
  ])
  ;(window as unknown as { __useSession: typeof useSession }).__useSession = useSession
  ;(window as unknown as { __setProjectToolState: typeof setProjectToolState }).__setProjectToolState = setProjectToolState
  ;(window as unknown as { __getProjectToolState: typeof getProjectToolState }).__getProjectToolState = getProjectToolState
  ;(window as unknown as { __useFolder: typeof useFolder }).__useFolder = useFolder
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

// The browser keeps what is typed into a page's fields for its own suggestions, readable in its profile: the names of
// series, the addresses. Not Sondra's (1.3.13); a field that wants the browser's help says so itself.
document.addEventListener('focusin', ({ target }) => {
  if (target instanceof HTMLInputElement && !target.hasAttribute('autocomplete')) target.autocomplete = 'off'
})

/** What a version before 1.3.13 left readable beside `localStorage` — once, when the page has had its start. */
function sealTheRest(): void {
  const idle = window.requestIdleCallback ?? ((job: () => void) => setTimeout(job, 1))
  setTimeout(() => idle(() => void sealOldCopies()), 6000)
}

async function start(): Promise<void> {
  await settleSmallStorage()
  // This device's key first (1.3.13): everything below reads what it seals.
  if ((await startDeviceKey()) === 'lost') {
    const { LostKey } = await import('./components/LostKey')
    root.render(
      <StrictMode>
        <LostKey />
      </StrictMode>,
    )
    painted()
    return
  }
  if (await rewriteSmallStorage()) return
  // Only „Alles sperren“ stands before the page; otherwise Sondra starts and the locked tabs ask themselves (`VaultGate`).
  if (vaultOpen() || vaultSettings()?.scope === 'tabs') {
    void boot().then(sealTheRest)
    painted()
    return
  }
  const { LockScreen } = await import('./components/LockScreen')
  root.render(
    <StrictMode>
      <LockScreen onOpen={() => void boot().then(sealTheRest)} />
    </StrictMode>,
  )
  painted()
}
void start()
