import { useEffect, useState } from 'react'
import { api, peek } from '../api'
import { formatBytes, formatDateTime } from '../format'
import { useLabels } from '../settings'

interface Report {
  dry_run: boolean
  applied: boolean
  counts: Record<string, { added: number; updated: number; unchanged: number }>
  changes: string[]
  changes_total: number
  warnings: string[]
  errors: string[]
  cards_created: number
}

interface Backups { folder: string; data_folder: string; backups: { name: string; size: number; modified: string }[] }

export default function ImportPage() {
  const L = useLabels()
  const [file, setFile] = useState<File | null>(null)
  const [entity, setEntity] = useState('')
  const [report, setReport] = useState<Report | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [backups, setBackups] = useState<Backups | null>(() => peek('/api/backups'))

  const loadBackups = () => api.get<Backups>('/api/backups').then(setBackups)
  useEffect(() => { loadBackups() }, [])

  const run = async (dry: boolean) => {
    if (!file) return
    setErr('')
    setBusy(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('dry_run', dry ? 'true' : 'false')
      if (entity) fd.append('entity', entity)
      setReport(await api.post<Report>('/api/import', fd))
    } catch (e) {
      setErr((e as Error).message)
      setReport(null)
    } finally {
      setBusy(false)
    }
  }

  const isCsv = file?.name.toLowerCase().endsWith('.csv')

  return (
    <div className="page narrow">
      <h1>Import and backup</h1>
      <h2>Import content</h2>
      <p className="muted">
        Import from a <b>.json</b> file (format <code>ziying-content/1</code>; see <code>examples/</code>) or from one{' '}
        <b>.csv</b> file per kind of item. Every item must be complete: a preview with any problem lists every one of them and
        nothing is written. Referenced {L.lc('guests')}, {L.lc('places')} and {L.lc('objects')} must exist or be in the same
        file. Empty values never erase existing ones, and importing the same file twice changes nothing. Your review history
        is never touched.
      </p>
      <div className="import-box">
        <input type="file" accept=".json,.csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setReport(null) }} />
        {isCsv && (
          <select value={entity} onChange={(e) => setEntity(e.target.value)}>
            <option value="">CSV holds… (guess from name)</option>
            <option value="characters">characters</option>
            <option value="guests">guests</option>
            <option value="places">places</option>
            <option value="spots">spots</option>
            <option value="objects">objects</option>
            <option value="words">words</option>
          </select>
        )}
        <button className="btn" disabled={!file || busy} onClick={() => run(true)}>Preview</button>
        <button className="btn primary" disabled={!file || busy || !report || !report.dry_run || report.errors.length > 0} onClick={() => run(false)}>
          Apply
        </button>
      </div>
      <p className="tiny muted">
        CSV templates:{' '}
        {['characters', 'words', 'guests', 'places', 'spots', 'objects'].map((e, i) => (
          <span key={e}>{i > 0 && ', '}<a href={`/api/import/templates/${e}.csv`}>{e}.csv</a></span>
        ))}
        . In characters.csv, <code>guest</code> is an initial, <code>place</code> a final, <code>objects</code> a space-separated
        list of glyphs in {L.lc('scene')} order and <code>audio</code> a |-separated list of paths inside your media folder. In
        guests.csv, <code>category</code> is male, female, fictional or custom. spots.csv names the {L.lc('spot')} of each tone
        (1–5) of a {L.lc('place')}: <code>final, tone, name, notes</code>. words.csv has{' '}
        <code>word, pinyin, meaning, level, order, notes</code>; pinyin with tone marks or tone numbers (stored with marks).
        {' '}{L.t('words')} whose characters are not in your characters yet are imported with a warning and stay locked.{' '}
        <a href="/api/export/words.csv">Export words.csv</a>
      </p>
      {err && <p className="error">{err}</p>}
      {report && (
        <section className={`card-block report ${report.applied ? 'applied' : ''}`}>
          <h2>{report.applied ? 'Imported' : report.errors.length ? 'Cannot import: fix these errors first' : 'Preview (nothing written yet)'}</h2>
          <table className="data-table compact">
            <thead><tr><th></th><th>Added</th><th>Updated</th><th>Unchanged</th></tr></thead>
            <tbody>
              {Object.entries(report.counts).map(([k, c]) => (
                <tr key={k}><td>{k}</td><td>{c.added}</td><td>{c.updated}</td><td className="muted">{c.unchanged}</td></tr>
              ))}
            </tbody>
          </table>
          <p>{report.cards_created} new review cards {report.applied ? 'created' : 'would be created'}.</p>
          {report.errors.length > 0 && (
            <><h3 className="error">Errors</h3><ul>{report.errors.map((e) => <li key={e} className="error">{e}</li>)}</ul></>
          )}
          {report.warnings.length > 0 && (
            <><h3>Warnings</h3><ul>{report.warnings.map((w) => <li key={w}>{w}</li>)}</ul></>
          )}
          {report.changes.length > 0 && (
            <details>
              <summary>{report.changes_total} changes</summary>
              <pre className="changes">{report.changes.join('\n')}</pre>
            </details>
          )}
        </section>
      )}

      <h2 className="section-gap">Export</h2>
      <p className="muted">One JSON file with all content, cards, review history and settings. It doubles as a content import file.</p>
      <div className="button-row"><a className="btn" href="/api/export">Download full export</a></div>

      <h2 className="section-gap">Backups</h2>
      <p className="muted">
        A backup zip (database + media) is made automatically every time the app starts; the last 14 are kept. To restore, stop
        the app and run <code>uv run ziying restore &lt;zip&gt;</code>.
      </p>
      <div className="button-row"><button className="btn" onClick={async () => { await api.post('/api/backups'); loadBackups() }}>Back up now</button></div>
      {backups && (
        <>
          <p className="tiny muted">Data folder: <code>{backups.data_folder}</code></p>
          <table className="data-table compact">
            <tbody>
              {backups.backups.slice(0, 20).map((b) => (
                <tr key={b.name}>
                  <td><a href={`/api/backups/${b.name}`}>{b.name}</a></td>
                  <td className="muted">{formatBytes(b.size)}</td>
                  <td className="muted">{formatDateTime(b.modified)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  )
}
