// Scene formatting: the marks in the plain text, how they are read (never as HTML), and the editor that writes them.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import Field from './components/Field'
import SceneField, { sceneNames } from './components/SceneField'
import SceneText from './components/SceneText'
import { linesOf, lineText, parseScene, sceneText, type Highlight, type Run } from './sceneMarks'

afterEach(cleanup)
const html = (text: string) => {
  const { container } = render(<SceneText text={text} />)
  const out = container.querySelector('.scene-text')!.innerHTML
  cleanup()
  return out
}

describe('reading a scene', () => {
  it('bold, italic, both, highlights and a list', () => {
    expect(html('**loud** and *soft*, ***both***')).toBe('<div><strong>loud</strong> and <em>soft</em>, <strong><em>both</em></strong></div>')
    expect(html('{guest:Nora} in {place:the *old* house}')).toBe(
      '<div><mark class="scene-mark is-guest" aria-description="Guest">Nora</mark> in <mark class="scene-mark is-place" aria-description="Place">the <em>old</em> house</mark></div>',
    )
    expect(html('She has:\n- a **pencil**\n- {object:a stick}\nand leaves')).toBe(
      '<div>She has:</div><ul><li>a <strong>pencil</strong></li><li><mark class="scene-mark is-object" aria-description="Object">a stick</mark></li></ul><div>and leaves</div>',
    )
  })

  it('a scene written before stays as it was: sums, single stars, braces, dashes, empty lines', () => {
    for (const text of [
      '5*3*2 = 30',
      '2 * 3 * 4',
      'a * b',
      'one *star',
      '**open',
      '{note: x}',
      '{guest:}',
      '{guest:open',
      'well-known - and so on',
      '-5 degrees',
      'one\n\ntwo',
      '',
    ]) {
      expect(parseScene(text), text).toEqual([{ type: 'lines', children: expect.any(Array) }])
      const { container } = render(<SceneText text={text} />)
      expect(container.textContent).toBe(text)
      cleanup()
    }
    expect(html('*a line\nand its end*')).toBe('<div>*a line\nand its end*</div>') // a mark ends with its line
  })

  it('HTML in the text is text', () => {
    const evil = '<img src=x onerror=alert(1)> **<b>b</b>** {guest:<script>1</script>}'
    const { container } = render(<SceneText text={evil} />)
    expect(container.querySelector('img, script, b')).toBeNull()
    expect(container.textContent).toBe('<img src=x onerror=alert(1)> <b>b</b> <script>1</script>')
  })
})

// scenes of every shape, invented for the test
const SCENES = [
  '',
  'A plain scene.',
  'one\n\ntwo\n',
  '  spaces at both ends  ',
  '\n',
  'line\r\nand line\r\n- item\r\n',
  '**loud** and *soft*, ***both***',
  '**bold with *italic* inside** and *italic with **bold** inside*',
  '**a** **b** *c* *d*',
  '{guest:Linda} in {place:the *old* house} with {object:**a** stick}',
  '{keyword:Clay} and **{keyword: rich *earth*}**, {keyword:}',
  '**Linda {guest:Martin} waits**',
  '{guest: Linda }{place:Lobby}',
  '{guest:a} {guest:b}',
  'She has:\n- a **pencil**\n- {object:a stick}\nand leaves',
  '  - an indented item  \n-  two spaces',
  '- one\n\n- two',
  '- one\n- \n- three',
  '5*3*2 = 30',
  '2 * 3 * 4',
  'one *star',
  '**open',
  '****',
  '{note: x}',
  '{guest:}',
  '{guest:open',
  '-5 degrees',
  '雨 **过** 天 {object:青}',
  '<b>not html</b> &amp;',
  'emoji 🎋 **🎋**',
]
describe('a scene written back', () => {
  it('unchanged, letter for letter', () => {
    for (const text of SCENES) expect(sceneText(linesOf(text)), JSON.stringify(text)).toBe(text)
  })

  const run = (text: string, over: Partial<Run> = {}): Run => ({ text, bold: false, italic: false, hl: null, ...over })
  const write = (...runs: Run[]) => lineText({ item: false, runs, raw: null })
  it('marks hug the words and close in order, in the shortest form', () => {
    expect(write(run('one '), run('two ', { bold: true }), run('three'))).toBe('one **two** three')
    expect(write(run('two', { bold: true, italic: true }))).toBe('***two***')
    expect(write(run('a ', { bold: true }), run('b', { bold: true, italic: true }), run(' c', { italic: true }))).toMatch(/^\*\*a \*b\*\*\* \*c\*$/)
    expect(write(run('Linda ', { bold: true }), run('Martin', { bold: true, hl: 'guest' }), run(' waits', { bold: true }))).toBe(
      '**Linda {guest:Martin} waits**',
    )
    expect(write(run('the ', { hl: 'place' }), run('old', { hl: 'place', italic: true }), run(' house', { hl: 'place' }))).toBe('{place:the *old* house}')
  })
  it('whatever is written reads as the same formatting, or as less of it, never as other text', () => {
    const hls: (Highlight | null)[] = [null, null, 'guest', 'keyword']
    let seed = 7
    const next = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % n
    }
    let exact = 0
    for (let i = 0; i < 400; i++) {
      const runs = Array.from({ length: 1 + next(4) }, () => run(['ab', ' c', 'd ', ' e '][next(4)], { bold: !next(3), italic: !next(3), hl: hls[next(4)] }))
      const text = write(...runs)
      const back = linesOf(text)[0]
        .runs.map((r) => r.text)
        .join('')
      expect(back, text).toBe(runs.map((r) => r.text).join(''))
      if (sceneText([{ ...linesOf(text)[0], raw: null }]) === text) exact++
    }
    expect(exact).toBe(400) // written again, it stays the same
  })
})

describe('the Scene editor', () => {
  beforeAll(async () => {
    await import('./components/SceneEditor') // the lazy part
    // jsdom has no layout: the caret's place and the scroll into view ask for one
    const rects = () => Object.assign([], { item: () => null }) as unknown as DOMRectList
    Range.prototype.getClientRects = rects
    Range.prototype.getBoundingClientRect = () => new DOMRect()
    Element.prototype.getClientRects = rects
    document.elementFromPoint = () => null
  })
  const NAMES = { guest: ['Linda'], place: ['Lobby'], object: ['ice'], keyword: ['Clay'] }
  const changed = vi.fn()
  function Form({ initial, names }: { initial: string; names: typeof NAMES }) {
    const [v, setV] = useState(initial)
    return (
      <>
        <Field label="Scene" optional>
          <SceneField
            value={v}
            onChange={(x) => {
              changed(x)
              setV(x)
            }}
            names={names}
          />
        </Field>
        <output>{v}</output>
        <button onClick={() => setV('{guest:Martin} loaded')}>load</button>
      </>
    )
  }
  const area = () => screen.getByRole('textbox', { name: /^Scene/ })
  const text = () => document.querySelector('output')!.textContent
  const button = (name: string | RegExp) => within(screen.getByRole('toolbar', { name: 'Formatting' })).getByRole('button', { name })
  const pressed = () =>
    within(screen.getByRole('toolbar'))
      .getAllByRole('button')
      .filter((b) => b.getAttribute('aria-pressed') === 'true')
      .map((b) => b.textContent || b.getAttribute('aria-label'))
  const view = () => (area() as unknown as { editor: { view: import('@tiptap/pm/view').EditorView } }).editor.view
  const open = async (initial: string, names = NAMES) => {
    changed.mockClear()
    render(<Form initial={initial} names={names} />)
    await screen.findByRole('textbox', { name: /^Scene/ })
    act(() => view().focus())
  }
  /** Selects `part` of the shown text (or puts the caret in it, `into` letters from its start). */
  const select = async (part: string, into?: number) => {
    const { TextSelection } = await import('@tiptap/pm/state')
    act(() => {
      const v = view()
      let from = -1,
        to = -1
      v.state.doc.descendants((n, pos) => {
        const i = n.isTextblock ? n.textContent.indexOf(part) : -1
        if (i < 0 || from >= 0) return
        // a highlight is one place wide, whatever its words
        const place = (chars: number) => {
          let left = chars,
            at = pos + 1
          n.forEach((k) => {
            if (left > 0) {
              at += k.isText ? Math.min(left, k.nodeSize) : 1
              left -= k.textContent.length
            }
          })
          return at
        }
        from = place(i + (into ?? 0))
        to = place(i + (into ?? part.length))
      })
      expect(from, part).toBeGreaterThan(-1)
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, from, to)))
    })
  }
  const type = (s: string) =>
    act(() => {
      for (const c of s) {
        const v = view(),
          { from, to } = v.state.selection
        if (!v.someProp('handleTextInput', (f) => f(v, from, to, c, () => v.state.tr.insertText(c, from, to)))) v.dispatch(v.state.tr.insertText(c, from, to))
      }
    })
  const key = (k: string, over: object = {}) => {
    let kept = true
    act(() => {
      kept = fireEvent.keyDown(area(), { key: k, ...over })
    })
    return kept
  }
  const paste = (s: string) =>
    act(() => {
      fireEvent.paste(area(), { clipboardData: { getData: (t: string) => (t === 'text/plain' ? s : `<b>${s}</b>`) } })
    })
  const shown = () => {
    const el = area().cloneNode(true) as HTMLElement
    el.querySelectorAll('br, img').forEach((b) => b.remove())
    return el.innerHTML.replace(/ contenteditable="false"/g, '')
  }

  it('opens every scene without changing its text, and shows it as it is read', async () => {
    for (const s of SCENES) {
      await open(s)
      const read = document.createElement('div')
      read.innerHTML = html(s)
      expect(changed, s).not.toHaveBeenCalled()
      cleanup()
    }
    await open('**loud** {guest:Linda}\n- one\n- *two*')
    expect(shown()).toBe(
      '<div><strong>loud</strong> <mark class="scene-mark is-guest" aria-description="Guest">Linda</mark></div><ul><li><div>one</div></li><li><div><em>two</em></div></li></ul>',
    )
    expect(document.querySelector('.scene-preview')).toBeNull()
  })

  it('a change and its undo give the first text back, letter for letter', async () => {
    const s = '  - an indented item  \n**a** **b** and more'
    await open(s)
    await select('more')
    type('less')
    expect(text()).toBe('  - an indented item  \n**a b** and less') // the changed line in its shortest form, the other as it was
    key('z', { ctrlKey: true })
    expect(text()).toBe(s)
    key('z', { ctrlKey: true, shiftKey: true })
    expect(text()).toBe('  - an indented item  \n**a b** and less')
  })

  it('Bold and Italic: on the selection and off again, active inside, by button and key', async () => {
    await open('Linda waits here')
    await select('waits ')
    fireEvent.click(button('Bold'))
    expect(text()).toBe('Linda **waits** here') // it hugs the word
    expect(pressed()).toEqual(['Bold'])
    expect(key('i', { ctrlKey: true })).toBe(false)
    expect(text()).toBe('Linda ***waits*** here')
    await select('waits', 2) // only the caret, inside the word
    expect(pressed()).toEqual(['Bold', 'Italic'])
    fireEvent.click(button('Bold'))
    expect(text()).toBe('Linda *waits* here')
    key('i', { ctrlKey: true })
    expect(text()).toBe('Linda waits here')
    await select('here', 4)
    key('b', { ctrlKey: true })
    type(' now')
    key('b', { ctrlKey: true })
    type(' or never')
    expect(text()).toBe('Linda waits here **now** or never')
  })

  it('a highlight on the selection, another category in its place, and off; typing after it is ordinary text', async () => {
    await open('Linda waits')
    await select('Linda')
    fireEvent.click(button('Highlight as guest'))
    expect(text()).toBe('{guest:Linda} waits')
    expect(pressed()).toEqual(['Guest'])
    await select('Linda', 4)
    type('!')
    expect(text()).toBe('{guest:Linda}! waits')
    expect(pressed()).toEqual([])
    await select('Linda')
    fireEvent.click(button('Highlight as place'))
    expect([text(), pressed()]).toEqual(['{place:Linda}! waits', ['Place']])
    fireEvent.click(button('Highlight as place')) // its own button: plain text again, to change its words
    expect([text(), pressed()]).toEqual(['Linda! waits', []])
    await select('Linda', 2)
    type('i')
    expect(text()).toBe('Liinda! waits')
  })

  it('a highlight is one unit: Backspace after it and Delete before it take it whole, Ctrl+Z brings it back', async () => {
    const s = 'At {place:the *old* house}{guest:Linda} waits'
    await open(s)
    await select(' waits', 0)
    key('Backspace')
    expect(text()).toBe('At {place:the *old* house} waits')
    key('z', { ctrlKey: true })
    expect(text()).toBe(s)
    await select('At ', 3)
    key('Delete')
    expect(text()).toBe('At {guest:Linda} waits')
    key('Delete')
    expect(text()).toBe('At  waits')
    key('z', { ctrlKey: true })
    expect(text()).toBe('At {guest:Linda} waits')
    key('z', { ctrlKey: true })
    expect(text()).toBe(s)
  })

  it('the arrow keys step over a highlight in one move', async () => {
    await open('a{guest:Linda}b')
    const at = () => view().state.selection.from
    await select('a', 1)
    const before = at()
    key('ArrowRight')
    expect([at(), view().state.selection.empty]).toEqual([before + 1, true])
    type('!')
    expect(text()).toBe('a{guest:Linda}!b')
    key('Backspace') // jsdom deletes nothing by itself: only a highlight or a line's start is ours
    await select('Linda', 4)
    key('ArrowLeft')
    expect(at()).toBe(before)
  })

  it('bold and italic go on and off the words inside a highlight too; two beside each other stay two', async () => {
    await open('in {place:the *old* house}')
    await select('in the old house')
    fireEvent.click(button('Italic'))
    expect(text()).toBe('*in {place:the old house}*')
    fireEvent.click(button('Italic'))
    expect(text()).toBe('in {place:the old house}')
    cleanup()
    await open('{guest:a}{guest:b} c')
    await select('c', 1)
    type('!')
    expect(text()).toBe('{guest:a}{guest:b} c!')
  })

  it('with nothing selected it puts in the name chosen in the form; without one the button says why it is off', async () => {
    await open('At the ', { ...NAMES, guest: [] })
    await select('At the ', 7)
    fireEvent.click(button('Insert Lobby'))
    type(' stands')
    expect(text()).toBe('At the {place:Lobby} stands')
    const off = button('Insert the guest')
    expect([off.getAttribute('aria-disabled'), off.dataset.tip]).toEqual(['true', 'Choose a guest in the form, or select text to highlight'])
    expect(document.getElementById(off.getAttribute('aria-describedby')!)!.textContent).toBe(off.dataset.tip)
    fireEvent.click(off)
    expect(text()).toBe('At the {place:Lobby} stands')
    await select('stands')
    expect(button('Highlight as guest').getAttribute('aria-disabled')).toBeNull()
  })

  it('several objects: a short list to choose from, by keyboard too', async () => {
    await open('With ', { ...NAMES, object: ['ice', 'mouth'] })
    await select('With ', 5)
    fireEvent.click(button('Insert an object'))
    const items = await screen.findAllByRole('menuitem')
    expect(items.map((i) => i.textContent)).toEqual(['ice', 'mouth'])
    await waitFor(() => expect(document.activeElement).toBe(items[0]))
    fireEvent.keyDown(items[0], { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[1])
    fireEvent.click(items[1])
    expect(text()).toBe('With {object:mouth}')
  })

  it('the keyword: highlights the selection, puts in the form’s keyword, one unit; without one the button says why it is off', async () => {
    await open('makes Clay rise')
    await select('Clay')
    fireEvent.click(button('Highlight as keyword'))
    expect([text(), pressed()]).toEqual(['makes {keyword:Clay} rise', ['Keyword']])
    expect(area().querySelector('mark')!.className).toBe('scene-mark is-keyword')
    expect(area().querySelector('mark')!.getAttribute('aria-description')).toBe('Keyword')
    await select(' rise', 0)
    key('Backspace')
    expect(text()).toBe('makes  rise')
    fireEvent.click(button('Insert Clay'))
    expect(text()).toBe('makes {keyword:Clay} rise')
    cleanup()
    await open('Then ', { ...NAMES, keyword: [] })
    expect([button('Insert the keyword').getAttribute('aria-disabled'), button('Insert the keyword').dataset.tip]).toEqual([
      'true',
      'Fill in the keyword in the form, or select text to highlight',
    ])
  })

  it('a keyword with several meanings: a short list to choose from', async () => {
    const { keyword } = sceneNames(null, null, [], 'clay;  earth ;')
    expect(keyword).toEqual(['clay', 'earth'])
    await open('With ', { ...NAMES, keyword })
    await select('With ', 5)
    fireEvent.click(button('Insert a meaning of the keyword'))
    const items = await screen.findAllByRole('menuitem')
    expect(items.map((i) => i.textContent)).toEqual(['clay', 'earth'])
    fireEvent.click(items[1])
    expect(text()).toBe('With {keyword:earth}')
  })

  it('a list: the button, "- " typed, Enter for the next item, Enter on an empty one and Backspace end it', async () => {
    await open('one')
    await select('one', 3)
    fireEvent.click(button('Bulleted list'))
    expect([text(), pressed()]).toEqual(['- one', ['Bulleted list']])
    key('Enter')
    type('two')
    key('Enter')
    expect(text()).toBe('- one\n- two') // an empty item is not kept
    key('Enter')
    expect(pressed()).toEqual([])
    type('three')
    key('Enter')
    type('- four')
    expect(text()).toBe('- one\n- two\nthree\n- four')
    await select('four', 0)
    key('Backspace')
    expect(text()).toBe('- one\n- two\nthree\nfour')
    key('Backspace')
    expect(text()).toBe('- one\n- two\nthreefour')
    act(() => {
      view().dispatch(
        view().state.tr.setSelection(view().state.selection.constructor.prototype.constructor.create(view().state.doc, 3, view().state.doc.content.size - 1)),
      )
    })
    fireEvent.click(button('Bulleted list'))
    expect(text()).toBe('- one\n- two\n- threefour')
    fireEvent.click(button('Bulleted list'))
    expect(text()).toBe('one\ntwo\nthreefour')
  })

  it('marks typed by hand become formatting', async () => {
    await open('')
    type('a **big** dog, *so* {guest:Linda} said 5*3*2')
    expect(area().textContent).toBe('a big dog, so Linda said 5*3*2')
    expect(text()).toBe('a **big** dog, *so* {guest:Linda} said 5*3*2')
    expect(shown()).toBe(
      '<div>a <strong>big</strong> dog, <em>so</em> <mark class="scene-mark is-guest" aria-description="Guest">Linda</mark> said 5*3*2</div>',
    )
    cleanup()
    await open('')
    type('***all*** of **it, *and* more**')
    expect(shown()).toBe('<div><strong><em>all</em></strong> of <strong>it, <em>and</em> more</strong></div>')
  })

  it('paste: only the text, its lines as lines, in a list as items', async () => {
    await open('one two')
    await select('two')
    paste('three\r\nfour')
    expect(text()).toBe('one three\nfour')
    expect(shown()).toBe('<div>one three</div><div>four</div>')
    cleanup()
    await open('- one')
    await select('one', 3)
    paste(' x\ny')
    expect(text()).toBe('- one x\n- y')
  })

  it('Esc, Ctrl+Enter and Tab are left to the page', async () => {
    await open('one')
    for (const [k, o] of [
      ['Escape', {}],
      ['Enter', { ctrlKey: true }],
      ['Tab', {}],
    ] as const)
      expect(key(k, o), k).toBe(true) // not prevented
    expect(text()).toBe('one')
  })

  it('while Chinese is being composed nothing is reformatted', async () => {
    await open('')
    const v = view()
    Object.defineProperty(v, 'composing', { get: () => true, configurable: true })
    type('**a**')
    expect(shown()).toBe('<div>**a**</div>')
    delete (v as unknown as { composing?: unknown }).composing
    act(() => {
      fireEvent.compositionEnd(area())
    })
    await waitFor(() => expect(shown()).toBe('<div><strong>a</strong></div>'))
    expect(text()).toBe('**a**')
  })

  it('the label names it and gives it the focus; a scene that loads later is shown, without an undo step', async () => {
    await open('one')
    ;(document.activeElement as HTMLElement).blur()
    act(() => {
      fireEvent.click(screen.getByText('Scene'))
    })
    expect(document.activeElement).toBe(area())
    changed.mockClear()
    fireEvent.click(screen.getByText('load'))
    expect(area().textContent).toBe('Martin loaded')
    key('z', { ctrlKey: true })
    expect([area().textContent, changed.mock.calls.length]).toEqual(['Martin loaded', 0])
  })

  it('the toolbar is one tab stop; the arrow keys move in it', async () => {
    await open('')
    const buttons = within(screen.getByRole('toolbar')).getAllByRole('button')
    expect(buttons.map((b) => b.tabIndex)).toEqual([0, -1, -1, -1, -1, -1, -1])
    act(() => buttons[0].focus())
    fireEvent.keyDown(buttons[0], { key: 'ArrowRight' })
    expect(document.activeElement).toBe(buttons[1])
    fireEvent.keyDown(buttons[1], { key: 'End' })
    expect(document.activeElement).toBe(buttons[6])
    expect(buttons.map((b) => b.tabIndex)).toEqual([-1, -1, -1, -1, -1, -1, 0])
  })
})
