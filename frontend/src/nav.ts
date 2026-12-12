/* The app's places: sidebar items, their G-shortcuts and the document titles, in one list. */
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

/** "Characters · Zìyǐng"; the dashboard is "Zìyǐng 字影". */
export function documentTitle(path: string, t: (k: string) => string): string {
  const id = activeItem(path)
  if (id === 'dashboard' && path === '/') return 'Zìyǐng 字影'
  const named: Record<string, string> = {
    review: 'Review', attention: 'Needs attention', dashboard: 'Session summary',
    ...Object.fromEntries(navItems(t).map((n) => [n.id, n.label])),
  }
  if (path === '/settings/licences') return 'Sources and licences · Zìyǐng'
  return named[id] ? `${named[id]} · Zìyǐng` : 'Zìyǐng 字影'
}
