/* Characters: the library list. Filters, grouping and sort live in the address (listState.ts). With an HSK filter, a
   switch under the toolbar, Added | Missing (show=missing in the address): the list, or the characters of those levels not
   added yet as tiles (HskMissing.tsx), where the other filters do not apply. */
import ErrorPage, { PartError } from '../components/ErrorPage'
import { matches as isKey } from '../shortcuts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, peek, type CharacterRow, type Guest, type MissingList, type Obj, type Place } from '../api'
import EmptyState from '../components/EmptyState'
import { ListSkeleton } from '../components/Skeleton'
import GroupedList, { StatusChip, type Column, type ListGroup } from '../components/GroupedList'
import Icon from '../components/Icon'
import LibraryHeader, { groupRows, levelField, levelOrder, levelPasses } from '../components/LibraryHeader'
import ListToolbar, { filterValues, NoResults, type FilterField } from '../components/ListToolbar'
import { NewButton } from '../components/ListTools'
import HskMissing from '../components/HskMissing'
import ViewSwap from '../components/ViewSwap'
import { HSK_LEVELS, hskLabel, hskLevelsOf, hskNumber, missingUrl } from '../hsk'
import SegmentedControl from '../components/SegmentedControl'
import { formatNumber } from '../format'
import { endColumns, itemColumn, levelColumn, NAME } from '../components/tableColumns'
import { compare, matches, useFoldState, useListView } from '../listState'
import { useLabels } from '../settings'
import { awaitingG, typing } from '../keyboard'
import { AudioButton, missingItem, PeekPanel, prefetchPeek, useAudioToggle, useListPeek } from '../components/Peek'
import { Presence } from '../components/Presence'
import { Tipped, TipSpan, whenCut } from '../components/TipButton'

export const STATUS: [CharacterRow['status'], string][] = [
  ['new', 'New'],
  ['learning', 'Learning'],
  ['review', 'In review'],
  ['mastered', 'Mastered'],
  ['suspended', 'Suspended'],
  ['attention', 'Needs attention'],
]
const STATUS_ORDER: CharacterRow['status'][] = ['attention', 'learning', 'review', 'mastered', 'new', 'suspended']
const MEDIA: [string, string][] = [
  ['no-audio', 'No audio'],
  ['no-gif', 'No stroke GIF'],
  ['audio', 'Has audio'],
  ['gif', 'Has stroke GIF'],
]
const FILTER_KEYS = ['level', 'tone', 'guest_id', 'place_id', 'object_id', 'status', 'media', 'misses', 'hsk', 'show']
const OFF_REASON = 'Not used for missing characters'
const DEFAULTS = { group: 'level', sort: 'level', added: ['hsk'] }
const COLUMNS = [
  { id: 'keyword', label: 'Keyword' },
  { id: 'pinyin', label: 'Pinyin' },
  { id: 'level', label: 'Level' },
  { id: 'hsk', label: 'HSK' },
  { id: 'scene', label: 'Guest & Place' },
  { id: 'objects', label: 'Objects' },
  { id: 'status', label: 'Status' },
  { id: 'media', label: 'Audio and GIF' },
]
const DEFAULT_COLS = ['keyword', 'pinyin', 'hsk', 'scene', 'objects', 'status', 'media']

const sameLevels = (a: number[], b: number[]) => a.join(',') === b.join(',')

export const statusLabel = (st: CharacterRow['status']) => STATUS.find(([k]) => k === st)?.[1] ?? st

function passesMedia(want: string | undefined, r: CharacterRow) {
  if (!want) return true
  if (want === 'audio') return r.audio_count > 0
  if (want === 'no-audio') return r.audio_count === 0
  if (want === 'gif') return !!r.has_gif
  return !r.has_gif
}

export default function CharactersPage({ params }: { params: URLSearchParams }) {
  const L = useLabels()
  const [rows, setRows] = useState<CharacterRow[] | null>(() => peek('/api/content/characters'))
  const [guests, setGuests] = useState<Guest[]>(() => peek('/api/content/guests') ?? [])
  const [places, setPlaces] = useState<Place[]>(() => peek('/api/content/places') ?? [])
  const [objects, setObjects] = useState<Obj[]>(() => peek('/api/content/objects') ?? [])
  const [failed, setFailed] = useState<unknown>(null)
  const [view, setView] = useListView('/library/characters', params, FILTER_KEYS, DEFAULTS)
  const fold = useFoldState(`characters-${view.group}`)
  const load = () => {
    api
      .get<CharacterRow[]>('/api/content/characters')
      .then((r) => {
        setRows(r)
        setFailed(null)
      })
      .catch(setFailed)
  }
  useEffect(() => {
    load()
    api
      .get<Guest[]>('/api/content/guests')
      .then(setGuests)
      .catch(() => {})
    api
      .get<Place[]>('/api/content/places')
      .then(setPlaces)
      .catch(() => {})
    api
      .get<Obj[]>('/api/content/objects')
      .then(setObjects)
      .catch(() => {})
  }, [])

  const fields: FilterField[] = useMemo(
    () => [
      levelField(rows ?? [], (r) => r.level),
      {
        key: 'hsk',
        label: 'HSK',
        values: [...HSK_LEVELS.map((n) => [String(n), hskLabel(n)] as [string, string]), ['none', hskLabel(null)]],
        chipOnly: true,
        multi: true,
      },
      { key: 'tone', label: 'Tone', values: [1, 2, 3, 4, 5].map((t) => [String(t), t === 5 ? '5 (neutral)' : String(t)] as [string, string]) },
      { key: 'guest_id', label: L.t('guest'), values: guests.map((g) => [String(g.id), `${g.initial}${g.name ? ` ${g.name}` : ''}`] as [string, string]) },
      { key: 'place_id', label: L.t('place'), values: places.map((p) => [String(p.id), `${p.final}${p.name ? ` ${p.name}` : ''}`] as [string, string]) },
      {
        key: 'object_id',
        label: L.t('object'),
        values: objects.map((o) => [String(o.id), `${o.glyph}${o.meaning ? ` ${o.meaning}` : ''}`] as [string, string]),
      },
      { key: 'status', label: 'Status', values: STATUS.map(([k, l]) => [k, l] as [string, string]) },
      { key: 'media', label: 'Media', values: MEDIA },
      // the dashboard's Hardest characters link here: misses = Incorrect answers in the last 30 days
      {
        key: 'misses',
        label: 'Misses',
        values: [
          ['2', '2+ misses, 30 days'],
          ['1', '1+ misses, 30 days'],
        ],
        chipOnly: true,
      },
    ],
    [rows, guests, places, objects, L],
  )

  const f = view.filters
  const shown = useMemo(
    () =>
      (rows ?? []).filter(
        (r) =>
          matches(view.q, [r.hanzi, r.keyword, r.pinyin]) &&
          levelPasses(f.level, r.level) &&
          (!f.tone || String(r.tone ?? '') === f.tone) &&
          (!f.guest_id || String(r.guest_id ?? '') === f.guest_id) &&
          (!f.place_id || String(r.place_id ?? '') === f.place_id) &&
          (!f.object_id || (r.object_ids ?? '').split(',').includes(f.object_id)) &&
          (!f.status || r.status === f.status) &&
          passesMedia(f.media, r) &&
          (!f.hsk || filterValues(f.hsk).includes(String(r.hsk ?? 'none'))) &&
          (!f.misses || (r.misses ?? 0) >= Number(f.misses)),
      ),
    [rows, view.q, f],
  )

  const sorted = useMemo(() => {
    const key: Record<string, (r: CharacterRow) => unknown> = {
      level: (r) => r.level * 100000 + (r.lesson_order ?? 99999),
      pinyin: (r) => r.pinyin,
      keyword: (r) => r.keyword,
      hanzi: (r) => r.hanzi,
      status: (r) => STATUS_ORDER.indexOf(r.status),
      misses: (r) => r.misses ?? 0,
      hsk: (r) => r.hsk,
    }
    const k = Object.hasOwn(key, view.sort) ? key[view.sort] : key.level
    return [...shown].sort((a, b) => compare(k(a), k(b), view.dir) || a.id - b.id)
  }, [shown, view.sort, view.dir])

  const groups: ListGroup<CharacterRow>[] = useMemo(() => {
    const guestName = (id: string) => {
      const g = guests.find((x) => String(x.id) === id)
      return g ? `${g.initial}${g.name ? ` ${g.name}` : ''}` : 'No guest yet'
    }
    const placeName = (id: string) => {
      const p = places.find((x) => String(x.id) === id)
      return p ? `${p.final}${p.name ? ` ${p.name}` : ''}` : 'No place yet'
    }
    switch (view.group) {
      case 'level':
        return groupRows(
          sorted,
          (r) => String(r.level),
          (k) => `Level ${k}`,
          levelOrder(view.sort === 'level' ? view.dir : 'asc'),
        )
      case 'hsk':
        return groupRows(
          sorted,
          (r) => String(r.hsk ?? 'none'),
          (k) => hskLabel(k === 'none' ? null : Number(k)),
          levelOrder('asc'),
        )
      case 'guest':
        return groupRows(
          sorted,
          (r) => String(r.guest_id ?? 'none'),
          (k) => (k === 'none' ? `No ${L.lc('guest')} yet` : guestName(k)),
        )
      case 'place':
        return groupRows(
          sorted,
          (r) => String(r.place_id ?? 'none'),
          (k) => (k === 'none' ? `No ${L.lc('place')} yet` : placeName(k)),
        )
      case 'status':
        return groupRows(
          sorted,
          (r) => r.status,
          (k) => statusLabel(k as CharacterRow['status']),
          (a, b) => STATUS_ORDER.indexOf(a as CharacterRow['status']) - STATUS_ORDER.indexOf(b as CharacterRow['status']),
        )
      default:
        return [{ key: 'all', label: '', count: sorted.length, rows: sorted }]
    }
  }, [sorted, view.group, view.sort, view.dir, guests, places, L])

  const cols = view.cols ?? DEFAULT_COLS
  const has = (c: string) => cols.includes(c)
  // the tables' shared grid (tableColumns.ts); when the list is narrow, objects go first, then the place's spot name
  const columns: Column[] = [
    { ...itemColumn('hanzi', '3rem'), ...(has('keyword') ? {} : { width: 'minmax(5.75rem, 1fr)' }) },
    has('keyword') && { key: 'keyword', width: NAME, label: 'Keyword' },
    has('pinyin') && { key: 'pinyin', width: 'max(10%, 5.5rem)', label: 'Pinyin' },
    has('level') && levelColumn(view.group === 'level'),
    has('hsk') && view.group !== 'hsk' && { key: 'hsk', width: 'max(8%, 3.5rem)', label: 'HSK', only: 'desktop', hideBelow: 640 },
    has('scene') && {
      key: 'scene',
      width: (show: (k: string) => boolean) => (show('spot') ? '21%' : 'max(12%, 6.5rem)'),
      label: L.pair('guest', 'place'),
      hideBelow: 620,
    },
    has('scene') && { key: 'spot', width: '', virtual: true, hideBelow: 760 },
    has('objects') && { key: 'objects', width: '13%', label: L.t('objects'), hideBelow: 900 },
    ...endColumns(has('status')),
  ].filter(Boolean) as Column[]

  // the peek panel follows the list's focus; P plays the focused row's audio
  const { peeked, setPeeked, peekId, follow, openRow, closePeek } = useListPeek('character')

  // the HSK filter's levels: their characters not added yet, for the switch's number and the Missing tiles
  const levels = useMemo(() => hskLevelsOf(f.hsk), [f.hsk])
  const mUrl = missingUrl(levels)
  const [missing, setMissing] = useState<MissingList | null>(() => (mUrl ? peek<MissingList>(mUrl) : null))
  const [missingFailed, setMissingFailed] = useState<unknown>(null)
  const wanted = useRef(mUrl)
  wanted.current = mUrl
  // as soon as the filter is on; other levels keep the tiles of the last ones until theirs are here
  const loadMissing = useCallback(() => {
    if (!mUrl) return
    api
      .get<MissingList>(mUrl)
      .then((m) => {
        if (wanted.current === mUrl) {
          setMissing(m)
          setMissingFailed(null)
        }
      })
      .catch((e) => {
        if (wanted.current === mUrl) setMissingFailed(e)
      })
  }, [mUrl])
  useEffect(() => {
    const had = mUrl ? peek<MissingList>(mUrl) : null
    if (had) setMissing(had)
    setMissingFailed(null)
    loadMissing()
  }, [mUrl, loadMissing])
  const missingShown = levels.length > 0 && f.show === 'missing'
  const missingOpen = peeked?.kind === 'hsk' ? String.fromCodePoint(peeked.id) : null
  // back from New character with one of them added: its panel closes, its tile is gone
  useEffect(() => {
    if (missingOpen && missing && sameLevels(missing.levels, levels) && !missing.missing.some((m) => m.hanzi === missingOpen)) setPeeked(null)
  }, [missing, missingOpen]) // eslint-disable-line react-hooks/exhaustive-deps
  const closeMissing = () => {
    const h = missingOpen
    setPeeked(null)
    if (h) window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`.miss-tile[data-hanzi="${h}"]`)?.focus())
  }
  const showWhich = (v: 'added' | 'missing') => {
    const { show: _, ...rest } = f
    if (peeked?.kind === 'hsk' || v === 'missing') setPeeked(null)
    setView({ filters: v === 'missing' ? { ...rest, show: 'missing' } : rest })
  }
  // the HSK filter taken away: no switch, and a level chosen again starts with Added
  useEffect(() => {
    if (!levels.length && f.show) {
      const { show: _, ...rest } = f
      setView({ filters: rest })
    }
  }, [levels.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const missingCount = missing && sameLevels(missing.levels, levels) ? missing.missing.length : null
  const side =
    levels.length > 0 ? (
      <SegmentedControl
        compact
        label="HSK characters"
        value={missingShown ? 'missing' : 'added'}
        onChange={showWhich}
        options={[
          { value: 'added', label: `Added ${formatNumber(shown.length)}` },
          { value: 'missing', label: missingCount == null ? 'Missing' : `Missing ${formatNumber(missingCount)}` },
        ]}
      />
    ) : undefined
  // the view on screen: Missing only once its characters are here (or could not come), the list until then
  const last = useRef<'added' | 'missing' | null>(null)
  const missingReady = !!missing && (sameLevels(missing.levels, levels) || last.current === 'missing')
  const shownView = !missingShown ? 'added' : missingReady || missingFailed != null ? 'missing' : last.current
  const switched = useRef(false) // from then on the list comes in as a whole, not row by row
  if (rows) {
    if (last.current !== null && shownView !== last.current) switched.current = true
    if (shownView) last.current = shownView
  }
  const activeRow = useRef<CharacterRow | null>(null)
  const audio = useAudioToggle()
  const onActive = useCallback(
    (r: CharacterRow | null) => {
      activeRow.current = r
      if (r) follow(r.id)
    },
    [follow],
  )
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e) || awaitingG()) return
      const r = activeRow.current
      if (isKey(e, 'listPlay') && r?.audio_url) {
        e.preventDefault()
        audio.toggle(`c${r.id}`, r.audio_url)
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [audio])

  if (failed && !rows) return <ErrorPage error={failed} retry={load} />
  return (
    <div className="page">
      <LibraryHeader
        title="Characters"
        line={
          <>
            Each character has two cards. {L.kind('scene_read')}: hanzi → keyword and pinyin. {L.kind('scene_write')}: keyword → hanzi.
          </>
        }
      />
      {rows && (
        <ListToolbar
          view={view}
          setView={setView}
          fields={fields}
          groups={[
            { id: 'none', label: 'None' },
            { id: 'level', label: 'Level' },
            { id: 'hsk', label: 'HSK' },
            { id: 'guest', label: L.t('guest') },
            { id: 'place', label: L.t('place') },
            { id: 'status', label: 'Status' },
          ]}
          sorts={[
            { id: 'level', label: 'Level and lesson order' },
            { id: 'pinyin', label: 'Pinyin' },
            { id: 'keyword', label: 'Keyword' },
            { id: 'hanzi', label: 'Hanzi' },
            { id: 'hsk', label: 'HSK' },
            { id: 'status', label: 'Status' },
            { id: 'misses', label: 'Misses, 30 days' },
          ]}
          columns={COLUMNS}
          defaultCols={DEFAULT_COLS}
          display={!missingShown}
          side={side}
          offChips={missingShown ? Object.keys(f).filter((k) => k !== 'hsk' && f[k]) : []}
          offReason={OFF_REASON}
          shown={shown.length}
          total={rows.length}
          noun="character"
          nouns="characters"
          placeholder="Search hanzi, keyword or pinyin…"
          onFold={(all) => fold.setAll(all ? groups.map((g) => g.key) : [])}
          allFolded={groups.every((g) => !fold.isOpen(g.key))}
          actions={
            <>
              <NewButton label="New character" href="#/characters/new" />
            </>
          }
        />
      )}
      {!rows && <ListSkeleton />}
      {rows && rows.length === 0 && (
        <EmptyState title="No characters yet">
          Add one with New character, or import a file in <a href="#/import">Import and backup</a>.
        </EmptyState>
      )}
      {rows && (rows.length > 0 || missingShown) && (
        <ViewSwap id={shownView}>
          {shownView === 'missing' &&
            (missingReady ? (
              <HskMissing missing={missing.missing} levels={missing.levels} q={view.q} open={missingOpen} onOpen={(h) => setPeeked(missingItem(h))} />
            ) : (
              <PartError error={missingFailed} retry={loadMissing} />
            ))}
          {shownView === 'added' && rows.length > 0 && shown.length === 0 && <NoResults noun="characters" onClear={() => setView({ q: '', filters: {} })} />}
          {shownView === 'added' && shown.length > 0 && (
            <GroupedList
              label="Characters"
              groups={groups}
              grouped={view.group !== 'none'}
              fold={fold}
              columns={columns}
              table
              entrance={!switched.current}
              rowKey={(r) => r.id}
              onOpen={(r) => openRow(r.id)}
              onActive={onActive}
              selected={peekId}
              onHover={(r) => prefetchPeek({ kind: 'character', id: r.id })}
              rowClass={(r) => (r.status === 'suspended' ? 'is-suspended' : undefined)}
              history={(r) => ({ entity: 'characters', id: r.id, name: r.hanzi, noun: 'character', reviewed: r.reviewed })}
              renderRow={(r, show, clock) => (
                <>
                  <span className="cell-hanzi" lang="zh-CN">
                    {r.hanzi}
                  </span>
                  {show('keyword') && <span className="cell-main">{r.keyword ?? <span className="muted">no keyword</span>}</span>}
                  {show('pinyin') && <span className="cell-pinyin">{r.pinyin}</span>}
                  {show('level') && (
                    <span className="cell-level muted">
                      L{r.level}
                      {r.lesson_order != null && `.${r.lesson_order}`}
                    </span>
                  )}
                  {show('hsk') && (
                    <Tipped className="cell-level muted" tip={r.hsk == null ? hskLabel(null) : null} describe>
                      {hskNumber(r.hsk ?? null)}
                    </Tipped>
                  )}
                  {show('scene') && (
                    <span className="cell-chip">
                      {(r.guest || r.place) && (
                        <Tipped className="meta-chip" tip={[r.guest_name, r.place_name, r.spot].filter(Boolean).join(', ')} describe>
                          {r.guest && <span className="k-guest">{r.guest}</span>}
                          {r.place && <span className="k-place">{r.place}</span>}
                          {show('spot') && r.place && r.spot && <span className="chip-spot muted">{r.spot}</span>}
                        </Tipped>
                      )}
                    </span>
                  )}
                  {show('objects') && (
                    <span className="cell-chip">
                      {r.objects && (
                        <Tipped className="meta-chip k-object" lang="zh-CN" tip={whenCut()}>
                          {r.objects}
                        </Tipped>
                      )}
                    </span>
                  )}
                  {show('status') && (
                    <span className="cell-status">
                      <StatusChip status={r.status} label={statusLabel(r.status)} />
                    </span>
                  )}
                  {show('actions') && (
                    <span className="cell-actions">
                      {has('media') && (
                        <>
                          <AudioButton
                            has={!!r.audio_url}
                            label={r.hanzi}
                            playing={audio.playing === `c${r.id}`}
                            onToggle={() => audio.toggle(`c${r.id}`, r.audio_url)}
                          />
                          <TipSpan
                            className={r.has_gif ? 'media-on' : 'media-off'}
                            tip={r.has_gif ? 'Has a stroke GIF' : 'No stroke GIF'}
                            label={r.has_gif ? 'Has a stroke GIF' : 'No stroke GIF'}
                          >
                            <Icon name="gif" size={14} />
                          </TipSpan>
                        </>
                      )}
                      {clock}
                    </span>
                  )}
                </>
              )}
            />
          )}
        </ViewSwap>
      )}
      <Presence>
        {peeked && (
          <PeekPanel
            item={peeked}
            onOpen={setPeeked}
            onClose={peeked.kind === 'hsk' ? closeMissing : closePeek}
            onChange={load}
            audio={audio}
            listKind="character"
          />
        )}
      </Presence>
    </div>
  )
}
