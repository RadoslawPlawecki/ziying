/* The Scene field's control (inside a Field). The editor (SceneEditor.tsx) and its library load only where the field is; until
   then the scene stands in a box of the same size, as it reads. */
import { lazy, Suspense } from 'react'
import type { Highlight } from '../sceneMarks'
import SceneText from './SceneText'

export interface SceneFieldProps {
  value: string
  onChange: (value: string) => void
  rows?: number
  id?: string
  'aria-describedby'?: string
  /** the names chosen in the form, for the buttons that put one in */
  names: Record<Highlight, string[]>
}
/** The editor could not load (the server stopped meanwhile): the scene as plain text, so the form is not lost. */
const PlainScene = ({ value, onChange, rows = 5, id, 'aria-describedby': by }: SceneFieldProps) => (
  <textarea id={id} aria-describedby={by} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
)
const SceneEditor = lazy(() => import('./SceneEditor').catch(() => ({ default: PlainScene })))

export default function SceneField(props: SceneFieldProps) {
  return (
    <Suspense
      fallback={
        <div className="scene-field" aria-busy="true">
          <div className="scene-tools" />
          <div className="scene-box" style={{ minHeight: `calc(${props.rows ?? 5} * 1.6em + 2 * var(--space-2) + 2px)` }}>
            <div className="scene-edit">
              <SceneText text={props.value} />
            </div>
          </div>
        </div>
      }
    >
      <SceneEditor {...props} />
    </Suspense>
  )
}
/** Field gives it the label's id and the helper's, as to an input. */
SceneField.isControl = true

/** The names for a form's guest, place, objects and keyword: an object without a meaning goes by its glyph, a keyword with
 *  several meanings ("clay; earth") gives each. */
export const sceneNames = (
  guest: { name: string | null } | null,
  place: { name: string | null } | null,
  objects: { key: string; name: string | null }[],
  keyword: string,
): SceneFieldProps['names'] => ({
  guest: guest?.name ? [guest.name] : [],
  place: place?.name ? [place.name] : [],
  object: objects.map((o) => o.name || o.key),
  keyword: keyword
    .split(';')
    .map((k) => k.trim())
    .filter(Boolean),
})
