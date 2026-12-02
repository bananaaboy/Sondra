/**
 * The switch between the views of one family (2.12.2026): Merkliste and
 * Kalender, Lesen and Galerie, Abspielen and Ordner, Geräte and Handy
 * spiegeln. The tab row holds one tab for each family; here, at the top of the
 * page, stand its members as pills — the same pills that filter the start page
 * and the Merkliste, so they read as „which view“, not as another tab row.
 *
 * Only on a page that belongs to a family; elsewhere nothing. Every member
 * keeps its own address (`#kalender`, `#galerie` …), so a link still opens it
 * directly, and the tab above says which family it is in.
 */

import { useSession } from '../state/store'
import { ToolIcon, familyOf } from './panelMeta'

export function FamilySwitch() {
  const panel = useSession((state) => state.panel)
  const setPanel = useSession((state) => state.setPanel)
  const family = familyOf(panel)
  if (!family) return null
  return (
    <nav aria-label={`${family.label}: Ansicht`} data-family-switch={family.id} className="-mb-[4px] flex flex-wrap gap-[6px]">
      {family.panels.map((member) => {
        const on = member.id === panel
        return (
          <button
            key={member.id}
            type="button"
            aria-current={on ? 'page' : undefined}
            onClick={() => setPanel(member.id)}
            title={member.summary}
            className={`press inline-flex items-center gap-[7px] rounded-pill px-[14px] py-[7px] text-small transition-colors duration-[var(--dur-fast)] ${
              on ? 'bg-ink font-semibold text-on-ink' : 'bg-panel-soft font-medium text-prose ring-1 ring-inset ring-line hover:bg-panel-mid hover:text-ink'
            }`}
          >
            <ToolIcon>{member.icon}</ToolIcon>
            {member.label}
          </button>
        )
      })}
    </nav>
  )
}
