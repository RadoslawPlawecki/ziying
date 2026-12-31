/* Small line icons drawn in a 24×24 box, so they sit in the optical centre of their button
   (text glyphs such as ‹ › ✕ ▶ sit on the text baseline and look off-centre). */
import { PHONE, useMedia } from './media'

const PATHS = {
  'chevron-left': 'M15 5l-7 7 7 7',
  'chevron-right': 'M9 5l7 7-7 7',
  'chevrons-left': 'M12 5l-7 7 7 7M19 5l-7 7 7 7',
  'chevrons-right': 'M5 5l7 7-7 7M12 5l7 7-7 7',
  'arrow-left': 'M19 12H5m6-6-6 6 6 6',
  'arrow-up': 'M12 19V5m-6 6 6-6 6 6',
  'arrow-down': 'M12 5v14m-6-6 6 6 6-6',
  close: 'M6 6l12 12M18 6 6 18',
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M9 6v12M15 6v12',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.85L12 16.9l-5.25 2.75 1-5.85L3.5 9.7l5.9-.9z',
  'chevron-down': 'M5 9l7 7 7-7',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4.8-4.8',
  filter: 'M4 6h16M7 12h10M10 18h4',
  display: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M6 15v4',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  dashboard: 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z',
  review: 'M4 12a8 8 0 0 1 13.7-5.6L20 9M20 4v5h-5M20 12a8 8 0 0 1-13.7 5.6L4 15M4 20v-5h5',
  levels: 'M4 19h4v-5H4zM10 19h4V9h-4zM16 19h4V5h-4z',
  library: 'M5 4h4v16H5zM11 4h3v16h-3zM16 5l3-.8 2.6 15.5-3 .8z',
  character: 'M5 6h14M12 3v18M7 11h10l-2 8M9 15h5',
  word: 'M4 6h7M4 12h7M4 18h7M14 6h6v12h-6z',
  guest: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4.5 20a7.5 7.5 0 0 1 15 0',
  place: 'M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11zM12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  object: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  import: 'M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19h14',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2.5v3M12 18.5v3M4.2 6.2l2.1 2.1M17.7 15.7l2.1 2.1M2.5 12h3M18.5 12h3M4.2 17.8l2.1-2.1M17.7 8.3l2.1-2.1',
  attention: 'M12 4 2.8 20h18.4zM12 10v4.5M12 17.5h.01',
  flame: 'M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.4 2.6-5.3 3.6-8.8 2 1.3 2.9 3.2 2.9 4.9 1-.7 1.7-1.9 1.9-3.3 2.6 2 4.6 4.6 4.6 7.4 0 3.5-2.6 6-6.5 6z',
  medal: 'M12 13a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM8.5 13.8 6 3h4l2 6 2-6h4l-2.5 10.8',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3.5v4M16 3.5v4',
  history: 'M4 12a8 8 0 1 0 2.5-5.8L4 8.5M4 4v4.5h4.5M12 8v4.3l3 1.7',
  clock: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2',
  chart: 'M4 20h16M7 20v-6M12 20V8M17 20v-9',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  audio: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11',
  gif: 'M4 5h16v14H4zM9 9.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM20 15l-5-5-8 9',
  stop: 'M7 7h10v10H7z',
  edit: 'M4 20h4L18.5 9.5l-4-4L4 16zM13.5 6.5l4 4',
  replay: 'M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4',
  appearance: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 4v16M12 8h6.5M12 12h8M12 16h6.5',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  sidebar: 'M4 5h16v14H4zM9.5 5v14',
  bold: 'M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z',
  italic: 'M10 5h8M6 19h8M14 5l-4 14',
} as const

/** The GitHub mark, from Primer Octicons 19.44.0 (MIT, mark-github-16): drawn filled in a 16×16 box. */
const GITHUB =
  'M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656'

export function GithubIcon({ size = 16 }: { size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d={GITHUB} fill="currentColor" />
    </svg>
  )
}

export type IconName = keyof typeof PATHS

export default function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d={PATHS[name]}
        fill={name === 'play' ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth={name === 'more' ? 3.2 : 1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** The icon of every back control: an arrow, and on a phone a chevron (‹, 20 px; its control is 44 px, index.css). */
export function BackIcon({ size = 16 }: { size?: number }) {
  const phone = useMedia(PHONE)
  return <Icon name={phone ? 'chevron-left' : 'arrow-left'} size={phone ? 20 : size} />
}

/** "← Characters" above a page. `onLeave`: on a form page a click does the same as Esc (the key cap says so);
 *  opening the link in a new tab still works. */
export function BackLink({ href, children, onLeave }: { href: string; children: React.ReactNode; onLeave?: () => void }) {
  return (
    <p className="back">
      <a
        className="back-link"
        href={href}
        aria-keyshortcuts={onLeave && 'Escape'}
        onClick={
          onLeave &&
          ((e) => {
            if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
            e.preventDefault()
            onLeave()
          })
        }
      >
        <BackIcon size={15} />
        {onLeave ? <span className="key-label">{children}</span> : children}
        {onLeave && <kbd aria-hidden="true">Esc</kbd>}
      </a>
    </p>
  )
}
