/* What a page shows in its place when it cannot be shown, inside the layout: a title, one sentence, one main action.
   - OfflineError: the server does not answer. It asks again (connection.ts) and calls `retry` once it does.
   - 404 with `gone`: the item is no longer there.
   - anything else, a crash too: "Something went wrong", the error's text folded away under Details.
   PartError: the same for one tile, panel or dialog, in its place. No raw error text, nothing in red. */
import { useState, type ReactNode } from 'react'
import { ApiError, OfflineError } from '../api'
import { BACK, isUp, useKeepTrying } from '../connection'
import { keptAnswer } from '../keptAnswer'

/** What was looked for, when it can be gone: "This word no longer exists", "Go to Words". */
export interface Gone {
  what: string
  list: string
  href: string
  onLeave?: () => void
}

export const isOffline = (e: unknown) => e instanceof OfflineError
export const isGone = (e: unknown) => e instanceof ApiError && e.status === 404

function Page({ title, children, actions, more }: { title: string; children?: ReactNode; actions: ReactNode; more?: ReactNode }) {
  return (
    <div className="page narrow error-page" role="alert">
      <h1>{title}</h1>
      {children}
      <div className="button-row">{actions}</div>
      {more}
    </div>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="btn small"
      onClick={() => {
        navigator.clipboard
          ?.writeText(text)
          .then(() => setCopied(true))
          .catch(() => {})
      }}
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  )
}

/** The error as text, for a report: what was asked, what came back, where it broke. */
function detailOf(e: unknown): string {
  if (e instanceof ApiError) return e.detail
  return e instanceof Error ? e.stack || `${e.name}: ${e.message}` : String(e)
}

/** The command of the README. */
export const START_COMMAND = 'uv run ziying'

export default function ErrorPage({ error, retry, gone }: { error: unknown; retry?: () => void; gone?: Gone }) {
  if (isOffline(error)) return <Offline retry={retry} />
  if (gone && isGone(error)) return <GonePage {...gone} />
  const kept = keptAnswer.get()
  return (
    <Page
      title="Something went wrong"
      actions={
        <button type="button" className="btn primary" onClick={() => window.location.reload()}>
          Reload
        </button>
      }
      more={
        <details className="error-details">
          <summary>Details</summary>
          <pre>{detailOf(error)}</pre>
          <CopyButton text={detailOf(error)} />
        </details>
      }
    >
      <p>{kept ? 'Your last answer is not saved yet. Reload to send it.' : 'Your reviews are saved.'}</p>
    </Page>
  )
}

function Offline({ retry }: { retry?: () => void }) {
  const tryNow = useKeepTrying(true, async () => {
    if (!(await isUp())) return false
    window.dispatchEvent(new Event(BACK))
    if (retry) retry()
    else window.location.reload()
    return false // this page goes away when its data is here; until then it goes on asking
  })
  return (
    <Page
      title="Ziying is not running"
      actions={
        <button type="button" className="btn primary" onClick={tryNow}>
          Try again
        </button>
      }
    >
      <p>Start it again on this computer. This page will reconnect by itself.</p>
      <p className="error-command">
        <code>{START_COMMAND}</code>
        <CopyButton text={START_COMMAND} />
      </p>
    </Page>
  )
}

export function GonePage({ what, list, href, onLeave }: Gone) {
  return (
    <Page
      title={`This ${what} no longer exists`}
      actions={
        <a className="btn primary" href={`#${href}`} onClick={onLeave}>
          Go to {list}
        </a>
      }
    >
      <p>It was deleted.</p>
    </Page>
  )
}

export function NotFoundPage() {
  return (
    <Page
      title="Page not found"
      actions={
        <a className="btn primary" href="#/">
          Go to Dashboard
        </a>
      }
    >
      <p>Nothing is at this address.</p>
    </Page>
  )
}

/** One part of a page that could not load; everything around it stays. `gone`: what no longer exists ("word"). */
export function PartError({ error, retry, gone }: { error: unknown; retry: () => void; gone?: string }) {
  const offline = isOffline(error)
  const tryNow = useKeepTrying(offline, async () => {
    if (await isUp()) retry()
    return false
  })
  if (gone && isGone(error))
    return (
      <p className="part-error muted" role="status">
        This {gone} no longer exists
      </p>
    )
  return (
    <p className="part-error" role="status">
      <span className="muted">{offline ? 'Ziying is not running' : 'This could not be loaded'}</span>
      <button type="button" className="btn small" onClick={offline ? tryNow : retry}>
        Try again
      </button>
    </p>
  )
}
