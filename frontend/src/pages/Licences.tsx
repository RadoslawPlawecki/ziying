import { useEffect, useState } from 'react'
import { api } from '../api'
import { BackLink } from '../components/Icon'
import { PHONE, useMedia } from '../components/media'
import { BUNDLED_FONTS } from '../theme/fonts'

const TITLES: [string, string][] = [
  ['cc-cedict-attribution', 'CC-CEDICT dictionary (CC BY-SA 4.0)'],
  ['stroke-data-arphic-public-license', 'Stroke data, hanzi-writer-data (Arphic Public License)'],
  ['recordings-unlicense', 'Syllable recordings (public domain, Unlicense)'],
  ['hanzi-writer-mit', 'Hanzi Writer (MIT)'],
  ['gifenc-mit', 'gifenc, the GIF encoder (MIT)'],
  ['gifuct-js-mit', 'gifuct-js, the GIF decoder (MIT)'],
  ['tanstack-virtual-mit', 'TanStack Virtual, for long lists (MIT)'],
  ['motion-mit', 'Motion, for the animations (MIT)'],
  ['octicons-mit', 'Octicons, the GitHub mark (MIT)'],
  // the bundled fonts (theme/fonts.ts); their texts also sit next to the font files
  ...BUNDLED_FONTS.map((f): [string, string] => [`font-${f.dir}-ofl`, `${f.name} font (${f.licence})`]),
  ['ziying-mit', 'Ziying (MIT)'],
]

export default function LicencesPage() {
  const phone = useMedia(PHONE)
  const [texts, setTexts] = useState<Record<string, string> | null>(null)
  useEffect(() => { api.get<{ texts: Record<string, string> }>('/api/licenses').then((r) => setTexts(r.texts)) }, [])
  return (
    <div className="page narrow">
      {phone ? <BackLink href="#/settings?section=resources">Resources</BackLink> : <BackLink href="#/settings">Settings</BackLink>}
      <h1>Sources and licences</h1>
      <p className="muted measure">
        Ziying is an independent app. Everything it ships or downloads is listed here with its licence. Your own content
        (names, keywords, scenes, spots) is yours.
      </p>
      {!texts && <p className="muted">Loading…</p>}
      {texts && TITLES.filter(([k]) => texts[k]).map(([k, title]) => (
        <details key={k} className="card-block licence">
          <summary><b>{title}</b></summary>
          <pre className="licence-text">{texts[k]}</pre>
        </details>
      ))}
    </div>
  )
}
