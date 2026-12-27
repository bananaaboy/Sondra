/**
 * Drop target and file picker.
 *
 * The whole window already accepts a drop, so this exists for the case where
 * someone is looking for the button rather than guessing that the page is a
 * target. Ingestion itself is shared with every other door in `useIngest`.
 */

import { useState } from 'react'

import { useFilePicker, useIngestFiles, useProjectPicker } from '../hooks/useIngest'
import { SondraProjectIcon } from './AssetList'
import { shapePath, type ShapeName } from '../lib/shapes'
import { ArrowRight, Button } from './ui/primitives'

/** Two large shapes out of opposite corners of a drop area; a file over it draws them in (1.3.16). */
export function DropField({ hot = false }: { hot?: boolean }) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit]">
      <span className={`shape-morph absolute left-[-90px] top-[-100px] size-[230px] ${hot ? 'translate-x-[24px] translate-y-[24px] bg-panel-strong' : 'bg-panel-mid'}`} style={{ clipPath: shapePath(hot ? 'cookie9' : 'clover') }} />
      <span className={`shape-morph absolute bottom-[-110px] right-[-80px] size-[260px] ${hot ? '-translate-x-[24px] -translate-y-[24px] bg-panel-strong' : 'bg-panel-mid'}`} style={{ clipPath: shapePath(hot ? 'burst' : 'cookie5') }} />
    </span>
  )
}

/** What a drop area shows: an arrow into a tray, on three shapes that open when a file is held over them. */
export function DropArt({ hot = false, glyph, className = 'size-[96px]' }: { hot?: boolean; glyph?: React.ReactNode; className?: string }) {
  const layers: { rest: ShapeName; open: ShapeName; size: string; tint: string; turn: string }[] = [
    { rest: 'cookie9', open: 'flower', size: '100%', tint: 'bg-canvas', turn: hot ? '24deg' : '8deg' },
    { rest: 'squircle', open: 'clover', size: '70%', tint: 'bg-panel-strong', turn: hot ? '-40deg' : '-12deg' },
    { rest: 'flower', open: 'burst', size: '46%', tint: 'bg-ink', turn: hot ? '60deg' : '14deg' },
  ]
  return (
    <span aria-hidden className={`relative grid shrink-0 place-items-center ${className}`}>
      {layers.map((layer, index) => (
        <span
          key={index}
          className={`shape-morph absolute ${layer.tint} ${hot ? 'scale-[1.08]' : ''}`}
          style={{ width: layer.size, height: layer.size, rotate: layer.turn, clipPath: shapePath(hot ? layer.open : layer.rest), transitionDelay: `${index * 30}ms` }}
        />
      ))}
      <svg viewBox="0 0 24 24" className="relative size-[24%] text-on-ink" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        {glyph ?? <path d="M12 15.5V4.5M7.5 9L12 4.5 16.5 9M4.5 15v3a2 2 0 002 2h11a2 2 0 002-2v-3" />}
      </svg>
    </span>
  )
}

export function FileDrop({
  compact = false,
  accept,
  prompt = 'Datei hierher ziehen — Ton oder Video, beliebig viele',
}: {
  compact?: boolean
  /** The picker's filter, where a tool takes one kind of file. */
  accept?: string
  prompt?: string
}) {
  const { ingest } = useIngestFiles()
  const { input, open, busy } = useFilePicker('geöffnet', accept)
  const projectPicker = useProjectPicker()
  const [dragging, setDragging] = useState(false)

  return (
    <div
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        setDragging(true)
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = 'copy'
        if (!dragging) setDragging(true)
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
        setDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        event.stopPropagation()
        setDragging(false)
        if (event.dataTransfer.files.length) void ingest(event.dataTransfer.files, 'hierher gezogen')
      }}
      className={`relative isolate flex flex-col items-center gap-[14px] overflow-hidden rounded-card text-center transition-colors duration-[var(--dur-fast)] ${
        dragging
          ? 'bg-panel-mid ring-2 ring-inset ring-ink'
          : 'bg-panel-soft ring-1 ring-inset ring-line'
      } ${compact ? 'p-[16px]' : 'p-[28px] lg:py-[44px]'}`}
    >
      {input}
      {projectPicker.input}
      {!compact ? (
        <>
          <DropField hot={dragging} />
          <DropArt hot={dragging} />
          <p className="text-body text-prose">{dragging ? 'Loslassen zum Öffnen' : prompt}</p>
        </>
      ) : null}
      <div className="flex flex-wrap items-center justify-center gap-[8px]">
        <Button size={compact ? 'sm' : 'md'} onClick={open} disabled={busy}>
          {busy ? 'Wird gelesen…' : 'Datei auswählen'}
          <ArrowRight />
        </Button>
        <Button
          variant="quiet"
          size={compact ? 'sm' : 'md'}
          onClick={projectPicker.open}
          disabled={projectPicker.busy}
          title=".sondra Projektdatei laden"
        >
          <SondraProjectIcon />
          <span>{projectPicker.busy ? 'Lädt…' : 'Projekt laden'}</span>
        </Button>
      </div>
    </div>
  )
}
