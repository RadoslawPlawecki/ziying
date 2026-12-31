/* The Scene editor: the text looks while it is written as it will be read later (SceneText.tsx has the same classes), with a
   toolbar for its formatting. What it gives and takes is the plain text with its marks (sceneMarks.ts); sceneDoc.ts holds
   what the keys and buttons do. Loaded by SceneField.tsx, on the pages that have the field. */
import { Editor } from '@tiptap/core'
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state'
import { useEffect, useId, useLayoutEffect, useReducer, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { withArticle } from '../format'
import { highlightName, HIGHLIGHTS, type Highlight } from '../sceneMarks'
import { useLabels } from '../settings'
import { capsOf, matches } from '../shortcuts'
import Icon from './Icon'
import { MenuPop } from './ItemActions'
import type { SceneFieldProps } from './SceneField'
import { docOf, extensions, inList, isOn, textOf, toggleHighlight, toggleList, toggleStyle } from './sceneDoc'
import TipButton, { useTipWithin } from './TipButton'

/** a highlight's tooltip: which one it is (sceneDoc.ts writes it for screen readers too) */
const highlightTip = (mark: HTMLElement) => mark.getAttribute('aria-description')

type Tool = 'bold' | 'italic' | 'list' | Highlight

export default function SceneEditor({ value, onChange, rows = 5, id, 'aria-describedby': described, names }: SceneFieldProps) {
  const L = useLabels()
  const box = useRef<HTMLDivElement>(null)
  const editor = useRef<Editor | null>(null)
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const held = useRef(value) // the text the editor shows
  const visited = useRef(false) // it had the focus: the caret is where the user left it
  const live = useRef({ onChange, title: L.t })
  live.current = { onChange, title: L.t }
  const labelId = `${id}-label`
  const tip = useTipWithin('.scene-mark', highlightTip)

  const act = (change: (s: EditorState) => Transaction) => {
    const view = editor.current?.view
    if (!view) return
    if (!visited.current) view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)))
    view.focus()
    view.dispatch(change(view.state).scrollIntoView())
  }

  useLayoutEffect(() => {
    const ed = new Editor({
      element: box.current!,
      injectCSS: false,
      extensions: extensions({
        title: (h) => highlightName(h, live.current.title),
        keys: (e) => {
          const style = matches(e, 'sceneBold') ? 'bold' : matches(e, 'sceneItalic') ? 'italic' : null
          if (style) {
            e.preventDefault()
            act((s) => toggleStyle(s, style))
          }
          return !!style
        },
      }),
      editorProps: {
        attributes: {
          id: id ?? '',
          class: 'scene-text scene-edit',
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-labelledby': labelId,
          ...(described ? { 'aria-describedby': described } : {}),
        },
      },
      onFocus: () => {
        visited.current = true
      },
      onTransaction: ({ transaction }) => {
        redraw()
        if (!transaction.docChanged) return
        const text = textOf(ed.state.doc)
        if (text === held.current) return
        held.current = text
        live.current.onChange(text)
      },
    })
    ed.view.updateState(EditorState.create({ doc: docOf(ed.schema, held.current), plugins: ed.state.plugins }))
    editor.current = ed
    redraw()
    return () => {
      editor.current = null
      ed.destroy()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // another scene from outside (the character has loaded): shown as it is, without an undo step
  useEffect(() => {
    const ed = editor.current
    if (!ed || value === held.current) return
    held.current = value
    visited.current = false
    ed.view.updateState(EditorState.create({ doc: docOf(ed.schema, value), plugins: ed.state.plugins }))
    redraw()
  }, [value])

  // a label only gives the focus to an input: the same here
  useEffect(() => {
    const label = document.getElementById(labelId)
    const on = () => editor.current?.view.focus()
    label?.addEventListener('click', on)
    return () => label?.removeEventListener('click', on)
  }, [labelId])

  return (
    <div className="scene-field">
      <Tools id={id} state={editor.current?.state ?? null} names={names} act={act} />
      <div ref={box} {...tip.props} className="scene-box" style={{ minHeight: `calc(${rows} * 1.6em + 2 * var(--space-2) + 2px)` }} />
      {tip.node}
    </div>
  )
}

function Tools({
  id,
  state,
  names,
  act,
}: {
  id?: string
  state: EditorState | null
  names: SceneFieldProps['names']
  act: (change: (s: EditorState) => Transaction) => void
}) {
  const L = useLabels()
  const why = useId()
  const [stop, setStop] = useState(0)
  const [choosing, setChoosing] = useState<Highlight | null>(null) // which object, or which meaning of the keyword
  const buttons = { object: useRef<HTMLButtonElement>(null), keyword: useRef<HTMLButtonElement>(null) }
  const put = (h: Highlight, name: string | null) => act((s) => toggleHighlight(s, h, name))

  /** What a highlight's button does now: it marks the selected words (or turns a selected highlight back into text), or puts
   *  in the name chosen in the form. */
  const highlight = (h: Highlight) => {
    const chosen = names[h],
      noun = h === 'keyword' ? 'keyword' : L.lc(h)
    if (state && !state.selection.empty) return { label: `Highlight as ${noun}`, off: null, run: () => put(h, null) }
    if (!chosen.length)
      return {
        label: `Insert the ${noun}`,
        off: `${h === 'keyword' ? 'Fill in the keyword' : `Choose ${withArticle(noun)}`} in the form, or select text to highlight`,
        run: () => {},
      }
    if (chosen.length > 1)
      return {
        label: h === 'keyword' ? 'Insert a meaning of the keyword' : `Insert ${withArticle(noun)}`,
        off: null,
        menu: true,
        run: () => setChoosing((c) => (c === h ? null : h)),
      }
    return { label: `Insert ${chosen[0]}`, off: null, run: () => put(h, chosen[0]) }
  }
  const tools: {
    tool: Tool
    label: string
    on: boolean
    off?: string | null
    menu?: boolean
    keys?: string
    caps?: string
    content: ReactNode
    run: () => void
  }[] = [
    {
      tool: 'bold',
      label: 'Bold',
      on: !!state && isOn(state, 'bold'),
      keys: 'Control+B',
      caps: capsOf('sceneBold')[0],
      content: <Icon name="bold" />,
      run: () => act((s) => toggleStyle(s, 'bold')),
    },
    {
      tool: 'italic',
      label: 'Italic',
      on: !!state && isOn(state, 'italic'),
      keys: 'Control+I',
      caps: capsOf('sceneItalic')[0],
      content: <Icon name="italic" />,
      run: () => act((s) => toggleStyle(s, 'italic')),
    },
    { tool: 'list', label: 'Bulleted list', on: !!state && inList(state), content: <Icon name="list" />, run: () => act(toggleList) },
    ...HIGHLIGHTS.map((h) => ({
      tool: h,
      on: !!state && isOn(state, 'highlight', h),
      content: (
        <>
          <span className={`scene-swatch is-${h}`} aria-hidden="true" />
          {highlightName(h, L.t)}
        </>
      ),
      ...highlight(h),
    })),
  ]
  const move = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? tools.length - 1 : step ? (stop + step + tools.length) % tools.length : null
    if (to == null || !e.currentTarget.contains(e.target as Node)) return
    e.preventDefault()
    setStop(to)
    e.currentTarget.querySelectorAll('button')[to].focus()
  }
  return (
    // oxlint-disable-next-line jsx-a11y/interactive-supports-focus -- the focus is in the parts, the arrow keys move it
    <div className="scene-tools" role="toolbar" aria-label="Formatting" aria-controls={id} onKeyDown={move}>
      {tools.map((t, i) => (
        <TipButton
          key={t.tool}
          ref={t.tool === 'object' || t.tool === 'keyword' ? buttons[t.tool] : undefined}
          className={`btn small ghost${t.tool === 'bold' || t.tool === 'italic' || t.tool === 'list' ? ' icon-btn' : ''}${t.on ? ' on' : ''}${t.off ? ' is-off' : ''}`}
          tabIndex={i === stop ? 0 : -1}
          aria-label={t.label}
          aria-pressed={t.on}
          aria-keyshortcuts={t.keys}
          aria-disabled={t.off ? true : undefined}
          aria-describedby={t.off ? `${why}-${t.tool}` : undefined}
          aria-haspopup={t.menu ? 'menu' : undefined}
          aria-expanded={t.menu ? choosing === t.tool : undefined}
          tip={t.off ?? (t.caps ? `${t.label}\u2002${t.caps}` : t.label)}
          onFocus={() => setStop(i)}
          onMouseDown={(e) => e.preventDefault() /* the selection and the focus stay */}
          onClick={t.run}
        >
          {t.content}
          {t.off && (
            <span className="sr-only" id={`${why}-${t.tool}`}>
              {t.off}
            </span>
          )}
        </TipButton>
      ))}
      {(['object', 'keyword'] as const).map((h) => (
        <MenuPop
          key={h}
          anchor={buttons[h]}
          open={choosing === h}
          label={h === 'keyword' ? 'Meanings of the keyword' : L.t('objects')}
          onClose={() => setChoosing((c) => (c === h ? null : c))}
        >
          {names[h].map((name, i) => (
            <button key={i} type="button" role="menuitem" className="menu-item" onClick={() => put(h, name)}>
              {name}
            </button>
          ))}
        </MenuPop>
      ))}
    </div>
  )
}
