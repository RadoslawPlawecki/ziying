/* Settings → Appearance, top to bottom: the mode (Light, Dark, System), the light theme, the dark theme, the
   background patterns (On, Subtle, Off), the UI and scene fonts, and a preview of a review card (CardPreview.tsx). Every choice applies at once and is
   saved on the server. A theme card or the preview shows another variant by setting data-theme / data-mode
   (and the font attributes) on its own box: the theme CSS uses attribute selectors, not :root. */
import { useState } from 'react'
import { appearancePatch, useLabels, usePrefersDark, useSettings } from '../settings'
import { failed } from '../toastText'
import { useSayFailed } from './useSayFailed'
import { MODES, PATTERNS, resolve, type Appearance, type Mode, type Patterns } from '../theme/appearance'
import { SCENE_FONTS, UI_FONTS } from '../theme/fonts'
import { THEMES, type ResolvedMode } from '../theme/themes'
import { ModeIcon } from './ModeToggle'
import SegmentedControl from './SegmentedControl'
import Icon from './Icon'
import CardPreview from './CardPreview'

const MODE_NAMES: Record<Mode, string> = { light: 'Light', dark: 'Dark', system: 'System' }
const RATINGS = [1, 2, 3, 4] as const
const PATTERN_NAMES: Record<Patterns, string> = { on: 'On', subtle: 'Subtle', off: 'Off' }

/** The theme's background pattern (sidebar, top bands, empty states): on, half as strong, or off. */
function PatternControl({ value, onChange }: { value: Patterns; onChange: (p: Patterns) => void }) {
  return (
    <div className="appearance-row">
      <SegmentedControl label="Background patterns" value={value} onChange={onChange} options={PATTERNS.map((p) => ({ value: p, label: PATTERN_NAMES[p] }))} />
    </div>
  )
}

/** Light, Dark or System. `plain`: names alone, for a row of a list (the phones' More page). */
export function ModeControl({ mode, now, onChange, plain = false }: { mode: Mode; now?: ResolvedMode; onChange: (m: Mode) => void; plain?: boolean }) {
  return (
    <div className="appearance-row">
      <SegmentedControl
        label="Mode"
        value={mode}
        onChange={onChange}
        compact={plain}
        options={MODES.map((m) => ({ value: m, label: MODE_NAMES[m], icon: plain ? undefined : <ModeIcon mode={m} /> }))}
      />
      {!plain && (
        <span className="tiny muted mode-now" aria-live="polite">
          {mode === 'system' ? `Your system is ${now} now` : ' '}
        </span>
      )}
    </div>
  )
}

const STATES = ['new', 'learning', 'review', 'mastered']
/** A theme's variant as a tiny review card: hanzi, keyword, pinyin, the accent bar, the state ramp (New an outline, as in
 *  the legends) and the rating colours. */
function ThemeCard({ id, variant, checked, onSelect }: { id: string; variant: ResolvedMode; checked: boolean; onSelect: () => void }) {
  const t = THEMES.find((x) => x.id === id)!
  return (
    <label className={`theme-card${checked ? ' is-chosen' : ''}`}>
      <input type="radio" className="sr-only" name={`${variant}-theme`} value={id} checked={checked} onChange={onSelect} />
      <span className="theme-swatch" data-theme={id} data-mode={variant} aria-hidden="true">
        <span className="tc-card">
          <span className="tc-hanzi" lang="zh-CN">
            绿
          </span>
          <span className="tc-text">
            <span className="tc-keyword">green</span>
            <span className="tc-pinyin">lǜ</span>
          </span>
        </span>
        <span className="tc-accent" />
        <span className="tc-rates">
          {STATES.map((s) => (
            <span key={s} className={`tc-state w-${s}`} />
          ))}
        </span>
        <span className="tc-rates">
          {RATINGS.map((r) => (
            <span key={r} className={`tc-rate rate-${r}`} />
          ))}
        </span>
      </span>
      <span className={checked ? 'theme-name chosen-mark' : 'theme-name'}>
        {checked && <Icon name="check" size={14} />}
        <span>
          {t.name}
          {t.hanzi && (
            <span className="theme-hanzi" lang="zh-CN">
              {' '}
              {t.hanzi}
            </span>
          )}
        </span>
      </span>
    </label>
  )
}

function ThemeGrid({ variant, value, onChange }: { variant: ResolvedMode; value: string; onChange: (id: string) => void }) {
  return (
    <div className="theme-grid" role="radiogroup" aria-label={`${variant === 'light' ? 'Light' : 'Dark'} theme`}>
      {THEMES.map((t) => (
        <ThemeCard key={t.id} id={t.id} variant={variant} checked={value === t.id} onSelect={() => onChange(t.id)} />
      ))}
    </div>
  )
}

/** Each option is written in its own font (the attribute sets --font-ui / --font-scene on that line only). */
function FontPicker({ kind, value, uiFont, onChange }: { kind: 'ui' | 'scene'; value: string; uiFont: string; onChange: (id: string) => void }) {
  const fonts = kind === 'ui' ? UI_FONTS : SCENE_FONTS
  return (
    <div className="font-picker" role="radiogroup" aria-label={kind === 'ui' ? 'UI font' : 'Scene font'}>
      {fonts.map((f) => (
        <label key={f.id} className={`font-option${value === f.id ? ' on' : ''}`}>
          <input type="radio" name={`${kind}-font`} value={f.id} checked={value === f.id} onChange={() => onChange(f.id)} />
          <span
            className={kind === 'ui' ? 'font-sample' : 'font-sample scene'}
            data-ui-font={kind === 'ui' ? f.id : uiFont}
            data-scene-font={kind === 'scene' ? f.id : undefined}
          >
            <span>{f.id === 'same' ? `Same as the UI font (${UI_FONTS.find((u) => u.id === uiFont)?.name ?? 'UI font'})` : f.name}</span>
            {kind === 'ui' && <span className="font-sample-text">Review lǜ, nǚ, zhōngwén</span>}
          </span>
        </label>
      ))}
    </div>
  )
}

/** `withMode`: false on a phone, where the mode has its row on the More page. */
export default function AppearanceSettings({ withMode = true }: { withMode?: boolean }) {
  const { settings, appearance, resolvedMode, setAppearance } = useSettings()
  const L = useLabels()
  const dark = usePrefersDark()
  const [err, setErr] = useState('')
  const sayFailed = useSayFailed(setErr)
  const set = (patch: Partial<Appearance>) => {
    setErr('')
    setAppearance(patch).catch((e) => sayFailed(e, (why) => failed.settings(settings, appearancePatch(patch), L, why)))
  }
  return (
    <section className="card-block appearance">
      <h2>Appearance</h2>
      {withMode && <h3 data-setting="mode">Mode</h3>}
      {withMode && <ModeControl mode={appearance.mode} now={resolve('system', dark)} onChange={(mode) => set({ mode })} />}
      <h3 data-setting="light-theme">Light theme</h3>
      <ThemeGrid variant="light" value={appearance.lightTheme} onChange={(lightTheme) => set({ lightTheme })} />
      <h3 data-setting="dark-theme">Dark theme</h3>
      <ThemeGrid variant="dark" value={appearance.darkTheme} onChange={(darkTheme) => set({ darkTheme })} />
      <h3 data-setting="patterns">Background patterns</h3>
      <p className="tiny muted measure">
        Each theme's quiet motif in the sidebar, the top bands and empty states; never behind cards, lists or text you read. Subtle is half as strong. Off when
        your system asks for more contrast.
      </p>
      <PatternControl value={appearance.patterns} onChange={(patterns) => set({ patterns })} />
      <div className="two-col font-pickers">
        <div>
          <h3 data-setting="ui-font">UI font</h3>
          <p className="tiny muted font-hint">Menus, buttons, keywords and pinyin: everything except the scenes.</p>
          <FontPicker kind="ui" value={appearance.uiFont} uiFont={appearance.uiFont} onChange={(uiFont) => set({ uiFont })} />
        </div>
        <div>
          <h3 data-setting="scene-font">Scene font</h3>
          <p className="tiny muted font-hint">The story of a character's scene, shown on the answer side of its cards.</p>
          <FontPicker kind="scene" value={appearance.sceneFont} uiFont={appearance.uiFont} onChange={(sceneFont) => set({ sceneFont })} />
        </div>
      </div>
      <p className="tiny muted measure">Chinese characters always use your system's Chinese font.</p>
      {err && <p className="error">{err}</p>}
      <CardPreview appearance={appearance} now={resolvedMode} />
    </section>
  )
}
