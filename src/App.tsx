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
import { Festtage } from './components/Festtage'
import { WrappedHost } from './components/wrapped/WrappedHost'
import { PinShareLine } from './components/PinShareLine'
import { SharedListDialog } from './components/MerklisteShare'
import { WhatsNewDialog, WhatsNewLine } from './components/WhatsNew'
import { watchCalendarReminders } from './lib/calendarReminders'
import { ANDROID_BRIDGE } from './lib/android'
import { initDevices } from './lib/devices'
import { initPauseOnMinimize } from './lib/pauseOnMinimize'
import { startSondraDb } from './lib/sondraDb'
import { watchProfiles } from './lib/profilesDrive'
import { watchShared } from './lib/driveShared'

export default function App() {
  const { choice, resolved, setChoice } = useTheme()
  useGlobalIngest()
  useFfmpegPrefetch()
  useKeptSession()
  usePanelRoute()
  useNewEpisodes()
  useEffect(() => initDevices(), [])
  useEffect(() => initPauseOnMinimize(), [])
  useEffect(() => watchCalendarReminders(), [])
  // The one database of this device (Merkliste and „Lesen“ in `Sondra.sqlite`), kept in step from the start.
  useEffect(() => startSondraDb(), [])
  // The profiles of Merkliste and „Lesen“ (1.3.2), in step with Drive.
  useEffect(() => watchProfiles(), [])
  // The Kalender, „Weiter bei“ and Wrapped's journal (1.3.8): the same on every device, through Drive.
  useEffect(() => watchShared(), [])
  // New chapters of kept titles in „Quellen“, looked for by themselves (Android app only; the module loads there alone).
  useEffect(() => {
    if (!ANDROID_BRIDGE) return
    let stop: (() => void) | undefined
    let gone = false
    void Promise.all([import('./lib/quellenWatch'), import('./lib/mihonDrive')]).then(([{ watchBooks }, { watchAppDrive }]) => {
      if (gone) return
      // New chapters of kept titles (1.2.17), and the Drive access for chapters sent straight to Drive (1.2.18).
      const books = watchBooks()
      const drive = watchAppDrive()
      stop = () => {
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
        <WhatsNewLine />
        <PinShareLine />
        <main className="flex-1">
          <Dashboard theme={resolved} />
        </main>
        <Footer />
        <CommandPalette />
        <ShortcutHelp />
        <WhatsNewDialog />
        <SharedListDialog />
        <DeviceInbox />
        <ReminderLines />
        <Festtage />
        <WrappedHost />
      </div>
    </ErrorBoundary>
  )
}
