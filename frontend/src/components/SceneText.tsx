/* A scene as it is read: its marks (sceneMarks.ts) drawn as elements. A highlight has a tint of its category's
   colour and keeps the text colour, the keyword is inverted; its tooltip names it. */
import { Fragment, useMemo } from 'react'
import { highlightName, parseScene, type Inline } from '../sceneMarks'
import { useLabels } from '../settings'
import { useTipWithin } from './TipButton'

export default function SceneText({ text }: { text: string }) {
  const L = useLabels()
  const tip = useTipWithin('.scene-mark', (mark) => mark.getAttribute('aria-description'))
  const blocks = useMemo(() => parseScene(text), [text])
  const inline = (nodes: Inline[]) =>
    nodes.map((n, i) => {
      if (n.type === 'text') return <Fragment key={i}>{n.text}</Fragment>
      if (n.type === 'bold') return <strong key={i}>{inline(n.children)}</strong>
      if (n.type === 'italic') return <em key={i}>{inline(n.children)}</em>
      return (
        <mark key={i} className={`scene-mark is-${n.type}`} aria-description={highlightName(n.type, L.t)}>
          {inline(n.children)}
        </mark>
      )
    })
  return (
    <div className="scene-text" {...tip.props}>
      {blocks.map((b, i) =>
        b.type === 'list' ? (
          <ul key={i}>
            {b.items.map((it, j) => (
              <li key={j}>{inline(it)}</li>
            ))}
          </ul>
        ) : (
          <div key={i}>{inline(b.children)}</div>
        ),
      )}
      {tip.node}
    </div>
  )
}
