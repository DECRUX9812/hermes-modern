import { afterEach, describe, expect, it } from 'vitest'

import { createPluginContext } from './plugin'
import { registry } from './registry'
import {
  SETTINGS_SECTIONS_AREA,
  settingsSectionContribution,
  settingsSectionIcon,
  settingsSectionViewOf
} from './settings-sections'

const render = () => null

describe('settings section contributions', () => {
  const disposers: Array<() => void> = []

  afterEach(() => {
    disposers.splice(0).forEach(dispose => dispose())
  })

  it('keeps core deep links while plugin sections get collision-free contribution routes', () => {
    const core = {
      area: SETTINGS_SECTIONS_AREA,
      data: { view: 'providers' },
      id: 'core:providers',
      render
    }
    const plugin = {
      area: SETTINGS_SECTIONS_AREA,
      data: { view: 'providers' },
      id: 'kanban:board',
      render,
      source: 'plugin:kanban'
    }

    expect(settingsSectionViewOf(core)).toBe('providers')
    // A plugin may not shadow a built-in settings route for every other
    // section, even by writing the data payload directly.
    expect(settingsSectionViewOf(plugin)).toBe('contrib:kanban:board')
  })

  it('registers a first-class section scoped to the plugin and removes it on unload', () => {
    const ctx = createPluginContext('kanban', dispose => disposers.push(dispose))

    ctx.registerSettingsSection({
      icon: 'project',
      id: 'board',
      order: 125,
      render,
      title: 'Kanban'
    })

    const [registered] = registry.getArea(SETTINGS_SECTIONS_AREA).filter(c => c.source === 'plugin:kanban')

    expect(registered).toMatchObject({ id: 'kanban:board', order: 125, source: 'plugin:kanban', title: 'Kanban' })
    expect(settingsSectionViewOf(registered)).toBe('contrib:kanban:board')
    expect(settingsSectionIcon(registered)).toBeDefined()

    disposers.splice(0).forEach(dispose => dispose())
    expect(registry.getArea(SETTINGS_SECTIONS_AREA).some(c => c.source === 'plugin:kanban')).toBe(false)
  })

  it('defaults plugin sections after the built-in rail instead of before Model', () => {
    const contribution = settingsSectionContribution({ id: 'board', render, title: 'Kanban' })

    expect(contribution.order).toBe(500)
  })
})
