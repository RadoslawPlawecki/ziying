import ErrorPage, { PartError } from '../components/ErrorPage'
import Select from '../components/Select'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Field from '../components/Field'
import { PageSkeleton } from '../components/Skeleton'
import { api, peek, type AppSettings, type ResourceStatus, type SettingsResponse } from '../api'
import AppearanceSettings from '../components/Appearance'
import { Modal } from '../components/Pickers'
import { formatBytes, formatNumber, plural } from '../format'
import { failed as notDone, schedulesRebuilt, settingsSaved } from '../toastText'
import { useSayFailed } from '../components/useSayFailed'
import { useLabels, useSettings } from '../settings'
import { playRatingSound } from '../sounds'
import { Presence } from '../components/Presence'
import GuestCategories from '../components/GuestCategories'
import SegmentedControl from '../components/SegmentedControl'
import Checkbox from '../components/Checkbox'
import { showToast } from '../components/Toast'
import { useLeaveAsk, useLeaveForm } from '../components/LeaveForm'
import { hashOf } from '../entry'
import { focusSetting } from '../focusSetting'
import { fillGifs } from '../mediaFill'
import { MORE } from '../nav'
import { PHONE, useMedia } from '../components/media'
import { BOOLS, DRAWING_MODES, GUIDED_NUMBERS, NUMBERS, paramLabel, sectionOf, settingsSections, type SettingsSection } from '../settingsIndex'

const generalOf = (d: SettingsResponse) =>
  Object.fromEntries([...NUMBERS, ...GUIDED_NUMBERS, ...BOOLS, ['word_unlock'] as const, ['drawing_mode'] as const].map(([k]) => [k, d.settings[k]]))
const paramsOf = (d: SettingsResponse) => Object.fromEntries(Object.entries(d.settings.scheduler.params).map(([k, v]) => [k, fmt(v)]))

/** Settings: every section on one page; on a phone one section a page (`?section=<id>`), opened from More
 *  (pages/More.tsx), with a way back there. `?field=<id>` (the global search, settingsIndex.ts) opens a setting: its
 *  section, in view, focused. */
export default function SettingsPage({ params: query }: { params?: URLSearchParams }) {
  const L = useLabels()
  const phone = useMedia(PHONE)
  const field = query?.get('field') ?? null
  const sections = settingsSections(L)
  const tab: SettingsSection = (field && sectionOf(field, L)) || (sections.find((x) => x.id === query?.get('section'))?.id ?? 'appearance')
  const title = phone ? sections.find((x) => x.id === tab)!.label : 'Settings'
  const show = (id: SettingsSection) => !phone || tab === id
  const { save: saveSettings, reload } = useSettings()
  // opened from the cache when the data is there (api.ts), so the page appears whole at once
  const first = useState(() => peek<SettingsResponse>('/api/settings'))[0]
  const [data, setData] = useState<SettingsResponse | null>(first)
  const [general, setGeneral] = useState<Record<string, any>>(() => (first ? generalOf(first) : {}))
  const [params, setParams] = useState<Record<string, string>>(() => (first ? paramsOf(first) : {}))
  const [labels, setLabels] = useState<Record<string, string>>(() => ({ ...first?.labels.labels }))
  const [res, setRes] = useState<ResourceStatus | null>(() => peek('/api/resources'))
  const [err, setErr] = useState('')
  const sayFailed = useSayFailed(setErr)
  const [failed, setFailed] = useState<unknown>(null)
  const [saving, setSaving] = useState<'settings' | 'labels' | null>(null) // on its way: nothing asks about it
  const [categoryTyped, setCategoryTyped] = useState(false)
  const labelsNow = useRef(false) // labels are typed and not saved: loading again leaves them
  const load = () =>
    api
      .get<SettingsResponse>('/api/settings')
      .then((d) => {
        setData(d)
        setFailed(null)
        setGeneral(generalOf(d))
        setParams(paramsOf(d))
        if (!labelsNow.current) setLabels({ ...d.labels.labels })
      })
      .catch(setFailed)
  const [noRes, setNoRes] = useState<unknown>(null)
  const loadRes = () =>
    api
      .get<ResourceStatus>('/api/resources')
      .then((r) => {
        setRes(r)
        setNoRes(null)
      })
      .catch(setNoRes)
  useEffect(() => {
    load()
    loadRes()
  }, [])
  // a setting asked for: its section, then the field in view and focused, once the page is there
  const shown = useRef<string | null>(null)
  useEffect(() => {
    if (!field || !data || shown.current === field) return
    const el = document.querySelector<HTMLElement>(`[data-setting="${CSS.escape(field)}"]`)
    if (!el) return
    shown.current = field
    focusSetting(el)
  }, [field, data, tab, phone])
  const ran = useRef(false)
  useEffect(() => {
    if (!res?.job.running) {
      if (ran.current) {
        ran.current = false
        void fillGifs()
      }
      return
    }
    ran.current = true // the stroke data is here once it ends
    const t = window.setTimeout(loadRes, 1000)
    return () => window.clearTimeout(t)
  }, [res])

  if (failed && !data)
    return (
      <ErrorPage
        error={failed}
        retry={() => {
          load()
          loadRes()
        }}
      />
    )
  if (!data) return <PageSkeleton title={title} />
  const name = data.settings.scheduler.name
  const docs = data.param_docs?.[name] ?? {}
  const defaults = data.default_params?.[name] ?? {}

  // what is typed and not saved yet
  const differs = (a: Record<string, unknown>, b: Record<string, unknown>) => Object.keys(b).some((k) => String(a[k] ?? '') !== String(b[k] ?? ''))
  const labelsTyped = differs(labels, data.labels.labels)
  labelsNow.current = labelsTyped
  const dirty =
    categoryTyped || (saving !== 'labels' && labelsTyped) || (saving !== 'settings' && (differs(general, generalOf(data)) || differs(params, paramsOf(data))))

  const apply = async (patch: Partial<AppSettings>) => {
    setErr('')
    try {
      const r = await saveSettings(patch)
      setData((d) => (d ? { ...d, ...r } : d))
      if (patch.labels_preset) setLabels({ ...r.labels.labels })
    } catch (e) {
      sayFailed(e, (why) => notDone.settings(data.settings, patch, L, why))
    }
  }

  const save = async () => {
    setErr('')
    setSaving('settings')
    let sent: Partial<AppSettings> = {}
    try {
      const parsed: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(params)) parsed[k] = parse(v, defaults[k])
      const body = {
        ...Object.fromEntries(
          Object.entries(general).map(([k, v]) => [k, typeof v === 'boolean' || k === 'word_unlock' || k === 'drawing_mode' ? v : Number(v)]),
        ),
        scheduler: { name, params: parsed },
      }
      sent = body as Partial<AppSettings>
      const r = await saveSettings(sent)
      showToast({ text: settingsSaved(data.settings, r.settings, L) })
      setData((d) => (d ? { ...d, ...r } : d))
      reload()
      await load()
    } catch (e) {
      sayFailed(e, (why) => notDone.settings(data.settings, sent, L, why))
    } finally {
      setSaving(null)
    }
  }

  const saveLabels = async () => {
    setSaving('labels')
    await apply({ labels_preset: 'custom', labels })
    setSaving(null)
  }

  const rebuild = async () => {
    if (!confirm('Recompute every card from its review history with the current scheduler settings? Ziying makes a backup first.')) return
    try {
      const r = await api.post<{ cards: number; reviews_replayed: number }>('/api/rebuild', { confirm: true })
      showToast({ text: schedulesRebuilt(r.cards, r.reviews_replayed) })
    } catch (e) {
      sayFailed(e, notDone.rebuild)
    }
  }

  const setup = async () => {
    if (!res) return
    const total = res.resources.reduce((s, r) => s + r.download_size, 0)
    if (!confirm(`Download about ${formatBytes(total)} into ${res.folder}? Afterwards everything works offline.`)) return
    try {
      await api.post('/api/resources/setup', { confirm: true })
      loadRes()
    } catch (e) {
      sayFailed(e, notDone.download)
    }
  }

  return (
    <div className="page narrow">
      {phone ? <SectionBack dirty={dirty} /> : <AskFirst dirty={dirty} at={query} />}
      <h1>{title}</h1>

      <div className="settings-sections">
        {show('appearance') && <AppearanceSettings withMode={!phone} />}

        {show('vocabulary') && (
          <section className="card-block">
            <h2>Vocabulary</h2>
            <p className="tiny muted measure">Labels change only what is shown; your data, the API and the file formats stay the same.</p>
            <div className="settings-list">
              <label data-setting="labels-preset">
                Preset
                <Select value={data.labels.preset} onChange={(labels_preset) => apply({ labels_preset })} options={Object.entries(data.labels.preset_titles)} />
              </label>
            </div>
            <details className="labels-editor" data-setting="labels-edit">
              <summary>Edit every label (switches to Custom)</summary>
              <div className="labels-grid">
                {data.labels.keys.map((k) => (
                  <label key={k}>
                    {k.replaceAll('_', ' ')}
                    <input value={labels[k] ?? ''} onChange={(e) => setLabels({ ...labels, [k]: e.target.value })} />
                  </label>
                ))}
              </div>
              <div className="button-row">
                <button className="btn" onClick={saveLabels}>
                  Save labels
                </button>
              </div>
            </details>
          </section>
        )}

        {show('categories') && (
          <section className="card-block">
            <h2>{L.t('guest')} categories</h2>
            <GuestCategories onUnsaved={setCategoryTyped} />
          </section>
        )}

        {show('review') && (
          <section className="card-block">
            <h2>Review and playback</h2>
            <div className="settings-list">
              {NUMBERS.map(([k, label]) => (
                <label key={k} data-setting={k}>
                  {label}
                  <input
                    className="narrow-input"
                    inputMode="numeric"
                    value={general[k] ?? ''}
                    onChange={(e) => setGeneral({ ...general, [k]: e.target.value })}
                  />
                </label>
              ))}
              <label data-setting="word_unlock">
                {L.t('words')} unlock when their characters are…
                <Select
                  value={String(general.word_unlock ?? 'introduced')}
                  onChange={(word_unlock) => setGeneral({ ...general, word_unlock })}
                  options={[
                    ['introduced', `introduced (their ${L.kind('scene_read')} card has been seen)`],
                    ['review', 'in review (graduated from learning)'],
                    ['mastered', 'mastered'],
                  ]}
                />
              </label>
              {BOOLS.map(([k, label]) => (
                <div key={k} data-setting={k}>
                  <Checkbox checked={!!general[k]} onChange={(on) => setGeneral({ ...general, [k]: on })}>
                    {label}
                  </Checkbox>
                </div>
              ))}
              <label data-setting="drawing_mode">
                Drawing mode
                <Select
                  value={String(general.drawing_mode ?? 'by_state')}
                  onChange={(drawing_mode) => setGeneral({ ...general, drawing_mode })}
                  options={DRAWING_MODES}
                />
              </label>
              {GUIDED_NUMBERS.map(([k, label]) => (
                <label key={k} data-setting={k} className={general.drawing_mode === 'free' ? 'is-off' : undefined}>
                  {label}
                  <input
                    className="narrow-input"
                    inputMode="numeric"
                    value={general[k] ?? ''}
                    disabled={general.drawing_mode === 'free'}
                    aria-describedby={general.drawing_mode === 'free' ? 'guided-off' : undefined}
                    onChange={(e) => setGeneral({ ...general, [k]: e.target.value })}
                  />
                </label>
              ))}
              {general.drawing_mode === 'free' && (
                <p id="guided-off" className="tiny muted measure">
                  Free drawing checks no strokes, so it suggests no rating.
                </p>
              )}
            </div>
          </section>
        )}

        {show('sound') && <SoundSettings on={data.settings.rating_sounds ?? true} volume={data.settings.rating_sound_volume ?? 40} apply={apply} />}

        {show('scheduler') && (
          <section className="card-block">
            <h2>Scheduler: {name}</h2>
            <p className="tiny muted measure">
              Defaults: a new card offers 5 minutes / 1 day / 1 day / 6 days; pressing Good every time gives 1, 6, 13, 29, 64… days. Lists are comma separated.
              Changes apply to future answers; use Rebuild to recompute past ones.
            </p>
            <table className="data-table params">
              <tbody>
                {Object.keys(defaults).map((k) => (
                  <tr key={k} data-setting={`param-${k}`}>
                    <td>
                      {paramLabel(k)}
                      <div className="tiny muted">{docs[k]}</div>
                    </td>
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
          </section>
        )}

        {err && <p className="error">{err}</p>}
        {/* Save: what the sections above it hold until saved (on a phone, under those sections only) */}
        {(!phone || tab === 'review' || tab === 'scheduler') && (
          <div className="button-row end">
            {show('scheduler') && (
              <button className="btn" data-setting="rebuild" onClick={rebuild}>
                Rebuild schedules from history…
              </button>
            )}
            <button className="btn primary" onClick={save}>
              Save settings
            </button>
          </div>
        )}

        {show('resources') && (
          <section className="card-block section-gap">
            <h2>Resources</h2>
            <p className="tiny muted measure">
              Recordings, dictionary and stroke data are downloaded once (here or with <code>ziying setup</code>) into your data folder; afterwards everything
              works offline. Without them the app still works.
            </p>
            {noRes != null && !res && <PartError error={noRes} retry={loadRes} />}
            {res && (
              <>
                <table className="data-table stack">
                  <tbody>
                    {res.resources.map((r) => (
                      <tr key={r.key}>
                        <td>{r.title}</td>
                        <td data-label="State">{r.installed ? 'Installed' : <span className="muted">Not installed</span>}</td>
                        <td data-label="Download" className="muted">
                          {formatBytes(r.download_size)}
                        </td>
                        <td data-label="Licence" className="muted">
                          {r.license}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!res.ffmpeg && <p className="tiny muted measure">ffmpeg was not found: the recordings stay MP3 files.</p>}
                {res.job.running && <p aria-live="polite">Downloading… {res.job.log[res.job.log.length - 1] ?? ''}</p>}
                {res.job.error && <p className="error">{res.job.error}</p>}
                <div className="button-row">
                  <button className="btn" data-setting="resources" disabled={res.job.running} onClick={setup}>
                    {res.resources.every((r) => r.installed) ? 'Download again…' : 'Download resources…'}
                  </button>
                  <a className="btn ghost" href="#/settings/licences">
                    Sources and licences
                  </a>
                </div>
              </>
            )}
          </section>
        )}
        {show('reset') && <ResetProgress />}
      </div>
      {!phone && <p className="tiny muted measure">Ziying {data.version}</p>}
    </div>
  )
}

const UNSAVED = 'What you changed here is not saved.'
const pathNow = () => hashOf(window.location.href).split('?')[0]

/** All of Settings on one page: every way out asks. Another setting found by the search is no way out: the page stays. */
function AskFirst({ dirty, at }: { dirty: boolean; at: unknown }) {
  const [path] = useState(pathNow)
  return useLeaveAsk({ dirty, unsaved: UNSAVED, stays: (to) => to.split('?')[0] === path, at }).dialog
}

/** A phone's section: "‹ More" above its title; leaving with something unsaved asks first. */
function SectionBack({ dirty }: { dirty: boolean }) {
  const { back, dialog } = useLeaveForm({ list: MORE, toList: true, dirty, unsaved: UNSAVED })
  return (
    <>
      {back}
      {dialog}
    </>
  )
}

function fmt(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (Array.isArray(v)) return v.join(', ')
  return String(v)
}

function parse(v: string, def: unknown): unknown {
  const t = v.trim()
  if (Array.isArray(def))
    return t
      ? t
          .split(',')
          .map((x) => Number(x.trim()))
          .filter((x) => !Number.isNaN(x))
      : []
  if (t === '') return null
  const n = Number(t)
  if (Number.isNaN(n)) throw new Error(`Not a number: ${v}`)
  return n
}

interface ProgressCounts {
  reviews: number
  sessions: number
  cards_started: number
  cards: number
  mastered: number
  milestones: number
  phrase: string
}

/** Forget all learning progress, keep the content. Guarded three ways: a separate section at the end,
 *  a dialog that says what is cleared and kept, and a phrase typed by hand (checked by the server too).
 *  Ziying makes a backup first. */
function ResetProgress() {
  const [counts, setCounts] = useState<ProgressCounts | null>(() => peek('/api/progress'))
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const sayFailed = useSayFailed(setErr)
  const [done, setDone] = useState('')
  const load = () =>
    api
      .get<ProgressCounts>('/api/progress')
      .then(setCounts)
      .catch(() => {})
  useEffect(() => {
    load()
  }, [])
  if (!counts) return null
  const nothing = counts.reviews === 0 && counts.cards_started === 0
  const matches = typed.trim().toLowerCase() === counts.phrase
  const close = () => {
    setOpen(false)
    setTyped('')
    setErr('')
  }
  const reset = async () => {
    if (!matches || busy) return
    setBusy(true)
    setErr('')
    try {
      const r = await api.post<{ reviews: number; cards: number; backup: string }>('/api/progress/reset', { phrase: typed })
      setDone(`Progress reset: ${plural(r.cards, 'card')} are new again, ${plural(r.reviews, 'review')} cleared. Backup made first: ${r.backup}.`)
      close()
      load()
    } catch (e) {
      sayFailed(e, notDone.reset)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="card-block danger-zone section-gap" aria-labelledby="reset-title" data-setting="reset-progress">
      <h2 id="reset-title">Reset progress</h2>
      <p className="tiny muted measure">
        Start learning from scratch with the same content: every card becomes new again and the review history, sessions, mastered characters, milestones and
        streak are cleared. Characters, guests, places, objects, audio, GIFs and settings are kept. Ziying makes a backup first, so it can be undone with{' '}
        <code>ziying restore</code>.
      </p>
      {done && (
        <p className="ok" role="status">
          {done}
        </p>
      )}
      <div className="button-row">
        <button className="btn danger" disabled={nothing} onClick={() => setOpen(true)}>
          Reset progress…
        </button>
        {nothing && <span className="tiny muted">There is no progress to reset.</span>}
      </div>
      <Presence>
        {open && (
          <Modal
            title="Reset all progress?"
            onClose={close}
            size="confirm"
            onSubmit={(e) => {
              e.preventDefault()
              if (matches && !busy) reset()
            }}
            footer={
              <>
                <span className="spacer" />
                <button type="button" className="btn primary" onClick={close}>
                  Keep my progress
                </button>
                <button className="btn danger" data-primary disabled={!matches || busy}>
                  {busy ? 'Resetting…' : 'Reset progress'}
                </button>
              </>
            }
          >
            <div className="mini-form">
              <p>This clears:</p>
              <ul className="reset-list">
                <li>
                  {plural(counts.reviews, 'review')} in {plural(counts.sessions, 'session')}
                </li>
                <li>
                  the progress of {formatNumber(counts.cards_started)} of {plural(counts.cards, 'card')} (all become new)
                </li>
                <li>
                  {plural(counts.mastered, 'mastered character')} and {plural(counts.milestones, 'milestone')}
                </li>
              </ul>
              <p className="tiny muted measure">Your content and settings stay. Ziying makes a backup before anything is cleared.</p>
              <Field
                label={
                  <>
                    Type <b className="phrase">{counts.phrase}</b> to confirm
                  </>
                }
              >
                <input autoFocus autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
              </Field>
              {err && <p className="error">{err}</p>}
            </div>
          </Modal>
        )}
      </Presence>
    </section>
  )
}

/** Settings → Sound: the rating tones, on or off, and their volume. Saved at once (the slider when it stops). */
export function SoundSettings({ on, volume, apply }: { on: boolean; volume: number; apply: (p: Partial<AppSettings>) => Promise<void> }) {
  const [vol, setVol] = useState(volume)
  useEffect(() => setVol(volume), [volume])
  const unsaved = useRef<(() => void) | null>(null) // the volume set last, until the slider has stood still for a moment
  useEffect(() => {
    if (vol === volume) return
    const save = () => {
      unsaved.current = null
      apply({ rating_sound_volume: vol })
    }
    unsaved.current = save
    const t = window.setTimeout(save, 300)
    return () => {
      window.clearTimeout(t)
      unsaved.current = null
    }
  }, [vol]) // eslint-disable-line react-hooks/exhaustive-deps
  // Settings is left before that: saved at once (this runs before the effect above is taken back)
  useLayoutEffect(() => () => unsaved.current?.(), [])
  return (
    <section className="card-block" aria-labelledby="sound-title">
      <h2 id="sound-title">Sound</h2>
      <p className="tiny muted measure">
        Plays a short, quiet tone when you rate a card: lower for Incorrect, higher for Too easy. It stops the character’s audio first, and never plays while
        the window is hidden.
      </p>
      <div className="settings-list">
        <div className="inline-select" data-setting="rating-sounds">
          <span>Rating sounds</span>
          <SegmentedControl
            label="Rating sounds"
            value={on ? 'on' : 'off'}
            options={[
              { value: 'on', label: 'On' },
              { value: 'off', label: 'Off' },
            ]}
            onChange={(v) => apply({ rating_sounds: v === 'on' })}
          />
        </div>
        <label className="volume-row" data-setting="volume">
          Volume
          <span className="volume-control">
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={vol}
              disabled={!on}
              aria-label="Rating sound volume"
              aria-valuetext={`${vol}%`}
              onChange={(e) => setVol(Number(e.target.value))}
            />
            <output className="volume-value">{vol}%</output>
            <button type="button" className="btn small ghost" disabled={!on} onClick={() => playRatingSound(3, { enabled: on, volume: vol })}>
              Play a sample
            </button>
          </span>
        </label>
      </div>
    </section>
  )
}
