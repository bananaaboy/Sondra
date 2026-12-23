/** Einstellungen → Abspielen und Herunterladen. */
import { useEffect, useState } from 'react'
import { useKept } from '../../hooks/useKeptSession'
import { getDownloadChimeEnabled, setDownloadChimeEnabled } from '../../lib/backgroundDownload'
import { hasWindowEvents, setPauseOnMinimize, usePauseOnMinimize } from '../../lib/pauseOnMinimize'
import { PushSettingsLink } from '../PushSettings'
import { Toggle } from '../ui/primitives'
import { CLOSE_MODES, setCloseMode, useCloseMode } from '../../lib/background'
import { Choice, Group } from './pieces'

export function PlayPart({ open }: { open: boolean }) {
  const pause = usePauseOnMinimize((state) => state.on)
  const keep = useKept((state) => state.keep)
  const setKeep = useKept((state) => state.setKeep)
  const [chime, setChime] = useState(getDownloadChimeEnabled)
  const closing = useCloseMode((state) => state.mode)
  useEffect(() => {
    if (open) setChime(getDownloadChimeEnabled())
  }, [open])
  return (
    <>
    {closing ? (
      <Group title="Fenster schliessen">
        <Choice label="Was geschieht, wenn Sie das Fenster schliessen" value={closing} options={CLOSE_MODES} onChange={setCloseMode} />
        <p className="m-0 max-w-none text-small text-prose">
          {closing === 'keep'
            ? 'Sondra steht dann neben der Uhr. Downloads, geplante Downloads, Erinnerungen und die Suche nach neuen Folgen laufen weiter; was spielt, hält an. Beenden: mit der rechten Maustaste auf das Symbol.'
            : closing === 'ask'
              ? 'Lädt etwas oder ist ein Download geplant, fragt Sondra, ob es neben der Uhr weiterlaufen soll. Sonst wird es beendet, und Erinnerungen kommen erst wieder, wenn Sie es öffnen.'
              : 'Sondra wird beendet, auch wenn noch etwas lädt. Ein geplanter Download beginnt dann nicht.'}
        </p>
      </Group>
    ) : null}
    <Group>
      <Toggle
        label="Beim Minimieren pausieren"
        checked={pause}
        onChange={setPauseOnMinimize}
        hint={
          hasWindowEvents()
            ? 'Alles, was in Sondra spielt — Player, Ton, Vorschauen — hält an, wenn das Fenster minimiert wird.'
            : 'Alles, was in Sondra spielt, hält an, wenn die Seite verlassen wird — auch beim Wechsel zu einem anderen Tab.'
        }
      />
      <Toggle
        label="Klang, wenn ein Download fertig ist"
        checked={chime}
        onChange={(next) => {
          setDownloadChimeEnabled(next)
          setChime(next)
        }}
      />
      <Toggle
        label="Sitzung auf diesem Gerät behalten"
        checked={keep}
        onChange={(next) => void setKeep(next)}
        hint={keep ? 'Nach dem Schliessen oder einem Update bietet Sondra die Dateien wieder an.' : 'Schliessen löscht alles. Für fremde oder geteilte Rechner.'}
      />
      <PushSettingsLink />
    </Group>
    </>
  )
}
