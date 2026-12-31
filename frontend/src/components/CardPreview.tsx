/* Settings: a review card in the chosen theme and fonts, before anything is reviewed. It is the answer side of a
   Scene (read) card, drawn by the review's own parts (CardLayout.tsx, Details.tsx, RateButton.tsx), so it follows them by
   itself; only the character is made up. A picture: nothing in it can be pressed or reached. */
import { useState } from 'react'
import type { Character, Rating } from '../api'
import type { Interval } from '../format'
import type { Appearance } from '../theme/appearance'
import type { ResolvedMode } from '../theme/themes'
import { CardLayout, CharHeader, GlyphSlot, PinyinLine } from './CardLayout'
import { CharacterBody } from './Details'
import RateButton from './RateButton'
import SegmentedControl from './SegmentedControl'

const SAMPLE = {
  id: 0,
  hanzi: '绿',
  keyword: 'green',
  pinyin: 'lǜ',
  tone: 4,
  reading: null,
  level: 1,
  lesson_order: null,
  notes: null,
  scene: '{guest:Linda} waits by the coat rack of the {place:Greenhouse} and ties a {keyword:green} {object:Long Ribbon} to a {object:Paper Kite}.',
  sketch_path: null,
  stroke_gif_path: null,
  stroke_gif_url: null,
  source_url: null,
  level_title: null,
  guest: { id: 0, initial: 'l-', name: 'Linda', category_id: 1, category: 'Work' },
  place: { id: 0, final: '-ü', name: 'Greenhouse' },
  spot: { tone: 4, name: 'Coat rack', named: true },
  objects: [
    { id: 1, glyph: '纟', meaning: 'Long Ribbon', stroke_gif_path: null },
    { id: 2, glyph: '录', meaning: 'Paper Kite', stroke_gif_path: null },
  ],
  audio: [],
  cards: [],
  missing: [],
  problems: [],
} as unknown as Character
const NEXT: [Rating, Interval][] = [
  [1, { days: null, seconds: 300 }],
  [2, { days: 1, seconds: null }],
  [3, { days: 6, seconds: null }],
  [4, { days: 15, seconds: null }],
]
const MODES: { value: ResolvedMode; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
]

/** The switch shows the other mode here alone; when the app's mode changes, the preview follows. */
export default function CardPreview({ appearance, now }: { appearance: Appearance; now: ResolvedMode }) {
  const [mode, setMode] = useState(now)
  const [was, setWas] = useState(now)
  if (was !== now) {
    setWas(now)
    setMode(now)
  }
  return (
    <div
      className="appearance-preview"
      data-theme={mode === 'dark' ? appearance.darkTheme : appearance.lightTheme}
      data-mode={mode}
      data-ui-font={appearance.uiFont}
      data-scene-font={appearance.sceneFont}
    >
      <div className="preview-head">
        <span className="field-label">Preview</span>
        <SegmentedControl label="Mode of the preview" value={mode} options={MODES} onChange={setMode} />
      </div>
      <div role="img" aria-label="Preview of a review card">
        <div inert>
          <CardLayout kind="scene_read">
            <CharHeader
              slot={<GlyphSlot glyph={SAMPLE.hanzi} mode="static" />}
              title={{ text: SAMPLE.keyword }}
              sub={{ text: <PinyinLine pinyin={SAMPLE.pinyin!} onPlay={() => {}} keys={false} /> }}
            />
            <div className="card-answer">
              <CharacterBody ch={SAMPLE} />
            </div>
            <div className="rating-buttons">
              {NEXT.map(([rating, next]) => (
                <RateButton key={rating} rating={rating} next={next} keys={false} />
              ))}
            </div>
          </CardLayout>
        </div>
      </div>
    </div>
  )
}
