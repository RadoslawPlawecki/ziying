/* The scene as the editor's document (Tiptap on ProseMirror): each line of the text is a paragraph, or an item of a
   bulleted list. The keys and buttons that change lines work on the list of lines and put it back (replaceLines), so a
   list is always a run of item lines, as in the text. After every change a line is written as text and read again
   (`settle`): what the reading shows differently (typed or pasted marks, a mark the format cannot say) is put in the
   document, so the editor always shows the scene as it will be read.
   A highlight is one unit (an atomic node): the caret never stands in it, the arrow keys step over it, Backspace and
   Delete take it whole. Its button turns a selected one back into plain text, to change its words. A place in a line
   (`offset`) counts it as one; where the text itself is compared, textAt() and offsetAt() translate. */
import { Extension, Mark, mergeAttributes, Node, wrappingInputRule } from '@tiptap/core'
import { type DOMOutputSpec, type Node as PMNode, type Schema } from '@tiptap/pm/model'
import { EditorState, Plugin, TextSelection, type Transaction } from '@tiptap/pm/state'
import { closeHistory, history, redo, undo } from '@tiptap/pm/history'
import { lineText, linesOf, parseLine, sameLine, sceneText, type Highlight, type Line, type Run } from '../sceneMarks'

const Doc = Node.create({ name: 'doc', topNode: true, content: 'block+' })
const Text = Node.create({ name: 'text', group: 'inline' })
const Paragraph = Node.create({
  name: 'paragraph',
  group: 'block',
  content: 'inline*',
  // the text the line was read from: kept as long as it still reads the same
  addAttributes: () => ({ raw: { default: null, rendered: false } }),
  parseHTML: () => [{ tag: 'div' }],
  renderHTML: () => ['div', 0],
})
const BulletList = Node.create({
  name: 'bulletList',
  group: 'block',
  content: 'listItem+',
  parseHTML: () => [{ tag: 'ul' }],
  renderHTML: () => ['ul', 0],
  addInputRules() {
    return [wrappingInputRule({ find: /^\s*-\s$/, type: this.type })]
  },
})
const ListItem = Node.create({ name: 'listItem', content: 'paragraph', parseHTML: () => [{ tag: 'li' }], renderHTML: () => ['li', 0] })
const Bold = Mark.create({ name: 'bold', parseHTML: () => [{ tag: 'strong' }], renderHTML: () => ['strong', 0] })
const Italic = Mark.create({ name: 'italic', parseHTML: () => [{ tag: 'em' }], renderHTML: () => ['em', 0] })
/** The words of a highlight: bold or italic on a part of it only is kept here, on all of it as a mark of the node. */
type Inner = Pick<Run, 'text' | 'bold' | 'italic'>
const innerOf = (n: PMNode) => n.attrs.runs as Inner[]
const wordsOf = (n: PMNode) =>
  innerOf(n)
    .map((r) => r.text)
    .join('')
const HighlightNode = Node.create<{ title: (h: Highlight) => string }>({
  name: 'highlight',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,
  addOptions: () => ({ title: (h) => h }),
  addAttributes: () => ({
    kind: { default: 'guest', rendered: false, parseHTML: (el) => /is-(guest|place|object|keyword)/.exec(el.className)?.[1] ?? 'guest' },
    runs: { default: [], rendered: false, parseHTML: (el) => [{ text: el.textContent ?? '', bold: false, italic: false }] },
  }),
  // its words count as text (textContent, textBetween, copying)
  extendNodeSchema: (ext) => (ext.name === 'highlight' ? { leafText: wordsOf } : {}),
  parseHTML: () => [{ tag: 'mark' }],
  renderHTML({ node, HTMLAttributes }) {
    const words = innerOf(node).map((r): DOMOutputSpec | string => {
      const em: DOMOutputSpec | string = r.italic ? ['em', r.text] : r.text
      return r.bold ? ['strong', em] : em
    })
    return [
      'mark',
      mergeAttributes(HTMLAttributes, { class: `scene-mark is-${node.attrs.kind}`, 'aria-description': this.options.title(node.attrs.kind) }),
      ...words,
    ] as unknown as DOMOutputSpec
  },
})

// --------------------------------------------------------------------------- lines and the document
const isHighlight = (n: PMNode | null | undefined): boolean => n?.type.name === 'highlight'
const runsOf = (block: PMNode): Run[] => {
  const out: Run[] = []
  block.forEach((n, _at, i) => {
    const bold = n.marks.some((m) => m.type.name === 'bold'),
      italic = n.marks.some((m) => m.type.name === 'italic')
    if (isHighlight(n))
      for (const r of innerOf(n)) out.push({ text: r.text, bold: bold || r.bold, italic: italic || r.italic, hl: n.attrs.kind as Highlight, unit: i })
    else out.push({ text: n.text ?? '', bold, italic, hl: null })
  })
  return out
}
/** How much text stands before `offset` of a line, and the offset with that much text before it (after a highlight it would
 *  fall into). */
function textAt(block: PMNode, offset: number): number {
  let n = 0
  block.forEach((k, at) => {
    if (at < offset) n += isHighlight(k) ? wordsOf(k).length : Math.min(k.nodeSize, offset - at)
  })
  return n
}
function offsetAt(block: PMNode, text: number): number {
  let left = text,
    out = 0
  block.forEach((k) => {
    if (left <= 0) return
    const len = isHighlight(k) ? wordsOf(k).length : k.nodeSize
    out += isHighlight(k) ? 1 : Math.min(len, left)
    left -= len
  })
  return out
}
interface Block {
  item: boolean
  block: PMNode
  /** where its text starts */ at: number
}
/** The lines of a document, in order. */
export function blocksOf(doc: PMNode): Block[] {
  const out: Block[] = []
  doc.forEach((node, at) => {
    if (node.type.name === 'paragraph') out.push({ item: false, block: node, at: at + 1 })
    else node.forEach((li, off) => out.push({ item: true, block: li.firstChild!, at: at + 1 + off + 2 }))
  })
  return out
}
const lineOf = ({ item, block }: Pick<Block, 'item' | 'block'>): Line => ({ item, runs: runsOf(block), raw: block.attrs.raw as string | null })
export const textOf = (doc: PMNode): string => sceneText(blocksOf(doc).map(lineOf))

const styles = (schema: Schema, bold: boolean, italic: boolean) => [
  ...(bold ? [schema.marks.bold.create()] : []),
  ...(italic ? [schema.marks.italic.create()] : []),
]
/** One highlight of these runs: the bold or italic they all have goes on the whole of it. */
function highlightOf(schema: Schema, kind: Highlight, runs: Inner[]): PMNode {
  const all = (key: 'bold' | 'italic') => runs.every((r) => r[key] || !r.text.trim())
  const bold = all('bold'),
    italic = all('italic'),
    inner: Inner[] = []
  for (const r of runs) {
    const own = { text: r.text, bold: r.bold && !bold, italic: r.italic && !italic },
      last = inner[inner.length - 1]
    if (last && last.bold === own.bold && last.italic === own.italic) last.text += own.text
    else inner.push(own)
  }
  return schema.nodes.highlight.create({ kind, runs: inner }, null, styles(schema, bold, italic))
}
function inlineOf(schema: Schema, runs: Run[]): PMNode[] {
  const out: PMNode[] = []
  for (let i = 0; i < runs.length;) {
    const r = runs[i]
    let j = i + 1
    if (r.hl) {
      while (j < runs.length && runs[j].hl === r.hl && runs[j].unit === r.unit) j++
      out.push(highlightOf(schema, r.hl, runs.slice(i, j)))
    } else if (r.text) out.push(schema.text(r.text, styles(schema, r.bold, r.italic)))
    i = j
  }
  return out
}
const paragraph = (schema: Schema, line: Pick<Line, 'runs' | 'raw'>): PMNode => schema.nodes.paragraph.create({ raw: line.raw }, inlineOf(schema, line.runs))
/** Paragraphs and lists from lines: items after each other make one list. */
function build(schema: Schema, lines: Pick<Block, 'item' | 'block'>[]): PMNode[] {
  const out: PMNode[] = []
  let items: PMNode[] = []
  const end = () => {
    if (items.length) out.push(schema.nodes.bulletList.create(null, items))
    items = []
  }
  for (const l of lines) {
    if (l.item) items.push(schema.nodes.listItem.create(null, l.block))
    else {
      end()
      out.push(l.block)
    }
  }
  end()
  return out
}
export const docOf = (schema: Schema, text: string): PMNode =>
  schema.topNodeType.create(
    null,
    build(
      schema,
      linesOf(text).map((l) => ({ item: l.item, block: paragraph(schema, l) })),
    ),
  )

/** A place in the text: which line, and how far into it. */
interface Spot {
  line: number
  offset: number
}
function spotAt(blocks: Block[], pos: number): Spot {
  for (const [line, b] of blocks.entries()) if (pos <= b.at + b.block.content.size) return { line, offset: Math.max(0, pos - b.at) }
  return { line: blocks.length - 1, offset: blocks[blocks.length - 1].block.content.size }
}
/** Puts changed lines in the document, touching only the blocks that differ, and the selection where it belongs. */
function replaceLines(tr: Transaction, lines: Pick<Block, 'item' | 'block'>[], anchor: Spot, head: Spot = anchor): Transaction {
  const next = build(tr.doc.type.schema, lines),
    doc = tr.doc
  let a = 0
  while (a < doc.childCount && a < next.length && doc.child(a).eq(next[a])) a++
  let b = 0
  while (b < doc.childCount - a && b < next.length - a && doc.child(doc.childCount - 1 - b).eq(next[next.length - 1 - b])) b++
  const size = (n: number) => {
    let s = 0
    for (let i = 0; i < n; i++) s += doc.child(i).nodeSize
    return s
  }
  if (a + b < doc.childCount || a + b < next.length) tr.replaceWith(size(a), size(doc.childCount - b), next.slice(a, next.length - b))
  const blocks = blocksOf(tr.doc)
  const pos = (s: Spot) => {
    const l = blocks[Math.min(s.line, blocks.length - 1)]
    return l.at + Math.min(s.offset, l.block.content.size)
  }
  return tr.setSelection(TextSelection.create(tr.doc, pos(anchor), pos(head)))
}

/** What the lines read as, where that is not what the document shows; null when it is all the same. */
function settle(state: EditorState): Transaction | null {
  const blocks = blocksOf(state.doc)
  const spots = { anchor: spotAt(blocks, state.selection.anchor), head: spotAt(blocks, state.selection.head) }
  let changed = false
  const lines = blocks.map((b, i) => {
    const line = lineOf(b)
    if (b.item && !b.block.textContent.trim()) return b // an item just made, still empty
    const read = parseLine(lineText(line))
    // a highlight's own ends hold no space, in the document either; other spaces look the same with or without marks
    if (sameLine(read, line)) return b
    changed = true
    const was = b.block.textContent,
      now = read.runs.map((r) => r.text).join(''),
      block = paragraph(state.schema, read)
    for (const s of [spots.anchor, spots.head]) {
      if (s.line !== i) continue
      // marks went before the caret (typed at the end of a word) unless what follows it changed
      const at = textAt(b.block, s.offset),
        after = was.slice(at)
      s.offset = offsetAt(block, now.endsWith(after) ? now.length - after.length : at)
    }
    return { item: read.item, block }
  })
  if (!changed) return null
  return replaceLines(state.tr, lines, spots.anchor, spots.head).setStoredMarks([])
}

// --------------------------------------------------------------------------- what the keys and buttons do
export const inList = (state: EditorState) => state.selection.$from.depth > 1
/** "- " on every line of the selection, or off when all have it. */
export function toggleList(state: EditorState): Transaction {
  const blocks = blocksOf(state.doc),
    { anchor, head, from, to } = state.selection
  const a = spotAt(blocks, from).line,
    b = spotAt(blocks, to).line
  const full = blocks.filter((l, i) => i >= a && i <= b && l.block.content.size > 0)
  const on = !(full.length ? full : blocks.slice(a, b + 1)).every((l) => l.item)
  const lines = blocks.map((l, i) => (i >= a && i <= b && (l.block.content.size > 0 || a === b) ? { ...l, item: on } : l))
  return replaceLines(state.tr, lines, spotAt(blocks, anchor), spotAt(blocks, head))
}
/** Enter: a new line; in a list a new item, and on an empty item the list ends. */
function enter(state: EditorState): Transaction {
  const tr = state.selection.empty ? state.tr : state.tr.deleteSelection()
  const blocks = blocksOf(tr.doc),
    at = spotAt(blocks, tr.selection.from),
    l = blocks[at.line]
  if (l.item && !l.block.content.size)
    return replaceLines(
      tr,
      blocks.map((x, i) => (i === at.line ? { ...x, item: false } : x)),
      at,
    )
  const cut = (from: number, to?: number) => ({ item: l.item, block: l.block.cut(from, to) })
  return replaceLines(tr, [...blocks.slice(0, at.line), cut(0, at.offset), cut(at.offset), ...blocks.slice(at.line + 1)], { line: at.line + 1, offset: 0 })
}
const joined = (a: PMNode, b: PMNode) => a.copy(a.content.append(b.content))
/** Takes a whole highlight, a step of its own to undo. */
const takeOut = (state: EditorState, from: number) => closeHistory(state.tr.delete(from, from + 1))
/** Backspace right after a highlight takes it whole; at the start of a line an item becomes a line, a line joins the one
 *  before. */
function backspace(state: EditorState): Transaction | null {
  if (state.selection.empty && isHighlight(state.selection.$from.nodeBefore)) return takeOut(state, state.selection.from - 1)
  const blocks = blocksOf(state.doc),
    at = spotAt(blocks, state.selection.from),
    l = blocks[at.line]
  if (!state.selection.empty || at.offset > 0) return null
  if (l.item)
    return replaceLines(
      state.tr,
      blocks.map((x, i) => (i === at.line ? { ...x, item: false } : x)),
      at,
    )
  return at.line > 0 ? join(state.tr, blocks, at.line - 1) : state.tr
}
/** Delete right before a highlight takes it whole; at the end of a line the next one joins it. */
function forwardDelete(state: EditorState): Transaction | null {
  if (state.selection.empty && isHighlight(state.selection.$from.nodeAfter)) return takeOut(state, state.selection.from)
  const blocks = blocksOf(state.doc),
    at = spotAt(blocks, state.selection.from)
  if (!state.selection.empty || at.offset < blocks[at.line].block.content.size) return null
  return at.line < blocks.length - 1 ? join(state.tr, blocks, at.line) : state.tr
}
/** An arrow key beside a highlight: over it, in one move. */
const stepOver =
  (dir: -1 | 1) =>
  (state: EditorState): Transaction | null => {
    const { empty, $from } = state.selection
    return empty && isHighlight(dir < 0 ? $from.nodeBefore : $from.nodeAfter) ? state.tr.setSelection(TextSelection.create(state.doc, $from.pos + dir)) : null
  }
function join(tr: Transaction, blocks: Block[], line: number): Transaction {
  const a = blocks[line],
    b = blocks[line + 1]
  return replaceLines(tr, [...blocks.slice(0, line), { item: a.item, block: joined(a.block, b.block) }, ...blocks.slice(line + 2)], {
    line,
    offset: a.block.content.size,
  })
}
/** Plain text over the selection: its lines become lines, or items inside a list. */
export function insertText(state: EditorState, text: string, tr: Transaction = state.tr): Transaction {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  if (!tr.selection.empty) tr.deleteSelection()
  if (lines.length === 1) return lines[0] ? tr.insertText(lines[0]) : tr
  const blocks = blocksOf(tr.doc),
    at = spotAt(blocks, tr.selection.from),
    l = blocks[at.line],
    { schema } = state
  const plain = (s: string) => paragraph(schema, { runs: [{ text: s, bold: false, italic: false, hl: null }], raw: null })
  const last = lines.length - 1
  const made = lines.map((s, i) => ({
    item: l.item,
    block: i === 0 ? joined(l.block.cut(0, at.offset), plain(s)) : i === last ? joined(plain(s), l.block.cut(at.offset)) : plain(s),
  }))
  return replaceLines(tr, [...blocks.slice(0, at.line), ...made, ...blocks.slice(at.line + 1)], { line: at.line + last, offset: lines[last].length })
}

/** The selection without the spaces at its ends, so a mark hugs the words. */
export function trimmed(state: EditorState): { from: number; to: number } {
  let { from, to } = state.selection
  const text = (a: number, b: number) => state.doc.textBetween(a, b, '\n')
  while (from < to && !text(from, from + 1).trim()) from++
  while (to > from && !text(to - 1, to).trim()) to--
  return { from, to }
}
type Style = 'bold' | 'italic'
const has = (node: PMNode | null | undefined, name: Style) =>
  !!node && (node.marks.some((m) => m.type.name === name) || (isHighlight(node) && innerOf(node).every((r) => r[name] || !r.text.trim())))
/** Whether the caret is inside such text, or all the selected words are. */
export function isOn(state: EditorState, name: Style | 'highlight', kind?: Highlight): boolean {
  const { empty, $from } = state.selection
  if (empty) return name !== 'highlight' && (state.storedMarks ?? $from.marks()).some((m) => m.type.name === name)
  const { from, to } = trimmed(state)
  let some = false,
    all = true
  state.doc.nodesBetween(from, to, (n, pos) => {
    if (!isHighlight(n) && (!n.isText || !n.text!.slice(Math.max(0, from - pos), to - pos).trim())) return
    some = true
    if (name === 'highlight' ? !isHighlight(n) || (!!kind && n.attrs.kind !== kind) : !has(n, name)) all = false
  })
  return some && all
}
/** The bold or italic stretch the caret stands in, not at its end; null outside one. */
function around(state: EditorState, name: Style): { from: number; to: number } | null {
  const { $from, empty } = state.selection
  if (!empty || !has($from.nodeBefore, name) || !has($from.nodeAfter, name)) return null
  const at = $from.start(),
    parent = $from.parent
  let from = $from.pos,
    to = $from.pos,
    pos = at
  const kids: { a: number; b: number; on: boolean }[] = []
  parent.forEach((n) => {
    kids.push({ a: pos, b: pos + n.nodeSize, on: has(n, name) })
    pos += n.nodeSize
  })
  for (const k of [...kids].reverse()) if (k.b >= from && k.a < from && k.on) from = k.a
  for (const k of kids) if (k.a <= to && k.b > to && k.on) to = k.b
  return { from, to }
}
/** Bold or italic on or off from..to, the words inside highlights too. */
function setStyle(tr: Transaction, { from, to }: { from: number; to: number }, name: Style, on: boolean): Transaction {
  const type = tr.doc.type.schema.marks[name]
  tr.doc.nodesBetween(from, to, (n, pos) => {
    if (isHighlight(n) && innerOf(n).some((r) => r[name]))
      tr.setNodeAttribute(
        pos,
        'runs',
        innerOf(n).map((r) => ({ ...r, [name]: false })),
      )
  })
  return on ? tr.addMark(from, to, type.create()) : tr.removeMark(from, to, type)
}
/** Bold or italic on the selected words, or off when they all have it. With the caret inside such text it comes off that
 *  text; elsewhere it goes on or off for what is typed next. */
export function toggleStyle(state: EditorState, name: Style): Transaction {
  const type = state.schema.marks[name],
    tr = state.tr
  if (!state.selection.empty) return setStyle(tr, trimmed(state), name, !isOn(state, name))
  const inside = !state.storedMarks && around(state, name)
  if (inside) return setStyle(tr, inside, name, false)
  return isOn(state, name) ? tr.removeStoredMark(type) : tr.addStoredMark(type.create())
}
/** The selected words become one highlight in each line, or one of another category; when they are all such a highlight
 *  already, plain text again, still selected. With nothing selected `name` is put in, highlighted. */
export function toggleHighlight(state: EditorState, kind: Highlight, name: string | null): Transaction {
  const { schema } = state,
    tr = state.tr
  if (!state.selection.empty) {
    const { from, to } = trimmed(state),
      off = isOn(state, 'highlight', kind)
    for (const b of blocksOf(state.doc).reverse()) {
      const a = Math.max(from, b.at),
        z = Math.min(to, b.at + b.block.content.size)
      if (a >= z) continue
      const runs = runsOf(b.block.cut(a - b.at, z - b.at))
      if (!runs.some((r) => r.text.trim())) continue
      tr.replaceWith(
        a,
        z,
        off
          ? inlineOf(
              schema,
              runs.map((r) => ({ ...r, hl: null })),
            )
          : highlightOf(schema, kind, runs),
      )
    }
    return tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(from, -1), tr.mapping.map(to, 1)))
  }
  const text = (name ?? '').replace(/[{}\n]/g, '').trim()
  if (!text) return tr
  const marks = state.storedMarks ?? state.selection.$from.marks()
  return tr.replaceSelectionWith(schema.nodes.highlight.create({ kind, runs: [{ text, bold: false, italic: false }] }, null, marks), false).setStoredMarks(null)
}

/** Everything the editor is made of. `keys`: what the app's own shortcuts do in it (true: done here). */
export function extensions({ title, keys }: { title: (h: Highlight) => string; keys: (e: KeyboardEvent) => boolean }) {
  const run =
    (change: (s: EditorState) => Transaction | null) =>
    ({ editor }: { editor: { view: { state: EditorState; dispatch: (tr: Transaction) => void } } }) => {
      const tr = change(editor.view.state)
      if (tr) editor.view.dispatch(tr.scrollIntoView())
      return !!tr
    }
  const Behaviour = Extension.create({
    name: 'scene',
    priority: 1000,
    addKeyboardShortcuts() {
      const step = (command: typeof undo) => () => command(this.editor.state, this.editor.view.dispatch) || true
      return {
        Enter: run(enter),
        'Shift-Enter': run(enter),
        Delete: run(forwardDelete),
        // right after "- " made a list, Backspace gives the dash back
        Backspace: ({ editor }) => editor.commands.undoInputRule() || run(backspace)({ editor }),
        ArrowLeft: run(stepOver(-1)),
        ArrowRight: run(stepOver(1)),
        'Mod-z': step(undo),
        'Mod-Shift-z': step(redo),
        'Mod-y': step(redo),
      }
    },
    addProseMirrorPlugins() {
      let composing = () => false
      return [
        history(),
        new Plugin({
          view: (view) => {
            composing = () => view.composing
            return {}
          },
          appendTransaction: (trs, _old, state) => (trs.some((t) => t.docChanged) && !composing() ? settle(state) : null),
          props: {
            handleDOMEvents: {
              // Esc and Ctrl+Enter belong to the page or the dialog: ProseMirror would take them
              keydown: (_v, e) => !e.isComposing && (keys(e) || e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))),
              // the end of Chinese input: what it left is read like any other typing
              compositionend: (v) => {
                window.setTimeout(() => {
                  const tr = !v.isDestroyed && !v.composing && settle(v.state)
                  if (tr) v.dispatch(tr)
                }, 60)
                return false
              },
            },
            handlePaste: (v, e) => {
              v.dispatch(insertText(v.state, e.clipboardData?.getData('text/plain') ?? '').scrollIntoView())
              return true
            },
            handleDrop: (v, e, _slice, moved) => {
              const at = !moved && v.posAtCoords({ left: e.clientX, top: e.clientY })
              if (!at) return moved ? false : true
              v.dispatch(
                insertText(v.state, e.dataTransfer?.getData('text/plain') ?? '', v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(at.pos)))),
              )
              e.preventDefault()
              return true
            },
            clipboardTextSerializer: (slice) => {
              const out: string[] = []
              slice.content.descendants((n) => {
                if (n.isTextblock) {
                  out.push(n.textContent)
                  return false
                }
                return true
              })
              return out.length ? out.join('\n') : slice.content.textBetween(0, slice.content.size, '\n')
            },
          },
        }),
      ]
    },
  })
  return [Doc, Text, Paragraph, BulletList, ListItem, Bold, Italic, HighlightNode.configure({ title }), Behaviour]
}
