import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import './styles/theme.css'
import { installVaultShim, vaultOpen, watchIdleLock } from './lib/vault'
import { watchScrolling } from './lib/scrolling'

// Before any module reads the Merkliste or „Lesen“: guarded keys are sealed and opened from here on (1.2.21, PIN).
installVaultShim()
watchScrolling()

const container = document.getElementById('root')
if (!container) throw new Error('#root fehlt')
const root = createRoot(container)

/** The rest of Sondra, fetched only once the data may be read. */
async function boot(): Promise<void> {
  watchIdleLock()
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

if (vaultOpen()) void boot()
else
  void import('./components/LockScreen').then(({ LockScreen }) =>
    root.render(
      <StrictMode>
        <LockScreen onOpen={() => void boot()} />
      </StrictMode>,
    ),
  )
