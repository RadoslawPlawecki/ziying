/* The app's places: sidebar items, their G-shortcuts, the document titles and the data each page opens with. */
import { api } from './api'
import { hskLevelsOf, missingUrl } from './hsk'
import type { IconName } from './components/Icon'

export type LibraryKind = 'characters' | 'words' | 'guests' | 'places' | 'objects'
export const LIBRARY: LibraryKind[] = ['characters', 'words', 'guests', 'places', 'objects']

export interface NavItem {
  id: string
  href: string
  icon: IconName
  label: string
  /** the key after G (G then D: Dashboard) */
  key: string
  library?: LibraryKind
}

/** Labels of the library come from the user's label set, so they are passed in. */
export function navItems(t: (k: string) => string): NavItem[] {
  return [
    { id: 'dashboard', href: '/', icon: 'dashboard', label: 'Dashboard', key: 'd' },
    { id: 'review', href: '/review?mode=due', icon: 'review', label: 'Review', key: 'r' },
    { id: 'levels', href: '/levels', icon: 'levels', label: 'Levels', key: 'l' },
    { id: 'characters', href: '/library/characters', icon: 'character', label: 'Characters', key: 'c', library: 'characters' },
    { id: 'words', href: '/library/words', icon: 'word', label: t('words'), key: 'w', library: 'words' },
    { id: 'guests', href: '/library/guests', icon: 'guest', label: t('guests'), key: 'u', library: 'guests' },
    { id: 'places', href: '/library/places', icon: 'place', label: t('places'), key: 'p', library: 'places' },
    { id: 'objects', href: '/library/objects', icon: 'object', label: t('objects'), key: 'o', library: 'objects' },
    { id: 'import', href: '/import', icon: 'import', label: 'Import and backup', key: 'i' },
    { id: 'settings', href: '/settings', icon: 'settings', label: 'Settings', key: 's' },
  ]
}

/** The More page of phones, the root of the settings (pages/More.tsx). */
export const MORE = '/more'
/** The versions and what each changed (pages/WhatsNew.tsx), opened from the sidebar's last row and More. */
export const WHATS_NEW = '/whats-new'
/** How deep a page lies under More on a phone: 0 is More itself (Settings with no section asked for is More too, and
 *  so is its Mode, a row there), 1 a page it opens; null for a page elsewhere. Going deeper slides one way, back the other. */
export function moreDepth(path: string, params: URLSearchParams): number | null {
  if (path === MORE) return 0
  if (path === '/settings') return params.get('section') || (params.get('field') ?? 'mode') !== 'mode' ? 1 : 0
  if (path === '/settings/licences') return 2
  return path === '/import' || path === '/attention' || path === WHATS_NEW ? 1 : null
}

/** Old addresses (the Cards tabs) → the library. The query is kept, so filtered links still work. */
export function redirectOf(path: string): string | null {
  if (path === '/cards') return '/library/characters'
  const m = /^\/(characters|words|guests|places|objects)$/.exec(path)
  return m ? `/library/${m[1]}` : null
}

/** Which sidebar item a path belongs to (editors belong to their library list). */
export function activeItem(path: string): string {
  if (path === '/' || path.startsWith('/summary')) return 'dashboard'
  if (path.startsWith('/review')) return 'review'
  if (path.startsWith('/levels')) return 'levels'
  if (path.startsWith('/attention')) return 'attention'
  const lib = /^\/(?:library\/)?(characters|words|guests|places|objects)\b/.exec(path)
  if (lib) return lib[1]
  if (path === WHATS_NEW) return 'whats-new'
  if (path.startsWith('/import')) return 'import'
  if (path.startsWith('/settings') || path === MORE) return 'settings'
  return ''
}

/** The name of the page at an address: its sidebar item, or its own title where it has none. */
export function pageName(address: string, t: (k: string) => string): string {
  const path = address.split('?')[0]
  if (path.startsWith('/summary')) return 'Session summary'
  if (path === MORE) return 'More'
  if (path === WHATS_NEW) return 'What’s new'
  const id = activeItem(path)
  return id === 'attention' ? 'Needs attention' : (navItems(t).find((n) => n.id === id)?.label ?? 'Dashboard')
}

/** "Characters, Zìyǐng"; the dashboard is "Zìyǐng 字影". */
export function documentTitle(path: string, t: (k: string) => string): string {
  const id = activeItem(path)
  if (id === 'dashboard' && path === '/') return 'Zìyǐng 字影'
  const named: Record<string, string> = {
    review: 'Review',
    attention: 'Needs attention',
    dashboard: 'Session summary',
    ...Object.fromEntries(navItems(t).map((n) => [n.id, n.label])),
  }
  if (path === MORE) return 'More – Zìyǐng'
  if (path === WHATS_NEW) return 'What’s new – Zìyǐng'
  if (path === '/settings/licences') return 'Sources and licences – Zìyǐng'
  return named[id] ? `${named[id]} – Zìyǐng` : 'Zìyǐng 字影'
}

/** The GET requests a page makes when it opens (the same URLs, so the cache in api.ts serves them). */
export function routeData(path: string): string[] {
  const p = path.split('?')[0]
  const lists = { guests: '/api/content/guests', places: '/api/content/places', objects: '/api/content/objects' }
  if (p === '/') return ['/api/dashboard', '/api/sessions']
  if (p === '/levels') return ['/api/levels', ...['characters', 'words', 'guests', 'places', 'objects'].map((k) => `/api/content/${k}`)]
  if (p === '/library/characters') {
    const missing = missingUrl(hskLevelsOf(new URLSearchParams(path.split('?')[1] ?? '').get('hsk')))
    return ['/api/content/characters', lists.guests, lists.places, lists.objects, ...(missing ? [missing] : [])]
  }
  if (p === '/library/words') return ['/api/content/words']
  if (p === '/library/guests') return [lists.guests]
  if (p === '/library/places') return [lists.places]
  if (p === '/library/objects') return [lists.objects]
  if (p === '/attention') return ['/api/needs-attention']
  if (p === '/import') return ['/api/backups']
  if (p === '/settings' || p === MORE) return ['/api/settings', '/api/resources', '/api/progress']
  return []
}

/** Load a page's data ahead of opening it; resolves when it is there (or failed: the page shows the error). */
export function prefetchRoute(path: string): Promise<void> {
  return Promise.all(routeData(path).map((u) => api.get(u).catch(() => null))).then(() => undefined)
}
