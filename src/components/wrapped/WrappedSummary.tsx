/**
 * The end of Wrapped (15.12.2026: „am Schluss vom Wrapped braucht es eine Zusammenfassung“): after the last scene, the
 * whole year on one page — every number the scenes told, the favourites, the busiest month, day and hour — to read at
 * leisure, where the scenes go by. On the stage like the scenes (`stage-*`, the one colour `stage-accent`), numbers in
 * Courier, words in Public Sans. Plain DOM: it scrolls, it is read by screen readers, and it costs nothing once drawn.
 */
import { shapePath, type ShapeName } from '../../lib/shapes'
import { Mark as SondraMark } from '../AppShell'
import { dayLabel, MONTHS, PERSONA, sinceLabel, sizeLabel, timeLabel, type Wrapped } from '../../lib/wrapped'

const number = (value: number) => Math.round(value).toLocaleString('de-CH')

interface Fact {
  key: string
  value: string
  label: string
  shape: ShapeName
}

function factsOf(data: Wrapped): Fact[] {
  const plural = (count: number, one: string, many: string) => (count === 1 ? one : many)
  const facts: (Fact | null)[] = [
    data.episodes > 0 ? { key: 'folgen', value: number(data.episodes), label: plural(data.episodes, 'Folge geschaut', 'Folgen geschaut'), shape: 'cookie4' } : null,
    data.minutes > 0 ? { key: 'sehzeit', value: timeLabel(data.minutes), label: 'vor dem Bildschirm', shape: 'squircle' } : null,
    data.finishedWatching > 0 ? { key: 'fertig', value: number(data.finishedWatching), label: plural(data.finishedWatching, 'Serie zu Ende', 'Serien zu Ende'), shape: 'cookie7' } : null,
    data.chapters > 0 ? { key: 'kapitel', value: number(data.chapters), label: 'Kapitel gelesen', shape: 'flower' } : null,
    data.pages > 0 ? { key: 'seiten', value: number(data.pages), label: plural(data.pages, 'Seite umgeblättert', 'Seiten umgeblättert'), shape: 'cookie9' } : null,
    data.activeDays > 0 ? { key: 'tage', value: number(data.activeDays), label: plural(data.activeDays, 'Tag mit Sondra', 'Tage mit Sondra'), shape: 'cookie5' } : null,
    data.streak > 0 ? { key: 'am-stueck', value: number(data.streak), label: plural(data.streak, 'Tag am Stück', 'Tage am Stück'), shape: 'burst' } : null,
    data.downloads > 0
      ? { key: 'downloads', value: number(data.downloads), label: `${plural(data.downloads, 'Download', 'Downloads')}${sinceLabel(data.downloadsSince)}${data.bytes > 0 ? ` · ${sizeLabel(data.bytes)}` : ''}`, shape: 'clover' }
      : null,
    data.pictures > 0 ? { key: 'bilder', value: number(data.pictures), label: plural(data.pictures, 'Bild aus dem Leser', 'Bilder aus dem Leser'), shape: 'gem' } : null,
  ]
  return facts.filter((fact): fact is Fact => fact !== null)
}

/** One still shape in a stage colour. */
function Mark({ shape, className = 'size-[18px]', tint = 'bg-stage-accent' }: { shape: ShapeName; className?: string; tint?: string }) {
  return <span aria-hidden className={`block shrink-0 ${className} ${tint}`} style={{ clipPath: shapePath(shape) }} />
}

function Top({ title, rows, unit }: { title: string; rows: { title: string; count: number }[]; unit: [string, string] }) {
  if (!rows.length) return null
  const most = rows[0].count || 1
  return (
    <section className="flex flex-col gap-[10px]" aria-label={title}>
      <h3 className="m-0 text-body font-semibold text-stage-ink">{title}</h3>
      <ol className="m-0 flex list-none flex-col gap-[8px] p-0">
        {rows.slice(0, 5).map((row, index) => (
          <li key={row.title} className="flex max-w-none items-center gap-[12px]">
            <span className="value relative grid size-[28px] shrink-0 place-items-center text-small font-semibold">
              <Mark shape={index ? 'squircle' : 'cookie7'} className="absolute inset-0 size-full" tint={index ? 'bg-stage-line' : 'bg-stage-accent'} />
              <span className={`relative ${index ? 'text-stage-ink' : 'text-stage'}`}>{index + 1}</span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-small font-semibold text-stage-ink">{row.title}</span>
              <span aria-hidden className="mt-[4px] block h-[4px] overflow-hidden rounded-pill bg-stage-line/60">
                <span className={`block h-full rounded-pill ${index ? 'bg-stage-muted' : 'bg-stage-accent'}`} style={{ width: `${Math.max(6, (row.count / most) * 100)}%` }} />
              </span>
            </span>
            <span className="value shrink-0 text-small text-stage-muted">
              {number(row.count)} {row.count === 1 ? unit[0] : unit[1]}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

export function WrappedSummary({ data, onAgain, onBack }: { data: Wrapped; onAgain: () => void; onBack: () => void }) {
  const facts = factsOf(data)
  const moments = [
    data.busiestMonth !== null ? { key: 'monat', label: 'Stärkster Monat', value: MONTHS[data.busiestMonth] } : null,
    data.busiestDay
      ? { key: 'tag', label: 'Stärkster Tag', value: dayLabel(data.busiestDay.day), sub: `${number(data.busiestDay.count)} ${data.busiestDay.count === 1 ? 'Folge oder Kapitel' : 'Folgen und Kapitel'}` }
      : null,
    data.persona ? { key: 'typ', label: 'Sie sind', value: PERSONA[data.persona].name, sub: PERSONA[data.persona].line } : null,
  ].filter((entry): entry is { key: string; label: string; value: string; sub?: string } => entry !== null)
  return (
    <div className="part-in flex size-full flex-col overflow-y-auto overscroll-contain" data-wrapped-summary>
      <div className="mx-auto flex w-full max-w-[620px] flex-col gap-[22px] px-[18px] pb-[24px] pt-[22px] sm:px-[26px]">
        <header className="flex items-center gap-[16px]">
          <span aria-hidden className="relative grid size-[64px] shrink-0 place-items-center">
            <Mark shape="cookie9" className="absolute inset-0 size-full" tint="bg-stage-line" />
            <Mark shape="flower" className="absolute size-[70%]" tint="bg-stage-muted" />
            <Mark shape="cookie4" className="absolute size-[42%]" />
            <SondraMark className="relative h-auto w-[24%] text-stage" />
          </span>
          <div className="min-w-0">
            <h2 className="m-0 text-[24px] font-bold leading-tight text-stage-ink sm:text-[28px]">Ihr Jahr in Sondra</h2>
            <p className="value m-0 mt-[2px] text-body font-semibold text-stage-accent">Wrapped {data.year}</p>
          </div>
        </header>

        {facts.length ? (
          <ul className="m-0 grid list-none grid-cols-2 gap-[8px] p-0 sm:grid-cols-3" data-wrapped-facts>
            {facts.map((fact) => (
              <li key={fact.key} className="flex min-w-0 max-w-none flex-col gap-[6px] rounded-card bg-stage-soft px-[14px] pb-[14px] pt-[12px]" data-wrapped-fact={fact.key}>
                <Mark shape={fact.shape} className="size-[16px]" />
                <span className="value break-words text-[22px] font-bold leading-[1.1] text-stage-ink sm:text-[26px]">{fact.value}</span>
                <span className="text-small leading-snug text-stage-muted">{fact.label}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-body text-stage-muted">In diesem Jahr ist noch nichts zusammengekommen.</p>
        )}

        {moments.length ? (
          <dl className="m-0 grid gap-x-[16px] gap-y-[10px] border-t border-stage-line pt-[16px] sm:grid-cols-3">
            {moments.map((moment) => (
              <div key={moment.key} className="min-w-0">
                <dt className="text-small text-stage-muted">{moment.label}</dt>
                <dd className="m-0 text-body font-semibold text-stage-ink">{moment.value}</dd>
                {moment.sub ? <dd className="m-0 text-small text-stage-muted">{moment.sub}</dd> : null}
              </div>
            ))}
          </dl>
        ) : null}

        {data.watchTop.length || data.readTop.length ? (
          <div className="grid gap-[22px] border-t border-stage-line pt-[16px] sm:grid-cols-2">
            <Top title="Ihre Serien" rows={data.watchTop} unit={['Folge', 'Folgen']} />
            <Top title="Ihre Manga" rows={data.readTop} unit={['Kapitel', 'Kapitel']} />
          </div>
        ) : null}

        <div className="flex flex-wrap gap-[8px] border-t border-stage-line pt-[16px]">
          <button type="button" onClick={onAgain} className="press rounded-pill bg-stage-accent px-[16px] py-[8px] text-small font-semibold text-stage hover:opacity-90" data-wrapped-again>
            Noch einmal ansehen
          </button>
          <button type="button" onClick={onBack} className="press rounded-pill bg-stage-soft px-[16px] py-[8px] text-small font-semibold text-stage-ink ring-1 ring-inset ring-stage-line hover:bg-stage-line">
            Zur letzten Szene
          </button>
        </div>
        <p className="m-0 text-small text-stage-muted">Gerechnet auf diesem Gerät. Die Zusammenfassung wird nirgends hochgeladen.</p>
      </div>
    </div>
  )
}
