// A scratch app for the browser tools: started on an empty temporary data folder and a free port, stopped and deleted afterwards.
// Never the user's app or data.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const python = join(ROOT, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
const freePort = () =>
  new Promise((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => ok(port))
    })
  })

/** Whatever the page's Content-Security-Policy refuses goes to the console as an error, and so fails the run. */
export const watchPolicy = (context) =>
  context.addInitScript(() =>
    document.addEventListener('securitypolicyviolation', (e) => console.error(`refused by the page's policy: ${e.effectiveDirective} ${e.blockedURI}`)),
  )

/** Calls `job({ url, data })` with the app running. `resources`: a folder that `ziying setup` has filled, linked and never changed. */
export async function withScratchApp(job, resources) {
  const data = mkdtempSync(join(tmpdir(), 'ziying-walk-'))
  let app
  try {
    if (resources) symlinkSync(resources, join(data, 'resources'), 'junction') // removing the folder removes only the link
    const port = await freePort(),
      url = `http://127.0.0.1:${port}`
    const env = { ...process.env, PYTHONPATH: join(ROOT, 'src'), PYTHONUTF8: '1' }
    app = spawn(python, ['-m', 'ziying.cli', '--data', data, 'run', '--no-browser', '--port', String(port)], { env, stdio: 'ignore' })
    for (let n = 0; ; n++) {
      if (
        await fetch(`${url}/api/about`).then(
          (r) => r.ok,
          () => false,
        )
      )
        break
      if (n > 120 || app.exitCode !== null) throw new Error('the app did not start')
      await pause(250)
    }
    return await job({ url, data })
  } finally {
    if (app && app.exitCode === null) {
      if (process.platform === 'win32') spawnSync('taskkill', ['/F', '/T', '/PID', String(app.pid)])
      else app.kill()
    }
    for (let n = 0; n < 20 && existsSync(data); n++) {
      // Windows lets go of the database a moment after the app has ended
      try {
        rmSync(data, { recursive: true, force: true })
      } catch {
        await pause(250)
      }
    }
  }
}
