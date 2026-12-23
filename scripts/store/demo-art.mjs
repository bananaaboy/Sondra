/**
 * Pictures for the store's screenshots: covers, a film, a photo and manga pages, all drawn here. Nothing in a
 * screenshot may belong to somebody else, so the series are invented and the art is a handful of shapes.
 */

/** A small repeatable random: the same seed draws the same picture every time. */
const random = (seed) => {
  let s = seed * 7919 + 13
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

const PALETTES = {
  dawn: ['#f6b38a', '#f3d9b8', '#8a5a7a', '#5b3b63', '#33244a', '#1d1732', '#ffe9c9'],
  forest: ['#8fc7a4', '#dff0d6', '#4c8f6b', '#2c6a4d', '#174a36', '#0c2e23', '#fdf6d8'],
  night: ['#1b2a57', '#4b5f9c', '#24386d', '#172650', '#0f1a3a', '#080f24', '#f3efd2'],
  sea: ['#7cc6d8', '#e5f4ea', '#3f94ad', '#22708b', '#134e68', '#0a3148', '#fff3cf'],
  ember: ['#d9543a', '#f7b267', '#9d2f33', '#6f1f2e', '#451427', '#260b1a', '#ffe1a6'],
  frost: ['#b9cfe4', '#f3f7fa', '#8aa7c4', '#5f7fa3', '#3c5a80', '#1f3553', '#ffffff'],
  plum: ['#5a3a8a', '#d58bb5', '#6d3f88', '#4d2b6b', '#331b4e', '#1c0f30', '#ffd9e6'],
  sand: ['#eec98a', '#fbeed0', '#c98d54', '#a3653c', '#70402b', '#43251b', '#fff8e4'],
}

/** A range of hills across the picture, as one path. */
function ridge(next, w, h, base, height, steps) {
  const points = Array.from({ length: steps + 1 }, (_, i) => [(i / steps) * w, base - height * (0.25 + 0.75 * next())])
  let d = `M0 ${h} L0 ${points[0][1].toFixed(1)}`
  for (let i = 1; i < points.length; i += 1) {
    const [x0, y0] = points[i - 1]
    const [x1, y1] = points[i]
    const mid = (x0 + x1) / 2
    d += ` C${mid.toFixed(1)} ${y0.toFixed(1)} ${mid.toFixed(1)} ${y1.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`
  }
  return `${d} L${w} ${h} Z`
}

const tree = (x, y, s, fill) => `<path d="M${x} ${y - s} L${x + s * 0.32} ${y} L${x - s * 0.32} ${y} Z M${x} ${y - s * 1.35} L${x + s * 0.23} ${y - s * 0.5} L${x - s * 0.23} ${y - s * 0.5} Z" fill="${fill}"/>`

/** What stands in the middle distance and tells one series from the next. */
const FEATURES = {
  tower: (w, h, c) => `<g fill="${c}"><path d="M${w * 0.62} ${h * 0.68} l${w * 0.018} ${-h * 0.3} h${w * 0.05} l${w * 0.018} ${h * 0.3} z"/><rect x="${w * 0.627}" y="${h * 0.35}" width="${w * 0.072}" height="${h * 0.035}" rx="${w * 0.006}"/><path d="M${w * 0.63} ${h * 0.35} L${w * 0.663} ${h * 0.29} L${w * 0.696} ${h * 0.35} Z"/></g><circle cx="${w * 0.663}" cy="${h * 0.366}" r="${w * 0.012}" fill="#ffe9a8"/>`,
  house: (w, h, c) => `<g fill="${c}"><rect x="${w * 0.3}" y="${h * 0.56}" width="${w * 0.2}" height="${h * 0.12}"/><path d="M${w * 0.27} ${h * 0.565} L${w * 0.4} ${h * 0.48} L${w * 0.53} ${h * 0.565} Z"/><rect x="${w * 0.45}" y="${h * 0.49}" width="${w * 0.025}" height="${h * 0.05}"/></g><g fill="#ffd98a"><rect x="${w * 0.335}" y="${h * 0.595}" width="${w * 0.035}" height="${h * 0.035}"/><rect x="${w * 0.425}" y="${h * 0.595}" width="${w * 0.035}" height="${h * 0.035}"/></g>`,
  boat: (w, h, c) => `<g fill="${c}"><path d="M${w * 0.36} ${h * 0.7} h${w * 0.26} l${-w * 0.05} ${h * 0.035} h${-w * 0.16} z"/><path d="M${w * 0.49} ${h * 0.69} V${h * 0.47} L${w * 0.61} ${h * 0.67} Z"/></g><path d="M${w * 0.475} ${h * 0.68} V${h * 0.51} L${w * 0.385} ${h * 0.68} Z" fill="#fff6e0"/>`,
  train: (w, h, c) => `<g fill="${c}"><rect x="${w * 0.12}" y="${h * 0.61}" width="${w * 0.23}" height="${h * 0.055}" rx="${h * 0.012}"/><rect x="${w * 0.36}" y="${h * 0.61}" width="${w * 0.23}" height="${h * 0.055}" rx="${h * 0.012}"/><path d="M${w * 0.6} ${h * 0.61} h${w * 0.17} q${w * 0.06} ${h * 0.01} ${w * 0.07} ${h * 0.055} h${-w * 0.24} z"/><rect x="0" y="${h * 0.672}" width="${w}" height="${h * 0.008}"/></g><g fill="#ffe19a">${Array.from({ length: 9 }, (_, i) => `<rect x="${w * (0.14 + i * 0.071)}" y="${h * 0.624}" width="${w * 0.042}" height="${h * 0.018}" rx="${h * 0.003}"/>`).join('')}</g>`,
  walker: (w, h, c) => `<g fill="${c}"><circle cx="${w * 0.5}" cy="${h * 0.5}" r="${w * 0.027}"/><path d="M${w * 0.468} ${h * 0.535} q${w * 0.032} ${-h * 0.018} ${w * 0.064} 0 l${w * 0.035} ${h * 0.13} h${-w * 0.134} z"/><path d="M${w * 0.475} ${h * 0.66} h${w * 0.018} v${h * 0.05} h${-w * 0.018} z M${w * 0.51} ${h * 0.66} h${w * 0.018} v${h * 0.05} h${-w * 0.018} z"/></g>`,
  kite: (w, h, c) => `<path d="M${w * 0.66} ${h * 0.2} l${w * 0.09} ${h * 0.06} l${-w * 0.05} ${h * 0.09} l${-w * 0.09} ${-h * 0.05} z" fill="#fff3d6"/><path d="M${w * 0.7} ${h * 0.35} q${-w * 0.06} ${h * 0.1} ${-w * 0.16} ${h * 0.13} t${-w * 0.13} ${h * 0.13}" fill="none" stroke="#fff3d6" stroke-width="${w * 0.005}"/>${FEATURES.walker(w * 0.8, h, c)}`,
  oak: (w, h, c) => `<g fill="${c}"><path d="M${w * 0.47} ${h * 0.72} q${w * 0.02} ${-h * 0.1} 0 ${-h * 0.2} h${w * 0.06} q${-w * 0.02} ${h * 0.1} ${w * 0.02} ${h * 0.2} z"/><circle cx="${w * 0.5}" cy="${h * 0.42}" r="${w * 0.17}"/><circle cx="${w * 0.36}" cy="${h * 0.47}" r="${w * 0.11}"/><circle cx="${w * 0.64}" cy="${h * 0.47}" r="${w * 0.12}"/></g>`,
  none: () => '',
}

/** A landscape: sky, light, hills behind hills, and what stands in it. */
export function scene({ w, h, seed = 1, palette = 'dawn', feature = 'none', trees = 0, stars = false, moon = false }) {
  const next = random(seed)
  const [sky, horizon, c1, c2, c3, c4, light] = PALETTES[palette]
  const sunX = w * (0.25 + 0.5 * next())
  const sunY = h * (moon ? 0.24 : 0.36)
  const r = Math.min(w, h) * (moon ? 0.09 : 0.14)
  const id = `s${seed}${palette}`
  // In a wide picture the thing in the middle keeps its shape and stands to one side.
  const fw = Math.min(w, h * 0.95)
  const at = 0.2 + 0.6 * random(seed + 5)()
  return `
  <defs>
    <linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky}"/><stop offset=".62" stop-color="${horizon}"/><stop offset="1" stop-color="${horizon}"/></linearGradient>
    <radialGradient id="${id}g"><stop offset="0" stop-color="${light}" stop-opacity=".55"/><stop offset="1" stop-color="${light}" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#${id})"/>
  ${stars ? Array.from({ length: 90 }, () => `<circle cx="${(next() * w).toFixed(1)}" cy="${(next() * h * 0.5).toFixed(1)}" r="${(Math.min(w, h) * (0.0012 + 0.0022 * next())).toFixed(2)}" fill="#fff" opacity="${(0.35 + 0.6 * next()).toFixed(2)}"/>`).join('') : ''}
  <circle cx="${sunX}" cy="${sunY}" r="${r * 3}" fill="url(#${id}g)"/>
  <circle cx="${sunX}" cy="${sunY}" r="${r}" fill="${light}"/>
  <path d="${ridge(next, w, h, h * 0.68, h * 0.2, 5)}" fill="${c1}" opacity=".75"/>
  <path d="${ridge(next, w, h, h * 0.74, h * 0.16, 6)}" fill="${c2}"/>
  <g transform="translate(${((w - fw) * at).toFixed(1)} 0)">${FEATURES[feature](fw, h, c4)}</g>
  <path d="${ridge(next, w, h, h * 0.8, h * 0.1, 5)}" fill="${c3}"/>
  ${Array.from({ length: trees }, (_, i) => tree(w * ((i + 0.2 + 0.6 * next()) / trees), h * (0.86 + 0.05 * next()), h * (0.08 + 0.09 * next()), c4)).join('')}
  <path d="${ridge(next, w, h, h * 0.93, h * 0.06, 4)}" fill="${c4}"/>`
}

const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`

/** A poster with its title at the foot, on the dark hills; `serif` titles for the quiet ones. */
export function cover({ title, w = 600, h = 900, serif = false, ...rest }) {
  const lines = title.split('\n')
  const longest = Math.max(...lines.map((line) => line.length))
  const size = Math.min(w * 0.17, (w * (serif ? 1.75 : 1.45)) / longest)
  return svg(
    w,
    h,
    `${scene({ w, h, ...rest })}
    <g fill="#ffffff" font-family="${serif ? 'Cormorant' : 'Public Sans'}" font-weight="${serif ? 600 : 800}" font-size="${size}" text-anchor="middle" letter-spacing="${serif ? 0 : -size * 0.03}">
      ${lines.map((line, i) => `<text x="${w / 2}" y="${h * 0.95 - size * (lines.length - 1 - i) * 1.02}">${line}</text>`).join('')}
    </g>`,
  )
}

export const picture = (options) => svg(options.w, options.h, scene(options))

/** A page of a manga in ink and tone: four panels, what is in them, and who says what. */
export function mangaPage({ seed, w = 1200, h = 1720, says = [] }) {
  const next = random(seed)
  const gap = 26
  const m = 60
  const layouts = [
    [[0, 0, 1, 0.36], [0, 0.36, 0.56, 0.3], [0.56, 0.36, 0.44, 0.3], [0, 0.66, 1, 0.34]],
    [[0, 0, 0.46, 0.42], [0.46, 0, 0.54, 0.42], [0, 0.42, 1, 0.26], [0, 0.68, 0.6, 0.32], [0.6, 0.68, 0.4, 0.32]],
    [[0, 0, 1, 0.5], [0, 0.5, 0.5, 0.22], [0.5, 0.5, 0.5, 0.22], [0, 0.72, 1, 0.28]],
  ]
  const greys = (n) => ['#e8e8e8', '#ffffff', '#b9b9b9', '#7d7d7d', '#3b3b3b', '#101010', '#ffffff'].map((c, i) => (n % 2 && i < 2 ? ['#2a2a2a', '#6a6a6a'][i] : c))
  const features = ['walker', 'tower', 'house', 'oak', 'train', 'kite', 'none']
  const layout = layouts[seed % layouts.length]
  let body = `<rect width="${w}" height="${h}" fill="#fff"/><defs><pattern id="dots${seed}" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="4.5" cy="4.5" r="1.7" fill="#000"/></pattern></defs>`
  layout.forEach(([x, y, pw, ph], i) => {
    const bx = m + x * (w - 2 * m) + (x > 0 ? gap / 2 : 0)
    const by = m + y * (h - 2 * m) + (y > 0 ? gap / 2 : 0)
    const bw = pw * (w - 2 * m) - (x > 0 ? gap / 2 : 0) - (x + pw < 0.999 ? gap / 2 : 0)
    const bh = ph * (h - 2 * m) - (y > 0 ? gap / 2 : 0) - (y + ph < 0.999 ? gap / 2 : 0)
    const key = `grey${seed}${i}`
    PALETTES[key] = greys(seed + i)
    const inner = scene({ w: bw, h: bh, seed: seed * 10 + i, palette: key, feature: features[(seed * 3 + i * 2) % features.length], trees: next() > 0.5 ? 7 : 0, stars: (seed + i) % 2 === 1, moon: (seed + i) % 2 === 1 })
    const say = says[i]
    const lines = say ? say.split('\n') : []
    const fs = 30
    const rx = Math.max(...lines.map((l) => l.length), 1) * fs * 0.34 + 34
    const ry = lines.length * fs * 0.72 + 34
    const cx = i % 2 ? bw - rx - 24 : rx + 24
    const cy = ry + 22
    body += `<svg x="${bx}" y="${by}" width="${bw}" height="${bh}" viewBox="0 0 ${bw} ${bh}"><g style="filter:grayscale(1)">${inner}</g><rect width="${bw}" height="${bh}" fill="url(#dots${seed})" opacity=".07"/>${
      say
        ? `<path d="M${cx - 16} ${cy + ry - 10} l10 44 l28 -48 z" fill="#fff" stroke="#111" stroke-width="4"/><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#fff" stroke="#111" stroke-width="4"/><path d="M${cx - 12} ${cy + ry - 16} l8 26 l18 -28 z" fill="#fff"/><g font-family="Public Sans" font-weight="700" font-size="${fs}" fill="#111" text-anchor="middle">${lines.map((l, n) => `<text x="${cx}" y="${cy + fs * (0.36 + n * 1.12 - (lines.length - 1) * 0.56)}">${l}</text>`).join('')}</g>`
        : ''
    }</svg><rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="none" stroke="#111" stroke-width="7"/>`
  })
  return svg(w, h, body)
}

/** Draws SVGs with the page's own fonts; answers with PNG or JPEG bytes. */
export async function render(browser, fontCss, svgs, { type = 'jpeg' } = {}) {
  const page = await browser.newPage()
  const out = []
  for (const text of svgs) {
    const [, w, h] = /width="(\d+)" height="(\d+)"/.exec(text)
    await page.setViewportSize({ width: Number(w), height: Number(h) })
    await page.setContent(`<!doctype html><style>${fontCss} html,body{margin:0} svg{display:block}</style>${text}`)
    await page.evaluate(() => document.fonts.ready)
    out.push(await page.screenshot(type === 'png' ? { type } : { type, quality: 88 }))
  }
  await page.close()
  return out
}
