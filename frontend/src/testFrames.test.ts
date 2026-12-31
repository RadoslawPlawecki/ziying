import { expect, it, vi } from 'vitest'
import { endFrames } from './testFrames'

it('no frame runs once a file has ended, neither one asked for before nor one after', async () => {
  const run = vi.fn()
  requestAnimationFrame(run)
  await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1))
  requestAnimationFrame(run)
  endFrames()
  requestAnimationFrame(run)
  await new Promise((r) => setTimeout(r, 80))
  expect(run).toHaveBeenCalledTimes(1)
})
