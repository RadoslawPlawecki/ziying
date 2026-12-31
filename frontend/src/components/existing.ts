/* What the user already has under a key that must be unique: a character's hanzi, a word, a guest's initial, a place's final, an
   object's glyph. Asked while it is typed, before anything is filled in; the forms show it as a card (ExistingCard.tsx) and wait. */
import { useEffect, useState } from 'react'
import { api } from '../api'
import { shakeField } from './invalidFields'

export type ExistingEntity = 'characters' | 'words' | 'guests' | 'places' | 'objects'
export interface Existing {
  id: number
  key: string
  name: string | null
  pinyin?: string | null
  level: number | null
  category?: string | null
  category_id?: number | null
}

const look = (entity: ExistingEntity, key: string) =>
  key
    ? api
        .fresh<{ item: Existing | null }>(`/api/existing?entity=${entity}&key=${encodeURIComponent(key)}`)
        .then((r) => r?.item ?? null)
        .catch(() => null)
    : Promise.resolve(null)

export interface ExistingState {
  /** the one that has this key already (never the item being edited) */
  item: Existing | null
  /** the answer for this key is here; without the server's answer the form goes on as if there were none */
  known: boolean
  /** ask again now: the server refused the key on Save, or a field that saves itself is about to */
  check: (key?: string) => Promise<Existing | null>
}

/** `key`: as it would be saved, '' for nothing to ask; `own`: the id of the item being edited. */
export function useExisting(entity: ExistingEntity, key: string, own: number | null = null): ExistingState {
  const [found, setFound] = useState<{ key: string; item: Existing | null } | null>(null)
  const [asked, setAsked] = useState(key)
  if (asked !== key) {
    setAsked(key)
    setFound(null)
  } // before anything is drawn: the card of the key before goes at once
  useEffect(() => {
    if (!key) return
    let live = true
    void look(entity, key).then((item) => {
      if (live) setFound({ key, item })
    })
    return () => {
      live = false
    }
  }, [entity, key])
  const others = (x: Existing | null | undefined) => (x && x.id !== own ? x : null)
  const here = asked === key && found?.key === key ? found : null
  return {
    item: others(here?.item),
    known: !key || !!here,
    check: async (k = key) => {
      const item = await look(entity, k)
      setFound({ key: k, item })
      return others(item)
    },
  }
}

/** Save was pressed on a key that is taken: its field comes into view, shakes once and takes the focus. */
export function goToKey(input: HTMLElement | null | undefined) {
  if (!input) return
  input.scrollIntoView?.({ block: 'center' })
  input.focus({ preventScroll: true })
  shakeField(input.closest<HTMLElement>('.field') ?? input)
}

/** Where an item opens. */
export const existingHref = (entity: ExistingEntity, id: number) =>
  entity === 'guests' || entity === 'objects' ? `/library/${entity}?open=${id}` : `/${entity}/${id}`
