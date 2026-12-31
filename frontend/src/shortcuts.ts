/* Every keyboard shortcut, once: its key, what it does and where (its group). The handlers ask `matches()`, the key
   caps and the shortcuts sheet (`?`) read the same entries, so what the sheet lists is what the keys do. The G keys
   come from the pages in nav.ts. */
import { KEY_SUBMIT, KEY_SUBMIT_ANOTHER } from './keys'
import type { NavItem } from './nav'

export type ShortcutGroup = 'Navigation' | 'Lists' | 'Review' | 'Dialogs'
export const SHORTCUT_GROUPS: ShortcutGroup[] = ['Navigation', 'Lists', 'Review', 'Dialogs']

/** One key: `key` as KeyboardEvent.key (letters lower case), with Ctrl/Cmd (`mod`) or Shift when they are part of it. */
export interface Combo {
  key: string
  mod?: boolean
  shift?: boolean
}

export interface Shortcut {
  group: ShortcutGroup
  /** what it does, as the sheet says it */
  label: string
  /** the keys that do it; any one of them */
  combos: Combo[]
  /** the caps shown for it, when they are not the combos' own (a range such as 1–4) */
  caps?: string[]
}

const mac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)
const MOD = mac ? '⌘' : 'Ctrl'

export const SHORTCUTS = {
  search: { group: 'Navigation', label: 'Search and actions', combos: [{ key: '/' }, { key: 'k', mod: true }] },
  sidebar: { group: 'Navigation', label: 'Fold or unfold the sidebar', combos: [{ key: '[' }] },
  shortcuts: { group: 'Navigation', label: 'Keyboard shortcuts', combos: [{ key: '?', shift: true }] },
  goPrefix: { group: 'Navigation', label: 'Go to a page: G, then its letter', combos: [{ key: 'g' }] },
  undoToast: { group: 'Navigation', label: 'Undo what the message reports', combos: [{ key: 'z', mod: true }] },

  listDown: { group: 'Lists', label: 'Next row', combos: [{ key: 'j' }] },
  listUp: { group: 'Lists', label: 'Previous row', combos: [{ key: 'k' }] },
  listOpen: { group: 'Lists', label: 'Open the row', combos: [{ key: 'Enter' }] },
  listNew: { group: 'Lists', label: 'New item', combos: [{ key: 'n' }] },
  listPlay: { group: 'Lists', label: 'Play the recording (Characters)', combos: [{ key: 'p' }] },
  listHistory: { group: 'Lists', label: 'History of the row', combos: [{ key: 'h' }] },
  peekEdit: { group: 'Lists', label: 'Edit what the side panel shows', combos: [{ key: 'e' }] },
  levelReview: { group: 'Lists', label: 'Review the level (Levels)', combos: [{ key: 'r' }] },

  reveal: { group: 'Review', label: 'Show the answer', combos: [{ key: 'Enter' }] },
  rate: { group: 'Review', label: 'Rate: Incorrect, Too hard, Good, Too easy', combos: ['1', '2', '3', '4'].map((key) => ({ key })), caps: ['1–4'] },
  rateGood: { group: 'Review', label: 'Rate Good', combos: [{ key: 'Enter' }] },
  clearPad: { group: 'Review', label: 'Clear the drawing, before the answer', combos: [{ key: 'c' }] },
  drawMode: { group: 'Review', label: 'Guided or free drawing, for this card', combos: [{ key: 'd' }] },
  play: { group: 'Review', label: 'Play the recording', combos: [{ key: 'p' }] },
  replay: { group: 'Review', label: 'Replay the strokes', combos: [{ key: ' ' }] },
  edit: { group: 'Review', label: 'Edit the card\u2019s item', combos: [{ key: 'e' }] },
  undo: { group: 'Review', label: 'Undo the last rating', combos: [{ key: 'z', mod: true }] },
  neverShow: { group: 'Review', label: 'Never show the card again', combos: [{ key: 's', mod: true }] },
  end: { group: 'Review', label: 'End the session', combos: [{ key: 'Escape' }] },

  close: { group: 'Dialogs', label: 'Close, or go back from a form', combos: [{ key: 'Escape' }] },
  historyNext: { group: 'Dialogs', label: 'Next card, in a history', combos: [{ key: 'ArrowRight' }], caps: ['→'] },
  historyPrevious: { group: 'Dialogs', label: 'Previous card, in a history', combos: [{ key: 'ArrowLeft' }], caps: ['←'] },
  historyKind: { group: 'Dialogs', label: 'Read or write, on their switch', combos: [{ key: 'ArrowRight' }, { key: 'ArrowLeft' }], caps: ['←', '→'] },
  historyOlder: { group: 'Dialogs', label: 'Next page of answers', combos: [{ key: 'PageDown' }], caps: ['Page Down'] },
  historyNewer: { group: 'Dialogs', label: 'Previous page of answers', combos: [{ key: 'PageUp' }], caps: ['Page Up'] },
  submit: { group: 'Dialogs', label: 'Save or confirm', combos: [{ key: 'Enter', mod: true }], caps: [KEY_SUBMIT] },
  submitAnother: { group: 'Dialogs', label: 'Save and add another', combos: [{ key: 'Enter', mod: true, shift: true }], caps: [KEY_SUBMIT_ANOTHER] },
  sceneBold: { group: 'Dialogs', label: 'Bold (Scene field)', combos: [{ key: 'b', mod: true }] },
  sceneItalic: { group: 'Dialogs', label: 'Italic (Scene field)', combos: [{ key: 'i', mod: true }] },
} satisfies Record<string, Shortcut>

export type ShortcutId = keyof typeof SHORTCUTS

/** The tooltip of every panel's, dialog's and sheet's close button: the key named after the action, with no cap
 *  on the button itself (an en space between them, which a tooltip does not collapse). */
export const CLOSE_TITLE = 'Close\u2002Esc'

/** True when the key event is one of the shortcut's keys, with no other modifier (Alt never). Letters match in
 *  either case; Shift counts only where the combo names it (or the key is a symbol typed with it, as ?). */
export function matches(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>, id: ShortcutId): boolean {
  if (e.altKey) return false
  const mod = e.ctrlKey || e.metaKey
  return (SHORTCUTS[id].combos as Combo[]).some((c) => {
    const letter = /^[a-z]$/.test(c.key)
    const key = letter ? e.key.toLowerCase() === c.key : e.key === c.key
    if (!key || mod !== !!c.mod) return false
    if (letter || c.key === 'Enter') return e.shiftKey === !!c.shift
    return true
  })
}

/** How a combo is written on a key cap. */
export function capOf(c: Combo): string {
  const name = c.key === ' ' ? 'Space' : c.key === 'Escape' ? 'Esc' : c.key === 'Enter' ? 'Enter' : c.key.length === 1 ? c.key.toUpperCase() : c.key
  if (c.key === '?') return '?'
  return [c.mod ? MOD : null, c.shift ? 'Shift' : null, name].filter(Boolean).join('+')
}

/** The caps of a shortcut: its own, or one per combo. */
export function capsOf(id: ShortcutId): string[] {
  const s: Shortcut = SHORTCUTS[id]
  return s.caps ?? s.combos.map(capOf)
}

/** The sheet's rows, group by group: the registry, with the pages' G keys after the G entry. */
export function shortcutSheet(pages: Pick<NavItem, 'label' | 'key'>[]): { group: ShortcutGroup; rows: { label: string; caps: string[] }[] }[] {
  return SHORTCUT_GROUPS.map((group) => ({
    group,
    rows: (Object.keys(SHORTCUTS) as ShortcutId[])
      .filter((id) => SHORTCUTS[id].group === group)
      .flatMap((id) => {
        const row = { label: SHORTCUTS[id].label, caps: capsOf(id) }
        if (id !== 'goPrefix') return [row]
        return pages.map((p) => ({ label: `Go to ${p.label}`, caps: [`G ${p.key.toUpperCase()}`] }))
      }),
  }))
}
