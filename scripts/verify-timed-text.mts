// Subtitles and lyrics as lines (src/lib/timedText.ts): read from SRT, VTT and LRC, written, and found by time.
import { decodeText, lineAt, linesAt, readCues, readLrc, readTimedText, toLrc, toVttText } from '../src/lib/timedText'

let failed = 0
const check = (name: string, ok: boolean, detail: unknown = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : ` — ${JSON.stringify(detail)}`}`)
  if (!ok) failed += 1
}

const srt = '\uFEFF1\r\n00:00:01,000 --> 00:00:03,500\r\n<i>Guten</i> Tag &amp; hallo\r\nzweite Zeile\r\n\r\n2\r\n00:00:03,000 --> 00:00:05,000\r\n{\\an8}Oben\r\n'
const cues = readCues(srt)
check('SRT: zwei Blöcke, Auszeichnung weg, Zeilen bleiben', cues.length === 2 && cues[0].text === 'Guten Tag & hallo\nzweite Zeile' && cues[1].text === 'Oben' && cues[0].end === 3.5, cues)
const vtt = 'WEBVTT\n\nNOTE egal\n\nkennung\n01:02.500 --> 01:04.000 align:start\nこんにちは\n\n00:59:59.000 --> 01:00:01.000\nspät'
check('VTT: ohne Stunden, mit Kennung und Einstellungen', readCues(vtt).map((line) => [line.start, line.text]).join('|') === '62.5,こんにちは|3599,spät', readCues(vtt))
check('Überlappende Zeilen stehen beide da', linesAt(cues, 3.2).length === 2 && linesAt(cues, 0.5).length === 0 && linesAt(cues, 3.5).length === 1)

const lrc = '[ar:Jemand]\n[offset:+500]\n[00:10.00]Erste\n[00:20.5][00:40.50]Refrain\n[00:25.00]<00:25.10>Wort <00:25.60>für Wort\n[00:30.00]\n[01:00:25]alte Schreibweise'
const lines = readLrc(lrc)
check('LRC: nach Zeit geordnet, Refrain zweimal, Versatz gilt', lines.map((line) => line.text).join('|') === 'Erste|Refrain|Wort für Wort|Refrain|alte Schreibweise' && lines[0].start === 9.5, lines)
check('LRC: eine leere Zeile beendet die davor, eine lange steht höchstens zwölf Sekunden', lines[2].end === 29.5 && lines[0].end === 20 && lines[3].end === 52, lines)
check('LRC: Hundertstel mit Doppelpunkt', lines[4].start === 59.75, lines[4])
check('Nach dem Namen: .lrc ist LRC, alles andere Untertitel', readTimedText('Lied.LRC', lrc).length === 5 && readTimedText('Film.srt', srt).length === 2)

const back = readLrc(toLrc(lines))
check('Als LRC geschrieben und gelesen: dieselben Zeilen zur selben Zeit', back.length === lines.length && back.every((line, i) => line.text === lines[i].text && Math.abs(line.start - lines[i].start) < 0.011 && Math.abs(line.end - lines[i].end) < 0.011), back)
const again = readCues(toVttText([{ start: 1, end: 2.25, text: 'a < b & c\nd' }, { start: 3599.9996, end: 3601, text: 'x' }]))
check('Als VTT geschrieben und gelesen: auch < und &, ohne 60 Sekunden in der Zeit', again[0].text === 'a < b & c\nd' && again[0].end === 2.25 && again[1].start === 3600, again)

check('Die gesungene Zeile: keine vor der ersten, dann die zuletzt begonnene', lineAt(lines, 0) === -1 && lineAt(lines, 9.5) === 0 && lineAt(lines, 19.9) === 0 && lineAt(lines, 20) === 1 && lineAt(lines, 999) === 4)
const bytes = (...list: number[]) => new Uint8Array(list)
check('Umlaute aus UTF-8, UTF-16 und Windows-1252', decodeText(new TextEncoder().encode('Grüße')) === 'Grüße' && decodeText(bytes(0xff, 0xfe, 0xfc, 0)).endsWith('ü') && decodeText(bytes(0x47, 0x72, 0xfc)) === 'Grü')
check('Unsinn ist keine Zeile', readCues('kein Untertitel').length === 0 && readLrc('nur Text\n[ti:x]').length === 0)

if (failed) process.exit(1)
console.log('Text zur Zeit: alles geprüft.')
