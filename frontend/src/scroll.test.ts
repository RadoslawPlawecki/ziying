import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { pageScrollTo, pageScrollTop, scrollKeyTarget, scroller } from './scroll'

const key = (k: string, shift = false) => ({ key: k, shiftKey: shift, altKey: false, ctrlKey: false, metaKey: false })

describe('where the page scrolls', () => {
  afterEach(() => { document.body.innerHTML = '' })

  it('<main> when the stylesheet makes it the scroll area, else the window', () => {
    document.body.innerHTML = '<div class="app"><main></main></div>'
    expect(scroller()).toBeNull() // no overflow set: the window (a phone, or the tests)
    const main = document.querySelector('main')!
    main.style.overflowY = 'auto'
    expect(scroller()).toBe(main)
    pageScrollTo(120)
    expect(main.scrollTop).toBe(120)
    expect(pageScrollTop()).toBe(120)
  })

  it('from 760 px up the window never scrolls and <main> does, with a thin scrollbar; a phone keeps the window', () => {
    const css = readFileSync(join(__dirname, 'index.css'), 'utf8')
    const desktop = /@media \(min-width: 760px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? ''
    expect(desktop).toMatch(/html \{ overflow: hidden;/)
    expect(desktop).toMatch(/\.app > main \{[^}]*overflow: hidden auto;[^}]*scrollbar-width: thin; scrollbar-color: var\(--scrollbar\) transparent;/)
    expect(css).toMatch(/@media \(max-width: 759px\) \{ html \{ scrollbar-gutter: stable; \} \}/)
  })
})

describe('keys that scroll the page with the focus on no element', () => {
  it('a screen for Space and Page Down/Up, a line for the arrows, the ends for Home and End, kept inside the page', () => {
    expect(scrollKeyTarget(key('PageDown'), 0, 800, 3000)).toBe(700)
    expect(scrollKeyTarget(key(' '), 100, 800, 3000)).toBe(800)
    expect(scrollKeyTarget(key(' ', true), 800, 800, 3000)).toBe(100)
    expect(scrollKeyTarget(key('PageUp'), 300, 800, 3000)).toBe(0)
    expect(scrollKeyTarget(key('ArrowDown'), 0, 800, 3000)).toBe(40)
    expect(scrollKeyTarget(key('ArrowUp'), 20, 800, 3000)).toBe(0)
    expect(scrollKeyTarget(key('End'), 0, 800, 3000)).toBe(2200)
    expect(scrollKeyTarget(key('Home'), 900, 800, 3000)).toBe(0)
    expect(scrollKeyTarget(key('j'), 0, 800, 3000)).toBeNull()
    expect(scrollKeyTarget({ ...key('PageDown'), ctrlKey: true }, 0, 800, 3000)).toBeNull()
  })
})
