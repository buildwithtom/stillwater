import type { Corpus, Passage, Verse } from './types.js'

// USFM identifiers, English display names and common search abbreviations in canonical order.
const catalog = `GEN|Genesis|Ge,Gen
EXO|Exodus|Ex,Exod
LEV|Leviticus|Le,Lev
NUM|Numbers|Nu,Num
DEU|Deuteronomy|Dt,Deut
JOS|Joshua|Josh
JDG|Judges|Judg
RUT|Ruth|Ru
1SA|1 Samuel|1 Sam,1 Sa
2SA|2 Samuel|2 Sam,2 Sa
1KI|1 Kings|1 Kgs,1 Ki
2KI|2 Kings|2 Kgs,2 Ki
1CH|1 Chronicles|1 Chr,1 Chron
2CH|2 Chronicles|2 Chr,2 Chron
EZR|Ezra|Ezr
NEH|Nehemiah|Neh
EST|Esther|Esth
JOB|Job|
PSA|Psalm|Psalms,Ps,Pss
PRO|Proverbs|Prov,Pr
ECC|Ecclesiastes|Eccl
SNG|Song of Solomon|Song of Songs,Song,Canticles
ISA|Isaiah|Isa
JER|Jeremiah|Jer
LAM|Lamentations|Lam
EZK|Ezekiel|Ezek
DAN|Daniel|Dan
HOS|Hosea|Hos
JOL|Joel|
AMO|Amos|
OBA|Obadiah|Obad
JON|Jonah|Jon
MIC|Micah|Mic
NAM|Nahum|Nah
HAB|Habakkuk|Hab
ZEP|Zephaniah|Zeph
HAG|Haggai|Hag
ZEC|Zechariah|Zech
MAL|Malachi|Mal
MAT|Matthew|Matt,Mt
MRK|Mark|Mk
LUK|Luke|Lk
JHN|John|Jn,Jno
ACT|Acts|Ac
ROM|Romans|Rom,Ro
1CO|1 Corinthians|1 Cor,1 Co
2CO|2 Corinthians|2 Cor,2 Co
GAL|Galatians|Gal
EPH|Ephesians|Eph
PHP|Philippians|Phil,Php
COL|Colossians|Col
1TH|1 Thessalonians|1 Thess,1 Th
2TH|2 Thessalonians|2 Thess,2 Th
1TI|1 Timothy|1 Tim,1 Ti
2TI|2 Timothy|2 Tim,2 Ti
TIT|Titus|Tit
PHM|Philemon|Phlm,Philem
HEB|Hebrews|Heb
JAS|James|Jas
1PE|1 Peter|1 Pet,1 Pt
2PE|2 Peter|2 Pet,2 Pt
1JN|1 John|1 Jn
2JN|2 John|2 Jn
3JN|3 John|3 Jn
JUD|Jude|
REV|Revelation|Rev,Revelations`.split('\n').map(line => line.split('|'))
export const bookNames = new Map(catalog.map(([code, name]) => [code, name]))
const aliases = new Map<string, string>()
for (const [code, name, more] of catalog) {
  for (const alias of [code, name, ...more.split(',')].filter(Boolean)) aliases.set(alias.toLowerCase().replaceAll(' ', ''), code)
}
const bookPattern = [...aliases.keys()].sort((a,b) => b.length-a.length)
  .map(key => key.replace(/^([1-3])/, '$1\\s*').replace('songof', 'song\\s*of\\s*')).join('|')
const refPattern = new RegExp(`\\b(${bookPattern})\\.?\\s*(\\d{1,4})(?:\\s*:\\s*(\\d{1,4})(?:\\s*[-–—]\\s*(\\d{1,4}))?)?(?!\\d)`, 'gi')
export function references(text: string) {
  return Array.from(text.matchAll(refPattern), ([, name, chapter, start, end]) => ({
    book: aliases.get(name.toLowerCase().replace(/\s/g, ''))!, chapter: Number(chapter),
    start: start === undefined ? null : Number(start), end: end === undefined ? (start === undefined ? null : Number(start)) : Number(end),
  }))
}

export function passage(corpus: Corpus, verses: Verse[]): Passage {
  const { book, chapter, verse: start } = verses[0]
  const end = verses[verses.length - 1].verse
  const range = start === end ? String(start) : `${start}–${end}`
  return {
    id: `${corpus.source.id}.${book}.${chapter}.${start}-${end}`,
    source: corpus.source, translation: corpus.source.translation, book, chapter, start, end,
    reference: `${bookNames.get(book)} ${chapter}:${range}`, text: verses.map(v => v.text).join(' '), verses,
  }
}

export function chapters(corpus: Corpus) {
  const groups = new Map<string, Verse[]>()
  for (const v of corpus.verses) {
    const key = `${v.book}.${v.chapter}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(v)
  }
  return groups
}

export function chunks(corpus: Corpus, size: number, overlap: number): Passage[] {
  if (!Number.isInteger(size) || !Number.isInteger(overlap) || size < 1 || overlap < 0 || overlap >= size)
    throw new Error('Invalid chunk size or overlap.')
  const result: Passage[] = []
  for (const group of chapters(corpus).values()) {
    // A partial corpus can contain gaps. Never label missing verses as included.
    let from = 0
    while (from < group.length) {
      let to = from + 1
      while (to < group.length && to - from < size && group[to].verse === group[to-1].verse + 1) to++
      result.push(passage(corpus, group.slice(from, to)))
      from = to < group.length && group[to].verse === group[to-1].verse + 1 ? to - overlap : to
    }
  }
  return result
}
