import { cachedCodiconIcon, SETTINGS_SECTIONS_AREA } from '@/contrib/settings-sections'
import { registry } from '@/contrib/registry'
import type { Contribution } from '@/contrib/types'
import { Archive, BarChart3, Bell, Globe, type IconComponent, Info, Keyboard, KeyRound, ShieldLock, Zap } from '@/lib/icons'

import { SECTIONS } from './constants'

interface CoreSection {
  gapBefore?: boolean
  icon: IconComponent
  id: string
  order: number
  title: string
  view: string
}

const coreSection = ({ gapBefore, icon, id, order, title, view }: CoreSection): Contribution => ({
  area: SETTINGS_SECTIONS_AREA,
  data: { gapBefore, icon, view },
  id,
  order,
  title
})

const entries: Contribution[] = []
let order = 10

for (const section of SECTIONS) {
  entries.push(
    coreSection({
      icon: section.icon,
      id: `core:${section.id}`,
      order,
      title: section.label,
      view: `config:${section.id}`
    })
  )
  order += 10

  // Credential Vault belongs beside Browser in the rail; assigning it the
  // half-step keeps the ordering data-driven without renumbering every core
  // section when another adjacent page appears.
  if (section.id === 'browser') {
    entries.push(
      coreSection({
        icon: ShieldLock,
        id: 'core:vault',
        order: order - 5,
        title: 'Credential Vault',
        view: 'vault'
      })
    )
  }
}

entries.push(
  coreSection({ icon: Bell, id: 'core:notifications', order: 100, title: 'Notifications', view: 'notifications' }),
  coreSection({ icon: BarChart3, id: 'core:billing', order: 110, title: 'Billing', view: 'billing' }),
  coreSection({
    gapBefore: true,
    icon: Zap,
    id: 'core:providers',
    order: 120,
    title: 'Providers',
    view: 'providers'
  }),
  coreSection({ icon: Globe, id: 'core:gateway', order: 130, title: 'Gateway', view: 'gateway' }),
  coreSection({ icon: Keyboard, id: 'core:keybinds', order: 140, title: 'Keybinds', view: 'keybinds' }),
  coreSection({ icon: KeyRound, id: 'core:keys', order: 150, title: 'API Keys', view: 'keys' }),
  coreSection({ icon: Archive, id: 'core:sessions', order: 160, title: 'Sessions', view: 'sessions' }),
  coreSection({
    gapBefore: true,
    icon: cachedCodiconIcon('extensions'),
    id: 'core:plugins',
    order: 170,
    title: 'Plugins',
    view: 'plugins'
  }),
  coreSection({ gapBefore: true, icon: Info, id: 'core:about', order: 180, title: 'About', view: 'about' })
)

// Module-load registration matches the rest of core's contribution surfaces
// (controller.tsx): the ids are stable, so HMR re-imports replace rather than
// duplicate, and plugin unloads cannot remove core rows.
registry.registerMany(entries)
