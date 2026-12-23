/* Phones: the More tab, the root of the settings. One row a page: Needs attention while something does, the sections of
   Settings (settingsIndex.ts) with Import and backup among them, each opening a page of its own; the mode in a row that
   opens nothing; About; the version. From 760 px up its address shows Settings (App.tsx). */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { About, SidebarCounts } from '../api'
import { ModeControl } from '../components/Appearance'
import Icon, { GithubIcon, type IconName } from '../components/Icon'
import { ModeIcon } from '../components/ModeToggle'
import { loadAbout } from '../components/Sidebar'
import { focusSetting } from '../focusSetting'
import { formatNumber } from '../format'
import { useLabels, useSettings } from '../settings'
import { settingsSections, type SettingsSection } from '../settingsIndex'

const ICONS: Record<SettingsSection, IconName> = {
  appearance: 'appearance', vocabulary: 'edit', categories: 'guest', review: 'review', sound: 'audio', scheduler: 'clock',
  resources: 'library', reset: 'replay',
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <section aria-label={title}><h2 className="more-title">{title}</h2><div className="more-group">{children}</div></section>
}

function Row({ href, icon, label, count }: { href: string; icon: IconName; label: string; count?: number }) {
  return (
    <a className="more-row" href={`#${href}`}>
      <Icon name={icon} /><span className="more-label">{label}</span>
      {!!count && <span className="count-chip">{formatNumber(count)}</span>}
      <Icon name="chevron-right" />
    </a>
  )
}

export default function MorePage({ params, counts }: { params?: URLSearchParams; counts: SidebarCounts | null }) {
  const L = useLabels()
  const { appearance, setAppearance } = useSettings()
  const [about, setAbout] = useState<About | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => { loadAbout().then(setAbout) }, [])
  const theme = useRef<HTMLDivElement>(null)
  const asked = params?.get('field') === 'mode'
  useEffect(() => { if (asked && theme.current) focusSetting(theme.current) }, [asked])
  const names = Object.fromEntries(settingsSections(L).map((s) => [s.id, s.label])) as Record<SettingsSection, string>
  const section = (id: SettingsSection) => <Row key={id} href={`/settings?section=${id}`} icon={ICONS[id]} label={names[id]} />
  const attention = counts?.attention ?? 0
  return (
    <div className="page narrow more-page">
      <h1>More</h1>
      {attention > 0 && <div className="more-group more-attention"><Row href="/attention" icon="attention" label="Needs attention" count={attention} /></div>}
      <Group title="Look and names">
        <div ref={theme} className="more-row more-theme" data-setting="mode">
          <ModeIcon mode={appearance.mode} /><span className="more-label">Theme</span>
          <ModeControl plain mode={appearance.mode} onChange={(mode) => { setErr(''); setAppearance({ mode }).catch((e) => setErr((e as Error).message)) }} />
        </div>
        {(['appearance', 'vocabulary', 'categories'] as const).map(section)}
      </Group>
      {err && <p className="error">{err}</p>}
      <Group title="Study">{(['review', 'sound', 'scheduler'] as const).map(section)}</Group>
      <Group title="Data">
        <Row href="/import" icon="import" label="Import and backup" />
        {(['resources', 'reset'] as const).map(section)}
      </Group>
      {about?.repository_url && (
        <Group title="About">
          <a className="more-row" href={about.repository_url} target="_blank" rel="noopener noreferrer" aria-label="Source code on GitHub (opens in a new tab)">
            <GithubIcon /><span className="more-label">Source code</span><Icon name="external" />
          </a>
        </Group>
      )}
      {about && <p className="more-version tiny muted">Ziying {about.version}</p>}
    </div>
  )
}
