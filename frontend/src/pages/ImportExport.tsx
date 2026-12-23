import Select from '../components/Select'
import { useEffect, useState } from 'react'
import { api, peek, type LinkCandidate } from '../api'
import { formatBytes, formatDateTime, plural, withArticle } from '../format'
import { showToast } from '../components/Toast'
import { useLabels } from '../settings'
import MoreBack from '../components/MoreBack'
import Checkbox from '../components/Checkbox'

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
      <MoreBack />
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
          <Select label="What the CSV file holds" value={entity} onChange={setEntity}
                  options={[['', 'CSV holds… (guess from name)'], ...['characters', 'guests', 'places', 'spots', 'objects', 'words'].map((x): [string, string] => [x, x])]} />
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
        (1–5) of a {L.lc('place')}: <code>final, tone, name, notes</code>. In objects.csv, the optional <code>character</code> is
        the character the {L.lc('object')} also is, with the same glyph. words.csv has{' '}
        <code>word, pinyin, meaning, level, order, notes</code>; pinyin with tone marks or tone numbers (stored with marks).
        {' '}{L.t('words')} whose characters are not in your characters yet are imported with a warning and stay locked.{' '}
        <a href="/api/export/words.csv">Export words.csv</a>
      </p>
      {err && <p className="error">{err}</p>}
      {report && (
        <section className={`card-block report ${report.applied ? 'applied' : ''}`}>
          <h2>{report.applied ? 'Imported' : report.errors.length ? 'Cannot import: fix these errors first' : 'Preview (nothing written yet)'}</h2>
          <table className="data-table compact stack">
            <thead><tr><th></th><th>Added</th><th>Updated</th><th>Unchanged</th></tr></thead>
            <tbody>
              {Object.entries(report.counts).map(([k, c]) => (
                <tr key={k}><td>{k}</td><td data-label="Added">{c.added}</td><td data-label="Updated">{c.updated}</td><td data-label="Unchanged" className="muted">{c.unchanged}</td></tr>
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

      <ObjectLinks />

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
          <table className="data-table compact stack">
            <tbody>
              {backups.backups.slice(0, 20).map((b) => (
                <tr key={b.name}>
                  <td><a href={`/api/backups/${b.name}`}>{b.name}</a></td>
                  <td data-label="Size" className="muted">{formatBytes(b.size)}</td>
                  <td data-label="Made" className="muted">{formatDateTime(b.modified)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  )
}

/** Objects whose glyph is also a character's, to link by hand: nothing is chosen at first, and only what is chosen
 *  gets linked. */
function ObjectLinks() {
  const L = useLabels()
  const [found, setFound] = useState<LinkCandidate[] | null>(null)
  const [chosen, setChosen] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const run = async (f: () => Promise<void>) => {
    setBusy(true); setErr('')
    try { await f() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const find = async () => { setChosen([]); setFound(await api.get<LinkCandidate[]>('/api/object-links')) }
  const link = async () => {
    const { linked } = await api.post<{ linked: number }>('/api/object-links', { object_ids: chosen })
    showToast({ text: `${plural(linked, L.lc('object'), L.lc('objects'))} linked` })
    await find()
  }
  return (
    <section aria-labelledby="sec-links">
      <h2 className="section-gap" id="sec-links">Characters that are also {L.lc('objects')}</h2>
      <p className="muted">
        Linking {withArticle(L.lc('object'))} to the character with the same glyph shares the glyph, the recording and the strokes. Each keeps
        its own name, notes and review cards.
      </p>
      <div className="button-row"><button type="button" className="btn" disabled={busy} onClick={() => run(find)}>Find characters that are also {L.lc('objects')}</button></div>
      {err && <p className="error" role="alert">{err}</p>}
      {found && found.length === 0 && <p className="muted" role="status">None left to link.</p>}
      {found && found.length > 0 && (
        <>
          <ul className="plain-list link-list">
            {found.map((c) => (
              <li key={c.id}>
                <Checkbox checked={chosen.includes(c.id)}
                          onChange={(on) => setChosen((x) => (on ? [...x, c.id] : x.filter((i) => i !== c.id)))}>
                  <span className="link-list-glyph" lang="zh-CN">{c.glyph}</span>
                  <span>{c.meaning}</span>
                  <span className="muted">character: {[c.keyword, c.pinyin, `Level ${c.level}`].filter(Boolean).join(', ')}</span>
                </Checkbox>
              </li>
            ))}
          </ul>
          <div className="button-row"><button type="button" className="btn primary" disabled={busy || chosen.length === 0} onClick={() => run(link)}>
            {chosen.length ? `Link ${chosen.length} selected` : 'Link selected'}</button></div>
        </>
      )}
    </section>
  )
}
