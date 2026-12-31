import ErrorPage from '../components/ErrorPage'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { BackLink } from '../components/Icon'
import { PHONE, useMedia } from '../components/media'
import { BUNDLED_FONTS, COMPONENTS_FONT } from '../theme/fonts'

const TITLES: [string, string][] = [
  ['cc-cedict-attribution', 'CC-CEDICT dictionary (CC BY-SA 4.0)'],
  ['stroke-data-arphic-public-license', 'Stroke data, hanzi-writer-data (Arphic Public License)'],
  ['recordings-unlicense', 'Syllable recordings (public domain, Unlicense)'],
  ['hsk-lists-mit', 'HSK character and word lists, from hsk30 (MIT)'],
  ['react-mit', 'React, the user interface (MIT)'],
  ['hanzi-writer-mit', 'Hanzi Writer (MIT)'],
  ['gifenc-mit', 'gifenc, the GIF encoder (MIT)'],
  ['gifuct-js-mit', 'gifuct-js and js-binary-schema-parser, the GIF decoder (MIT)'],
  ['tanstack-virtual-mit', 'TanStack Virtual, for long lists (MIT)'],
  ['motion-mit', 'Motion, for the animations (MIT)'],
  ['tiptap-prosemirror-mit', 'Tiptap and ProseMirror, the Scene editor (MIT)'],
  ['rolldown-vite-mit', 'Rolldown and Vite, which build the app (MIT)'],
  ['octicons-mit', 'Octicons, the GitHub mark (MIT)'],
  // the bundled fonts (theme/fonts.ts); their texts also sit next to the font files
  ...BUNDLED_FONTS.map((f): [string, string] => [`font-${f.dir}-ofl`, `${f.name} font (${f.licence})`]),
  [`font-${COMPONENTS_FONT.dir}-ofl`, `${COMPONENTS_FONT.name} font, rare components from Plangothic (SIL Open Font License 1.1)`],
  ['ziying-mit', 'Ziying (MIT)'],
]

const METHOD = 'https://countryoftheblind.blogspot.com/2012/01/mnemonics-for-pronouncing-chinese.html'

export default function LicencesPage() {
  const phone = useMedia(PHONE)
  const [texts, setTexts] = useState<Record<string, string> | null>(null)
  const [failed, setFailed] = useState<unknown>(null)
  const load = () => {
    api
      .get<{ texts: Record<string, string> }>('/api/licenses')
      .then((r) => {
        setTexts(r.texts)
        setFailed(null)
      })
      .catch(setFailed)
  }
  useEffect(load, [])
  if (failed && !texts) return <ErrorPage error={failed} retry={load} />
  return (
    <div className="page narrow">
      {phone ? <BackLink href="#/settings?section=resources">Resources</BackLink> : <BackLink href="#/settings">Settings</BackLink>}
      <h1>Sources and licences</h1>
      <p className="muted measure">
        Ziying is an independent app. Everything it ships or downloads is listed here with its licence. Your own content (names, keywords, scenes, spots) is
        yours.
      </p>
      <section className="card-block">
        <h2>Background</h2>
        <p className="measure">
          {'Linking pinyin initials to people, finals to places and tones to spots in those places was described by Serge Gorodish in 2012 as the '}
          <a href={METHOD} target="_blank" rel="noopener noreferrer" aria-label="Marilyn Method (opens in a new tab)">
            Marilyn Method
          </a>
          . It builds on the memory palace, a technique known since antiquity. Ziying contains none of his text or examples.
        </p>
        <p className="measure">
          Ziying is not affiliated with or endorsed by any course or author of a method, or by the organisers of the HSK exam. HSK levels are only used to
          describe the words and characters.
        </p>
      </section>
      {!texts && <p className="muted">Loading…</p>}
      {texts &&
        TITLES.filter(([k]) => texts[k]).map(([k, title]) => (
          <details key={k} className="card-block licence">
            <summary>
              <b>{title}</b>
            </summary>
            <pre className="licence-text">{texts[k]}</pre>
          </details>
        ))}
    </div>
  )
}
