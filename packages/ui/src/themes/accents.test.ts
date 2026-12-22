import { describe, expect, it } from 'vitest'

import { NOUS_ACCENT, resolveAccentPick } from './accents'

describe('resolveAccentPick', () => {
  it('keeps theme as the only reset-to-skin accent pick', () => {
    expect(resolveAccentPick('theme', false)).toEqual({ hex: null, id: null })
  })

  it('resolves Nous blue as the blue swatch, not the active skin default', () => {
    expect(resolveAccentPick('nous', false)).toEqual({ hex: NOUS_ACCENT, id: 'nous' })
    expect(resolveAccentPick(NOUS_ACCENT, false)).toEqual({ hex: NOUS_ACCENT, id: 'nous' })
  })

  it('keeps non-swatch hex colours custom', () => {
    expect(resolveAccentPick('#123456', true)).toEqual({ hex: '#123456', id: 'custom:#123456' })
  })
})
