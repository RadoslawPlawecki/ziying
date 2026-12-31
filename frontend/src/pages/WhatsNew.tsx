/* What's new: CHANGELOG.md as one table of three levels (changelogTable()), every row on the same columns: chevron and version |
   date | change type | changes. A major version is a grey band, once there is a 1.0.0, with the changes of x.0.0 under it; a
   series (0.8) and a version with more than three changes are rows that open, the whole row one button. The row of an open
   series sticks to the top while its versions are on screen, the row of an open version right below it (each sticky inside
   its own item, so the next one pushes it away). Closing one from there keeps it where it is: the page scrolls up with the
   fold, in one movement. Open at first: the series of the installed version and those with something new, and in them those
   versions; a closed series keeps what is open in it, nothing is kept between visits. What is closed stays findable with the
   browser's own search (hidden="until-found"), which opens it at once; a match keeps clear of the stuck rows (scroll-margin). */
import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { animate } from 'motion/react'
import { CHANGELOG, changeCount, changelogTable, SENTENCES, UNRELEASED, type Major, type Series, type Version } from '../changelog'
import Icon from '../components/Icon'
import { PHONE, useMedia } from '../components/media'
import MoreBack from '../components/MoreBack'
import { useAbout } from '../components/Sidebar'
import { formatDateRange } from '../format'
import { EASE_IN_OUT, MOTION, prefersReducedMotion, tween } from '../motion'
import { pageScrollTo, pageScrollTop } from '../scroll'
import { isNew, markSeen, seenVersion } from '../whatsNew'

/** A version with more changes than this has a sentence, and folds. */
const SHORT = 3
type Mark = 'Installed' | 'New' | ''
type MarkOf = (version: string | undefined) => Mark

/** The changes of a version, a line of type and list for each group. */
function Changes({ v }: { v: Version }) {
  return (
    <div className="wn-changes">
      {v.groups.map((g) => (
        <div key={g.title} className="wn-group">
          <span className="wn-type">{g.title}</span>
          <ul aria-label={`${g.title} in ${v.version}`}>
            {g.items.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

/** A row's first cells: its number (or title) with its mark, and its date, a series' from its first version `until` its last. */
function Cells({
  name,
  mark,
  date,
  until = date,
  since,
  chevron,
}: {
  name: string
  mark: Mark
  date: string | null
  until?: string | null
  since?: boolean
  chevron?: ReactNode
}) {
  const [from, to] = date && until ? formatDateRange(date, until).split(' – ') : []
  return (
    <>
      <span className="wn-name">
        {chevron}
        <span className="wn-num">{name}</span>
        {mark && <span className={`wn-mark${mark === 'New' ? ' is-new' : ''}`}>{mark}</span>}
      </span>
      <span className="wn-date">
        {date &&
          (to ? (
            <>
              <span>{from} –</span> <span>{to}</span>
            </>
          ) : (
            <time dateTime={date}>
              {since ? 'from ' : ''}
              {from}
            </time>
          ))}
      </span>
    </>
  )
}

/** What opens: `item` (series or version), its sticky row `head`, the `box` of what is in it. */
function useFold(start: boolean) {
  const [open, setOpen] = useState(start)
  const item = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLHeadingElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const run = useRef<{ stop: () => void } | null>(null)
  const id = useId()
  // closed from the start: hidden but findable (set by hand: React knows `hidden` only as on or off; without support for
  // the value the box is simply hidden)
  useLayoutEffect(() => {
    if (!open) box.current?.setAttribute('hidden', 'until-found')
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    // it bubbles: a match in a closed version opens the closed series around it too (the browser stops at the first box
    // that a listener has opened by itself, and would leave the series shut)
    const found = () => {
      run.current?.stop()
      run.current = null
      el.removeAttribute('hidden')
      el.style.height = ''
      el.style.overflow = ''
      setOpen(true) // at once, so the match shows
    }
    el.addEventListener('beforematch', found)
    return () => el.removeEventListener('beforematch', found)
  }, [])
  // how much of the screen the stuck row takes, for what sticks below it and for a match under it
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => {
    const el = head.current
    if (!el) return
    const measure = () => setHeight(el.offsetHeight)
    measure()
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    watch?.observe(el)
    return () => watch?.disconnect()
  }, [])
  const toggle = () => {
    const el = box.current,
      h = head.current,
      it = item.current
    if (!el || !h || !it) return
    run.current?.stop()
    run.current = null
    const still = prefersReducedMotion()
    if (open) {
      // the row stays where it is on screen: stuck, its item's top is above it, and the page scrolls up by that much while
      // the changes fold (near the page's end the browser stops it sooner, the row lower but in view)
      const from = el.getBoundingClientRect().height,
        start = pageScrollTop()
      const by = it.getBoundingClientRect().top + parseFloat(getComputedStyle(it).paddingTop || '0') - h.getBoundingClientRect().top
      setOpen(false)
      const done = () => {
        el.setAttribute('hidden', 'until-found')
        el.style.height = ''
        el.style.overflow = ''
        pageScrollTo(start + by)
      }
      if (still) {
        done()
        return
      }
      el.style.overflow = 'clip'
      const a = animate(0, 1, {
        ...tween(MOTION.moveOut, EASE_IN_OUT),
        onUpdate: (p: number) => {
          el.style.height = `${from * (1 - p)}px`
          pageScrollTo(start + by * p)
        },
      })
      run.current = a
      a.finished.then(
        () => {
          if (run.current === a) done()
        },
        () => {},
      ) // not when opened again meanwhile
    } else {
      el.removeAttribute('hidden')
      setOpen(true)
      if (still) return
      const to = el.scrollHeight
      Object.assign(el.style, { overflow: 'clip', height: '0px' })
      const a = animate(el, { height: [0, to] }, tween(MOTION.move, EASE_IN_OUT))
      run.current = a
      a.finished.then(
        () => {
          if (run.current === a) {
            el.style.height = ''
            el.style.overflow = ''
          }
        },
        () => {},
      )
    }
  }
  return { open, toggle, item, head, box, id, height }
}

/** The row of a series or of a longer version: one button, its sentence in it; on a phone the sentence is a line of its own
 *  under it, so that only number, label and date stick. */
function FoldRow({
  fold,
  as: H,
  kind,
  name,
  mark,
  date,
  until = date,
  sentence,
}: {
  fold: ReturnType<typeof useFold>
  as: 'h2' | 'h3' | 'h4'
  kind: 'series' | 'version'
  name: string
  mark: Mark
  date: string | null
  until?: string | null
  sentence: string
}) {
  const phone = useMedia(PHONE)
  const say = sentence && <span className="wn-say">{sentence}</span>
  return (
    <>
      <H ref={fold.head} className="wn-head">
        <button
          type="button"
          className="wn-row"
          aria-expanded={fold.open}
          aria-controls={fold.id}
          onClick={fold.toggle}
          aria-label={`${name}${mark ? ` ${mark}` : ''}${date && until ? `, ${formatDateRange(date, until)}` : ''}${sentence ? `: ${sentence}` : ''}`}
        >
          <Cells
            name={name}
            mark={mark}
            date={date}
            until={until}
            chevron={
              <span className={`chev${fold.open ? ' open' : ''}`} aria-hidden="true">
                <Icon name="chevron-right" size={kind === 'series' ? 16 : 14} />
              </span>
            }
          />
          {!phone && say}
        </button>
      </H>
      {phone && say && <p className="wn-under">{say}</p>}
    </>
  )
}

function LongVersion({ v, mark, as }: { v: Version; mark: Mark; as: 'h3' | 'h4' }) {
  const fold = useFold(!!mark)
  return (
    <div ref={fold.item} className="wn-version" data-version={v.version} style={{ '--wn-second': `${fold.height}px` } as CSSProperties}>
      <FoldRow fold={fold} as={as} kind="version" name={v.version} mark={mark} date={v.date} sentence={v.summary} />
      <div ref={fold.box} id={fold.id} className="wn-fold">
        <Changes v={v} />
      </div>
    </div>
  )
}

/** Up to three changes: always in view beside the number, nothing to open. */
function ShortVersion({ v, mark, as: H }: { v: Version; mark: Mark; as: 'h2' | 'h3' | 'h4' }) {
  return (
    <div className="wn-version is-short" data-version={v.version}>
      <H className="wn-cells">
        <Cells name={v.version} mark={mark} date={v.date} />
      </H>
      <Changes v={v} />
    </div>
  )
}

function SeriesItem({ s, mark, as }: { s: Series; mark: MarkOf; as: 'h2' | 'h3' }) {
  const fold = useFold([s.own, ...s.versions].some((v) => mark(v?.version)))
  const under = as === 'h2' ? 'h3' : 'h4'
  return (
    <div ref={fold.item} className="wn-series" data-series={s.name} style={{ '--wn-first': `${fold.height}px` } as CSSProperties}>
      <FoldRow fold={fold} as={as} kind="series" name={s.name} mark={mark(s.own?.version)} date={s.date} until={s.until} sentence={s.sentence} />
      <div ref={fold.box} id={fold.id} className="wn-fold">
        {s.own && <Changes v={s.own} />}
        {s.versions.map((v) =>
          changeCount(v) > SHORT ? (
            <LongVersion key={v.version} v={v} mark={mark(v.version)} as={under} />
          ) : (
            <ShortVersion key={v.version} v={v} mark={mark(v.version)} as={under} />
          ),
        )}
      </div>
    </div>
  )
}

export function ChangeTable({ majors, installed, seen }: { majors: Major[]; installed: string; seen: string | null }) {
  const mark: MarkOf = (version) => (!version ? '' : version === installed ? 'Installed' : isNew(version, seen, installed) ? 'New' : '')
  return majors.map((m) => (
    <section key={m.title ?? ''} className="wn-major" aria-label={m.title ?? undefined}>
      {m.title && (
        <h2 className="wn-band">
          <Cells name={m.title} mark={mark(m.release?.version)} date={m.date} since={m.since} />
          {m.sentence && <span className="wn-say">{m.sentence}</span>}
        </h2>
      )}
      {m.release && (
        <div className="wn-release" data-version={m.release.version}>
          <Changes v={m.release} />
        </div>
      )}
      {m.series.map((s) => (
        <SeriesItem key={s.name} s={s} mark={mark} as={m.title ? 'h3' : 'h2'} />
      ))}
    </section>
  ))
}

const Away = ({ href, children }: { href: string; children: string }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${children} (opens in a new tab)`}>
    {children}
  </a>
)

/** `unreleased`: what is not out yet, only while developing. */
export default function WhatsNewPage({
  versions = CHANGELOG,
  sentences = SENTENCES,
  unreleased = import.meta.env.DEV,
}: {
  versions?: Version[]
  sentences?: Record<string, string>
  unreleased?: boolean
}) {
  const { about, failed } = useAbout()
  const [seen] = useState(seenVersion) // as it was when the page opened: opening it is the visit
  // before the page is painted: the dot by the version goes in the same moment, not a little later
  useLayoutEffect(() => {
    if (about) markSeen(about.version)
  }, [about])
  const next = unreleased ? versions.find((v) => v.version === UNRELEASED && v.groups.length > 0) : undefined
  const repo = about?.repository_url
  return (
    <div className="page wn-page">
      <MoreBack />
      <div className="wn-top">
        <h1>What’s new</h1>
        {repo && (
          <p className="wn-links">
            <Away href={`${repo}/blob/master/CHANGELOG.md`}>Changelog on GitHub</Away>
            <Away href={repo}>Source code</Away>
          </p>
        )}
      </div>
      {/* what is open depends on the installed version, so the table waits for it */}
      {(about || failed) && (
        <div className="wn-table">
          {next && <ShortVersion v={next} mark="" as="h2" />}
          <ChangeTable majors={changelogTable(versions, sentences)} installed={about?.version ?? ''} seen={seen} />
        </div>
      )}
    </div>
  )
}
