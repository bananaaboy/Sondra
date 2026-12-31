/**
 * Where a stretch drawn over the player lies in the film's own pixels (1.3.18): fitted, filling, zoomed, mirrored.
 *
 *   npm run verify:player-shot
 */
import { pictureIn, sourceRect } from '../src/lib/playerShot'

let failures = 0
const round = (value: unknown) => JSON.parse(JSON.stringify(value, (_, one) => (typeof one === 'number' ? Math.round(one * 10) / 10 : one)))
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(round(actual)) === JSON.stringify(expected)
  if (!ok) failures += 1
  console.log(`${ok ? 'ok  ' : 'FEHL'}  ${label}${ok ? '' : `  erwartet ${JSON.stringify(expected)}, war ${JSON.stringify(round(actual))}`}`)
}
const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height })
const film = { width: 1920, height: 1080 }

check('Einpassen: ein breites Bild in einem Quadrat hat oben und unten Rand', pictureIn(rect(0, 0, 960, 960), film, 'contain'), rect(0, 210, 960, 540))
check('Füllen: links und rechts abgeschnitten', pictureIn(rect(0, 0, 540, 540), film, 'cover'), rect(-210, 0, 960, 540))
check('Strecken: die ganze Fläche', pictureIn(rect(10, 20, 300, 300), film, 'fill'), rect(10, 20, 300, 300))

const box = rect(100, 100, 960, 540)
check('Genau die Mitte, in den Bildpunkten des Films', sourceRect(rect(340, 235, 480, 270), box, box, film, 'contain', false), rect(480, 270, 960, 540))
check('Gespiegelt kommt links von rechts', sourceRect(rect(100, 100, 240, 540), box, box, film, 'contain', true), rect(1440, 0, 480, 1080))
check('Über den Rand hinaus gezogen: nur, was Bild ist', sourceRect(rect(0, 0, 340, 235), box, box, film, 'contain', false), rect(0, 0, 480, 270))
check('Der schwarze Rand allein ist kein Bild', sourceRect(rect(0, 10, 300, 150), rect(0, 0, 960, 960), rect(0, 0, 960, 960), film, 'contain', false), null)
// Zoomed twice about the middle: the element is twice as large, the stage shows only its middle.
const zoomed = rect(-380, -170, 1920, 1080)
check('Vergrössert: der ganze Rahmen ist ein Viertel des Films', sourceRect(rect(0, 0, 2000, 2000), zoomed, box, film, 'contain', false), rect(480, 270, 960, 540))
check('Gestreckt: beide Richtungen für sich', sourceRect(rect(0, 0, 100, 100), rect(0, 0, 200, 400), rect(0, 0, 200, 400), film, 'fill', false), rect(0, 0, 960, 270))

if (failures) {
  console.error(`\n${failures} Prüfung(en) fehlgeschlagen`)
  process.exit(1)
}
console.log('\nBild aus dem Player: alles in Ordnung')
