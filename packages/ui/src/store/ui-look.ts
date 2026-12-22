/**
 * The app's look — one presentation choice painted as root attributes that
 * styles.css keys its shape and label tokens off:
 *
 *   `data-look="classic"`  crisp, square, dense workspace chrome (default)
 *   `data-look="soft"`     rounded, roomy, sentence-case labels
 *
 * plus `data-interface-mode="simple|advanced"`, so Simple can read a size up
 * without every component asking the mode store. Components never branch on
 * either: they read tokens (`--radius-scalar`, `--control-radius`, `--label-*`,
 * `--tab-label-*`) and the attributes pick the values. Renderer-owned, like
 * bubble transparency (desktop AGENTS.md: state lives with its authority).
 */

import { atom } from 'nanostores'

import { persistString, storedString } from '@/lib/storage'

import { $interfaceMode } from './interface-mode'

export type UiLook = 'classic' | 'soft'

export const UI_LOOKS: readonly UiLook[] = ['classic', 'soft']

const KEY = 'hermes.desktop.look.v1'

/** Classic is the default: a stored 'soft' is the only other value honored. */
export function parseUiLook(raw: unknown): UiLook {
  return raw === 'soft' ? 'soft' : 'classic'
}

export const $uiLook = atom<UiLook>(typeof window === 'undefined' ? 'classic' : parseUiLook(storedString(KEY)))

export function setUiLook(look: UiLook): void {
  $uiLook.set(parseUiLook(look))
}

if (typeof window !== 'undefined') {
  $uiLook.subscribe(look => {
    document.documentElement.dataset.look = look
    persistString(KEY, look === 'classic' ? null : look)
  })

  $interfaceMode.subscribe(mode => {
    document.documentElement.dataset.interfaceMode = mode
  })
}
