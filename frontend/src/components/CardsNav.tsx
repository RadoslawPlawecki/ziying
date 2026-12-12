/* One "Cards" section in the sidebar for what you review: characters, words, guests, places and
   objects. Inside it, these tabs switch between them; the sidebar link returns to the last one used. */
import { useLabels } from '../settings'

export const CARD_SECTIONS = ['/characters', '/words', '/guests', '/places', '/objects'] as const
const LAST = 'ziying-cards-tab'

export function lastCardsTab(): string {
  try {
    const v = window.localStorage?.getItem(LAST)
    return v && (CARD_SECTIONS as readonly string[]).includes(v) ? v : '/characters'
  } catch { return '/characters' }
}

export const inCards = (path: string) => CARD_SECTIONS.some((s) => path === s || path.startsWith(`${s}/`))

export default function CardsNav({ current }: { current: (typeof CARD_SECTIONS)[number] }) {
  const L = useLabels()
  try { window.localStorage?.setItem(LAST, current) } catch { /* private mode */ }
  const tabs: [(typeof CARD_SECTIONS)[number], string][] = [
    ['/characters', 'Characters'],
    ['/words', L.t('words')],
    ['/guests', L.t('guests')],
    ['/places', L.t('places')],
    ['/objects', L.t('objects')],
  ]
  return (
    <>
      <h1>Cards</h1>
      <p className="muted measure">
        Everything you review: characters, {L.lc('words')}, and the {L.lc('guests')}, {L.lc('places')} and {L.lc('objects')} of your memory palace.
      </p>
      <nav className="section-tabs" aria-label="Cards">
        {tabs.map(([to, label]) => (
          <a key={to} href={`#${to}`} className={to === current ? 'active' : ''} aria-current={to === current ? 'page' : undefined}>{label}</a>
        ))}
      </nav>
    </>
  )
}

/** The line under the tabs: what this kind is, and its actions on the right. */
export function TabIntro({ children, actions }: { children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="tab-intro">
      <p className="muted">{children}</p>
      {actions && <div className="tab-actions">{actions}</div>}
    </div>
  )
}
