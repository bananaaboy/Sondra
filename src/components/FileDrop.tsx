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
import { ArrowRight, Button } from './ui/primitives'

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
      className={`flex flex-col items-center gap-[12px] rounded-card text-center transition-colors duration-[var(--dur-fast)] ${
        dragging
          ? 'bg-panel-mid ring-2 ring-inset ring-ink'
          : 'bg-panel-soft ring-1 ring-inset ring-line'
      } ${compact ? 'p-[16px]' : 'p-[28px] lg:py-[44px]'}`}
    >
      {input}
      {projectPicker.input}
      {!compact ? (
        <p className="text-body text-prose">{prompt}</p>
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
