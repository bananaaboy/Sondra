/** What both readers ask of the screen while they are open: it stays on, and in the Android app the system bars go. */
import { useEffect } from 'react'

import { ANDROID_BRIDGE } from '../lib/android'
import { holdScreenAwake } from '../lib/wakeLock'

export function useReadingScreen(awake: boolean): void {
  // An older app does not know it, which is fine.
  useEffect(() => {
    if (!ANDROID_BRIDGE?.setImmersive) return undefined
    void ANDROID_BRIDGE.setImmersive(true).catch(() => undefined)
    return () => void ANDROID_BRIDGE?.setImmersive(false).catch(() => undefined)
  }, [])
  // A phone dims after its half minute; a page read slowly is longer than that (1.3.5). The browser lets go of the
  // lock when the page is hidden, so it is asked again on coming back.
  useEffect(() => {
    if (!awake) return
    let release: (() => void) | null = null
    let gone = false
    const hold = () => {
      release?.()
      release = null
      void holdScreenAwake().then((letGo) => (gone ? letGo() : (release = letGo)))
    }
    hold()
    const back = () => document.visibilityState === 'visible' && hold()
    document.addEventListener('visibilitychange', back)
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', back)
      release?.()
    }
  }, [awake])
}
