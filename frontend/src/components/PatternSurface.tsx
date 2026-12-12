/* The one way to put a background pattern behind something (the theme's motif, theme/patterns.ts).

   Used for: the sidebar background, the top band of the dashboard, empty states (EmptyState), the
   session-summary banner and the header of a place's page. Never behind review cards or the rating panel,
   inputs, comboboxes or editors, tables or lists, or any block of body text: those sit on a solid surface or bg
   colour. theme/patterns.test.tsx checks that no other file draws the pattern and which files use this
   component.

   The pattern is a ::before layer behind the children (index.css, "background patterns"): the accent colour
   masked by the tile, at the theme's pattern opacity. `fade` lets it fade out towards the content. It is not
   drawn when the setting is Off or the system asks for more contrast (prefers-contrast: more). Decorative
   only: no animation, nothing for assistive technology to read. */
import { createElement, type HTMLAttributes, type ReactNode } from 'react'

type Props = HTMLAttributes<HTMLElement> & {
  as?: 'div' | 'aside' | 'header' | 'section'
  /** Fade the pattern out towards the content: to the right (the sidebar) or downwards (a top band). */
  fade?: 'right' | 'down'
  children?: ReactNode
}

export default function PatternSurface({ as = 'div', fade, className, children, ...rest }: Props) {
  const cls = ['pattern-surface', fade && `fade-${fade}`, className].filter(Boolean).join(' ')
  return createElement(as, { ...rest, className: cls }, children)
}
