/** The room a thin scrollbar takes here, in `--scrollbar-w`: about 10 px on Windows, 8 in Firefox, 0 where it lies over the content (macOS).
 *  From 760 px up the pages and the side panel count it as a part of their right gap (index.css), so both gaps are equal. Measured, and
 *  followed: the zoom changes it, and on a Mac a mouse plugged in does. */
export function installScrollbarVar() {
  const box = document.createElement('div'),
    inner = document.createElement('div')
  box.setAttribute('aria-hidden', 'true')
  box.style.cssText =
    'position:fixed;top:0;left:0;width:100px;height:50px;overflow-y:scroll;scrollbar-gutter:stable;scrollbar-width:thin;visibility:hidden;pointer-events:none'
  box.append(inner)
  document.body.append(box)
  const set = () => document.documentElement.style.setProperty('--scrollbar-w', `${Math.round((100 - inner.getBoundingClientRect().width) * 100) / 100}px`)
  set()
  new ResizeObserver(set).observe(inner)
}
