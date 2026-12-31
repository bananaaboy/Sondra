import { useEffect } from 'react'

import { CommandPalette } from './components/CommandPalette'
import { Dashboard } from './components/Dashboard'
import { DeviceInbox } from './components/DeviceSend'
import { ErrorBoundary } from './components/ErrorBoundary'
import { ReminderLines } from './components/ReminderLines'
import { ShortcutHelp } from './components/ShortcutHelp'
import { Footer, Header } from './components/AppShell'
import { useFfmpegPrefetch } from './hooks/useFfmpegPrefetch'
import { useGlobalIngest } from './hooks/useGlobalIngest'
import { useKeptSession } from './hooks/useKeptSession'
import { useNewEpisodes } from './hooks/useNewEpisodes'
import { usePanelRoute } from './hooks/usePanelRoute'
import { useTheme } from './hooks/useTheme'
import { FestBottom, Festtage, FestTop } from './components/Festtage'
import { WrappedHost } from './components/wrapped/WrappedHost'
import { PinShareLine } from './components/PinShareLine'
import { SharedListDialog } from './components/MerklisteShare'
import { WhatsNewDialog, WhatsNewLine } from './components/WhatsNew'
import { watchCalendarReminders } from './lib/calendarReminders'
import { watchCalendarFeedsOnStart } from './lib/calendarFeeds'
import { ANDROID_BRIDGE } from './lib/android'
import { initDevices } from './lib/devices'
import { watchLockNow } from './lib/lockNow'
import { initPauseOnMinimize } from './lib/pauseOnMinimize'
import { watchBackground } from './lib/background'
import { APP_BRIDGE } from './lib/desktop'
import { watchPlans } from './lib/downloadPlan'
import { startSondraDb } from './lib/sondraDb'
import { watchProfiles } from './lib/profilesDrive'
import { watchShared } from './lib/driveShared'
import { watchCovers } from './lib/coverStore'
import { onVaultOpen } from './lib/vault'
import { RemotePad } from './components/DeviceLink'

export default function App() {
  const { choice, resolved, setChoice } = useTheme()
  useGlobalIngest()
  useFfmpegPrefetch()
  useKeptSession()
  usePanelRoute()
  useNewEpisodes()
  useEffect(() => initDevices(), [])
  useEffect(() => initPauseOnMinimize(), [])
  // Windows app (1.3.10): planned downloads start at their time, and Sondra may go on with its window closed.
  useEffect(() => {
    if (!APP_BRIDGE?.background) return
    watchBackground()
    return watchPlans()
  }, [])
  useEffect(() => watchLockNow(), [])
  // Signed in to Comick on this device: what the shared database brings from the others goes on there (1.3.10).
  useEffect(() => {
    const start = () => {
      if (!/"(refresh|access)":"[^"]/.test(localStorage.getItem('sondra:comick') ?? '')) return
      void import('./lib/comick').then(({ watchComickDatabase }) => watchComickDatabase())
    }
    const timer = window.setTimeout(start, 3000)
    const off = onVaultOpen(start)
    return () => {
      window.clearTimeout(timer)
      off()
    }
  }, [])
  useEffect(() => watchCalendarReminders(), [])
  // Imported release calendars refresh automatically on every start (1.3.11).
  useEffect(() => watchCalendarFeedsOnStart(), [])
  // The one database of this device (Merkliste and „Lesen“ in `Sondra.sqlite`), kept in step from the start.
  useEffect(() => startSondraDb(), [])
  // The profiles of Merkliste and „Lesen“ (1.3.2), in step with Drive.
  useEffect(() => watchProfiles(), [])
  // The Kalender, „Weiter bei“ and Wrapped's journal (1.3.8): the same on every device, through Drive.
  useEffect(() => watchShared(), [])
  // The covers from other addresses, small, in Drive (1.3.17).
  useEffect(() => watchCovers(), [])
  // New chapters of kept titles in „Quellen“, looked for by themselves (Android app only; the module loads there alone).
  useEffect(() => {
    if (!ANDROID_BRIDGE) return
    let stop: (() => void) | undefined
    let gone = false
    void Promise.all([import('./lib/quellenWatch'), import('./lib/mihonDrive'), import('./lib/widgets')]).then(([{ watchBooks }, { watchAppDrive }, { watchWidgets }]) => {
      if (gone) return
      // New chapters of kept titles (1.2.17), and the Drive access for chapters sent straight to Drive (1.2.18).
      const books = watchBooks()
      const drive = watchAppDrive()
      // What the widgets on the home screen say (1.3.10).
      const widgets = watchWidgets()
      stop = () => {
        widgets()
        books()
        drive()
      }
    })
    return () => {
      gone = true
      stop?.()
    }
  }, [])

  return (
    <ErrorBoundary>
      <div className="isolate flex min-h-dvh flex-col bg-canvas">
        <Header themeChoice={choice} onThemeChange={setChoice} />
        <FestTop />
        <WhatsNewLine />
        <PinShareLine />
        <main className="flex-1">
          <Dashboard theme={resolved} />
        </main>
        <FestBottom />
        <Footer />
        <CommandPalette />
        <ShortcutHelp />
        <WhatsNewDialog />
        <SharedListDialog />
        <DeviceInbox />
        <RemotePad />
        <ReminderLines />
        <Festtage />
        <WrappedHost />
      </div>
    </ErrorBoundary>
  )
}
