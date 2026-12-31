/* Import and backup: a card for each section, as in Settings. A chosen file is read once (importFile.ts) and previewed by itself (a dry
   run of the import); Apply sends the same content. A CSV whose name does not say what it holds asks for it first. */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { api, ApiError, peek } from '../api'
import { PartError } from '../components/ErrorPage'
import { PHONE, useMedia } from '../components/media'
import MissingMedia from '../components/MissingMedia'
import MoreBack from '../components/MoreBack'
import Select from '../components/Select'
import { showToast } from '../components/Toast'
import { formatBytes, formatDateTime, formatNumber, plural } from '../format'
import { CSV_COLUMNS, CSV_KINDS, guessKind, isCsv, readFile, type CsvKind } from '../importFile'
import { fillGifs } from '../mediaFill'
import { useLabels, useSettings } from '../settings'
import { failed } from '../toastText'
import { Tipped, whenCut } from '../components/TipButton'

interface Report {
  dry_run: boolean
  applied: boolean
  counts: Record<string, { added: number; updated: number; unchanged: number }>
  changes: string[]
  changes_total: number
  warnings: string[]
  errors: string[]
  cards_created: number
  /** guest categories that the file names and the user has not */
  new_categories: string[]
}
interface Backups {
  folder: string
  data_folder: string
  backups: { name: string; size: number; modified: string }[]
}
/** The chosen file; `kind`: what a CSV holds, null while nobody said. */
interface Picked {
  file: File
  csv: boolean
  kind: CsvKind | null
}

/** The text at the left, what it is for at the right edge, centred on it; on a phone under it, as wide as the card. */
const Split = ({ children, action }: { children: ReactNode; action: ReactNode }) => (
  <div className="card-split">
    <div>{children}</div>
    {action}
  </div>
)

export default function ImportPage({ params }: { params?: URLSearchParams }) {
  const [imports, setImports] = useState(0)
  const [backups, setBackups] = useState<Backups | null>(() => peek('/api/backups'))
  const [noBackups, setNoBackups] = useState<unknown>(null)
  const loadBackups = () =>
    api
      .get<Backups>('/api/backups')
      .then((b) => {
        setBackups(b)
        setNoBackups(null)
      })
      .catch(setNoBackups)
  const backUp = () =>
    api
      .post('/api/backups')
      .then(loadBackups)
      .catch((e) => showToast({ kind: 'error', text: failed.backup((e as Error).message) }))
  useEffect(() => {
    loadBackups()
  }, [])
  const L = useLabels()
  const { reload } = useSettings()

  return (
    <div className="page narrow">
      <MoreBack />
      <h1>Import and backup</h1>
      <ImportCard
        onApplied={() => {
          setImports((n) => n + 1)
          reload().catch(() => {}) /* new categories */
          void fillGifs() /* the recordings came with the import */
        }}
      />

      <section className="card-block" aria-labelledby="sec-export">
        <Split
          action={
            <a className="btn" href="/api/export">
              Download full export
            </a>
          }
        >
          <h2 id="sec-export">Export</h2>
          <p className="tiny muted measure">One JSON file with all your content, cards, review history and settings. You can import it again.</p>
          <p className="tiny muted measure">
            Only your {L.lc('words')}: <a href="/api/export/words.csv">Export words.csv</a>
          </p>
        </Split>
      </section>

      <section className="card-block" aria-labelledby="sec-backups">
        <Split
          action={
            <button type="button" className="btn" onClick={backUp}>
              Back up now
            </button>
          }
        >
          <h2 id="sec-backups">Backups</h2>
          <p className="tiny muted measure">Made every time the app starts. The last 14 are kept.</p>
        </Split>
        {noBackups != null && !backups && <PartError error={noBackups} retry={loadBackups} />}
        {backups && (
          <>
            {backups.backups.length > 0 && (
              <table className="data-table stack backup-list" aria-label="Backups">
                <tbody>
                  {backups.backups.slice(0, 20).map((b) => (
                    <tr key={b.name}>
                      <td>
                        <a href={`/api/backups/${b.name}`}>{b.name}</a>
                      </td>
                      <td data-label="Size" className="num muted">
                        {formatBytes(b.size)}
                      </td>
                      <td data-label="Made" className="num muted">
                        {formatDateTime(b.modified)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="tiny muted measure">
              To restore one, stop the app and run <code>uv run ziying restore &lt;zip&gt;</code>.
            </p>
            <p className="tiny muted measure">
              Your data is in <code>{backups.data_folder}</code>
            </p>
          </>
        )}
      </section>

      <MissingMedia key={imports} asked={params?.get('field') === 'media'} />
    </div>
  )
}

function ImportCard({ onApplied }: { onApplied: () => void }) {
  const L = useLabels()
  const phone = useMedia(PHONE)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [report, setReport] = useState<Report | null>(null)
  const [failure, setFailure] = useState<unknown>(null) // the preview did not come, and it is not the file's fault
  const [unread, setUnread] = useState(false)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const turn = useRef(0) // the file or kind chosen last: only its answers count
  const id = useId()
  const nameOf = (kind: string) => {
    const t = L.t(kind)
    return t.charAt(0).toUpperCase() + t.slice(1)
  }

  const send = async (p: Picked, dry: boolean): Promise<Report> => {
    const fd = new FormData()
    fd.append('file', p.file)
    fd.append('dry_run', dry ? 'true' : 'false')
    if (p.kind) fd.append('entity', p.kind)
    try {
      return await api.post<Report>('/api/import', fd)
    } catch (e) {
      // a file it cannot read at all: one problem, said like the others
      if (e instanceof ApiError && e.status < 500)
        return {
          dry_run: dry,
          applied: false,
          counts: {},
          changes: [],
          changes_total: 0,
          warnings: [],
          errors: [e.message],
          cards_created: 0,
          new_categories: [],
        }
      throw e
    }
  }
  const preview = (p: Picked) => {
    const mine = ++turn.current
    setPicked(p)
    setReport(null)
    setFailure(null)
    setUnread(false)
    if (p.csv && !p.kind) return
    send(p, true)
      .then((r) => {
        if (turn.current === mine) setReport(r)
      })
      .catch((e) => {
        if (turn.current === mine) setFailure(e)
      })
  }
  const choose = async (f: File) => {
    const mine = ++turn.current
    try {
      const file = await readFile(f)
      if (turn.current === mine) preview({ file, csv: isCsv(f.name), kind: isCsv(f.name) ? guessKind(f.name) : null })
    } catch {
      if (turn.current === mine) {
        reset()
        setUnread(true)
      }
    }
  }
  const reset = () => {
    turn.current++
    setPicked(null)
    setReport(null)
    setFailure(null)
    setUnread(false)
  }
  const cancel = () => {
    reset()
    input.current?.focus()
  }
  const apply = async () => {
    if (!picked || busy) return
    const mine = turn.current
    setBusy(true)
    try {
      const r = await send(picked, false)
      if (r.applied) onApplied()
      if (turn.current !== mine) return
      setReport(r)
      if (r.applied) {
        setPicked(null)
        input.current?.focus()
      }
    } catch (e) {
      showToast({ kind: 'error', text: failed.other((e as Error).message) })
    } finally {
      setBusy(false)
    }
  }

  const wrong = !!report && report.errors.length > 0
  // one input for Choose file and Change, so that it keeps the focus
  const pick = (
    <label key="pick" className={`btn file-btn${picked ? ' small' : ''}`}>
      {picked ? 'Change' : 'Choose file'}
      <input
        ref={input}
        type="file"
        accept=".json,.csv"
        className="sr-only"
        aria-label={picked ? 'Change the file' : 'Choose file'}
        aria-describedby={unread ? `${id}-unread` : picked ? undefined : `${id}-types`}
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = '' // so that the same file can be chosen again after a fix
          if (f) void choose(f)
        }}
      />
    </label>
  )
  const kind = picked?.csv && (
    <Select
      key="kind"
      label="What the CSV file holds"
      value={picked.kind ?? ''}
      onChange={(k) => {
        if (k) preview({ ...picked, kind: k as CsvKind })
      }}
      options={[...(picked.kind ? [] : [['', 'What does it hold?'] as [string, string]]), ...CSV_KINDS.map((k): [string, string] => [k, nameOf(k)])]}
    />
  )
  return (
    <section className="card-block import-card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>Import content</h2>
      <p className="tiny muted measure">Add or update your content from a file. You see a preview first, and nothing is saved until you press Apply.</p>
      <div className={`import-row${picked ? ' is-picked' : ''}${picked?.csv ? ' is-csv' : ''}`}>
        {picked && (
          <Tipped as="b" key="name" className="file-name" tip={whenCut()}>
            {picked.file.name}
          </Tipped>
        )}
        {phone ? [kind, pick] : [pick, kind]}
        {!picked && (
          <span key="types" id={`${id}-types`} className="muted">
            JSON or CSV
          </span>
        )}
        {picked && (
          <span key="go" className="import-go">
            <button type="button" className="btn" onClick={cancel}>
              Cancel
            </button>
            {report && !wrong && (
              <button type="button" className="btn primary" aria-disabled={busy || undefined} onClick={apply}>
                Apply
              </button>
            )}
          </span>
        )}
      </div>
      {unread && (
        <p id={`${id}-unread`} className="error field-error" role="alert">
          This file can’t be read. Check that it is still there, then choose it again
        </p>
      )}
      {failure != null && picked && <PartError error={failure} retry={() => preview(picked)} />}
      <div role="status">
        {report && wrong && (
          <div className="import-report">
            <h3>{plural(report.errors.length, 'problem')}</h3>
            <ul className="import-lines measure">
              {report.errors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
            <p className="tiny muted">Fix the file, then choose it again.</p>
          </div>
        )}
        {report && !wrong && <Counts report={report} nameOf={nameOf} />}
      </div>
      <div className="import-help">
        <div className="csv-templates" role="group" aria-labelledby={`${id}-csv`}>
          <span id={`${id}-csv`} className="tiny muted">
            CSV templates
          </span>
          {CSV_KINDS.map((k) => (
            <a key={k} className="btn small" href={`/api/import/templates/${k}.csv`} download={`${k}.csv`}>
              {nameOf(k)}
            </a>
          ))}
        </div>
        <details>
          <summary className="tiny muted">File format</summary>
          <FileFormat nameOf={nameOf} />
        </details>
      </div>
    </section>
  )
}

/** What the file would change, or did. */
function Counts({ report, nameOf }: { report: Report; nameOf: (kind: string) => string }) {
  const rows = Object.entries(report.counts)
  return (
    <div className="import-report">
      {rows.length === 0 ? (
        <p>There is nothing in this file.</p>
      ) : (
        <table className="data-table stack import-counts">
          <caption>{report.applied ? 'Imported' : 'Preview'}</caption>
          {/* on phones, where the head is not shown */}
          <thead>
            <tr>
              <th>{report.applied ? 'Imported' : 'Preview'}</th>
              <th className="num">Added</th>
              <th className="num">Updated</th>
              <th className="num">Unchanged</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([k, c]) => (
              <tr key={k}>
                <td>{nameOf(k)}</td>
                <td className="num" data-label="Added">
                  {formatNumber(c.added)}
                </td>
                <td className="num" data-label="Updated">
                  {formatNumber(c.updated)}
                </td>
                <td className="num muted" data-label="Unchanged">
                  {formatNumber(c.unchanged)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {report.cards_created > 0 && <p className="tiny muted">{plural(report.cards_created, 'new review card')}</p>}
      {report.new_categories?.length > 0 && (
        <p className="measure">
          {report.applied ? 'Added' : 'Adds'} {report.new_categories.length === 1 ? 'the category' : 'the categories'} {report.new_categories.join(', ')}
        </p>
      )}
      {report.warnings.length > 0 && (
        <div>
          <h3>{plural(report.warnings.length, 'warning')}</h3>
          <ul className="import-lines measure">
            {report.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}
      {report.changes.length > 0 && (
        <details>
          <summary className="tiny muted">{plural(report.changes_total, 'change')}</summary>
          <pre className="changes tiny">{report.changes.join('\n')}</pre>
        </details>
      )}
    </div>
  )
}

/** The rules for every file, then a row for each kind: its columns and what is special about them. */
function FileFormat({ nameOf }: { nameOf: (kind: string) => string }) {
  const L = useLabels()
  const notes: Record<CsvKind, ReactNode> = {
    characters: (
      <>
        <code>guest</code> is an initial and <code>place</code> a final. <code>objects</code> are glyphs in {L.lc('scene')}
        {' order with spaces between them. '}
        <code>audio</code> is a list of paths in your media folder with | between them.
      </>
    ),
    words: (
      <>
        <code>pinyin</code> has tone marks or tone numbers, and is saved with marks. If you don’t have all the characters of a {L.lc('word')} yet, you get a
        warning and it stays locked.
      </>
    ),
    guests: (
      <>
        <code>category</code> is optional and can be any name. One you don’t have yet is added to yours.
      </>
    ),
    places: <>The {L.lc('spots')} have a file of their own.</>,
    spots: (
      <>
        The name of the {L.lc('spot')} for each tone of a {L.lc('place')}. <code>tone</code> is a number from 1 to 5.
      </>
    ),
    objects: (
      <>
        <code>character</code> is optional: the character that the {L.lc('object')} also is, with the same glyph.
      </>
    ),
  }
  return (
    <dl className="format-list">
      <div>
        <dt>All files</dt>
        <dd>
          Every item must be complete. If one has a problem, nothing is saved and the preview lists every problem. The {L.lc('guests')}, {L.lc('places')}
          {' and '}
          {L.lc('objects')} that the file uses must exist already or be in it. Empty values never erase yours, and importing a file twice changes nothing. Your
          review history is never touched.
        </dd>
      </div>
      <div>
        <dt>JSON</dt>
        <dd>
          One file with every kind. The format is called <code>ziying-content/1</code>; there is an example in <code>examples/</code>.
        </dd>
      </div>
      {CSV_KINDS.map((k) => (
        <div key={k}>
          <dt>{nameOf(k)}</dt>
          <dd>
            <p>
              CSV columns: <code>{CSV_COLUMNS[k]}</code>
            </p>
            <p>{notes[k]}</p>
          </dd>
        </div>
      ))}
    </dl>
  )
}
