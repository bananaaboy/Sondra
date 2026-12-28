/**
 * The faces of the profiles (`lib/profiles.ts`, 1.3.2): the switch at the top of the Merkliste and „Lesen“, the part
 * „Profile“ of the settings (name, shape, what each shows, whose progress, the series to pick with several at once),
 * and the action for several chosen series. The shapes here stand still — a static `clip-path` — so a list of
 * profiles costs nothing to draw (1.3.2: „schneller, aber gleich aussehen“).
 */
import { useMemo, useState, type CSSProperties, type ReactElement } from 'react'
import { haptic } from '../lib/haptics'
import { lesenTitles, useSeriesPrefs } from '../lib/mangaSeries'
import { seriesKey } from '../lib/manga'
import { merkItems } from '../lib/merkliste'
import {
  MAIN,
  PROFILE_SHAPES,
  createProfile,
  deleteProfile,
  setShown,
  setStateMode,
  shows,
  switchProfile,
  updateProfile,
  useActiveProfile,
  useProfiles,
  type Profile,
  type ProfilePart,
  type ScopeMode,
} from '../lib/profiles'
import { shapePath, type ShapeName } from '../lib/shapes'
import { unlock, vaultSet, privateHidden } from '../lib/vault'
import { MenuItem, MoreMenu } from './MerkParts'
import { BULK_GLYPHS, type BulkAction } from './BulkEdit'
import { openSettings } from './Settings'
import { Button, Dialog, NameInput, TextInput, Toggle } from './ui/primitives'
import { useVault } from '../lib/useVault'
import { Locked } from './VaultGate'
import { SecretEntry } from './SecretEntry'

/** A profile's shape: still, in ink when it is the one in use. */
export function ProfileMark({ shape, on = false, size = 18 }: { shape: ShapeName; on?: boolean; size?: number }) {
  return <span aria-hidden className={`inline-block shrink-0 ${on ? 'bg-ink' : 'bg-panel-mid'}`} style={{ width: size, height: size, clipPath: shapePath(shape) }} />
}

/* -- Switching ---------------------------------------------------------------------------------------------------- */

/**
 * Whether this device is shut in a side profile: the main one is guarded, a PIN is set, and another profile is in use.
 * Then the profiles can be switched only with the PIN, and nothing about them can be changed here — otherwise
 * „Alles“, ticking every series, or deleting „Schule“ would bring the hidden series back without it.
 */
function lockedNow(): boolean {
  const { file, active } = useProfiles.getState()
  const main = file.profiles.find((profile) => profile.id === MAIN)
  return Boolean(main?.guarded) && vaultSet() && active !== MAIN
}
export function useProfilesLocked(): boolean {
  const guarded = useProfiles((state) => Boolean(state.file.profiles.find((profile) => profile.id === MAIN)?.guarded))
  const active = useProfiles((state) => state.active)
  return guarded && active !== MAIN && vaultSet()
}

/** Switch to a profile; while shut in a side profile (`lockedNow`) any other one asks for the PIN first. */
function useSwitch(): { go: (profile: Profile) => void; asking: Profile | null; dialog: ReactElement | null } {
  const [asking, setAsking] = useState<Profile | null>(null)
  const [wrong, setWrong] = useState(false)
  const [busy, setBusy] = useState(false)
  const go = (profile: Profile) => {
    if (lockedNow() && profile.id !== useProfiles.getState().active) {
      setWrong(false)
      setAsking(profile)
      return
    }
    haptic('tick')
    switchProfile(profile.id)
  }
  const confirm = async (pin: string) => {
    if (!asking || busy) return
    setBusy(true)
    const ok = await unlock(pin).catch(() => false)
    setBusy(false)
    if (!ok) {
      haptic('error')
      setWrong(true)
      return
    }
    haptic('success')
    switchProfile(asking.id)
    setAsking(null)
  }
  const dialog = asking ? (
    <Dialog open onClose={() => setAsking(null)} title={`Zu „${asking.name}“ wechseln`} size="md">
      <div className="flex flex-col gap-[12px]" data-profile-pin>
        <p className="m-0 text-small text-prose">Die Profile sind gesperrt: Ohne die Eingabe bleibt dieses Gerät im Profil, das es gerade verwendet.</p>
        <SecretEntry busy={busy} wrong={wrong} onChange={() => setWrong(false)} onSubmit={(secret) => void confirm(secret)} submitLabel="Wechseln" />
        <div className="flex justify-end">
          <Button type="button" size="sm" variant="quiet" onClick={() => setAsking(null)}>
            Abbrechen
          </Button>
        </div>
      </div>
    </Dialog>
  ) : null
  return { go, asking, dialog }
}

/** At the top of the Merkliste and „Lesen“: the profile in use, and the others a click away. */
export function ProfileSwitch() {
  const list = useProfiles((state) => state.file.profiles)
  const active = useActiveProfile()
  const { go, dialog } = useSwitch()
  const locked = useProfilesLocked()
  // With only the main there is nothing to switch to: one way to make a second one, in „Mehr“ of the page.
  if (list.length < 2) return null
  return (
    <>
      <span data-profile-switch={active.id}>
        <MoreMenu
          align="left"
          label={
            <span className="flex items-center gap-[8px]">
              <ProfileMark shape={active.shape} on />
              <span className="max-w-[12em] truncate">{active.name}</span>
            </span>
          }
        >
          {list.map((profile) => (
            <button
              key={profile.id}
              type="button"
              data-closes=""
              data-profile-choice={profile.id}
              aria-current={profile.id === active.id ? 'true' : undefined}
              onClick={() => go(profile)}
              className={`press flex items-center gap-[10px] rounded-nav px-[10px] py-[8px] text-left text-small text-ink hover:bg-panel-soft ${profile.id === active.id ? 'font-semibold' : ''}`}
            >
              <ProfileMark shape={profile.shape} on={profile.id === active.id} />
              <span className="min-w-0 flex-1 truncate">{profile.name}</span>
              {profile.id === MAIN ? <span className="text-micro text-prose">Haupt</span> : null}
            </button>
          ))}
          {locked ? null : (
            <div className="mt-[4px] border-t border-line pt-[4px]">
              <MenuItem onClick={() => openSettings('profile')}>Profile verwalten …</MenuItem>
            </div>
          )}
        </MoreMenu>
      </span>
      {dialog}
    </>
  )
}

/* -- Several chosen series ----------------------------------------------------------------------------------------- */

/**
 * Several series into a profile or out of the one that holds, in the dock of `BulkEdit`; null where there is neither.
 */
export function useProfileAction(part: ProfilePart, ids: string[]): BulkAction | null {
  const list = useProfiles((state) => state.file.profiles)
  const active = useActiveProfile()
  const locked = useProfilesLocked()
  // Shut in a side profile, series may leave it but not go anywhere: putting them into another profile could be the
  // way round the PIN.
  const others = locked ? [] : list.filter((profile) => profile.id !== MAIN && profile.id !== active.id)
  const canHide = active.id !== MAIN
  if (!others.length && !canHide) return null
  return {
    id: 'profile',
    label: 'Profil',
    title: 'In ein Profil oder heraus',
    glyph: BULK_GLYPHS.profile,
    panel: (done) => (
      <div className="flex flex-col gap-[14px]">
        {others.length ? (
          <div role="group" aria-label="Zu Profil" className="flex flex-col gap-[8px]">
            <p className="m-0 text-small text-prose">Auch zeigen in:</p>
            <div className="flex flex-wrap gap-[8px]">
              {others.map((profile) => (
                <button
                  key={profile.id}
                  type="button"
                  onClick={() => {
                    setShown(profile.id, part, ids, true)
                    done({ said: `${ids.length} in „${profile.name}“` })
                  }}
                  className="press inline-flex min-h-[38px] items-center gap-[9px] rounded-pill px-[14px] text-small text-ink ring-1 ring-inset ring-rule hover:bg-panel-soft"
                >
                  <ProfileMark shape={profile.shape} />
                  {profile.name}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {canHide ? (
          <div>
            <Button
              size="sm"
              variant="quiet"
              data-profile-hide
              onClick={() => {
                setShown(active.id, part, ids, false)
                haptic('tick')
                done({ said: `${ids.length === 1 ? 'Eine Serie ist' : `${ids.length} Serien sind`} nicht mehr in „${active.name}“.`, undo: () => setShown(active.id, part, ids, true, false) })
              }}
            >
              Aus „{active.name}“ nehmen
            </Button>
          </div>
        ) : null}
      </div>
    ),
  }
}

/* -- The part „Profile“ of the settings ----------------------------------------------------------------------------- */

const MODES: { value: ScopeMode; label: string; line: string }[] = [
  { value: 'all', label: 'Alles', line: 'Wie im Hauptprofil.' },
  { value: 'only', label: 'Nur Gewähltes', line: 'Nur die Serien, die Sie hier wählen oder aus dem Hauptprofil holen.' },
  { value: 'except', label: 'Alles ausser …', line: 'Alles, ausser was Sie hier ausblenden.' },
]

function Pills<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <div className="flex flex-col gap-[8px]">
      <span className="text-small text-prose">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-[6px]">
        {options.map((option) => {
          const on = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => {
                if (!on) haptic('tick')
                onChange(option.value)
              }}
              className={`press rounded-pill px-[14px] py-[6px] text-small transition-colors ${on ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft text-ink hover:bg-panel-mid'}`}
            >
              {option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Every series of a part, each with a box: what is ticked shows in the profile. Several at once, then „Übernehmen“. */
function SeriesPicker({ profile, part, onClose }: { profile: Profile; part: ProfilePart; onClose: () => void }) {
  const all = useMemo(() => {
    // A series locked by itself is not named here either; its choice stays as it was.
    const shut = privateHidden()
    const prefs = useSeriesPrefs.getState().map
    if (part === 'merk') return merkItems().filter((item) => !(shut && item.locked)).map((item) => ({ id: item.id, title: item.title }))
    return [...new Set(lesenTitles())].map((title) => ({ id: seriesKey(title), title })).filter((entry) => !(shut && prefs[entry.id]?.locked))
  }, [part])
  const [ticked, setTicked] = useState(() => new Set(all.filter((entry) => shows(profile[part], entry.id)).map((entry) => entry.id)))
  const [query, setQuery] = useState('')
  const needle = query.trim().toLocaleLowerCase('de')
  const shown = needle ? all.filter((entry) => entry.title.toLocaleLowerCase('de').includes(needle)) : all
  const before = new Set(all.filter((entry) => shows(profile[part], entry.id)).map((entry) => entry.id))
  const added = [...ticked].filter((id) => !before.has(id))
  const taken = [...before].filter((id) => !ticked.has(id))
  const apply = () => {
    if (added.length) setShown(profile.id, part, added, true)
    if (taken.length) setShown(profile.id, part, taken, false)
    haptic('success')
    onClose()
  }
  const toggle = (id: string) =>
    setTicked((old) => {
      const next = new Set(old)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  return (
    <Dialog open onClose={onClose} title={`${part === 'merk' ? '„Serien“' : '„Lesen“'} in „${profile.name}“`} size="md">
      <div className="flex flex-col gap-[12px]" data-profile-picker={part}>
        <p className="m-0 text-small text-prose">
          {all.length === 0
            ? part === 'merk'
              ? 'Sie haben noch keine Serien.'
              : 'Öffnen Sie „Lesen“ einmal, dann stehen die Serien hier.'
            : 'Angehakt heisst: in diesem Profil zu sehen. Mehrere auf einmal, dann „Übernehmen“.'}
        </p>
        {all.length > 6 ? <TextInput type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Suchen" aria-label="Serien suchen" /> : null}
        {all.length ? (
          <div className="flex flex-wrap gap-[6px]">
            <Button size="sm" variant="quiet" onClick={() => setTicked(new Set([...ticked, ...shown.map((entry) => entry.id)]))}>
              Alle
            </Button>
            <Button size="sm" variant="quiet" onClick={() => setTicked(new Set([...ticked].filter((id) => !shown.some((entry) => entry.id === id))))}>
              Keine
            </Button>
          </div>
        ) : null}
        <ul className="m-0 flex max-h-[50vh] list-none flex-col gap-[2px] overflow-y-auto p-0">
          {shown.map((entry) => (
            <li key={entry.id} className="max-w-none">
              <button
                type="button"
                role="checkbox"
                aria-checked={ticked.has(entry.id)}
                onClick={() => toggle(entry.id)}
                className="press flex w-full items-center gap-[10px] rounded-nav px-[8px] py-[6px] text-left text-small text-ink hover:bg-panel-soft"
              >
                <span aria-hidden className={`grid size-[18px] shrink-0 place-items-center rounded-[6px] ${ticked.has(entry.id) ? 'bg-ink text-on-ink' : 'ring-1 ring-inset ring-line'}`}>
                  {ticked.has(entry.id) ? (
                    <svg viewBox="0 0 12 12" className="size-[11px]" fill="none">
                      <path d="M2.5 6.2l2.3 2.3 4.7-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : null}
                </span>
                <span className="min-w-0 flex-1 truncate">{entry.title}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-[8px]">
          <span className="text-small text-prose">
            {ticked.size} von {all.length} zu sehen
            {added.length || taken.length ? ` · ${added.length ? `+${added.length}` : ''}${added.length && taken.length ? ' ' : ''}${taken.length ? `−${taken.length}` : ''}` : ''}
          </span>
          <div className="flex gap-[8px]">
            <Button size="sm" variant="quiet" onClick={onClose}>
              Abbrechen
            </Button>
            <Button size="sm" onClick={apply} disabled={!added.length && !taken.length} data-profile-apply>
              Übernehmen
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  )
}

function PartEditor({ profile, part }: { profile: Profile; part: ProfilePart }) {
  const [picking, setPicking] = useState(false)
  const scope = profile[part]
  const title = part === 'merk' ? 'Serien' : 'Lesen'
  const total = part === 'merk' ? merkItems().length : new Set(lesenTitles()).size
  const count =
    scope.mode === 'all'
      ? total
      : part === 'merk'
        ? merkItems().filter((item) => shows(scope, item.id)).length
        : [...new Set(lesenTitles())].filter((name) => shows(scope, seriesKey(name))).length
  return (
    <div className="flex flex-col gap-[12px] border-t border-rule/60 pt-[16px]" data-profile-part={part}>
      <h4 className="m-0 text-small font-semibold text-ink">{title}</h4>
      <Pills label="Was es zeigt" value={scope.mode} options={MODES} onChange={(mode) => updateProfile(profile.id, { [part]: { ...scope, mode } })} />
      <p className="m-0 text-small text-prose">
        {MODES.find((mode) => mode.value === scope.mode)?.line} {total ? `${count} von ${total} zu sehen.` : ''}
      </p>
      {scope.mode !== 'all' ? (
        <div className="flex flex-wrap gap-[8px]">
          <Button size="sm" variant="quiet" onClick={() => setPicking(true)} data-profile-pick={part}>
            {scope.mode === 'only' ? 'Aus dem Hauptprofil holen …' : 'Serien ausblenden …'}
          </Button>
        </div>
      ) : null}
      <Pills
        label={part === 'merk' ? 'Was gesehen ist' : 'Was gelesen ist'}
        value={scope.state}
        options={[
          { value: 'main', label: 'Wie im Hauptprofil' },
          { value: 'own', label: 'Eigener Stand' },
        ]}
        onChange={(state) => setStateMode(profile.id, part, state)}
      />
      <p className="m-0 text-small text-prose">
        {scope.state === 'own'
          ? part === 'merk'
            ? 'Folgen, die hier abgehakt werden, gelten nur in diesem Profil. Beim Umstellen wurde der Stand des Hauptprofils übernommen.'
            : 'Kapitel, die hier gelesen werden, gelten nur in diesem Profil. Beim Umstellen wurde der Stand des Hauptprofils übernommen.'
          : 'Dasselbe Gesehene und Gelesene wie im Hauptprofil.'}
      </p>
      {picking ? <SeriesPicker profile={profile} part={part} onClose={() => setPicking(false)} /> : null}
    </div>
  )
}

/** The settings part: every profile, and the one chosen to change. */
export function ProfileSettings() {
  const { hidden } = useVault()
  // The profiles name what is locked: first the lock, then they.
  return hidden ? <Locked what="Dieser Teil" /> : <ProfileParts />
}
function ProfileParts() {
  const list = useProfiles((state) => state.file.profiles)
  const active = useActiveProfile()
  const syncedAt = useProfiles((state) => state.syncedAt)
  const problem = useProfiles((state) => state.problem)
  const [editing, setEditing] = useState<string>(active.id)
  const [asking, setAsking] = useState(false)
  const { go, dialog } = useSwitch()
  const locked = useProfilesLocked()
  const profile = list.find((entry) => entry.id === editing) ?? list[0]
  if (locked) {
    return (
      <div className="flex flex-col gap-[14px]" data-profile-settings data-profile-locked>
        <p className="m-0 text-small text-prose">
          Dieses Gerät verwendet „{active.name}“, und die Profile sind gesperrt. Ändern lassen sie sich erst wieder im Hauptprofil; wechseln geht mit Ihrer Eingabe zum Entsperren.
        </p>
        <ul className="m-0 flex list-none flex-col gap-[2px] p-0" aria-label="Profile">
          {list.map((entry) => (
            <li key={entry.id} className="max-w-none">
              <button
                type="button"
                onClick={() => (entry.id === active.id ? undefined : go(entry))}
                aria-current={entry.id === active.id ? 'true' : undefined}
                data-profile-choice={entry.id}
                className={`press flex w-full items-center gap-[12px] rounded-card px-[10px] py-[8px] text-left ${entry.id === active.id ? 'bg-panel-soft' : 'hover:bg-panel-soft/70'}`}
              >
                <ProfileMark shape={entry.shape} on={entry.id === active.id} size={26} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-small font-semibold text-ink">{entry.name}</span>
                  <span className="truncate text-small text-prose">{entry.id === active.id ? 'Auf diesem Gerät' : 'Wechseln mit Entsperren'}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {dialog}
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-[18px]" data-profile-settings>
      <div className="flex flex-col gap-[12px]">
        <p className="m-0 text-small text-prose">
          Ein Profil zeigt in „Serien“ und „Lesen“ nur, was Sie ihm geben — etwa „Schule“ ohne das, was dort niemand sehen soll. Die Profile reisen mit Google Drive auf Ihre anderen Geräte;
          welches gilt, wählt jedes Gerät selbst.
        </p>
        <ul className="m-0 flex list-none flex-col gap-[2px] p-0" aria-label="Profile">
          {list.map((entry) => (
            <li key={entry.id} className="max-w-none">
              <button
                type="button"
                onClick={() => setEditing(entry.id)}
                aria-current={entry.id === profile.id ? 'true' : undefined}
                data-profile-row={entry.id}
                className={`press flex w-full items-center gap-[12px] rounded-card px-[10px] py-[8px] text-left ${entry.id === profile.id ? 'bg-panel-soft' : 'hover:bg-panel-soft/70'}`}
              >
                <ProfileMark shape={entry.shape} on={entry.id === active.id} size={26} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-small font-semibold text-ink">{entry.name}</span>
                  <span className="truncate text-small text-prose">
                    {entry.id === MAIN ? 'Hauptprofil · zeigt alles' : `${MODES.find((mode) => mode.value === entry.merk.mode)?.label} in „Serien“ · ${MODES.find((mode) => mode.value === entry.lesen.mode)?.label} in „Lesen“`}
                    {entry.id === active.id ? ' · auf diesem Gerät' : ''}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-[8px]">
          <Button
            size="sm"
            variant="quiet"
            data-profile-new
            onClick={() => {
              const made = createProfile()
              setEditing(made.id)
              haptic('success')
            }}
          >
            Neues Profil
          </Button>
        </div>
        <p className="m-0 text-small text-prose" data-profile-sync>
          {problem ? `! ${problem}` : syncedAt ? `Mit Drive abgeglichen um ${new Date(syncedAt).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })}.` : 'Ohne Google Drive bleiben die Profile auf diesem Gerät.'}
        </p>
      </div>

      <div className="flex flex-col gap-[14px] border-t border-rule/60 pt-[16px]" data-profile-edit={profile.id}>
        <div className="flex flex-wrap items-center gap-[10px]">
          <ProfileMark shape={profile.shape} on size={34} />
          <NameInput
            key={profile.id}
            value={profile.name}
            onValue={(name) => updateProfile(profile.id, { name })}
            aria-label="Name des Profils"
            className="min-w-0 flex-1 sm:max-w-[280px]"
            maxLength={40}
          />
          {profile.id === active.id ? (
            <span className="text-small text-prose">Auf diesem Gerät</span>
          ) : (
            <Button size="sm" onClick={() => go(profile)} data-profile-use>
              Auf diesem Gerät verwenden
            </Button>
          )}
        </div>
        <div className="flex flex-col gap-[8px]">
          <span className="text-small text-prose">Form</span>
          <div role="radiogroup" aria-label="Form" className="flex flex-wrap gap-[6px]">
            {PROFILE_SHAPES.map((shape) => (
              <button
                key={shape}
                type="button"
                role="radio"
                aria-checked={profile.shape === shape}
                aria-label={shape}
                onClick={() => updateProfile(profile.id, { shape })}
                className={`press grid size-[36px] place-items-center rounded-nav ${profile.shape === shape ? 'bg-panel-mid' : 'hover:bg-panel-soft'}`}
              >
                <span className={`block size-[22px] ${profile.shape === shape ? 'bg-ink' : 'bg-prose/60'}`} style={{ clipPath: shapePath(shape) } as CSSProperties} />
              </button>
            ))}
          </div>
        </div>
        <Toggle
          label="Cover zeigen"
          hint="Aus, steht statt des Bildes nur der Name auf der Kachel — ruhiger, wenn jemand mitschaut."
          checked={profile.covers}
          onChange={(covers) => updateProfile(profile.id, { covers })}
        />
        {profile.id === MAIN ? (
          <>
            <Toggle
              label="Nur mit Entsperren zum Hauptprofil"
              hint={vaultSet() ? 'Wer ein anderes Profil verwendet, kommt nur mit Ihrem PIN, Muster oder Passwort hierher zurück.' : 'Dafür zuerst eine Sperre einrichten (Einstellungen → Sperre).'}
              checked={Boolean(profile.guarded)}
              disabled={!vaultSet()}
              onChange={(guarded) => updateProfile(MAIN, { guarded })}
            />
            <p className="m-0 text-small text-prose">Das Hauptprofil zeigt immer alles und lässt sich nicht löschen.</p>
          </>
        ) : (
          <>
            <PartEditor profile={profile} part="merk" />
            <PartEditor profile={profile} part="lesen" />
            <div className="flex flex-wrap items-center gap-[8px] border-t border-rule/60 pt-[16px]">
              {asking ? (
                <>
                  <span className="text-small text-ink">„{profile.name}“ löschen? Die Serien bleiben, nur das Profil und sein eigener Stand gehen.</span>
                  <Button
                    size="sm"
                    data-profile-delete-yes
                    onClick={() => {
                      deleteProfile(profile.id)
                      setAsking(false)
                      setEditing(MAIN)
                    }}
                  >
                    Löschen
                  </Button>
                  <Button size="sm" variant="quiet" onClick={() => setAsking(false)}>
                    Behalten
                  </Button>
                </>
              ) : (
                <Button size="sm" variant="quiet" onClick={() => setAsking(true)} data-profile-delete>
                  Profil löschen …
                </Button>
              )}
            </div>
          </>
        )}
      </div>
      {dialog}
    </div>
  )
}
