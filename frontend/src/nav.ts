/* The app's places: sidebar items, their G-shortcuts, the document titles and the data each page opens with. */
import { api } from './api'
import type { IconName } from './components/Icon'

export type LibraryKind = 'characters' | 'words' | 'guests' | 'places' | 'objects'
export const LIBRARY: LibraryKind[] = ['characters', 'words', 'guests', 'places', 'objects']

export interface NavItem {
  id: string; href: string; icon: IconName; label: string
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
  if (path.startsWith('/import')) return 'import'
  if (path.startsWith('/settings')) return 'settings'
  return ''
}

/** The name of the page at an address: its sidebar item, or its own title where it has none. */
export function pageName(address: string, t: (k: string) => string): string {
  const path = address.split('?')[0]
  if (path.startsWith('/summary')) return 'Session summary'
  const id = activeItem(path)
  return id === 'attention' ? 'Needs attention' : navItems(t).find((n) => n.id === id)?.label ?? 'Dashboard'
}

/** "Characters, Zìyǐng"; the dashboard is "Zìyǐng 字影". */
export function documentTitle(path: string, t: (k: string) => string): string {
  const id = activeItem(path)
  if (id === 'dashboard' && path === '/') return 'Zìyǐng 字影'
  const named: Record<string, string> = {
    review: 'Review', attention: 'Needs attention', dashboard: 'Session summary',
    ...Object.fromEntries(navItems(t).map((n) => [n.id, n.label])),
  }
  if (path === '/settings/licences') return 'Sources and licences – Zìyǐng'
  return named[id] ? `${named[id]} – Zìyǐng` : 'Zìyǐng 字影'
}

/** The GET requests a page makes when it opens (the same URLs, so the cache in api.ts serves them). */
export function routeData(path: string): string[] {
  const p = path.split('?')[0]
  const lists = { guests: '/api/content/guests', places: '/api/content/places', objects: '/api/content/objects' }
  if (p === '/') return ['/api/dashboard', '/api/sessions']
  if (p === '/levels') return ['/api/levels', '/api/content/characters', '/api/content/words']
  if (p === '/library/characters') return ['/api/content/characters', lists.guests, lists.places, lists.objects]
  if (p === '/library/words') return ['/api/content/words']
  if (p === '/library/guests') return [lists.guests]
  if (p === '/library/places') return [lists.places]
  if (p === '/library/objects') return [lists.objects]
  if (p === '/attention') return ['/api/needs-attention']
  if (p === '/import') return ['/api/backups']
  if (p === '/settings') return ['/api/settings', '/api/resources', '/api/progress']
  return []
}

/** Load a page's data ahead of opening it; resolves when it is there (or failed: the page shows the error). */
export function prefetchRoute(path: string): Promise<void> {
  return Promise.all(routeData(path).map((u) => api.get(u).catch(() => null))).then(() => undefined)
}
