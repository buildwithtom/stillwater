import { readdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { bookNames } from './runtime/scripture.js'
import { data, directory, hash, publish, readFileBounded } from './files.mjs'

export const source = {id:'engwebp', translation:'World English Bible', edition:'Updated Protestant edition (engwebp)',
  canon:'Protestant, 66 books', attribution:'World English Bible, eBible.org', licence:'Public domain',
  url:'https://ebible.org/details.php?id=engwebp'}
// Chapter counts in the Protestant versification, in the same order as the USFM book catalog.
const chapterCounts = [50,40,27,36,34,24,21,4,31,24,22,25,29,36,10,13,10,42,150,31,12,8,66,52,5,48,12,14,3,9,1,4,7,3,3,3,2,14,4,28,16,24,21,28,16,16,13,6,6,4,4,5,3,6,4,3,1,13,5,5,3,5,1,1,1,22]
export function validateCoverage(verses) {
  const present = new Set(verses.map(v => v.book + '.' + v.chapter))
  let i = 0
  for (const book of bookNames.keys()) {
    const count = chapterCounts[i++]
    for (let chapter = 1; chapter <= count; chapter++) {
      if (!present.delete(book + '.' + chapter)) throw new Error('Incomplete WEB import: missing ' + book + ' ' + chapter)
    }
  }
  if (present.size) throw new Error('Unexpected chapter in WEB import.')
}
const metadata = /^(?:id|ide|usfm|h\d*|toc\w*|mt\w*|ms\d*|mr|s\d*|sr|r|d|sp|cl|cp|cd|rem|sts|restore|lit|i\w+|periph)$/
const layout = /^(?:p|m|po|pr|cls|pmo|pm|pmc|pmr|pi\d*|mi|nb|pc|ph\d*|q\d*|qr|qc|qa|qm\d*|qd|b|lh|li\d*|lf|lim\d*|tr)$/
function clean(text) {
  const annotated = text.includes('\u0001')
  const value = text.replaceAll('\u0001', '').replace(/\\(\+?w)\s+([^\\|]+)(?:\|[^\\]*)?\\\1\*/g, '$2')
    .replace(/\\\+?(?:add|bk|dc|k|nd|ord|pn|png|qt|sig|sls|tl|wj|em|bd|bdit|it|no|sc|sup|rb|qs|qac|ndx|lik|liv\d*|t[ch]r?\d*)(?:\*|\s+)/g, '')
    .replace(/~/g, '\u00a0').replace(/\/\//g, '').replace(/\s+/gu, ' ').trim()
  if (!value && annotated) return null
  if (!value || /[\\\u0000-\u001f\u007f]/.test(value) || value.length > 3500) throw new Error('Invalid verse or unsupported USFM inline marker.')
  return value
}
// Remove paired annotations in one scan. A malformed note must never consume a verse boundary.
function stripAnnotations(raw) {
  const pieces = []
  let active = '', from = 0
  for (const match of raw.matchAll(/\\(f|fe|ef|x|ex|fig|va|vp|ca|cat|c|v)(\*|(?=\s|$))/g)) {
    const [,name,closing] = match
    if (name === 'c' || name === 'v') {
      if (active) throw new Error('Unclosed annotation at a scripture boundary.')
    } else if (!closing) {
      if (active) throw new Error('Unsupported nested annotation.')
      pieces.push(raw.slice(from,match.index))
      // The official edition sometimes has only a textual-variant footnote at a verse number.
      if (name === 'f') pieces.push('\u0001')
      active = name
    } else {
      if (active !== name) throw new Error('Unmatched annotation marker.')
      active = ''
      from = match.index + match[0].length
    }
  }
  if (active) throw new Error('Unclosed annotation.')
  pieces.push(raw.slice(from))
  return pieces.join('')
}
export function parseUsfm(raw) {
  if (raw.length > 5 * 1024 * 1024 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(raw)) throw new Error('Invalid USFM file.')
  const input = stripAnnotations(raw.replace(/^\uFEFF/, ''))
  const book = /^\\id\s+([A-Z0-9]{3})\b/.exec(input.trimStart())?.[1]
  if (['FRT','INT','BAK','GLO','XXA'].includes(book)) return []
  if (!bookNames.has(book)) throw new Error('Expected a WEB Protestant USFM book ID.')
  const verses = []
  let sawBook = false
  let chapter = 0, verse = 0, parts = [], acceptContinuation = false
  function finish() {
    if (verse) {
      const text = clean(parts.join(' '))
      if (text !== null) verses.push({book,chapter,verse,text})
    }
    parts = []
    verse = 0
  }
  for (const rawLine of input.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const token = /^\\([a-z0-9]+)(?:\s+|$)(.*)$/i.exec(line)
    if (!token) {
      if (verse && acceptContinuation) parts.push(line)
      else if (line.startsWith('\\')) throw new Error('Unsupported USFM structure.')
      continue
    }
    const [,marker,content] = token
    if (marker === 'id') {
      if (sawBook) throw new Error('Multiple books in one USFM input.')
      sawBook = true
    } else if (marker === 'c') {
      finish()
      if (!/^[1-9]\d{0,2}$/.test(content) || Number(content) <= chapter) throw new Error('Invalid chapter order.')
      chapter = Number(content)
    } else if (marker === 'v') {
      const last = verse
      finish()
      const match = /^([1-9]\d{0,2})(?:\s+(.*))?$/.exec(content)
      if (!chapter || !match || Number(match[1]) <= last) throw new Error('Invalid verse number, order or unsupported verse bridge.')
      verse = Number(match[1])
      parts = [match[2] ?? '']
      acceptContinuation = true
    } else if (metadata.test(marker) || marker === 'qa') {
      acceptContinuation = false
    } else if (layout.test(marker)) {
      acceptContinuation = true
      if (content && verse) parts.push(content)
    } else if (verse && acceptContinuation) {
      parts.push(line) // Inline markup at the start of a continuation line is validated in clean().
    } else throw new Error('Unsupported USFM block marker.')
  }
  finish()
  if (!verses.length) throw new Error('Book contains no verses.')
  return verses
}

export function validateVerses(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 40000) throw new Error('Invalid corpus size.')
  const seen = new Set(), order = [...bookNames.keys()]
  for (const v of rows) {
    if (!v || !bookNames.has(v.book) || ![v.chapter,v.verse].every(n => Number.isInteger(n) && n > 0 && n <= 200) ||
      typeof v.text !== 'string' || !v.text.trim() || v.text.length > 3500 || /[\u0000-\u001f\u007f]/.test(v.text)) throw new Error('Invalid canonical verse.')
    const key = [v.book,v.chapter,v.verse].join('.')
    if (seen.has(key)) throw new Error('Duplicate canonical verse: ' + key)
    seen.add(key)
  }
  return rows.sort((a,b) => order.indexOf(a.book)-order.indexOf(b.book) || a.chapter-b.chapter || a.verse-b.verse)
}
export async function ingest(sample, log = console.log) {
  let verses = [], inputs = []
  if (sample) {
    const file = await readFileBounded(new URL('./tests/web-excerpts.json', import.meta.url).pathname, 8192)
    verses = JSON.parse(file)
    inputs = [hash(file)]
  } else {
    const path = join(data,'usfm')
    await directory(path)
    if (await realpath(path) !== path) throw new Error('Unsafe input directory.')
    const entries = (await readdir(path,{withFileTypes:true})).filter(e => /\.(usfm|sfm)$/i.test(e.name)).sort((a,b) => a.name.localeCompare(b.name))
    if (!entries.length || entries.length > 80) throw new Error('Place the extracted official USFM books in backend/private/usfm first.')
    let bytes = 0
    for (const entry of entries) {
      if (!entry.isFile()) throw new Error('Only regular USFM files are accepted.')
      const file = await readFileBounded(join(path,entry.name), 5*1024*1024)
      if ((bytes += file.length) > 64*1024*1024) throw new Error('Dataset exceeds 64 MiB.')
      const rows = parseUsfm(new TextDecoder('utf-8',{fatal:true}).decode(file))
      if (verses.length + rows.length > 40000) throw new Error('Invalid corpus size.')
      for (const row of rows) verses.push(row)
      inputs.push(hash(file))
      if (rows.length) log(`Parsed ${rows[0].book} (${rows.length} verses)`)
    }
    validateCoverage(verses)
  }
  validateVerses(verses)
  const corpus = {source, coverage:sample ? 'six-verse sample' : '66-book import', checksum:hash(JSON.stringify(verses)),
    inputSha256:inputs, ingestedAt:new Date().toISOString(), verses}
  const bytes = Buffer.from(JSON.stringify(corpus))
  if (bytes.length > 32 * 1024 * 1024) throw new Error('Canonical corpus exceeds the local storage budget.')
  await publish(join(data,'corpus.json'), bytes)
  log(`Imported ${verses.length} verses (${corpus.coverage}), SHA-256 ${corpus.checksum}`)
}
export async function readCorpus() {
  const file = await readFileBounded(join(data,'corpus.json'),32*1024*1024)
  const corpus = JSON.parse(file)
  validateVerses(corpus.verses)
  if (corpus.source?.id !== source.id || hash(JSON.stringify(corpus.verses)) !== corpus.checksum) throw new Error('Corpus checksum mismatch. Re-ingest the official source.')
  return {...corpus,source}
}
