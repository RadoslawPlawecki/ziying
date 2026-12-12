import { mediaUrl, type Character, type Guest, type Spot } from '../api'
import { useLabels } from '../settings'

export const toneName = (t: number) => (t === 5 ? 'neutral tone' : `tone ${t}`)

/** "Place -ei · Spot: Kitchen (tone 1)" */
export function PlaceSpot({ ch }: { ch: Pick<Character, 'place' | 'spot' | 'tone'> }) {
  const L = useLabels()
  if (!ch.place) return <span className="muted">None</span>
  return (
    <>
            {L.t('place')} {ch.place.final}{ch.place.name ? <b> {ch.place.name}</b> : null}
      {ch.spot && (
        <> · {L.t('spot')}: {ch.spot.named
          ? <>{ch.spot.name} <span className="muted">({toneName(ch.spot.tone)})</span></>
          : <span className="muted">not named yet ({toneName(ch.spot.tone)})</span>}</>
      )}
    </>
  )
}

export function GuestLine({ g }: { g: Guest | null }) {
  if (!g) return <span className="muted">None</span>
  return (
    <>
            {g.initial}{g.name ? <b> {g.name}</b> : null}
      {g.category_label && <span className="muted"> ({g.category_label})</span>}
    </>
  )
}

/** Guest · Place · Spot · Objects, as a two-column facts list. */
export function CharacterFacts({ ch }: { ch: Character }) {
  const L = useLabels()
  return (
    <dl className="facts">
      <dt className="cat-guest">{L.t('guest')}</dt>
      <dd><GuestLine g={ch.guest} /></dd>
      <dt className="cat-place">{L.t('place')} · {L.t('spot')}</dt>
      <dd><PlaceSpot ch={ch} /></dd>
      <dt className="cat-object">{L.t('objects')}</dt>
      <dd>
        {ch.objects.length ? (
          <span className="object-list">
            {ch.objects.map((o) => (
              <span key={o.id} className="object-item">
                                <span className="glyph" lang="zh-CN">{o.glyph}</span> {o.meaning || <i className="muted">no meaning</i>}
              </span>
            ))}
          </span>
        ) : <span className="muted">None</span>}
      </dd>
    </dl>
  )
}

/** The answer side of a scene card below the header: the facts, the scene, the sketch and notes. */
export function CharacterBody({ ch }: { ch: Character }) {
  const L = useLabels()
  return (
    <div className="details">
      <CharacterFacts ch={ch} />
      {ch.scene && <div className="scene-panel" aria-label={L.t('scene')}>{ch.scene}</div>}
      {ch.sketch_path && (
        <div className="details-block">
          <div className="field-label">Sketch</div>
          <img className="sketch" src={mediaUrl(ch.sketch_path)} alt={`Sketch of ${ch.hanzi}`} />
        </div>
      )}
      {(ch.notes || ch.source_url) && (
        <div className="details-block">
          <div className="field-label">Notes</div>
          {ch.notes && <div className="notes-text">{ch.notes}</div>}
          {ch.source_url && <a href={ch.source_url} target="_blank" rel="noreferrer">Source</a>}
        </div>
      )}
    </div>
  )
}

export function SpotList({ spots }: { spots: Spot[] }) {
  const L = useLabels()
  return (
    <dl className="facts">
      {spots.map((s) => (
        <div key={s.tone} className="contents">
          <dt>Tone {s.tone}{s.tone === 5 ? ' (neutral)' : ''}</dt>
          <dd className={s.name ? '' : 'muted'}>{s.name ?? `${L.t('spot')} not named yet`}</dd>
        </div>
      ))}
    </dl>
  )
}
