import { describe, expect, it } from 'vitest'

import { registry } from '@/contrib/registry'
import { SETTINGS_SECTIONS_AREA, settingsSectionViewOf } from '@/contrib/settings-sections'

import './section-contributions'

describe('core settings section contributions', () => {
  it('registers the built-in rail in product order, including vault beside browser', () => {
    const views = registry.getArea(SETTINGS_SECTIONS_AREA).map(settingsSectionViewOf)

    expect(views.slice(0, 8)).toEqual([
      'config:model',
      'config:chat',
      'config:appearance',
      'config:workspace',
      'config:safety',
      'config:browser',
      'vault',
      'config:memory'
    ])
    expect(views.slice(-5)).toEqual(['keybinds', 'keys', 'sessions', 'plugins', 'about'])
    expect(views).toContain('providers')
    expect(views).toContain('gateway')
  })
})
