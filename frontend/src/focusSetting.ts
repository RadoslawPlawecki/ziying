/* A setting opened by the global search (`?field=<id>`, settingsIndex.ts): in view, its control focused. */
const FOCUSABLE = 'input, button, select, textarea, summary, [tabindex]:not([tabindex="-1"])'

/** Focuses the first focusable control of a setting (its own element, inside it, or after its heading). */
export function focusSetting(el: HTMLElement) {
  const target = el.matches(FOCUSABLE)
    ? el
    : (el.querySelector<HTMLElement>('input:checked, [role="radio"][aria-checked="true"]') ??
      el.querySelector<HTMLElement>(FOCUSABLE) ??
      (el.nextElementSibling?.matches(FOCUSABLE) ? (el.nextElementSibling as HTMLElement) : el.nextElementSibling?.querySelector<HTMLElement>(FOCUSABLE)))
  el.scrollIntoView({ block: 'center' })
  target?.focus({ preventScroll: true })
}
