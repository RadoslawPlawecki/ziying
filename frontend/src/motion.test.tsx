import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { rubberBand } from './components/useSwipeDismiss'
import Swap from './components/Swap'
import { layoutMoving, startLayoutMove } from './layoutMove'
import { firstInTab, motionVars, MOTION, tween } from './motion'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

const reduced = (on: boolean) =>
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: on && q.includes('reduce'),
    addEventListener() {},
    removeEventListener() {},
  }))

describe('the motion tokens', () => {
  it('turn into seconds for Motion, with a delay only when there is one', () => {
    expect(tween(160)).toEqual({ duration: 0.16, ease: [0, 0, 0.58, 1] })
    expect(tween(200, [0.42, 0, 0.58, 1], 80)).toEqual({ duration: 0.2, ease: [0.42, 0, 0.58, 1], delay: 0.08 })
  })

  it('reach the stylesheet as variables; under reduced motion nothing moves or blurs, fades take 80 ms', () => {
    const root = document.createElement('div')
    reduced(false)
    motionVars(root)
    expect([root.style.getPropertyValue('--t-move'), root.style.getPropertyValue('--press-scale'), root.style.getPropertyValue('--icon-blur')]).toEqual([
      '200ms',
      '0.97',
      '2px',
    ])
    reduced(true)
    motionVars(root)
    expect(['--t-move', '--t-press', '--t-fill', '--press-scale', '--icon-blur', '--t-icon', '--t-tooltip'].map((k) => root.style.getPropertyValue(k))).toEqual(
      ['0ms', '0ms', '0ms', '1', '0px', `${MOTION.reduced}ms`, `${MOTION.reduced}ms`],
    )
  })

  it('the Dashboard enters once per browser tab', () => {
    expect(firstInTab('ziying-dashboard-entered')).toBe(true)
    expect(firstInTab('ziying-dashboard-entered')).toBe(false)
    sessionStorage.clear() // a new tab
    expect(firstInTab('ziying-dashboard-entered')).toBe(true)
  })
})

describe('a sheet pulled up past its rest', () => {
  it('follows ever less of the pull, and never more than its height', () => {
    const h = 400
    const at = [10, 100, 400, 4000].map((d) => -rubberBand(d, h))
    expect(at[0]).toBeCloseTo(10 * 0.55, 0) // at first about half the pull
    for (let i = 1; i < at.length; i++) expect(at[i]).toBeGreaterThan(at[i - 1])
    expect(at.every((y, i) => y < [10, 100, 400, 4000][i] && y < h)).toBe(true)
    expect(rubberBand(0, h)).toBeCloseTo(0)
  })
})

describe('a layout move (the sidebar folding)', () => {
  it('a part that gets narrower takes its end width at the start; one that gets wider at the end', async () => {
    // jsdom lays out nothing: the width is what the test says it is
    let width = 600
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        return this.dataset.box ? width : 0
      },
    })
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    const { useSettledWidth } = await import('./layoutMove')
    const seen: (number | null)[] = []
    function Part() {
      const [ref, w] = useSettledWidth<HTMLDivElement>()
      seen.push(w)
      return <div ref={ref} data-box="1" />
    }
    render(<Part />)
    try {
      // narrower: 600 → 420, set before the first frame of the move
      let end = () => {}
      act(() => {
        end = startLayoutMove(
          () => {
            width = 420
          },
          () => {
            width = 600
          },
        )
      })
      expect(layoutMoving()).toBe(true)
      expect(seen.at(-1)).toBe(420)
      width = 500 // a frame in between: nothing follows it
      act(() => end())
      expect(layoutMoving()).toBe(false)
      expect(seen.at(-1)).toBe(500) // measured again at the end
      // wider: 500 → 680, only when the move ends
      act(() => {
        end = startLayoutMove(
          () => {
            width = 680
          },
          () => {
            width = 500
          },
        )
      })
      expect(seen.at(-1)).toBe(500)
      width = 680
      act(() => end())
      expect(seen.at(-1)).toBe(680)
      act(() => end()) // twice is once
      expect(layoutMoving()).toBe(false)
    } finally {
      delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth
    }
  })
})

describe('a value replaced by another', () => {
  it('shows the new one at once, in the same cell as the old one while it goes', async () => {
    const view = render(<Swap value="4" className="big-number" />)
    const box = view.container.querySelector('.swap.big-number')!
    expect(box.textContent).toBe('4')
    view.rerender(<Swap value="5" className="big-number" />)
    expect(box.lastElementChild!.textContent).toBe('5')
    await vi.waitFor(() => expect(box.textContent).toBe('5'))
  })
})
