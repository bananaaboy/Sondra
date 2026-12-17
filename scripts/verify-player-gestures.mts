// Pure unit checks for mobile player gestures (`src/components/player/usePlayerGestures.ts`):
// zones, deadzone, axis lock, brightness/volume clamping, seek preview clamping,
// stackable double-taps, edge guard, and zoom/multi-touch/mouse suppression.

import {
  BRIGHTNESS_MAX,
  BRIGHTNESS_MIN,
  DOUBLE_TAP_WINDOW_MS,
  EDGE_GUARD_PX,
  GESTURE_DEADZONE_PX,
  INITIAL_TAP_STATE,
  SKIP_STACK_WINDOW_MS,
  VOLUME_MAX,
  VOLUME_MIN,
  beginGestureSession,
  brightnessRatio,
  canActivateGesture,
  computeBrightness,
  computeSeekPreview,
  computeVolume,
  computeVolumeState,
  formatSignedSeconds,
  getSwipeZone,
  getTapZone,
  isEdgeGuarded,
  isGesturePointerType,
  isInteractiveElement,
  moveGestureSession,
  processTap,
  resolveGestureAxis,
  seekSpanSeconds,
  shouldPreventTouchScroll,
} from '../src/components/player/usePlayerGestures'

let failed = 0
const check = (label: string, ok: boolean, detail = '') => {
  if (!ok) failed += 1
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`)
}

/* 1. Zones (relative to stage width) */
check(
  'Wischzonen: links (< 35 %) Helligkeit, Mitte neutral, rechts (> 65 %) Lautstärke',
  getSwipeZone(0, 400) === 'brightness' &&
    getSwipeZone(139, 400) === 'brightness' &&
    getSwipeZone(140, 400) === 'center' &&
    getSwipeZone(200, 400) === 'center' &&
    getSwipeZone(260, 400) === 'center' &&
    getSwipeZone(261, 400) === 'volume' &&
    getSwipeZone(400, 400) === 'volume' &&
    getSwipeZone(50, 0) === 'center',
)

check(
  'Tippzonen: links (< 38 %), Mitte (38–62 %), rechts (> 62 %)',
  getTapZone(0, 400) === 'left' &&
    getTapZone(151, 400) === 'left' &&
    getTapZone(152, 400) === 'center' &&
    getTapZone(200, 400) === 'center' &&
    getTapZone(248, 400) === 'center' &&
    getTapZone(249, 400) === 'right' &&
    getTapZone(400, 400) === 'right',
)

/* 2. Edge guard (top & bottom 24 px system gesture area) */
check(
  `Randzone (${EDGE_GUARD_PX} px oben/unten) erkennt System-Gestenbereich`,
  isEdgeGuarded(0, 300) &&
    isEdgeGuarded(23.5, 300) &&
    !isEdgeGuarded(24, 300) &&
    !isEdgeGuarded(150, 300) &&
    !isEdgeGuarded(276, 300) &&
    isEdgeGuarded(276.5, 300) &&
    isEdgeGuarded(300, 300),
)

/* 3. Deadzone & axis lock */
check(
  `Deadzone (${GESTURE_DEADZONE_PX} px) hält kurze Zitterbewegungen zurück`,
  resolveGestureAxis(0, 0) === null &&
    resolveGestureAxis(13.9, 0) === null &&
    resolveGestureAxis(0, -13.9) === null &&
    resolveGestureAxis(9, 9) === null,
)

check(
  'Achsen-Erkennung nach Deadzone trennt horizontal und vertikal sauber',
  resolveGestureAxis(14, 0) === 'horizontal' &&
    resolveGestureAxis(-15, 4) === 'horizontal' &&
    resolveGestureAxis(10, 10) === 'horizontal' &&
    resolveGestureAxis(4, -15) === 'vertical' &&
    resolveGestureAxis(0, 14) === 'vertical',
)

const baseStart = {
  pointerId: 1,
  pointerType: 'touch',
  startX: 60,
  startY: 160,
  relX: 60,
  relY: 160,
  stageWidth: 400,
  stageHeight: 300,
  startBrightness: 1,
  startVolume: 0.6,
  startMuted: false,
  startTime: 120,
  duration: 1440,
  brightnessEnabled: true,
  seekEnabled: true,
  zoomScale: 1,
  activePointerCount: 1,
}

{
  const s0 = beginGestureSession(baseStart)!
  const stayInDeadzone = moveGestureSession(s0, 60, 150) // dy = -10 < 14
  check('Session bleibt innerhalb der Deadzone inaktiv', stayInDeadzone.type === 'none' && !stayInDeadzone.session.moved)

  const lockVertical = moveGestureSession(stayInDeadzone.session, 60, 145) // dy = -15 -> vertical brightness
  const driftHorizontal = moveGestureSession(lockVertical.session, 220, 110) // huge horizontal drift stays brightness!
  check(
    'Vertikaler Achsen-Lock bleibt bei seitlichem Ausweichen auf Helligkeit verriegelt',
    lockVertical.type === 'brightness' &&
      lockVertical.session.lockedKind === 'brightness' &&
      driftHorizontal.type === 'brightness' &&
      driftHorizontal.value > 1,
    `locked=${lockVertical.type}, afterDrift=${driftHorizontal.type}:${driftHorizontal.type === 'brightness' ? driftHorizontal.value : 'n/a'}`,
  )
}

{
  const s0 = beginGestureSession({ ...baseStart, startX: 200, relX: 200 })!
  const lockHorizontal = moveGestureSession(s0, 220, 160) // dx = +20 -> seek
  const driftVertical = moveGestureSession(lockHorizontal.session, 260, 60) // vertical drift stays seek!
  check(
    'Horizontaler Achsen-Lock bleibt bei vertikalem Ausweichen auf Spulen verriegelt',
    lockHorizontal.type === 'seek' && driftVertical.type === 'seek' && driftVertical.preview.deltaSeconds > 0,
  )
}

{
  const centerSession = beginGestureSession({ ...baseStart, startX: 200, relX: 200 })!
  const centerVertical = moveGestureSession(centerSession, 200, 120)
  check(
    'Vertikales Wischen in der Mitte wird ignoriert (Seiten-Scroll bleibt frei)',
    centerVertical.type === 'none' && centerVertical.session.lockedKind === 'ignored',
  )

  const audioLeftSession = beginGestureSession({ ...baseStart, brightnessEnabled: false })!
  const audioVertical = moveGestureSession(audioLeftSession, 60, 120)
  check(
    'Ohne Video (Audio-Datei) startet links keine Helligkeitsgeste',
    audioVertical.type === 'none' && audioVertical.session.lockedKind === 'ignored',
  )
}

{
  const edgeSession = beginGestureSession({ ...baseStart, startY: 10, relY: 10 })!
  const edgeTap = moveGestureSession(edgeSession, 64, 14) // < 14 px -> still a tap
  const edgeSwipe = moveGestureSession(edgeSession, 60, 80) // > 14 px -> suppressed swipe
  check(
    'Randzone unterdrückt Wischgesten, lässt aber saubere Tipps unberührt',
    edgeSession.edgeGuarded &&
      !edgeTap.session.moved &&
      edgeSwipe.type === 'none' &&
      edgeSwipe.session.lockedKind === 'ignored',
  )
}

/* 4. Brightness clamping (0.5 - 1.5) */
{
  const up = computeBrightness(1, -60, 300)
  const down = computeBrightness(1, 60, 300)
  const maxClamped = computeBrightness(1, -900, 300)
  const minClamped = computeBrightness(1, 900, 300)
  check(
    `Helligkeit: hoch heller, runter dunkler, geklemmt auf ${BRIGHTNESS_MIN}–${BRIGHTNESS_MAX}`,
    up > 1 &&
      up < BRIGHTNESS_MAX &&
      down < 1 &&
      down > BRIGHTNESS_MIN &&
      maxClamped === BRIGHTNESS_MAX &&
      minClamped === BRIGHTNESS_MIN &&
      brightnessRatio(BRIGHTNESS_MIN) === 0 &&
      brightnessRatio(1) === 0.5 &&
      brightnessRatio(BRIGHTNESS_MAX) === 1,
    `up=${up}, down=${down}, min=${minClamped}, max=${maxClamped}`,
  )
}

/* 5. Volume clamping (0 - 1) & unmuting */
{
  const up = computeVolume(0.5, -50, 300)
  const down = computeVolume(0.5, 50, 300)
  const maxClamped = computeVolume(0.5, -900, 300)
  const minClamped = computeVolume(0.5, 900, 300)
  const unmuted = computeVolumeState(0.8, true, -60, 300)
  const stillMuted = computeVolumeState(0.8, true, 60, 300)
  check(
    `Lautstärke: hoch lauter, runter leiser, geklemmt auf ${VOLUME_MIN}–${VOLUME_MAX}`,
    up > 0.5 && down < 0.5 && maxClamped === VOLUME_MAX && minClamped === VOLUME_MIN,
    `up=${up}, down=${down}, min=${minClamped}, max=${maxClamped}`,
  )
  check(
    'Lautstärke hebt Stummschaltung beim Hochwischen sanft ab 0 auf',
    !unmuted.muted && unmuted.volume > 0 && unmuted.volume < 0.6 && stillMuted.muted && stillMuted.volume === 0,
    `unmuted=${unmuted.volume}/${unmuted.muted}, down=${stillMuted.volume}/${stillMuted.muted}`,
  )
}

/* 6. Horizontal seek & [0, duration] clamping */
{
  const forward = computeSeekPreview(120, 200, 400, 1440) // half width of 90 s = +45 s
  const backward = computeSeekPreview(120, -100, 400, 1440) // quarter width = -22.5 -> -22 or -23 s
  const clampLow = computeSeekPreview(10, -400, 400, 1440)
  const clampHigh = computeSeekPreview(1430, 400, 400, 1440)
  const shortClip = computeSeekPreview(10, 200, 400, 40) // span = 40 s -> half width = +20 s
  const longFilmSpan = seekSpanSeconds(7200)
  check(
    'Spulen berechnet Zielzeit proportional zur Wischstrecke und klemmt an [0, duration]',
    Math.round(forward.targetTime) === 165 &&
      forward.deltaSeconds === 45 &&
      backward.targetTime < 100 &&
      backward.deltaSeconds < 0 &&
      clampLow.targetTime === 0 &&
      clampLow.deltaSeconds === -10 &&
      clampHigh.targetTime === 1440 &&
      clampHigh.deltaSeconds === 10 &&
      Math.round(shortClip.targetTime) === 30 &&
      longFilmSpan === 180,
    `fwd=${forward.deltaSeconds}s, low=${clampLow.targetTime}, high=${clampHigh.targetTime}, short=${shortClip.targetTime}, longSpan=${longFilmSpan}`,
  )
  check(
    'Zeitdifferenz-Formatierung nutzt echtes Minuszeichen (−) und Leerzeichen vor s',
    formatSignedSeconds(18) === '+18 s' && formatSignedSeconds(-12) === '−12 s' && formatSignedSeconds(0) === '0 s',
  )
}

/* 7. Stackable double-taps (−10 s -> −20 s -> −30 s, +10 s -> +20 s) & single-tap chrome */
{
  // Left stack: tap 1 (pending) -> tap 2 (-10 s) -> tap 3 (-20 s) -> tap 4 (-30 s) -> gap > 450 ms resets
  let state = INITIAL_TAP_STATE
  const t1 = processTap(state, { relX: 60, stageWidth: 400, now: 1000 })
  state = t1.nextState
  const t2 = processTap(state, { relX: 70, stageWidth: 400, now: 1200 }) // dt = 200 <= 320
  state = t2.nextState
  const t3 = processTap(state, { relX: 65, stageWidth: 400, now: 1580 }) // dt = 380 <= 450
  state = t3.nextState
  const t4 = processTap(state, { relX: 62, stageWidth: 400, now: 2000 }) // dt = 420 <= 450
  state = t4.nextState
  const t5 = processTap(state, { relX: 62, stageWidth: 400, now: 2000 + SKIP_STACK_WINDOW_MS + 50 }) // expired
  check(
    'Doppel-Tipp links stapelt −10 s → −20 s → −30 s innerhalb 450 ms und setzt nach Pause zurück',
    t1.kind === 'single-pending' &&
      t2.kind === 'skip' &&
      t2.side === 'left' &&
      t2.totalSeconds === -10 &&
      t3.kind === 'skip' &&
      t3.totalSeconds === -20 &&
      t3.count === 2 &&
      t4.kind === 'skip' &&
      t4.totalSeconds === -30 &&
      t4.count === 3 &&
      t5.kind === 'single-pending',
    `t2=${t2.kind === 'skip' ? t2.totalSeconds : t2.kind}, t3=${t3.kind === 'skip' ? t3.totalSeconds : t3.kind}, t4=${t4.kind === 'skip' ? t4.totalSeconds : t4.kind}, t5=${t5.kind}`,
  )
}

{
  // Right stack: +10 s -> +20 s, then side switch to left breaks stack
  let state = INITIAL_TAP_STATE
  const r1 = processTap(state, { relX: 340, stageWidth: 400, now: 5000 })
  state = r1.nextState
  const r2 = processTap(state, { relX: 350, stageWidth: 400, now: 5180 })
  state = r2.nextState
  const r3 = processTap(state, { relX: 330, stageWidth: 400, now: 5560 })
  state = r3.nextState
  const switchLeft = processTap(state, { relX: 50, stageWidth: 400, now: 5700 })
  state = switchLeft.nextState
  const centerTap = processTap(state, { relX: 200, stageWidth: 400, now: 5800 })
  check(
    'Doppel-Tipp rechts stapelt +10 s → +20 s; Seitenwechsel startet neu; Mitte schaltet sofort',
    r1.kind === 'single-pending' &&
      r2.kind === 'skip' &&
      r2.side === 'right' &&
      r2.totalSeconds === 10 &&
      r3.kind === 'skip' &&
      r3.totalSeconds === 20 &&
      switchLeft.kind === 'single-pending' &&
      switchLeft.zone === 'left' &&
      centerTap.kind === 'single-immediate' &&
      centerTap.zone === 'center',
  )
}

{
  // Slow two taps (> DOUBLE_TAP_WINDOW_MS) do not misfire skip
  const s1 = processTap(INITIAL_TAP_STATE, { relX: 350, stageWidth: 400, now: 1000 })
  const s2 = processTap(s1.nextState, { relX: 350, stageWidth: 400, now: 1000 + DOUBLE_TAP_WINDOW_MS + 40 })
  check('Zwei langsame Tipps lösen keinen Doppel-Tipp-Sprung aus', s1.kind === 'single-pending' && s2.kind === 'single-pending')
}

/* 8. Pointer type, zoom, multi-touch, scroll guard & interactive target suppression */
check(
  'Nur Touch und Pen aktiviert; Maus, Zoom > 1 und Multi-Touch werden unterdrückt',
  isGesturePointerType('touch') &&
    isGesturePointerType('pen') &&
    !isGesturePointerType('mouse') &&
    canActivateGesture({ pointerType: 'touch', zoomScale: 1, activePointerCount: 1 }) &&
    canActivateGesture({ pointerType: 'pen', zoomScale: 1, activePointerCount: 1 }) &&
    !canActivateGesture({ pointerType: 'mouse', zoomScale: 1, activePointerCount: 1 }) &&
    !canActivateGesture({ pointerType: 'touch', zoomScale: 1.5, activePointerCount: 1 }) &&
    !canActivateGesture({ pointerType: 'touch', zoomScale: 1, activePointerCount: 2 }) &&
    !canActivateGesture({ pointerType: 'touch', zoomScale: 1, activePointerCount: 1, disabled: true }) &&
    beginGestureSession({ ...baseStart, zoomScale: 1.8 }) === null &&
    beginGestureSession({ ...baseStart, activePointerCount: 2 }) === null &&
    beginGestureSession({ ...baseStart, pointerType: 'mouse' }) === null,
)

{
  const leftSession = beginGestureSession(baseStart)!
  const centerSession = beginGestureSession({ ...baseStart, startX: 200, relX: 200 })!
  const edgeSession = beginGestureSession({ ...baseStart, startY: 8, relY: 8 })!
  check(
    'Touch-Scroll-Schutz blockiert nur aktive Gestenrichtungen, nicht Mitte-Scroll oder Randzone',
    shouldPreventTouchScroll(leftSession, 60, 155) &&
      shouldPreventTouchScroll(centerSession, 206, 160) &&
      !shouldPreventTouchScroll(centerSession, 200, 155) &&
      !shouldPreventTouchScroll(edgeSession, 60, 20),
  )
}

{
  const mockButton = { closest: (sel: string) => (sel.includes('button') ? {} : null) } as unknown as EventTarget
  const mockVideo = { closest: () => null } as unknown as EventTarget
  check(
    'Interaktive Bedienelemente werden ignoriert, die Videobühne nicht',
    isInteractiveElement(mockButton) && !isInteractiveElement(mockVideo) && !isInteractiveElement(null),
  )
}

if (failed > 0) {
  console.log(`${failed} Prüfung(en) fehlgeschlagen.`)
  process.exit(1)
}
console.log('Alle Player-Gesten-Prüfungen grün.')
