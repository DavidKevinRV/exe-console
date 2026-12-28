// Preferencias de apariencia de este navegador/app: tema, fuente e idioma (localStorage, no config.json).
import { en } from './en.js'

const KEY = 'ui'
export const THEMES = ['system', 'dark', 'light']
export const FONTS = ['system', 'rounded', 'serif', 'mono']
export const LANGS = ['es', 'en']

const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? {}
  } catch {
    return {}
  }
})()
const pick = (value, allowed) => (allowed.includes(value) ? value : allowed[0])

// el modo de macOS, para el tema «Sistema»
const media = matchMedia('(prefers-color-scheme: light)')
const env = $state({ light: media.matches })
media.addEventListener('change', (e) => (env.light = e.matches))

/** 'dark' | 'light' que se ve ahora mismo. */
export const scheme = () => (ui.theme === 'system' ? (env.light ? 'light' : 'dark') : ui.theme)

export const ui = $state({
  theme: pick(saved.theme, THEMES),
  font: pick(saved.font, FONTS),
  lang: pick(saved.lang, LANGS),
})

/** Lo aplica a <html> (el CSS hace el resto) y lo guarda. La app de Mac lee el idioma para sus menús. */
export function applyUi() {
  const root = document.documentElement
  root.dataset.theme = scheme()
  root.dataset.font = ui.font
  root.lang = ui.lang
  localStorage.setItem(KEY, JSON.stringify(ui))
  window.webkit?.messageHandlers?.ui?.postMessage({ lang: ui.lang })
}

/** Texto en el idioma elegido. La clave es el texto en español; {n} se reemplaza con vars.n. */
export function t(text, vars = {}) {
  const out = ui.lang === 'en' ? (en[text] ?? text) : text
  return out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m))
}

/** Locale para fechas y horas. */
export const locale = () => (ui.lang === 'en' ? 'en-US' : 'es-MX')
