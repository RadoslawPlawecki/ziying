/* Small line icons drawn in a 24×24 box, so they sit in the optical centre of their button
   (text glyphs such as ‹ › ✕ ▶ sit on the text baseline and look off-centre). */

const PATHS = {
  'chevron-left': 'M15 5l-7 7 7 7',
  'chevron-right': 'M9 5l7 7-7 7',
  'chevrons-left': 'M12 5l-7 7 7 7M19 5l-7 7 7 7',
  'chevrons-right': 'M5 5l7 7-7 7M12 5l7 7-7 7',
  'arrow-left': 'M19 12H5m6-6-6 6 6 6',
  close: 'M6 6l12 12M18 6 6 18',
  play: 'M8 5.5v13l10.5-6.5z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.85L12 16.9l-5.25 2.75 1-5.85L3.5 9.7l5.9-.9z',
} as const

export type IconName = keyof typeof PATHS

export default function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} fill={name === 'play' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={name === 'more' ? 3.2 : 2}
            strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** "← Characters" above a page. */
export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <p className="back"><a className="back-link" href={href}><Icon name="arrow-left" size={15} />{children}</a></p>
  )
}
