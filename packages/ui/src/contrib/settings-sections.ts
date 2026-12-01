import type { ReactNode } from 'react'

import { codiconIcon } from '@/components/ui/codicon'
import { type IconComponent, Settings2 } from '@/lib/icons'

import type { Contribution } from './types'

/**
 * Settings rail sections. Unlike `settings.plugins` (the contained plugin
 * preferences area), this area is the rail itself: core owns the built-in
 * sections as data contributions, and a desktop plugin can add a first-class
 * section beside them. The Settings view resolves ordering, icons, routes and
 * rendering from these contributions instead of a hardcoded rail array.
 */
export const SETTINGS_SECTIONS_AREA = 'settings.section'

export interface SettingsSectionPage {
  /** Unique within the plugin (namespaced to `<pluginId>:<id>` on register). */
  id: string
  /** Rail label and breadcrumb. */
  title: string
  /** Codicon name for the rail; a settings gear when omitted. */
  icon?: string
  /** Ascending; defaults after the built-in sections so a plugin does not
   *  accidentally jump ahead of Model unless it asks for a specific slot. */
  order?: number
  /** Visual break before this section in the rail. */
  gapBefore?: boolean
  /** The section content. Settings supplies the scrolling page frame. */
  render: () => ReactNode
}

interface SettingsSectionData {
  gapBefore?: boolean
  icon?: IconComponent | string
  /** Core-only route override. Plugin sections always route as
   *  `contrib:<namespaced contribution id>` so one plugin cannot shadow a
   *  built-in settings view for every other plugin. */
  view?: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0

function sectionData(contribution: Contribution): SettingsSectionData {
  return isRecord(contribution.data) ? (contribution.data as SettingsSectionData) : {}
}

/** Shape a registration into a registry contribution (the plugin context
 *  namespaces the id and stamps the source). */
export function settingsSectionContribution(page: SettingsSectionPage): Omit<Contribution, 'source'> {
  return {
    area: SETTINGS_SECTIONS_AREA,
    data: { gapBefore: page.gapBefore, icon: page.icon } satisfies SettingsSectionData,
    id: page.id,
    order: page.order ?? 500,
    render: page.render,
    title: page.title
  }
}

/** The settings `tab` route owned by a contribution. Core sections keep their
 *  existing deep links (`config:appearance`, `providers`, ...); plugin sections
 *  get a collision-free contribution route. */
export function settingsSectionViewOf(contribution: Contribution): string {
  const view = sectionData(contribution).view

  return (contribution.source ?? 'core') === 'core' && nonEmpty(view) ? view : `contrib:${contribution.id}`
}

// codiconIcon mints a component per call; cache so rail rows keep a stable
// element type across renders (no icon remount on navigation).
const iconCache = new Map<string, IconComponent>()

export function cachedCodiconIcon(name: string): IconComponent {
  let icon = iconCache.get(name)

  if (!icon) {
    icon = codiconIcon(name)
    iconCache.set(name, icon)
  }

  return icon
}

/** Runtime plugins are untrusted JS: accept a component icon only when core
 *  supplied one, and treat every plugin string as a codicon name. */
export function settingsSectionIcon(contribution: Contribution): IconComponent {
  const icon = sectionData(contribution).icon

  if ((contribution.source ?? 'core') === 'core' && icon && typeof icon !== 'string') {
    return icon
  }

  return typeof icon === 'string' && icon.trim() ? cachedCodiconIcon(icon) : Settings2
}

export function settingsSectionGapBefore(contribution: Contribution): boolean {
  return sectionData(contribution).gapBefore === true
}
