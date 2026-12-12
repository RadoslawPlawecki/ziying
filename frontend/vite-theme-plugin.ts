// Puts the appearance into index.html, ahead of everything else in <head>: the CSS variables of every theme
// variant and font choice (generated from the registries in src/theme), and the inline script that sets
// data-theme, data-mode, data-ui-font and data-scene-font on <html> before first paint. Both work in the dev
// server and in the build, so the page never flashes the wrong theme. Also the tab icon, drawn from the
// registry in the default light theme; the app then switches it to the theme in effect (theme/css.ts).
import type { Plugin } from 'vite'
import { bootScript } from './src/theme/appearance.ts'
import { fontCss } from './src/theme/fonts.ts'
import { DEFAULT_LIGHT_THEME, faviconHref, themeById, themeCss } from './src/theme/themes.ts'

export function appearanceHead() {
  return [
    { tag: 'script', children: bootScript(), injectTo: 'head-prepend' as const },
    { tag: 'style', attrs: { id: 'ziying-theme' }, children: `${themeCss()}\n${fontCss()}`, injectTo: 'head-prepend' as const },
    { tag: 'link', attrs: { rel: 'icon', type: 'image/svg+xml', href: faviconHref(themeById(DEFAULT_LIGHT_THEME)!.light) }, injectTo: 'head' as const },
  ]
}

export default function appearancePlugin(): Plugin {
  return { name: 'ziying-appearance', transformIndexHtml: () => appearanceHead() }
}
