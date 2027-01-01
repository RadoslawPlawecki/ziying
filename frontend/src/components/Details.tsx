import { mediaUrl, type Character, type Guest, type Spot } from '../api'
import { useLabels } from '../settings'
import { isWebAddress } from '../webAddress'
import SceneText from './SceneText'

export const toneName = (t: number) => (t === 5 ? 'neutral tone' : `tone ${t}`)

/** "Place -ei, Spot: Reading corner (tone 1)" */
export function PlaceSpot({ ch }: { ch: Pick<Character, 'place' | 'spot' | 'tone'> }) {
  const L = useLabels()
  if (!ch.place) return <span className="muted">None</span>
  return (
    <>
      {L.t('place')} {ch.place.final}
      {ch.place.name ? <b> {ch.place.name}</b> : null}
      {ch.spot && (
        <>
          , {L.t('spot').toLowerCase()}{' '}
          {ch.spot.named ? (
            <>
              {ch.spot.name} <span className="muted">({toneName(ch.spot.tone)})</span>
            </>
          ) : (
            <span className="muted">not named yet ({toneName(ch.spot.tone)})</span>
          )}
        </>
      )}
    </>
  )
}

export function GuestLine({ g }: { g: Guest | null }) {
  if (!g) return <span className="muted">None</span>
  return (
    <>
      {g.initial}
      {g.name ? <b> {g.name}</b> : null}
      {g.category && <span className="muted"> ({g.category})</span>}
    </>
  )
}

/** Guest, Place, Spot, Objects, as a two-column facts list. */
export function CharacterFacts({ ch }: { ch: Character }) {
  const L = useLabels()
  return (
    <dl className="facts">
      <dt className="cat-guest">{L.t('guest')}</dt>
      <dd>
        <GuestLine g={ch.guest} />
      </dd>
      <dt className="cat-place">{L.pair('place', 'spot')}</dt>
      <dd>
        <PlaceSpot ch={ch} />
      </dd>
      <dt className="cat-object">{L.t('objects')}</dt>
      <dd>
        {ch.objects.length ? (
          <span className="object-list">
            {ch.objects.map((o) => (
              <span key={o.id} className="object-item">
                <span className="glyph" lang="zh-CN">
                  {o.glyph}
                </span>{' '}
                {o.meaning || <i className="muted">no meaning</i>}
              </span>
            ))}
          </span>
        ) : (
          <span className="muted">None</span>
        )}
      </dd>
    </dl>
  )
}

/** Guest | Place & Spot | Objects as three equal columns: a small label in its category colour, the main
 *  value, then a muted detail line ("b-, Male"; "-ai, Staircase, tone 2"). Stacked below 900 px. */
export function CharacterColumns({ ch }: { ch: Character }) {
  const L = useLabels()
  const g = ch.guest
  const spot = spotText(ch)
  return (
    <div className="answer-columns">
      <section className="answer-col" aria-label={L.t('guest')}>
        <h3 className="answer-col-label cat-guest">{L.t('guest')}</h3>
        {g ? (
          <>
            <div className="answer-col-main">{g.name || g.initial}</div>
            <div className="answer-col-sub muted">{[g.initial, g.category].filter(Boolean).join(', ')}</div>
          </>
        ) : (
          <div className="answer-col-main">
            <span className="answer-col-sub muted">None</span>
          </div>
        )}
      </section>
      <section className="answer-col" aria-label={L.pair('place', 'spot')}>
        <h3 className="answer-col-label cat-place">{L.pair('place', 'spot')}</h3>
        {ch.place ? (
          <>
            <div className="answer-col-main">{ch.place.name || ch.place.final}</div>
            <div className="answer-col-sub muted">{[ch.place.final, spot].filter(Boolean).join(', ')}</div>
          </>
        ) : (
          <div className="answer-col-main">
            <span className="answer-col-sub muted">None</span>
          </div>
        )}
      </section>
      <section className="answer-col" aria-label={L.t('objects')}>
        <h3 className="answer-col-label cat-object">{L.t('objects')}</h3>
        {ch.objects.length ? (
          ch.objects.map((o) => (
            <div key={o.id} className="answer-col-main answer-object">
              <span className="glyph" lang="zh-CN">
                {o.glyph}
              </span>
              {o.meaning || <i className="muted">no meaning</i>}
            </div>
          ))
        ) : (
          <div className="answer-col-main">
            <span className="answer-col-sub muted">None</span>
          </div>
        )}
      </section>
    </div>
  )
}

function spotText(ch: Character): string | null {
  return ch.spot ? (ch.spot.named ? `${ch.spot.name}, ${toneName(ch.spot.tone)}` : `spot not named yet, ${toneName(ch.spot.tone)}`) : null
}

/** The same in the peek panel: a two-column grid, the label (in its category colour) 120 px on the left and
 *  the value on the right: the name (600) over a muted detail line; objects one per line, the glyph in a
 *  24 px column. */
export function MemoryGrid({ ch }: { ch: Character }) {
  const L = useLabels()
  const g = ch.guest
  const none = <span className="muted">None</span>
  return (
    <dl className="memory-grid">
      <dt className="cat-guest">{L.t('guest')}</dt>
      <dd>
        {g ? (
          <>
            <div className="memory-main">{g.name || g.initial}</div>
            <div className="memory-sub">{[g.initial, g.category].filter(Boolean).join(', ')}</div>
          </>
        ) : (
          none
        )}
      </dd>
      <dt className="cat-place">{L.pair('place', 'spot')}</dt>
      <dd>
        {ch.place ? (
          <>
            <div className="memory-main">{ch.place.name || ch.place.final}</div>
            <div className="memory-sub">{[ch.place.final, spotText(ch)].filter(Boolean).join(', ')}</div>
          </>
        ) : (
          none
        )}
      </dd>
      <dt className="cat-object">{L.t('objects')}</dt>
      <dd className="memory-objects">
        {ch.objects.length
          ? ch.objects.map((o) => (
              <div key={o.id} className="memory-object">
                <span className="glyph" lang="zh-CN">
                  {o.glyph}
                </span>
                <span>{o.meaning || <i className="muted">no meaning</i>}</span>
              </div>
            ))
          : none}
      </dd>
    </dl>
  )
}

/** The answer side of a scene card below the header: guest, place and objects, the scene, the sketch and notes. */
export function CharacterBody({ ch }: { ch: Character }) {
  const L = useLabels()
  return (
    <div className="details">
      <CharacterColumns ch={ch} />
      {ch.scene && (
        <section aria-label={L.t('scene')}>
          <h3 className="answer-col-label scene-label">{L.t('scene')}</h3>
          <div className="scene-read">
            <SceneText text={ch.scene} />
          </div>
        </section>
      )}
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
          {ch.source_url &&
            (isWebAddress(ch.source_url) ? (
              <a href={ch.source_url} target="_blank" rel="noreferrer">
                Source
              </a>
            ) : (
              <div className="notes-text">Source: {ch.source_url}</div>
            ))}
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
          <dt>
            Tone {s.tone}
            {s.tone === 5 ? ' (neutral)' : ''}
          </dt>
          <dd className={s.name ? '' : 'muted'}>{s.name ?? `${L.t('spot')} not named yet`}</dd>
        </div>
      ))}
    </dl>
  )
}
