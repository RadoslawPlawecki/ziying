/* A page or list with nothing in it yet: a short message (and where to go next) on the theme's pattern. */
import type { ReactNode } from 'react'
import PatternSurface from './PatternSurface'

export default function EmptyState({ title, children }: { title?: ReactNode; children?: ReactNode }) {
  return (
    <PatternSurface className="empty-state">
      {title && <p className="empty-title">{title}</p>}
      {children && <p className="empty-text">{children}</p>}
    </PatternSurface>
  )
}
