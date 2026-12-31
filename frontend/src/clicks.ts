/* The second press of a double click selects a word: the option's own text or, where that cannot be selected, the text
   nearest to it. On anything that is pressed (a button, an option or the gap between two, a radio button or a checkbox with
   its label) it selects nothing; in a field and in text it does as ever. */

function pressed(t: Element): boolean {
  if (t.closest('button, [role="radio"], [role="option"], [role="menuitem"]') || t.matches('[role="radiogroup"]')) return true
  return !!t.closest('label')?.querySelector('input[type="radio"], input[type="checkbox"]')
}

export function installClicks(): () => void {
  const on = (e: MouseEvent) => {
    if (e.detail > 1 && e.target instanceof Element && pressed(e.target)) e.preventDefault()
  }
  document.addEventListener('mousedown', on)
  return () => document.removeEventListener('mousedown', on)
}
