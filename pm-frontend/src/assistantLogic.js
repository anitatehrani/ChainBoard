// Decisions for the task assistant and the project knowledge panel, as plain
// functions (no React, no network), so they can be tested with node --test.

export const ASK_KINDS = [
  { kind: 'explain', label: 'Explain this task', hint: 'What it is about and what "done" looks like' },
  { kind: 'steps', label: 'Suggest steps', hint: 'An ordered path, risks and checks' }
]

export const MAX_QUESTION = 1000

export function kindLabel(kind) {
  if (kind === 'explain') return 'Explanation'
  if (kind === 'steps') return 'Suggested steps'
  return 'Question'
}

// Splits an answer into text and citation pieces: "a [S1] b" ->
// [{text:'a '}, {cite:1}, {text:' b'}]. Out-of-range markers stay as text.
export function splitCitations(text, sourceCount) {
  const out = []
  const re = /\[S(\d+)\]/g
  let last = 0
  let m
  const s = String(text || '')
  while ((m = re.exec(s)) !== null) {
    const n = Number(m[1])
    if (n < 1 || n > sourceCount) continue
    if (m.index > last) out.push({ text: s.slice(last, m.index) })
    out.push({ cite: n })
    last = m.index + m[0].length
  }
  if (last < s.length) out.push({ text: s.slice(last) })
  return out
}

// Paragraphs for display; keeps numbered/bulleted lines as their own lines.
export function paragraphs(text) {
  return String(text || '').split(/\n{2,}/).map(p => p.trim()).filter(Boolean)
}

export function questionProblem(q) {
  const t = String(q || '').trim()
  if (!t) return 'Type a question first.'
  if (t.length > MAX_QUESTION) return `Questions are limited to ${MAX_QUESTION} characters.`
  return ''
}

export function formatBytes(n) {
  if (!Number.isFinite(n)) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export const ACCEPTED_FILES = '.pdf,.md,.markdown,.txt,.json,.csv,.yaml,.yml'
export const MAX_FILE_BYTES = 10 * 1024 * 1024

export function fileProblem(file) {
  if (!file) return 'Choose a file first.'
  if (!/\.(pdf|md|markdown|txt|text|json|csv|ya?ml|xml|rst|adoc)$/i.test(file.name)) return 'Only PDF, Markdown, text, JSON and CSV files can be added.'
  if (file.size > MAX_FILE_BYTES) return 'Files are limited to 10 MB.'
  if (file.size === 0) return 'The file is empty.'
  return ''
}

// Active documents first (newest first), retired ones after.
export function sortDocuments(docs) {
  const list = Array.isArray(docs) ? docs.slice() : []
  return list.reverse().sort((a, b) => Number(!!a.retired) - Number(!!b.retired))
}

export function shortHash(h, n = 10) {
  return h ? `${String(h).slice(0, n)}…` : ''
}

// A deliberately small Markdown reader for answers (no HTML is ever injected):
// blocks are headings, bulleted lists, numbered lists and paragraphs.
export function parseBlocks(text) {
  const blocks = []
  let list = null
  let para = []
  const flushPara = () => { if (para.length) { blocks.push({ type: 'p', text: para.join(' ') }); para = [] } }
  const flushList = () => { if (list) { blocks.push(list); list = null } }
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim()
    if (!line) { flushPara(); flushList(); continue }
    let m
    if ((m = /^#{1,6}\s+(.*)$/.exec(line))) { flushPara(); flushList(); blocks.push({ type: 'h', text: m[1] }); continue }
    if ((m = /^[-*•]\s+(.*)$/.exec(line))) {
      flushPara()
      if (!list || list.type !== 'ul') { flushList(); list = { type: 'ul', items: [] } }
      list.items.push(m[1]); continue
    }
    if ((m = /^(\d+)[.)]\s+(.*)$/.exec(line))) {
      flushPara()
      if (!list || list.type !== 'ol') { flushList(); list = { type: 'ol', start: Number(m[1]), items: [] } }
      list.items.push(m[2]); continue
    }
    if (list && /^\s{2,}/.test(raw)) { list.items[list.items.length - 1] += ` ${line}`; continue }
    flushList()
    para.push(line)
  }
  flushPara(); flushList()
  return blocks
}

// Inline pieces: { text, bold, italic, code } or { cite: n }.
export function parseInline(text, sourceCount) {
  const out = []
  const re = /(\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`|\*([^*\s][^*]*)\*|_([^_\s][^_]*)_|\[S(\d+)\])/g
  const s = String(text || '')
  let last = 0
  let m
  while ((m = re.exec(s)) !== null) {
    if (m[7] !== undefined) {
      const n = Number(m[7])
      if (n < 1 || n > sourceCount) continue
      if (m.index > last) out.push({ text: s.slice(last, m.index) })
      out.push({ cite: n })
    } else {
      if (m.index > last) out.push({ text: s.slice(last, m.index) })
      if (m[2] !== undefined || m[3] !== undefined) out.push({ text: m[2] ?? m[3], bold: true })
      else if (m[4] !== undefined) out.push({ text: m[4], code: true })
      else out.push({ text: m[5] ?? m[6], italic: true })
    }
    last = m.index + m[0].length
  }
  if (last < s.length) out.push({ text: s.slice(last) })
  return out
}
