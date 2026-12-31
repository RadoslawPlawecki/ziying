/* The quick mode toggle at the bottom of the sidebar: a row like the others (icon and the current mode's name)
   that cycles Light → Dark → System. Collapsed, the tooltip names the mode. */
import { usePrefersDark, useSettings } from '../settings'
import type { Mode } from '../theme/appearance'
import { IconSwap } from './Moving'
import TipButton from './TipButton'

const PATHS: Record<Mode, string> = {
  light: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  dark: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  system: 'M3 5h18v11H3zM8 20h8m-4-4v4',
}
const NAMES: Record<Mode, string> = { light: 'Light', dark: 'Dark', system: 'System' }
const NEXT: Record<Mode, Mode> = { light: 'dark', dark: 'system', system: 'light' }

export function ModeIcon({ mode }: { mode: Mode }) {
  return (
    <svg className="icon mode-icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={PATHS[mode]} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export default function ModeToggle({ collapsed = false }: { collapsed?: boolean }) {
  const { appearance, setAppearance } = useSettings()
  const dark = usePrefersDark()
  const mode = appearance.mode
  const now = mode === 'system' ? ` (now ${dark ? 'dark' : 'light'})` : ''
  const tip = `Mode: ${NAMES[mode]}${now}. Click for ${NAMES[NEXT[mode]]}.`
  return (
    <TipButton
      className="nav-item mode-toggle"
      tip={collapsed ? NAMES[mode] : tip}
      beside={collapsed}
      aria-label={tip}
      onClick={() => {
        setAppearance({ mode: NEXT[mode] }).catch(() => {})
      }}
    >
      <IconSwap id={mode}>
        <ModeIcon mode={mode} />
      </IconSwap>
      <span className="nav-text" aria-hidden="true">
        {NAMES[mode]}
      </span>
    </TipButton>
  )
}
