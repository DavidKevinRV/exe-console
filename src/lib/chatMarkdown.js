import MarkdownIt from 'markdown-it'
import hljs from 'highlight.js/lib/core'
import json from 'highlight.js/lib/languages/json'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import python from 'highlight.js/lib/languages/python'
import bash from 'highlight.js/lib/languages/bash'
import sql from 'highlight.js/lib/languages/sql'
import xml from 'highlight.js/lib/languages/xml'
import css from 'highlight.js/lib/languages/css'
import yaml from 'highlight.js/lib/languages/yaml'
import diff from 'highlight.js/lib/languages/diff'

for (const [name, grammar] of Object.entries({ json, javascript, typescript, python, bash, sql, xml, css, yaml, diff })) {
  hljs.registerLanguage(name, grammar)
}

// Los mensajes y resultados de agentes no son HTML de confianza.
const parser = new MarkdownIt({ html: false, linkify: true }).disable('image')
parser.linkify.set({ fuzzyLink: false, fuzzyEmail: false })
parser.validateLink = href => /^https?:\/\//i.test(href)
parser.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
  tokens[index].attrSet('target', '_blank')
  tokens[index].attrSet('rel', 'noopener noreferrer')
  return renderer.renderToken(tokens, index, options)
}
parser.renderer.rules.table_open = () => '<div class="table-wrap"><table>'
parser.renderer.rules.table_close = () => '</table></div>'

export function renderMarkdown(text) {
  return parser.render(text)
}

export function highlightCode(source, language) {
  if (source.length <= 50000 && hljs.getLanguage(language)) {
    return hljs.highlight(source, { language, ignoreIllegals: true }).value
  }
  return parser.utils.escapeHtml(source)
}
