/* The Dashboard's HSK tile, two halves: what is added of each HSK level, by state, and words made only of characters already
   started. Seven rows on the left; the words share that height, five places (three on a phone), filled or not. */
import type { Dashboard, SuggestedWord } from '../api'
import { formatNumber } from '../format'
import { hskLabel } from '../hsk'
import { PHONE, useMedia } from './media'
import StateBar, { StateLegend, stateWords } from './StateBar'
import { HiddenLink, NO_WORDS, NONE_LEFT, WordLines } from './SuggestedWords'

const WORDS = 5,
  WORDS_PHONE = 3

export default function HskTile({
  levels,
  suggestions,
  onAdd,
  onAll,
  onHidden,
}: {
  levels: Dashboard['hsk']
  suggestions: Dashboard['suggestions']
  onAdd: (w: SuggestedWord) => void
  onAll: () => void
  /** the hidden words, in the panel */
  onHidden: () => void
}) {
  const room = useMedia(PHONE) ? WORDS_PHONE : WORDS
  const { total, hidden_total: hidden } = suggestions
  return (
    <div className="dtile t-hsk">
      <section className="hsk-chars" aria-label="HSK characters">
        <div className="tile-head">
          <h2 className="tile-title">HSK characters</h2>
        </div>
        <div className="hsk-rows">
          {levels.map((r) => {
            const label = hskLabel(r.level),
              of = `${formatNumber(r.added)} of ${formatNumber(r.total)}`
            const said = stateWords(r, true).join(', ')
            return (
              <a key={r.level} className="hsk-row" href={`#/library/characters?hsk=${r.level}`} aria-label={`${label}, ${of} added${said ? `: ${said}` : ''}`}>
                <span className="hsk-label">{label}</span>
                <StateBar counts={r} total={r.total} label={said} rest={[['Not added yet', r.total - r.added]]} />
                <span className="hsk-count">{of}</span>
              </a>
            )
          })}
        </div>
        <StateLegend className="hsk-legend" />
      </section>
      <section className="hsk-words" aria-label="Words you can read already">
        <div className="tile-head">
          <h2 className="tile-title">Words you can read already</h2>
          {total > 0 && (
            <button type="button" className="tile-link" onClick={onAll}>
              All {formatNumber(total)}
            </button>
          )}
        </div>
        <WordLines words={suggestions.words.slice(0, room)} room={room} onAdd={onAdd}>
          {total === 0 && (
            <li className="muted sug-none">
              {hidden > 0 ? (
                <>
                  <p>{NONE_LEFT}</p>
                  <HiddenLink n={hidden} onOpen={onHidden} />
                </>
              ) : (
                NO_WORDS
              )}
            </li>
          )}
        </WordLines>
      </section>
    </div>
  )
}
