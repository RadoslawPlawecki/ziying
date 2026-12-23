/* Settings → Appearance, top to bottom: the mode (Light, Dark, System), the light theme, the dark theme, the
   background patterns (On, Subtle, Off), the UI and scene fonts, and a live preview of a review card's answer side. Every choice applies at once and is
   saved on the server. A theme card or the preview shows another variant by setting data-theme / data-mode
   (and the font attributes) on its own box: the theme CSS uses attribute selectors, not :root. */
import { useState } from 'react'
import { useLabels, usePrefersDark, useSettings } from '../settings'
import { MODES, PATTERNS, resolve, type Appearance, type Mode, type Patterns } from '../theme/appearance'
import { SCENE_FONTS, UI_FONTS } from '../theme/fonts'
import { THEMES, type ResolvedMode } from '../theme/themes'
import { ModeIcon } from './ModeToggle'
import { SlideMark } from './Moving'
import Checkbox from './Checkbox'

const MODE_NAMES: Record<Mode, string> = { light: 'Light', dark: 'Dark', system: 'System' }
const RATINGS = [1, 2, 3, 4] as const
const PATTERN_NAMES: Record<Patterns, string> = { on: 'On', subtle: 'Subtle', off: 'Off' }

/** The theme's background pattern (sidebar, top bands, empty states): on, half as strong, or off. */
function PatternControl({ value, onChange }: { value: Patterns; onChange: (p: Patterns) => void }) {
  return (
    <div className="appearance-row">
      <div className="segmented" role="radiogroup" aria-label="Background patterns">
        {PATTERNS.map((p) => (
          <label key={p} className={`segment${value === p ? ' on' : ''}`}>
            {value === p && <SlideMark group="seg-patterns" />}
            <input type="radio" className="sr-only" name="background-patterns" value={p} checked={value === p} onChange={() => onChange(p)} />
            {PATTERN_NAMES[p]}
          </label>
        ))}
      </div>
    </div>
  )
}

/** Light, Dark or System. `plain`: names alone, for a row of a list (the phones' More page). */
export function ModeControl({ mode, now, onChange, plain = false }: { mode: Mode; now?: ResolvedMode; onChange: (m: Mode) => void; plain?: boolean }) {
  return (
    <div className="appearance-row">
      <div className="segmented" role="radiogroup" aria-label="Mode">
        {MODES.map((m) => (
          <label key={m} className={`segment${mode === m ? ' on' : ''}`}>
            {mode === m && <SlideMark group="seg-mode" />}
            <input type="radio" className="sr-only" name="appearance-mode" value={m} checked={mode === m} onChange={() => onChange(m)} />
            {!plain && <ModeIcon mode={m} />}{MODE_NAMES[m]}
          </label>
        ))}
      </div>
      {!plain && <span className="tiny muted mode-now" aria-live="polite">{mode === 'system' ? `Your system is ${now} now` : ' '}</span>}
    </div>
  )
}

/** A theme's variant as a tiny review card: hanzi, keyword, pinyin, the accent bar and the rating colours. */
function ThemeCard({ id, variant, checked, onSelect }: { id: string; variant: ResolvedMode; checked: boolean; onSelect: () => void }) {
  const t = THEMES.find((x) => x.id === id)!
  return (
    <label className={`theme-card${checked ? ' on' : ''}`}>
      <input type="radio" className="sr-only" name={`${variant}-theme`} value={id} checked={checked} onChange={onSelect} />
      <span className="theme-swatch" data-theme={id} data-mode={variant} aria-hidden="true">
        <span className="tc-card">
          <span className="tc-hanzi" lang="zh-CN">绿</span>
          <span className="tc-text"><span className="tc-keyword">Green</span><span className="tc-pinyin">lǜ</span></span>
        </span>
        <span className="tc-accent" />
        <span className="tc-rates">{RATINGS.map((r) => <span key={r} className={`tc-rate rate-${r}`} />)}</span>
      </span>
      <span className="theme-name">{t.name}{t.hanzi && <span className="theme-hanzi" lang="zh-CN"> {t.hanzi}</span>}</span>
    </label>
  )
}

function ThemeGrid({ variant, value, onChange }: { variant: ResolvedMode; value: string; onChange: (id: string) => void }) {
  return (
    <div className="theme-grid" role="radiogroup" aria-label={`${variant === 'light' ? 'Light' : 'Dark'} theme`}>
      {THEMES.map((t) => <ThemeCard key={t.id} id={t.id} variant={variant} checked={value === t.id} onSelect={() => onChange(t.id)} />)}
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
          <span className={kind === 'ui' ? 'font-sample' : 'font-sample scene'} data-ui-font={kind === 'ui' ? f.id : uiFont}
                data-scene-font={kind === 'scene' ? f.id : undefined}>
            {f.id === 'same' ? `Same as the UI font (${UI_FONTS.find((u) => u.id === uiFont)?.name ?? 'UI font'})` : f.name}
            {kind === 'ui' && <span className="font-sample-text">Review lǜ, nǚ, zhōngwén</span>}
          </span>
        </label>
      ))}
    </div>
  )
}

/** A review card's answer side in the current settings; the switch shows the other mode without changing it. */
export function AppearancePreview({ appearance, now }: { appearance: Appearance; now: ResolvedMode }) {
  const L = useLabels()
  const [other, setOther] = useState(false)
  const mode: ResolvedMode = other ? (now === 'dark' ? 'light' : 'dark') : now
  return (
    <div className="appearance-preview" data-theme={mode === 'dark' ? appearance.darkTheme : appearance.lightTheme} data-mode={mode}
         data-ui-font={appearance.uiFont} data-scene-font={appearance.sceneFont}>
      <div className="preview-head">
        <span className="field-label">Preview</span>
        <Checkbox checked={other} onChange={setOther}>Show {now === 'dark' ? 'light' : 'dark'} mode</Checkbox>
      </div>
      <div className="card-layout preview-card" aria-label="Preview of a review card">
        <div className="card-type">{L.kind('scene_read')}</div>
        <div className="char-header">
          <div className="glyph-slot preview-slot">
            <svg className="slot-grid" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <line x1="0" y1="50" x2="100" y2="50" /><line x1="50" y1="0" x2="50" y2="100" />
              <line x1="0" y1="0" x2="100" y2="100" /><line x1="100" y1="0" x2="0" y2="100" />
            </svg>
            <span className="slot-char" lang="zh-CN">绿</span>
          </div>
          <div className="char-text">
            <div className="ch-title">Green</div>
            <div className="ch-sub">lǜ</div>
          </div>
        </div>
        <div className="preview-chips">
          <span className="chip cat-chip cat-guest">{L.t('guest')}: l- Lisa</span>
          <span className="chip cat-chip cat-place">{L.t('place')}: -ü the garden</span>
          <span className="chip cat-chip cat-object">{L.t('object')}: 纟 silk</span>
        </div>
        <div className="scene-panel">Lisa waits in the garden, winding green silk thread around her fingers.</div>
        <p className="preview-sample parts"><span>Il1 0O</span><span>ǖ ǘ ǚ ǜ</span><a href="#/settings" onClick={(e) => e.preventDefault()}>a link</a></p>
        <div className="rating-buttons">
          {RATINGS.map((r) => (
            <span key={r} className={`rate rate-${r}`}>
              <span className="rate-label">{L.rating(r)}</span>
              <span className="rate-interval">{['1m', '10m', '1d', '4d'][r - 1]}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

/** `withMode`: false on a phone, where the mode has its row on the More page. */
export default function AppearanceSettings({ withMode = true }: { withMode?: boolean }) {
  const { appearance, resolvedMode, setAppearance } = useSettings()
  const dark = usePrefersDark()
  const [err, setErr] = useState('')
  const set = (patch: Partial<Appearance>) => { setErr(''); setAppearance(patch).catch((e) => setErr((e as Error).message)) }
  return (
    <section className="card-block appearance">
      <h2>Appearance</h2>
      {withMode && <h3 data-setting="mode">Mode</h3>}
      {withMode && <ModeControl mode={appearance.mode} now={resolve('system', dark)} onChange={(mode) => set({ mode })} />}
      <h3 data-setting="light-theme">Light theme</h3>
      <p className="tiny muted">Used whenever the app is light.</p>
      <ThemeGrid variant="light" value={appearance.lightTheme} onChange={(lightTheme) => set({ lightTheme })} />
      <h3 data-setting="dark-theme">Dark theme</h3>
      <p className="tiny muted">Used whenever the app is dark.</p>
      <ThemeGrid variant="dark" value={appearance.darkTheme} onChange={(darkTheme) => set({ darkTheme })} />
      <h3 data-setting="patterns">Background patterns</h3>
      <p className="tiny muted">
        Each theme's quiet motif in the sidebar, the top bands and empty states; never behind cards, lists or text
        you read. Subtle is half as strong. Off when your system asks for more contrast.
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
      <p className="tiny muted">Chinese characters always use your system's Chinese font.</p>
      {err && <p className="error">{err}</p>}
      <AppearancePreview appearance={appearance} now={resolvedMode} />
    </section>
  )
}
