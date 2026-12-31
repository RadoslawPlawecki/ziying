/* Global shortcuts: G then a letter goes to a page, [ folds the sidebar, / or Ctrl/Cmd+K opens search, ? the
   shortcuts sheet. None of them act while typing in a field, inside a dialog, or during a review. The keys are
   the registry's (shortcuts.ts). */
import { matches } from './shortcuts'

/** True when keys belong to what has focus: a field, an editable area or an open dialog. */
export function typing(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null
  if (el?.closest?.('input, textarea, [role="combobox"], [contenteditable="true"], [contenteditable=""]')) return true
  return !!document.querySelector('[aria-modal="true"]')
}

export interface ShortcutHandlers {
  go: (key: string) => boolean
  toggleSidebar: () => void
  openSearch: () => void
  /** the shortcuts sheet (not on touch screens: the handler decides) */
  openShortcuts?: () => void
  /** no shortcuts at all (the review page) */
  disabled: () => boolean
}

let pendingG = 0
/** True right after G (the next key goes to a page), so a page's own one-letter keys (P, E) stay out of it. */
export const awaitingG = () => pendingG > 0 && Date.now() - pendingG < 1500

/** Installs the shortcuts; returns the cleanup. */
export function installShortcuts(h: ShortcutHandlers): () => void {
  pendingG = 0
  const on = (e: KeyboardEvent) => {
    if (h.disabled() || e.defaultPrevented) return
    const mod = e.ctrlKey || e.metaKey
    if (mod && matches(e, 'search')) {
      if (document.querySelector('[aria-modal="true"]')) return
      e.preventDefault()
      h.openSearch()
      return
    }
    if (mod || e.altKey || typing(e)) return
    if (pendingG && Date.now() - pendingG < 1500) {
      pendingG = 0
      // the letter after G belongs to the sequence even when it goes nowhere: no page's own letter key
      // (N for New, P, E) acts on it
      if (h.go(e.key.toLowerCase()) || /^[a-z]$/i.test(e.key)) e.preventDefault()
      return
    }
    pendingG = 0
    if (matches(e, 'goPrefix')) {
      pendingG = Date.now()
      return
    }
    if (matches(e, 'search')) {
      e.preventDefault()
      h.openSearch()
      return
    }
    if (matches(e, 'shortcuts') && h.openShortcuts) {
      e.preventDefault()
      h.openShortcuts()
      return
    }
    if (matches(e, 'sidebar')) {
      e.preventDefault()
      h.toggleSidebar()
    }
  }
  window.addEventListener('keydown', on)
  return () => {
    window.removeEventListener('keydown', on)
    pendingG = 0
  }
}
