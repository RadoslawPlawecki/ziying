import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { BACK } from './connection'
import { api, type AppSettings, type GuestCategory, type Kind, type Rating, type SettingsResponse } from './api'
import { apply, DARK_QUERY, DEFAULT_APPEARANCE, prefersDark, remember, remembered, type Appearance } from './theme/appearance'
import { applyBrowserBar, applyFavicon } from './theme/css'
import type { ResolvedMode } from './theme/themes'

/** The default (Memory palace) labels, used until the settings have loaded. */
export const DEFAULT_LABELS: Record<string, string> = {
  guest: 'Guest',
  guests: 'Guests',
  place: 'Place',
  places: 'Places',
  spot: 'Spot',
  spots: 'Spots',
  object: 'Object',
  objects: 'Objects',
  scene: 'Scene',
  scenes: 'Scenes',
  word: 'Word',
  words: 'Words',
  review_guest: 'Guest review',
  review_place: 'Place review',
  review_object: 'Object review',
  review_scene_read: 'Scene (read)',
  review_scene_write: 'Scene (write)',
  review_word_read: 'Word review',
  rating_1: 'Incorrect',
  rating_2: 'Too hard',
  rating_3: 'Good',
  rating_4: 'Too easy',
}

interface SettingsCtx {
  data: SettingsResponse | null
  settings: AppSettings | null
  labels: Record<string, string>
  /** the user's own guest categories, in their order */
  categories: GuestCategory[]
  /** the whole list as a change to it answered */
  setCategories: (list: GuestCategory[]) => void
  reload: () => Promise<void>
  /** Save a partial settings change and apply it at once (appearance, labels…). */
  save: (patch: Partial<AppSettings>) => Promise<SettingsResponse>
  /** The appearance in effect (server settings once loaded, else the copy from the last start). */
  appearance: Appearance
  resolvedMode: ResolvedMode
  /** Change the appearance: applied at once, then saved on the server. */
  setAppearance: (patch: Partial<Appearance>) => Promise<void>
}

const Ctx = createContext<SettingsCtx>({
  data: null,
  settings: null,
  labels: DEFAULT_LABELS,
  categories: [],
  setCategories: () => {},
  reload: async () => {},
  save: async () => {
    throw new Error('no settings provider')
  },
  appearance: DEFAULT_APPEARANCE,
  resolvedMode: 'light',
  setAppearance: async () => {},
})

const NONE: GuestCategory[] = []

export const useSettings = () => useContext(Ctx)

export interface Labels {
  /** A label by key: t('guest') -> "Guest", t('places') -> "Places". */
  t: (key: string) => string
  /** Lower-case form for use inside a sentence: "Create guest…". */
  lc: (key: string) => string
  /** Two terms as one label, both with a capital, also a renamed one: "Place & Spot". A sentence says "the place and the spot". */
  pair: (a: string, b: string) => string
  kind: (k: Kind) => string
  rating: (r: Rating) => string
  /** The plural label of a kind's item type: guest -> "Guests", scene_read -> "Scenes". */
  all: Record<string, string>
}

/** Every visible vocabulary term comes from here; nothing hard-codes these words. */
export function useLabels(): Labels {
  const { labels } = useSettings()
  return useMemo(() => makeLabels(labels), [labels])
}
export function makeLabels(labels: Record<string, string>): Labels {
  const t = (key: string) => labels[key] ?? DEFAULT_LABELS[key] ?? key
  // lower-case only the first letter of each word that is not an acronym
  const lc = (key: string) => t(key).replace(/\b([A-Z])([a-z])/g, (_, a: string, b: string) => a.toLowerCase() + b)
  const capital = (key: string) => t(key).replace(/^\S/u, (c) => c.toLocaleUpperCase())
  const pair = (a: string, b: string) => `${capital(a)} & ${capital(b)}`
  return { t, lc, pair, kind: (k: Kind) => t(`review_${k}`), rating: (r: Rating) => t(`rating_${r}`), all: labels }
}

/** The appearance part of the server settings. */
export const appearanceOf = (s: AppSettings): Appearance => ({
  mode: s.appearance_mode,
  lightTheme: s.light_theme,
  darkTheme: s.dark_theme,
  uiFont: s.ui_font,
  sceneFont: s.scene_font,
  patterns: s.background_patterns,
})

/** The setting each part of the appearance is saved as. */
const KEYS: Record<keyof Appearance, keyof AppSettings> = {
  mode: 'appearance_mode',
  lightTheme: 'light_theme',
  darkTheme: 'dark_theme',
  uiFont: 'ui_font',
  sceneFont: 'scene_font',
  patterns: 'background_patterns',
}

/** A change to the appearance as the settings it is saved as. */
export const appearancePatch = (patch: Partial<Appearance>) =>
  Object.fromEntries((Object.keys(patch) as (keyof Appearance)[]).map((k) => [KEYS[k], patch[k]])) as Partial<AppSettings>

/** Follows the OS light/dark preference live. */
export function usePrefersDark() {
  const [dark, setDark] = useState(prefersDark)
  useEffect(() => {
    const mq = window.matchMedia?.(DARK_QUERY)
    if (!mq) return
    const on = () => setDark(mq.matches)
    on()
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  return dark
}

export function SettingsProvider({ children, initial = null }: { children: ReactNode; initial?: SettingsResponse | null }) {
  const [data, setData] = useState<SettingsResponse | null>(initial)

  const reload = useCallback(async () => {
    setData(await api.get<SettingsResponse>('/api/settings'))
  }, [])
  useEffect(() => {
    if (!initial) reload().catch(() => {})
  }, [reload, initial])
  useEffect(() => {
    // the server is back: the settings, if they never came
    if (data) return
    const on = () => {
      reload().catch(() => {})
    }
    window.addEventListener(BACK, on)
    return () => window.removeEventListener(BACK, on)
  }, [data, reload])

  // the appearance: the server's once loaded (then kept for the next start), until then the remembered copy
  // the inline script in index.html already applied before first paint
  const dark = usePrefersDark()
  const [local, setLocal] = useState<Partial<Appearance> | null>(null)
  const wanted = useMemo<Partial<Appearance> | null>(() => local ?? (data?.settings ? appearanceOf(data.settings) : remembered()), [local, data])
  const { appearance, resolvedMode } = useMemo(() => apply(wanted, dark), [wanted, dark])
  useLayoutEffect(() => {
    const r = apply(appearance, dark, document.documentElement)
    const theme = r.resolvedMode === 'dark' ? r.appearance.darkTheme : r.appearance.lightTheme
    applyFavicon(theme, r.resolvedMode)
    applyBrowserBar(theme, r.resolvedMode)
  }, [appearance, dark])
  useEffect(() => {
    if (data?.settings || local) remember(appearance)
  }, [appearance, data, local])

  const save = useCallback(async (patch: Partial<AppSettings>) => {
    const res = await api.put<SettingsResponse>('/api/settings', patch)
    setData((d) => ({ ...(d ?? {}), ...res }))
    return res
  }, [])

  const setAppearance = useCallback(
    async (patch: Partial<Appearance>) => {
      const next = { ...appearance, ...patch }
      setLocal(next) // at once, before the server answers
      try {
        await save(appearancePatch(patch))
      } finally {
        setLocal(null) // from now on the saved settings (or, if saving failed, the previous ones)
      }
    },
    [appearance, save],
  )

  const setCategories = useCallback((guest_categories: GuestCategory[]) => setData((d) => (d ? { ...d, guest_categories } : d)), [])
  const labels = data?.labels?.labels ?? DEFAULT_LABELS

  return (
    <Ctx.Provider
      value={{
        data,
        settings: data?.settings ?? null,
        labels,
        categories: data?.guest_categories ?? NONE,
        setCategories,
        reload,
        save,
        appearance,
        resolvedMode,
        setAppearance,
      }}
    >
      {children}
    </Ctx.Provider>
  )
}
