import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

/* -------------------------------------------------------------------------- */
/* Constants & types                                                          */
/* -------------------------------------------------------------------------- */

/** Minimum finger movement (CSS px) before a drag locks onto an axis. */
export const GESTURE_DEADZONE_PX = 14

/** Top and bottom margin (CSS px) reserved for system edge swipes on phones. */
export const EDGE_GUARD_PX = 24

/** Brightness bounds, matching SettingsMenu's picture slider (0.5 to 1.5). */
export const BRIGHTNESS_MIN = 0.5
export const BRIGHTNESS_MAX = 1.5

/** Volume bounds (0 to 1). */
export const VOLUME_MIN = 0
export const VOLUME_MAX = 1

/** Horizontal stage fractions for vertical left/right swipe zones. */
export const LEFT_SWIPE_ZONE_END = 0.35
export const RIGHT_SWIPE_ZONE_START = 0.65

/** Horizontal stage fractions for double-tap skip zones. */
export const LEFT_TAP_ZONE_END = 0.38
export const RIGHT_TAP_ZONE_START = 0.62

/** Max gap (ms) between first and second tap to start a double-tap skip. */
export const DOUBLE_TAP_WINDOW_MS = 320

/** Max gap (ms) between rapid follow-up taps to stack skips (−20 s, −30 s …). */
export const SKIP_STACK_WINDOW_MS = 450

/** Default skip step (seconds) per double-tap or stacked tap. */
export const DOUBLE_TAP_SKIP_SECONDS = 10

/** Vertical drag span covering the full brightness or volume range. */
export const VERTICAL_SWIPE_SPAN_RATIO = 0.65
export const VERTICAL_SWIPE_MIN_PX = 140
export const VERTICAL_SWIPE_MAX_PX = 360

/** Base horizontal sweep across a full stage width (seconds). */
export const SEEK_FULL_WIDTH_SECONDS = 90
export const SEEK_MAX_FULL_WIDTH_SECONDS = 180

/** Interactive elements inside or above the stage that must never start stage gestures. */
export const INTERACTIVE_TARGET_SELECTOR =
  'button, input, textarea, select, a, label, [role="slider"], [role="menu"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="switch"], [role="region"][aria-label*="Equalizer"], [data-player-controls], [data-player-zoom], [data-settings-toggle], [data-eq-toggle]'

export type SwipeZone = 'brightness' | 'center' | 'volume'
export type TapZone = 'left' | 'center' | 'right'
export type GestureAxis = 'horizontal' | 'vertical' | null
export type GestureKind = 'brightness' | 'volume' | 'seek'

export interface SeekPreview {
  startTime: number
  targetTime: number
  deltaSeconds: number
  duration: number
}

export interface GestureSessionStart {
  pointerId: number
  pointerType: string
  startX: number
  startY: number
  /** Pointer coordinates relative to the stage's top-left corner. */
  relX: number
  relY: number
  stageWidth: number
  stageHeight: number
  startBrightness: number
  startVolume: number
  startMuted: boolean
  startTime: number
  duration: number
  brightnessEnabled: boolean
  seekEnabled: boolean
  zoomScale: number
  activePointerCount: number
  disabled?: boolean
}

export interface GestureSession {
  pointerId: number
  startX: number
  startY: number
  relX: number
  relY: number
  stageWidth: number
  stageHeight: number
  /** Started inside top/bottom system gesture strip: swipes are suppressed, taps still work. */
  edgeGuarded: boolean
  verticalZone: SwipeZone
  startBrightness: number
  startVolume: number
  startMuted: boolean
  startTime: number
  duration: number
  brightnessEnabled: boolean
  seekEnabled: boolean
  lockedKind: GestureKind | 'ignored' | null
  /** Deadzone anchor point from which gesture deltas are measured so unlock has zero jump. */
  lockX: number
  lockY: number
  /** True once movement exceeded the deadzone (pointerup is not a tap). */
  moved: boolean
}

export type GestureMoveUpdate =
  | { type: 'none'; session: GestureSession }
  | { type: 'brightness'; value: number; ratio: number; session: GestureSession }
  | { type: 'volume'; value: number; muted: boolean; ratio: number; session: GestureSession }
  | { type: 'seek'; preview: SeekPreview; session: GestureSession }

export interface TapBurstState {
  lastTapAt: number
  lastTapX: number
  lastZone: TapZone | null
  stackSide: 'left' | 'right' | null
  stackTotalSeconds: number
  stackCount: number
}

export const INITIAL_TAP_STATE: TapBurstState = {
  lastTapAt: 0,
  lastTapX: 0,
  lastZone: null,
  stackSide: null,
  stackTotalSeconds: 0,
  stackCount: 0,
}

export interface TapInput {
  relX: number
  stageWidth: number
  now: number
  skipStep?: number
  doubleTapWindowMs?: number
  stackWindowMs?: number
}

export type TapDecision =
  | { kind: 'single-immediate'; zone: 'center'; nextState: TapBurstState }
  | { kind: 'single-pending'; zone: 'left' | 'right'; nextState: TapBurstState }
  | {
      kind: 'skip'
      side: 'left' | 'right'
      stepSeconds: number
      totalSeconds: number
      count: number
      nextState: TapBurstState
    }

export type GestureHud =
  | { kind: 'brightness'; value: number; ratio: number; active: boolean }
  | { kind: 'volume'; value: number; muted: boolean; ratio: number; active: boolean }
  | { kind: 'seek'; targetTime: number; deltaSeconds: number; duration: number; active: boolean }
  | { kind: 'skip'; side: 'left' | 'right'; totalSeconds: number; pulseKey: number }

/* -------------------------------------------------------------------------- */
/* Pure gesture math & state machine                                          */
/* -------------------------------------------------------------------------- */

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

/** Vertical swipe zone by horizontal stage position: left 35% brightness, right 35% volume. */
export function getSwipeZone(relX: number, stageWidth: number): SwipeZone {
  if (!Number.isFinite(stageWidth) || stageWidth <= 0) return 'center'
  const ratio = relX / stageWidth
  if (ratio < LEFT_SWIPE_ZONE_END) return 'brightness'
  if (ratio > RIGHT_SWIPE_ZONE_START) return 'volume'
  return 'center'
}

/** Double-tap zone by horizontal stage position: left 38%, center 24%, right 38%. */
export function getTapZone(relX: number, stageWidth: number): TapZone {
  if (!Number.isFinite(stageWidth) || stageWidth <= 0) return 'center'
  const ratio = relX / stageWidth
  if (ratio < LEFT_TAP_ZONE_END) return 'left'
  if (ratio > RIGHT_TAP_ZONE_START) return 'right'
  return 'center'
}

/** True when a touch starts in the top or bottom edge band reserved for OS gestures. */
export function isEdgeGuarded(relY: number, stageHeight: number, edgePx = EDGE_GUARD_PX): boolean {
  if (!Number.isFinite(stageHeight) || stageHeight <= 0 || !Number.isFinite(relY)) return true
  const margin = Math.max(0, edgePx)
  return relY < margin || relY > stageHeight - margin
}

/** Gestures only respond to touch and stylus input; desktop mouse clicks stay untouched. */
export function isGesturePointerType(pointerType: string): boolean {
  return pointerType === 'touch' || pointerType === 'pen'
}

/** Whether a pointer sequence may begin a stage gesture (blocks mouse, zoom > 1, multi-touch). */
export function canActivateGesture(params: {
  pointerType: string
  zoomScale: number
  activePointerCount: number
  disabled?: boolean
}): boolean {
  if (params.disabled) return false
  if (!isGesturePointerType(params.pointerType)) return false
  if (!Number.isFinite(params.zoomScale) || params.zoomScale > 1.001) return false
  if (!Number.isFinite(params.activePointerCount) || params.activePointerCount !== 1) return false
  return true
}

/** True when an event target lives inside a control, slider, menu or drawer. */
export function isInteractiveElement(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== 'function') return false
  return Boolean((target as Element).closest(INTERACTIVE_TARGET_SELECTOR))
}

/**
 * Resolves the locked drag axis once movement clears the deadzone.
 * Returns null while still inside the deadzone.
 */
export function resolveGestureAxis(dx: number, dy: number, deadzonePx = GESTURE_DEADZONE_PX): GestureAxis {
  const distance = Math.hypot(dx, dy)
  if (!Number.isFinite(distance) || distance < deadzonePx) return null
  return Math.abs(dx) >= Math.abs(dy) ? 'horizontal' : 'vertical'
}

/** Distance in CSS pixels needed to sweep across the entire brightness or volume scale. */
export function verticalSwipeSpan(stageHeight: number): number {
  if (!Number.isFinite(stageHeight) || stageHeight <= 0) return VERTICAL_SWIPE_MIN_PX
  return clamp(stageHeight * VERTICAL_SWIPE_SPAN_RATIO, VERTICAL_SWIPE_MIN_PX, VERTICAL_SWIPE_MAX_PX)
}

/** Brightness from vertical drag: upward (dy < 0) brightens, downward (dy > 0) darkens. */
export function computeBrightness(startBrightness: number, dy: number, stageHeight: number): number {
  const base = clamp(startBrightness, BRIGHTNESS_MIN, BRIGHTNESS_MAX)
  const span = verticalSwipeSpan(stageHeight)
  const raw = base + (-dy / span) * (BRIGHTNESS_MAX - BRIGHTNESS_MIN)
  return Math.round(clamp(raw, BRIGHTNESS_MIN, BRIGHTNESS_MAX) * 100) / 100
}

/** Normalized [0, 1] fill ratio for the brightness bar (0.5 -> 0, 1.0 -> 0.5, 1.5 -> 1). */
export function brightnessRatio(value: number): number {
  return clamp((value - BRIGHTNESS_MIN) / (BRIGHTNESS_MAX - BRIGHTNESS_MIN), 0, 1)
}

/** Volume from vertical drag: upward (dy < 0) raises volume, downward (dy > 0) lowers it. */
export function computeVolume(startVolume: number, dy: number, stageHeight: number): number {
  const base = clamp(startVolume, VOLUME_MIN, VOLUME_MAX)
  const span = verticalSwipeSpan(stageHeight)
  const raw = base + (-dy / span) * (VOLUME_MAX - VOLUME_MIN)
  return Math.round(clamp(raw, VOLUME_MIN, VOLUME_MAX) * 100) / 100
}

/**
 * Volume & mute state from vertical drag.
 * Starting while muted treats the effective start as 0; dragging up raises volume and unmutes.
 */
export function computeVolumeState(
  startVolume: number,
  startMuted: boolean,
  dy: number,
  stageHeight: number,
): { volume: number; muted: boolean } {
  const effectiveStart = startMuted ? 0 : clamp(startVolume, VOLUME_MIN, VOLUME_MAX)
  const volume = computeVolume(effectiveStart, dy, stageHeight)
  const muted = startMuted && volume <= 0
  return { volume, muted }
}

/** Full-width horizontal scrub range in seconds, scaled to the video duration. */
export function seekSpanSeconds(duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0
  if (duration <= SEEK_FULL_WIDTH_SECONDS) return duration
  return clamp(duration / 40, SEEK_FULL_WIDTH_SECONDS, SEEK_MAX_FULL_WIDTH_SECONDS)
}

/** Seek target and rounded signed delta for a horizontal swipe distance. */
export function computeSeekPreview(
  startTime: number,
  dx: number,
  stageWidth: number,
  duration: number,
): SeekPreview {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0
  const safeStart = clamp(Number.isFinite(startTime) ? startTime : 0, 0, safeDuration)
  if (safeDuration <= 0 || !Number.isFinite(stageWidth) || stageWidth <= 0) {
    return { startTime: safeStart, targetTime: safeStart, deltaSeconds: 0, duration: safeDuration }
  }
  const span = seekSpanSeconds(safeDuration)
  const rawDelta = (dx / stageWidth) * span
  const targetTime = clamp(safeStart + rawDelta, 0, safeDuration)
  const deltaSeconds = Math.round(targetTime - safeStart)
  return {
    startTime: safeStart,
    targetTime,
    deltaSeconds,
    duration: safeDuration,
  }
}

/** Formats signed seconds with true typographic minus (−) for negative offsets. */
export function formatSignedSeconds(deltaSeconds: number): string {
  const rounded = Math.round(deltaSeconds)
  if (rounded > 0) return `+${rounded} s`
  if (rounded < 0) return `−${Math.abs(rounded)} s`
  return '0 s'
}

/** Starts a pointer gesture session if pointer type, zoom and touch count allow it. */
export function beginGestureSession(input: GestureSessionStart): GestureSession | null {
  if (
    !canActivateGesture({
      pointerType: input.pointerType,
      zoomScale: input.zoomScale,
      activePointerCount: input.activePointerCount,
      disabled: input.disabled,
    })
  ) {
    return null
  }
  return {
    pointerId: input.pointerId,
    startX: input.startX,
    startY: input.startY,
    relX: input.relX,
    relY: input.relY,
    stageWidth: input.stageWidth,
    stageHeight: input.stageHeight,
    edgeGuarded: isEdgeGuarded(input.relY, input.stageHeight),
    verticalZone: getSwipeZone(input.relX, input.stageWidth),
    startBrightness: clamp(input.startBrightness, BRIGHTNESS_MIN, BRIGHTNESS_MAX),
    startVolume: clamp(input.startVolume, VOLUME_MIN, VOLUME_MAX),
    startMuted: input.startMuted,
    startTime: Math.max(0, input.startTime),
    duration: Math.max(0, input.duration),
    brightnessEnabled: input.brightnessEnabled,
    seekEnabled: input.seekEnabled,
    lockedKind: null,
    lockX: input.startX,
    lockY: input.startY,
    moved: false,
  }
}

/** Advances an active gesture session: checks deadzone, locks axis once, and computes values. */
export function moveGestureSession(
  session: GestureSession,
  x: number,
  y: number,
  deadzonePx = GESTURE_DEADZONE_PX,
): GestureMoveUpdate {
  if (session.lockedKind === 'ignored') {
    return { type: 'none', session }
  }

  let current = session
  if (current.lockedKind === null) {
    const rawDx = x - current.startX
    const rawDy = y - current.startY
    const axis = resolveGestureAxis(rawDx, rawDy, deadzonePx)
    if (axis === null) {
      return { type: 'none', session: current }
    }

    if (current.edgeGuarded) {
      return {
        type: 'none',
        session: { ...current, moved: true, lockedKind: 'ignored', lockX: x, lockY: y },
      }
    }

    let lockedKind: GestureKind | 'ignored' = 'ignored'
    if (axis === 'horizontal') {
      lockedKind = current.seekEnabled && current.duration > 0 ? 'seek' : 'ignored'
    } else if (current.verticalZone === 'brightness' && current.brightnessEnabled) {
      lockedKind = 'brightness'
    } else if (current.verticalZone === 'volume') {
      lockedKind = 'volume'
    }

    const lockX = axis === 'horizontal' ? current.startX + Math.sign(rawDx) * deadzonePx : x
    const lockY = axis === 'vertical' ? current.startY + Math.sign(rawDy) * deadzonePx : y
    current = { ...current, moved: true, lockedKind, lockX, lockY }

    if (lockedKind === 'ignored') {
      return { type: 'none', session: current }
    }
  }

  const dx = x - current.lockX
  const dy = y - current.lockY

  if (current.lockedKind === 'brightness') {
    const value = computeBrightness(current.startBrightness, dy, current.stageHeight)
    return { type: 'brightness', value, ratio: brightnessRatio(value), session: current }
  }

  if (current.lockedKind === 'volume') {
    const { volume, muted } = computeVolumeState(current.startVolume, current.startMuted, dy, current.stageHeight)
    return { type: 'volume', value: volume, muted, ratio: muted ? 0 : volume, session: current }
  }

  if (current.lockedKind === 'seek') {
    const preview = computeSeekPreview(current.startTime, dx, current.stageWidth, current.duration)
    return { type: 'seek', preview, session: current }
  }

  return { type: 'none', session: current }
}

/**
 * Decides whether a non-passive `touchmove` should prevent native page scrolling.
 * Vertical drags in the center column and swipes starting in the edge guard are left to the browser.
 */
export function shouldPreventTouchScroll(session: GestureSession | null, x: number, y: number): boolean {
  if (!session || session.edgeGuarded || session.lockedKind === 'ignored') return false
  if (session.lockedKind !== null) return true
  const dx = x - session.startX
  const dy = y - session.startY
  if (Math.abs(dx) === 0 && Math.abs(dy) === 0) return false
  if (Math.abs(dx) >= Math.abs(dy)) {
    return session.seekEnabled && session.duration > 0
  }
  if (session.verticalZone === 'brightness') return session.brightnessEnabled
  if (session.verticalZone === 'volume') return true
  return false
}

/**
 * Pure tap state machine supporting:
 * - Immediate chrome toggle on center single-tap
 * - Delayed chrome toggle on left/right single-tap when no second tap follows
 * - Double-tap skip (−10 s left / +10 s right)
 * - Stackable rapid multi-taps (−20 s, −30 s / +20 s, +30 s) within ~450 ms
 */
export function processTap(state: TapBurstState, tap: TapInput): TapDecision {
  const zone = getTapZone(tap.relX, tap.stageWidth)
  const step = Math.max(1, Math.round(tap.skipStep ?? DOUBLE_TAP_SKIP_SECONDS))
  const doubleWindow = tap.doubleTapWindowMs ?? DOUBLE_TAP_WINDOW_MS
  const stackWindow = tap.stackWindowMs ?? SKIP_STACK_WINDOW_MS
  const dt = tap.now - state.lastTapAt

  // Continue an active skip stack on the same side within the stacking window.
  if (state.stackSide !== null && zone === state.stackSide && dt >= 0 && dt <= stackWindow) {
    const stepSeconds = zone === 'left' ? -step : step
    const totalSeconds = state.stackTotalSeconds + stepSeconds
    const count = state.stackCount + 1
    return {
      kind: 'skip',
      side: zone,
      stepSeconds,
      totalSeconds,
      count,
      nextState: {
        lastTapAt: tap.now,
        lastTapX: tap.relX,
        lastZone: zone,
        stackSide: zone,
        stackTotalSeconds: totalSeconds,
        stackCount: count,
      },
    }
  }

  // Center tap toggles chrome immediately without waiting for a double-tap.
  if (zone === 'center') {
    return {
      kind: 'single-immediate',
      zone: 'center',
      nextState: {
        ...INITIAL_TAP_STATE,
        lastTapAt: tap.now,
        lastTapX: tap.relX,
        lastZone: 'center',
      },
    }
  }

  // Second tap on left or right within the double-tap window starts a skip stack.
  if (state.stackSide === null && state.lastZone === zone && dt >= 0 && dt <= doubleWindow) {
    const stepSeconds = zone === 'left' ? -step : step
    return {
      kind: 'skip',
      side: zone,
      stepSeconds,
      totalSeconds: stepSeconds,
      count: 1,
      nextState: {
        lastTapAt: tap.now,
        lastTapX: tap.relX,
        lastZone: zone,
        stackSide: zone,
        stackTotalSeconds: stepSeconds,
        stackCount: 1,
      },
    }
  }

  // First tap on left or right: wait for a possible second tap before toggling chrome.
  return {
    kind: 'single-pending',
    zone,
    nextState: {
      ...INITIAL_TAP_STATE,
      lastTapAt: tap.now,
      lastTapX: tap.relX,
      lastZone: zone,
    },
  }
}

/* -------------------------------------------------------------------------- */
/* React hook                                                                 */
/* -------------------------------------------------------------------------- */

export interface UsePlayerGesturesOptions {
  /** Attaches DOM listeners only while the stage element is mounted and visible. */
  enabled: boolean
  /** Temporarily ignores new gestures (e.g. while settings menu, equalizer, or loading screen is open). */
  suspended?: boolean
  /** Resets in-flight gesture and tap state when the playing item changes. */
  resetKey: unknown
  /** Current zoom factor from usePlayerZoom; gestures yield whenever zoomScale > 1. */
  zoomScale: number
  /** True right after a pinch or pan in usePlayerZoom, preventing a stray trailing tap. */
  justZoomed?: () => boolean
  /** Enables left-side vertical brightness swipe (video only). */
  brightnessEnabled: boolean
  /** Current settings values read at gesture start. */
  brightness: number
  volume: number
  muted: boolean
  /** Current media playback position getter (reads live video.currentTime without stale closures). */
  getCurrentTime: () => number
  /** Current media duration in seconds. */
  duration: number
  /** Step in seconds for double-tap skip (defaults to 10 s). */
  skipStep?: number
  /** Whether player controls are currently visible before a touch begins. */
  controlsShown: boolean
  /** Brightness update callback; commit is true once on pointer release for storage persistence. */
  onBrightnessChange: (brightness: number, commit: boolean) => void
  /** Volume & mute update callback; commit is true once on pointer release for storage persistence. */
  onVolumeChange: (volume: number, muted: boolean, commit: boolean) => void
  /** Commits a horizontal seek once the finger lifts. */
  onSeekCommit: (targetTime: number) => void
  /** Applies a double-tap or stacked tap skip delta (seconds). */
  onSkip: (deltaSeconds: number) => void
  /** Toggles player chrome on a single tap, receiving whether controls were visible at touch start. */
  onToggleChrome: (wasShown: boolean) => void
  /** Keeps chrome awake without flicker when a double-tap happens while controls are visible. */
  onDoubleTapChrome?: (wasShown: boolean) => void
}

const HUD_LINGER_MS = 550
const SEEK_HUD_LINGER_MS = 320
const SKIP_HUD_LINGER_MS = 650
const SYNTHETIC_CLICK_GUARD_MS = 450

export function usePlayerGestures(
  stageRef: RefObject<HTMLDivElement | null>,
  options: UsePlayerGesturesOptions,
) {
  const [hud, setHud] = useState<GestureHud | null>(null)
  const optionsRef = useRef(options)
  optionsRef.current = options

  const hudTimerRef = useRef<number | null>(null)
  const tapTimerRef = useRef<number | null>(null)
  const rafRef = useRef<number | null>(null)
  const lastTouchAtRef = useRef(0)
  const tapStateRef = useRef<TapBurstState>(INITIAL_TAP_STATE)
  const skipPulseRef = useRef(0)

  const clearHudTimer = useCallback(() => {
    if (hudTimerRef.current !== null) {
      window.clearTimeout(hudTimerRef.current)
      hudTimerRef.current = null
    }
  }, [])

  const clearTapTimer = useCallback(() => {
    if (tapTimerRef.current !== null) {
      window.clearTimeout(tapTimerRef.current)
      tapTimerRef.current = null
    }
  }, [])

  const scheduleHudHide = useCallback(
    (delayMs: number) => {
      clearHudTimer()
      hudTimerRef.current = window.setTimeout(() => {
        hudTimerRef.current = null
        setHud(null)
      }, delayMs)
    },
    [clearHudTimer],
  )

  // Reset state on item change or when zoom activates.
  useEffect(() => {
    clearHudTimer()
    clearTapTimer()
    tapStateRef.current = INITIAL_TAP_STATE
    setHud(null)
  }, [options.resetKey, clearHudTimer, clearTapTimer])

  useEffect(() => {
    if (options.zoomScale > 1.001) {
      clearHudTimer()
      clearTapTimer()
      tapStateRef.current = INITIAL_TAP_STATE
      setHud(null)
    }
  }, [options.zoomScale, clearHudTimer, clearTapTimer])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage || !options.enabled) return

    const activePointers = new Set<number>()
    let multiTouchActive = false
    let session: GestureSession | null = null
    let controlsShownAtDown = false
    let capturedPointerId: number | null = null
    let pendingPoint: { x: number; y: number } | null = null

    // Track last emitted values to avoid redundant React updates during continuous drags.
    let lastBrightness: number | null = null
    let lastVolume: { volume: number; muted: boolean } | null = null
    let lastSeek: SeekPreview | null = null

    const releaseCapture = () => {
      if (capturedPointerId === null) return
      const id = capturedPointerId
      capturedPointerId = null
      try {
        if (stage.hasPointerCapture?.(id)) stage.releasePointerCapture(id)
      } catch {
        // ignore if pointer already ended
      }
    }

    const cancelRaf = () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      pendingPoint = null
    }

    const resetDragState = () => {
      cancelRaf()
      releaseCapture()
      session = null
      lastBrightness = null
      lastVolume = null
      lastSeek = null
    }

    const abortForMultiTouch = () => {
      multiTouchActive = true
      resetDragState()
      clearTapTimer()
      clearHudTimer()
      tapStateRef.current = INITIAL_TAP_STATE
      setHud(null)
    }

    const applyMove = (x: number, y: number) => {
      if (!session) return
      const prevLocked = session.lockedKind
      const update = moveGestureSession(session, x, y)
      session = update.session

      // Once a drag unlocks, cancel any pending single-tap chrome toggle and capture the pointer.
      if (prevLocked === null && session.lockedKind !== null) {
        clearTapTimer()
        tapStateRef.current = INITIAL_TAP_STATE
        if (session.lockedKind !== 'ignored') {
          try {
            stage.setPointerCapture?.(session.pointerId)
            capturedPointerId = session.pointerId
          } catch {
            // ignore on synthetic pointers
          }
        }
      }

      if (update.type === 'brightness') {
        clearHudTimer()
        if (lastBrightness !== update.value) {
          lastBrightness = update.value
          optionsRef.current.onBrightnessChange(update.value, false)
          setHud({ kind: 'brightness', value: update.value, ratio: update.ratio, active: true })
        }
      } else if (update.type === 'volume') {
        clearHudTimer()
        if (!lastVolume || lastVolume.volume !== update.value || lastVolume.muted !== update.muted) {
          lastVolume = { volume: update.value, muted: update.muted }
          optionsRef.current.onVolumeChange(update.value, update.muted, false)
          setHud({ kind: 'volume', value: update.value, muted: update.muted, ratio: update.ratio, active: true })
        }
      } else if (update.type === 'seek') {
        clearHudTimer()
        const roundedTarget = Math.floor(update.preview.targetTime)
        const prevRoundedTarget = lastSeek ? Math.floor(lastSeek.targetTime) : null
        const changed = !lastSeek || roundedTarget !== prevRoundedTarget || update.preview.deltaSeconds !== lastSeek.deltaSeconds
        lastSeek = update.preview
        if (changed) {
          setHud({
            kind: 'seek',
            targetTime: update.preview.targetTime,
            deltaSeconds: update.preview.deltaSeconds,
            duration: update.preview.duration,
            active: true,
          })
        }
      }
    }

    const flushPendingMove = () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      if (pendingPoint) {
        const pt = pendingPoint
        pendingPoint = null
        applyMove(pt.x, pt.y)
      }
    }

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length >= 2) {
        lastTouchAtRef.current = Date.now()
        abortForMultiTouch()
      }
    }

    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length >= 2) {
        abortForMultiTouch()
        return
      }
      if (!session || multiTouchActive || optionsRef.current.zoomScale > 1.001) return
      const touch = event.touches[0]
      if (!touch) return
      if (shouldPreventTouchScroll(session, touch.clientX, touch.clientY) && event.cancelable) {
        event.preventDefault()
      }
    }

    const onPointerDown = (event: PointerEvent) => {
      if (!isGesturePointerType(event.pointerType)) return

      const opts = optionsRef.current
      if (isInteractiveElement(event.target)) return

      activePointers.add(event.pointerId)
      lastTouchAtRef.current = Date.now()

      if (activePointers.size >= 2) {
        abortForMultiTouch()
        return
      }

      if (multiTouchActive || opts.suspended || opts.zoomScale > 1.001) return

      const rect = stage.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return

      controlsShownAtDown = opts.controlsShown
      lastBrightness = null
      lastVolume = null
      lastSeek = null
      session = beginGestureSession({
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startX: event.clientX,
        startY: event.clientY,
        relX: event.clientX - rect.left,
        relY: event.clientY - rect.top,
        stageWidth: rect.width,
        stageHeight: rect.height,
        startBrightness: opts.brightness,
        startVolume: opts.volume,
        startMuted: opts.muted,
        startTime: opts.getCurrentTime(),
        duration: opts.duration,
        brightnessEnabled: opts.brightnessEnabled,
        seekEnabled: opts.duration > 0,
        zoomScale: opts.zoomScale,
        activePointerCount: activePointers.size,
        disabled: opts.suspended,
      })
    }

    const onPointerMove = (event: PointerEvent) => {
      if (!session || event.pointerId !== session.pointerId || multiTouchActive) return
      if (optionsRef.current.zoomScale > 1.001) {
        abortForMultiTouch()
        return
      }
      pendingPoint = { x: event.clientX, y: event.clientY }
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(() => {
          rafRef.current = null
          if (!pendingPoint) return
          const pt = pendingPoint
          pendingPoint = null
          applyMove(pt.x, pt.y)
        })
      }
    }

    const finishPointer = (event: PointerEvent, cancelled: boolean) => {
      if (!isGesturePointerType(event.pointerType)) return
      activePointers.delete(event.pointerId)
      lastTouchAtRef.current = Date.now()

      if (multiTouchActive) {
        if (activePointers.size === 0) multiTouchActive = false
        return
      }

      if (!session || event.pointerId !== session.pointerId) return

      if (!cancelled) {
        pendingPoint = { x: event.clientX, y: event.clientY }
        flushPendingMove()
      } else {
        cancelRaf()
      }

      const finished = session
      const finalBrightness = lastBrightness
      const finalVolume = lastVolume
      const finalSeek = lastSeek
      resetDragState()

      if (cancelled) {
        setHud(null)
        return
      }

      const opts = optionsRef.current

      if (finished.lockedKind === 'brightness') {
        if (finalBrightness !== null) {
          opts.onBrightnessChange(finalBrightness, true)
          setHud({ kind: 'brightness', value: finalBrightness, ratio: brightnessRatio(finalBrightness), active: false })
          scheduleHudHide(HUD_LINGER_MS)
        } else {
          setHud(null)
        }
        return
      }

      if (finished.lockedKind === 'volume') {
        if (finalVolume !== null) {
          opts.onVolumeChange(finalVolume.volume, finalVolume.muted, true)
          setHud({
            kind: 'volume',
            value: finalVolume.volume,
            muted: finalVolume.muted,
            ratio: finalVolume.muted ? 0 : finalVolume.volume,
            active: false,
          })
          scheduleHudHide(HUD_LINGER_MS)
        } else {
          setHud(null)
        }
        return
      }

      if (finished.lockedKind === 'seek') {
        if (finalSeek) {
          if (Math.abs(finalSeek.targetTime - finalSeek.startTime) >= 0.5) {
            opts.onSeekCommit(finalSeek.targetTime)
          }
          setHud({
            kind: 'seek',
            targetTime: finalSeek.targetTime,
            deltaSeconds: finalSeek.deltaSeconds,
            duration: finalSeek.duration,
            active: false,
          })
          scheduleHudHide(SEEK_HUD_LINGER_MS)
        } else {
          setHud(null)
        }
        return
      }

      if (finished.moved) return
      if (opts.justZoomed?.() || opts.zoomScale > 1.001 || opts.suspended) return

      // Clean tap: delegate to the tap state machine.
      const decision = processTap(tapStateRef.current, {
        relX: finished.relX,
        stageWidth: finished.stageWidth,
        now: Date.now(),
        skipStep: opts.skipStep,
      })
      tapStateRef.current = decision.nextState

      if (decision.kind === 'single-immediate') {
        clearTapTimer()
        opts.onToggleChrome(controlsShownAtDown)
        return
      }

      if (decision.kind === 'single-pending') {
        clearTapTimer()
        const wasShown = controlsShownAtDown
        tapTimerRef.current = window.setTimeout(() => {
          tapTimerRef.current = null
          optionsRef.current.onToggleChrome(wasShown)
        }, DOUBLE_TAP_WINDOW_MS)
        return
      }

      // Double-tap or stacked multi-tap skip.
      clearTapTimer()
      opts.onSkip(decision.stepSeconds)
      opts.onDoubleTapChrome?.(controlsShownAtDown)
      skipPulseRef.current += 1
      setHud({
        kind: 'skip',
        side: decision.side,
        totalSeconds: decision.totalSeconds,
        pulseKey: skipPulseRef.current,
      })
      scheduleHudHide(SKIP_HUD_LINGER_MS)
    }

    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length === 0) {
        activePointers.clear()
        multiTouchActive = false
      }
    }

    const onPointerUp = (event: PointerEvent) => finishPointer(event, false)
    const onPointerCancel = (event: PointerEvent) => finishPointer(event, true)

    stage.addEventListener('touchstart', onTouchStart, { passive: true })
    stage.addEventListener('touchmove', onTouchMove, { passive: false })
    stage.addEventListener('touchend', onTouchEnd, { passive: true })
    stage.addEventListener('touchcancel', onTouchEnd, { passive: true })
    stage.addEventListener('pointerdown', onPointerDown)
    stage.addEventListener('pointermove', onPointerMove)
    stage.addEventListener('pointerup', onPointerUp)
    stage.addEventListener('pointercancel', onPointerCancel)

    return () => {
      cancelRaf()
      releaseCapture()
      clearHudTimer()
      clearTapTimer()
      stage.removeEventListener('touchstart', onTouchStart)
      stage.removeEventListener('touchmove', onTouchMove)
      stage.removeEventListener('touchend', onTouchEnd)
      stage.removeEventListener('touchcancel', onTouchEnd)
      stage.removeEventListener('pointerdown', onPointerDown)
      stage.removeEventListener('pointermove', onPointerMove)
      stage.removeEventListener('pointerup', onPointerUp)
      stage.removeEventListener('pointercancel', onPointerCancel)
    }
  }, [stageRef, options.enabled, clearHudTimer, clearTapTimer, scheduleHudHide])

  /** True right after a touch or pen interaction so synthetic browser clicks do not toggle playback. */
  const justInteracted = useCallback(() => Date.now() - lastTouchAtRef.current < SYNTHETIC_CLICK_GUARD_MS, [])

  return { hud, justInteracted }
}
