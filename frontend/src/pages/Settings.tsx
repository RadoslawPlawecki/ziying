import Select from '../components/Select'
import { useEffect, useRef, useState } from 'react'
import Field from '../components/Field'
import { PageSkeleton } from '../components/Skeleton'
import { api, peek, type AppSettings, type ResourceStatus, type SettingsResponse } from '../api'
import AppearanceSettings from '../components/Appearance'
import { Modal } from '../components/Pickers'
import { formatBytes, formatNumber, plural } from '../format'
import { useLabels, useSettings } from '../settings'
import { playRatingSound } from '../sounds'
import { Presence } from '../components/Presence'
import { SlideMark } from '../components/Moving'
import Checkbox from '../components/Checkbox'
import { showToast } from '../components/Toast'
import { TabStrip } from '../components/LibraryTabs'
import { useTabSwipe } from '../components/useTabSwipe'
import { PHONE, useMedia } from '../components/media'
import { pageScrollTo } from '../scroll'
import { BOOLS, NUMBERS, paramLabel, sectionOf, settingsSections, type SettingsSection } from '../settingsIndex'

const generalOf = (d: SettingsResponse) =>
  Object.fromEntries([...NUMBERS, ...BOOLS, ['word_unlock'] as const].map(([k]) => [k, d.settings[k]]))
const paramsOf = (d: SettingsResponse) => Object.fromEntries(Object.entries(d.settings.scheduler.params).map(([k, v]) => [k, fmt(v)]))

const MAIN = { get current() { return document.querySelector<HTMLElement>('.app > main') } }

/** The first focusable control of a setting (its own element, inside it, or after its heading). */
const FOCUSABLE = 'input, button, select, textarea, summary, [tabindex]:not([tabindex="-1"])'
function focusSetting(el: HTMLElement) {
  const target = el.matches(FOCUSABLE) ? el : el.querySelector<HTMLElement>(FOCUSABLE)
    ?? (el.nextElementSibling?.matches(FOCUSABLE) ? el.nextElementSibling as HTMLElement : el.nextElementSibling?.querySelector<HTMLElement>(FOCUSABLE))
  el.scrollIntoView({ block: 'center' })
  target?.focus({ preventScroll: true })
}

/** Settings: every section on one page; on a phone one section a tab (a strip at the top, sticky; a swipe moves to
 *  the next or previous one). `?field=<id>` (the global search, settingsIndex.ts) opens a setting: its section, in
 *  view, focused; `?section=<id>` a section. */
export default function SettingsPage({ params: query }: { params?: URLSearchParams }) {
  const L = useLabels()
  const phone = useMedia(PHONE)
  const field = query?.get('field') ?? null
  const sections = settingsSections(L)
  const [tab, setTab] = useState<SettingsSection>(() => (field && sectionOf(field, L))
    || (sections.find((x) => x.id === query?.get('section'))?.id ?? 'appearance'))
  const show = (id: SettingsSection) => !phone || tab === id
  const at = sections.findIndex((x) => x.id === tab)
  const pick = (id: string) => {
    setTab(id as SettingsSection)
    window.history.replaceState(window.history.state, '', `#/settings?section=${id}`) // the address, no new page
    pageScrollTo(0)
  }
  const swipeBox = useRef<HTMLDivElement>(null)
  const { save: saveSettings, reload } = useSettings()
  // opened from the cache when the data is there (api.ts), so the page appears whole at once
  const first = useState(() => peek<SettingsResponse>('/api/settings'))[0]
  const [data, setData] = useState<SettingsResponse | null>(first)
  const [general, setGeneral] = useState<Record<string, any>>(() => (first ? generalOf(first) : {}))
  const [params, setParams] = useState<Record<string, string>>(() => (first ? paramsOf(first) : {}))
  const [customLabel, setCustomLabel] = useState(first?.settings.guest_custom_category_label ?? '')
  const [labels, setLabels] = useState<Record<string, string>>(() => ({ ...first?.labels.labels }))
  const [res, setRes] = useState<ResourceStatus | null>(() => peek('/api/resources'))
  const [err, setErr] = useState('')
  // anywhere on the page (<main>, under a short section too); the sections follow the finger
  useTabSwipe(MAIN, phone && !!data, // once the sections are there (not the skeleton)
    (dir) => { const next = sections[at + dir]; if (next) pick(next.id); return true },
    (dir) => !!sections[at + dir], () => swipeBox.current)

  const load = () =>
    api.get<SettingsResponse>('/api/settings').then((d) => {
      setData(d)
      setGeneral(generalOf(d))
      setParams(paramsOf(d))
      setCustomLabel(d.settings.guest_custom_category_label)
      setLabels({ ...d.labels.labels })
    })
  const loadRes = () => api.get<ResourceStatus>('/api/resources').then(setRes).catch(() => {})
  useEffect(() => { load(); loadRes() }, [])
  // another section asked for while the page is open (an address of the same page)
  const asked = query?.get('section')
  useEffect(() => { const x = sections.find((y) => y.id === asked); if (x) setTab(x.id) }, [asked]) // eslint-disable-line react-hooks/exhaustive-deps
  // a setting asked for: its section, then the field in view and focused, once the page is there
  const shown = useRef<string | null>(null)
  useEffect(() => {
    if (!field || !data || shown.current === field) return
    const sec = sectionOf(field, L)
    if (phone && sec && sec !== tab) { setTab(sec); return }
    const el = document.querySelector<HTMLElement>(`[data-setting="${CSS.escape(field)}"]`)
    if (!el) return
    shown.current = field
    focusSetting(el)
  }, [field, data, tab, phone]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!res?.job.running) return
    const t = window.setTimeout(loadRes, 1000)
    return () => window.clearTimeout(t)
  }, [res])

  if (!data) return <PageSkeleton title="Settings" />
  const name = data.settings.scheduler.name
  const docs = data.param_docs?.[name] ?? {}
  const defaults = data.default_params?.[name] ?? {}

  const apply = async (patch: Partial<AppSettings>) => {
    setErr('')
    try {
      const r = await saveSettings(patch)
      setData((d) => (d ? { ...d, ...r } : d))
      if (patch.labels_preset) setLabels({ ...r.labels.labels })
    } catch (e) { setErr((e as Error).message) }
  }

  const save = async () => {
    setErr('')
    try {
      const parsed: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(params)) parsed[k] = parse(v, defaults[k])
      const body = {
        ...Object.fromEntries(Object.entries(general).map(([k, v]) => [k, typeof v === 'boolean' || k === 'word_unlock' ? v : Number(v)])),
        guest_custom_category_label: customLabel,
        scheduler: { name, params: parsed },
      }
      await saveSettings(body as Partial<AppSettings>)
      showToast({ text: 'Settings saved', detail: 'They apply from the next answer' })
      load()
      reload()
    } catch (e) { setErr((e as Error).message) }
  }

  const saveLabels = () => apply({ labels_preset: 'custom', labels })

  const rebuild = async () => {
    if (!confirm('Recompute every card from its review history with the current scheduler settings? A backup is made first.')) return
    const r = await api.post<{ cards: number; reviews_replayed: number }>('/api/rebuild', { confirm: true })
    showToast({ text: 'Schedules rebuilt', detail: `${plural(r.cards, 'card')} from ${plural(r.reviews_replayed, 'review')}` })
  }

  const setup = async () => {
    if (!res) return
    const total = res.resources.reduce((s, r) => s + r.download_size, 0)
    if (!confirm(`Download about ${formatBytes(total)} into ${res.folder}? Afterwards everything works offline.`)) return
    try { await api.post('/api/resources/setup', { confirm: true }); loadRes() } catch (e) { setErr((e as Error).message) }
  }

  return (
    <div className="page narrow">
      {phone && <TabStrip label="Settings sections" tabs={sections} active={tab} onSelect={pick} />}
      <h1>Settings</h1>

      <div ref={swipeBox} className="settings-sections">
      {show('appearance') && <AppearanceSettings />}

      {show('vocabulary') && <section className="card-block">
        <h2>Vocabulary</h2>
        <p className="tiny muted">Labels change only what is shown; your data, the API and the file formats stay the same.</p>
        <div className="settings-list">
          <label data-setting="labels-preset">Preset
            <Select value={data.labels.preset} onChange={(labels_preset) => apply({ labels_preset })} options={Object.entries(data.labels.preset_titles)} />
          </label>
        </div>
        <details className="labels-editor" data-setting="labels-edit">
          <summary>Edit every label (switches to Custom)</summary>
          <div className="labels-grid">
            {data.labels.keys.map((k) => (
              <label key={k}>{k.replaceAll('_', ' ')}
                <input value={labels[k] ?? ''} onChange={(e) => setLabels({ ...labels, [k]: e.target.value })} />
              </label>
            ))}
          </div>
          <div className="button-row"><button className="btn" onClick={saveLabels}>Save labels</button></div>
        </details>
      </section>}

      {show('categories') && <section className="card-block">
        <h2>{L.t('guest')} categories</h2>
        <div className="settings-list">
          <label data-setting="custom-category">Name of the fourth category (male, female and fictional are fixed)
            <input className="medium-input" value={customLabel} onChange={(e) => setCustomLabel(e.target.value)} />
          </label>
        </div>
      </section>}

      {show('review') && <section className="card-block">
        <h2>Review and playback</h2>
        <div className="settings-list">
          {NUMBERS.map(([k, label]) => (
            <label key={k} data-setting={k}>{label}
              <input className="narrow-input" inputMode="numeric" value={general[k] ?? ''} onChange={(e) => setGeneral({ ...general, [k]: e.target.value })} />
            </label>
          ))}
          <label data-setting="word_unlock">A {L.lc('word')} unlocks when its characters are…
            <Select value={String(general.word_unlock ?? 'introduced')} onChange={(word_unlock) => setGeneral({ ...general, word_unlock })}
                    options={[['introduced', `introduced (their ${L.kind('scene_read')} card has been seen)`], ['review', 'in review (graduated from learning)'], ['mastered', 'mastered']]} />
          </label>
          {BOOLS.map(([k, label]) => (
            <div key={k} data-setting={k}><Checkbox checked={!!general[k]} onChange={(on) => setGeneral({ ...general, [k]: on })}>{label}</Checkbox></div>
          ))}
        </div>
      </section>}

      {show('sound') && <SoundSettings on={data.settings.rating_sounds ?? true} volume={data.settings.rating_sound_volume ?? 40} apply={apply} />}

      {show('scheduler') && <section className="card-block">
        <h2>Scheduler: {name}</h2>
        <p className="tiny muted">
          Defaults: a new card offers 5 minutes / 1 day / 1 day / 6 days; pressing Good every time gives 1, 6, 13, 29, 64… days.
          Lists are comma separated. Changes apply to future answers; use Rebuild to recompute past ones.
        </p>
        <table className="data-table params">
          <tbody>
            {Object.keys(defaults).map((k) => (
              <tr key={k} data-setting={`param-${k}`}>
                <td>{paramLabel(k)}<div className="tiny muted">{docs[k]}</div></td>
                <td>
                  <input aria-label={k.replaceAll('_', ' ')} value={params[k] ?? ''} onChange={(e) => setParams({ ...params, [k]: e.target.value })} />
                  {fmt(defaults[k]) !== (params[k] ?? '') && <div className="tiny muted">Default: {fmt(defaults[k]) || 'off'}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="button-row">
          <button className="btn ghost small" onClick={() => setParams(Object.fromEntries(Object.entries(defaults).map(([k, v]) => [k, fmt(v)])))}>
            Reset to defaults
          </button>
        </div>
      </section>}

      {err && <p className="error">{err}</p>}
      {/* Save: what the sections above it hold until saved (on a phone, under those sections only) */}
      {(!phone || tab === 'categories' || tab === 'review' || tab === 'scheduler') && (
        <div className="button-row end">
          {show('scheduler') && <button className="btn" data-setting="rebuild" onClick={rebuild}>Rebuild schedules from history…</button>}
          <button className="btn primary" onClick={save}>Save settings</button>
        </div>
      )}

      {show('resources') && <section className="card-block section-gap">
        <h2>Resources</h2>
        <p className="tiny muted">
          Recordings, dictionary and stroke data are downloaded once (here or with <code>ziying setup</code>) into your data
          folder; afterwards everything works offline. Without them the app still works.
        </p>
        {res && (
          <>
            <table className="data-table stack">
              <tbody>
                {res.resources.map((r) => (
                  <tr key={r.key}>
                    <td>{r.title}</td>
                    <td data-label="State">{r.installed ? 'Installed' : <span className="muted">Not installed</span>}</td>
                    <td data-label="Download" className="muted">{formatBytes(r.download_size)}</td>
                    <td data-label="Licence" className="muted">{r.license}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!res.ffmpeg && <p className="tiny muted">ffmpeg was not found: the recordings stay MP3 files.</p>}
            {res.job.running && <p aria-live="polite">Downloading… {res.job.log[res.job.log.length - 1] ?? ''}</p>}
            {res.job.error && <p className="error">{res.job.error}</p>}
            <div className="button-row">
              <button className="btn" data-setting="resources" disabled={res.job.running} onClick={setup}>
                {res.resources.every((r) => r.installed) ? 'Download again…' : 'Download resources…'}
              </button>
              <a className="btn ghost" href="#/settings/licences">Sources and licences</a>
            </div>
          </>
        )}
      </section>}
      {show('reset') && <ResetProgress />}
      </div>
      <p className="tiny muted">Ziying {data.version}</p>
    </div>
  )
}

function fmt(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (Array.isArray(v)) return v.join(', ')
  return String(v)
}

function parse(v: string, def: unknown): unknown {
  const t = v.trim()
  if (Array.isArray(def)) return t ? t.split(',').map((x) => Number(x.trim())).filter((x) => !Number.isNaN(x)) : []
  if (t === '') return null
  const n = Number(t)
  if (Number.isNaN(n)) throw new Error(`Not a number: ${v}`)
  return n
}

interface ProgressCounts { reviews: number; sessions: number; cards_started: number; cards: number; mastered: number; milestones: number; phrase: string }

/** Forget all learning progress, keep the content. Guarded three ways: a separate section at the end,
 *  a dialog that says what is cleared and kept, and a phrase typed by hand (checked by the server too).
 *  A backup is made first. */
function ResetProgress() {
  const [counts, setCounts] = useState<ProgressCounts | null>(() => peek('/api/progress'))
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState('')
  const load = () => api.get<ProgressCounts>('/api/progress').then(setCounts).catch(() => {})
  useEffect(() => { load() }, [])
  if (!counts) return null
  const nothing = counts.reviews === 0 && counts.cards_started === 0
  const matches = typed.trim().toLowerCase() === counts.phrase
  const close = () => { setOpen(false); setTyped(''); setErr('') }
  const reset = async () => {
    if (!matches || busy) return
    setBusy(true); setErr('')
    try {
      const r = await api.post<{ reviews: number; cards: number; backup: string }>('/api/progress/reset', { phrase: typed })
      setDone(`Progress reset: ${plural(r.cards, 'card')} are new again, ${plural(r.reviews, 'review')} cleared. Backup made first: ${r.backup}.`)
      close()
      load()
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <section className="card-block danger-zone section-gap" aria-labelledby="reset-title" data-setting="reset-progress">
      <h2 id="reset-title">Reset progress</h2>
      <p className="tiny muted measure">
        Start learning from scratch with the same content: every card becomes new again and the review history,
        sessions, mastered characters, milestones and streak are cleared. Characters, guests, places,
        objects, audio, GIFs and settings are kept. A backup is made first, so it can be undone with
        {' '}<code>ziying restore</code>.
      </p>
      {done && <p className="ok" role="status">{done}</p>}
      <div className="button-row">
        <button className="btn danger" disabled={nothing} onClick={() => setOpen(true)}>Reset progress…</button>
        {nothing && <span className="tiny muted">There is no progress to reset.</span>}
      </div>
      <Presence>{open && (
        <Modal title="Reset all progress?" onClose={close} size="confirm"
          onSubmit={(e) => { e.preventDefault(); if (matches && !busy) reset() }}
          footer={<><span className="spacer" />
            <button type="button" className="btn primary" onClick={close}>Keep my progress</button>
            <button className="btn danger" data-primary disabled={!matches || busy}>{busy ? 'Resetting…' : 'Reset progress'}</button></>}>
          <div className="mini-form">
            <p>This clears:</p>
            <ul className="reset-list">
              <li>{plural(counts.reviews, 'review')} in {plural(counts.sessions, 'session')}</li>
              <li>the progress of {formatNumber(counts.cards_started)} of {plural(counts.cards, 'card')} (all become new)</li>
              <li>{plural(counts.mastered, 'mastered character')} and {plural(counts.milestones, 'milestone')}</li>
            </ul>
            <p className="tiny muted">Your content and settings stay. A backup is made before anything is cleared.</p>
            <Field label={<>Type <b className="phrase">{counts.phrase}</b> to confirm</>}>
              <input autoFocus autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
            </Field>
            {err && <p className="error">{err}</p>}
          </div>
        </Modal>
      )}</Presence>
    </section>
  )
}

/** Settings → Sound: the rating tones, on or off, and their volume. Saved at once (the slider when it stops). */
export function SoundSettings({ on, volume, apply }: { on: boolean; volume: number; apply: (p: Partial<AppSettings>) => Promise<void> }) {
  const [vol, setVol] = useState(volume)
  useEffect(() => setVol(volume), [volume])
  useEffect(() => {
    if (vol === volume) return
    const t = window.setTimeout(() => { apply({ rating_sound_volume: vol }) }, 300)
    return () => window.clearTimeout(t)
  }, [vol]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="card-block" aria-labelledby="sound-title">
      <h2 id="sound-title">Sound</h2>
      <p className="tiny muted">A short, quiet tone when you rate a card: lower for Incorrect, higher for Too easy. It stops the
        character’s audio first, and never plays while the window is hidden.</p>
      <div className="settings-list">
        <div className="inline-select" role="radiogroup" aria-label="Rating sounds" data-setting="rating-sounds">
          <span>Rating sounds</span>
          <div className="seg">
            <label className={on ? 'seg-opt on' : 'seg-opt'}>
              {on && <SlideMark group="seg-sounds" />}
              <input type="radio" name="rating-sounds" checked={on} onChange={() => apply({ rating_sounds: true })} /> On
            </label>
            <label className={!on ? 'seg-opt on' : 'seg-opt'}>
              {!on && <SlideMark group="seg-sounds" />}
              <input type="radio" name="rating-sounds" checked={!on} onChange={() => apply({ rating_sounds: false })} /> Off
            </label>
          </div>
        </div>
        <label className="volume-row" data-setting="volume">Volume
          <span className="volume-control">
            <input type="range" min={0} max={100} step={5} value={vol} disabled={!on} aria-label="Rating sound volume"
                   aria-valuetext={`${vol}%`} onChange={(e) => setVol(Number(e.target.value))} />
            <output className="volume-value">{vol}%</output>
            <button type="button" className="btn small ghost" disabled={!on}
                    onClick={() => playRatingSound(3, { enabled: on, volume: vol })}>Play a sample</button>
          </span>
        </label>
      </div>
    </section>
  )
}
