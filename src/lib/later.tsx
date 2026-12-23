/**
 * A component whose code comes later — like `React.lazy`, without its wait (1.3.10).
 *
 * React holds back what replaces a `Suspense` fallback until 300 ms after the fallback appeared, so that a page does
 * not flicker through several of them. A lazy component always starts with the fallback, even when its code has been
 * here for minutes: so the first opening of every tool, and of the settings, took a third of a second for nothing.
 * Here code that is there is drawn at once, and code that is not is drawn the moment it arrives.
 *
 * A failure is thrown while drawing, for the nearest `ErrorBoundary`; drawn again after it, the code is asked for anew.
 */
import { useEffect, useState, type ComponentType, type ReactNode } from 'react'

export type Later<P extends object> = ComponentType<P & { waiting?: ReactNode }> & { ahead: () => void }

export function later<P extends object>(load: () => Promise<ComponentType<P>>): Later<P> {
  let Ready: ComponentType<P> | null = null
  let running: Promise<void> | null = null
  const get = () =>
    (running ??= load().then(
      (component) => void (Ready = component),
      (error: unknown) => {
        running = null
        throw error
      },
    ))

  function Late({ waiting = null, ...props }: P & { waiting?: ReactNode }) {
    const [, here] = useState(0)
    const [error, setError] = useState<{ was: unknown } | null>(null)
    const missing = Ready === null
    useEffect(() => {
      if (!missing) return undefined
      let live = true
      get().then(
        () => live && here((n) => n + 1),
        (was: unknown) => live && setError({ was }),
      )
      return () => {
        live = false
      }
    }, [missing])
    if (Ready) return <Ready {...(props as unknown as P)} />
    if (error) throw error.was
    return <>{waiting}</>
  }
  return Object.assign(Late, { ahead: () => void get().catch(() => undefined) }) as unknown as Later<P>
}
