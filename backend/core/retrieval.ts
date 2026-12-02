import { chapters, passage, references } from './scripture.js'
import type { Corpus, EmbeddingProvider, KnowledgeRetriever, Passage, Retrieval, VectorStore, Verse } from './types.js'

const stop = new Set('a an and are as at be bible biblical by can did do does for from how i in is it me my of on say says some teach tell that the this to was what where who why with would about does scripture feel someone'.split(' '))
function terms(text: string) {
  return (text.toLowerCase().match(/[a-z]+/g) ?? []).filter(w => w.length > 1 && !stop.has(w))
    .map(w => w.replace(/(?:ing|ness|ed|s)$/, '').replace(/(?:ieve|iev)$/, 'iev').replace(/(?:giv|give)$/, 'giv'))
}
function overlaps(a: Passage, b: Passage) {
  return a.book === b.book && a.chapter === b.chapter && a.start <= b.end && b.start <= a.end
}
export class Retriever implements KnowledgeRetriever {
  private groups: Map<string, Verse[]>
  private postings = new Map<string, [number, number][]>()
  private lengths: number[]
  private average: number
  constructor(private corpus: Corpus, private documents: Passage[], private vector: VectorStore | null,
    private embeddings: EmbeddingProvider, private topK: number, private budget: number, private threshold: number) {
    this.groups = chapters(corpus)
    this.lengths = documents.map((doc, index) => {
      const words = terms(doc.text)
      const counts = new Map<string, number>()
      for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1)
      for (const [word,count] of counts) {
        if (!this.postings.has(word)) this.postings.set(word, [])
        this.postings.get(word)!.push([index,count])
      }
      return words.length
    })
    this.average = this.lengths.reduce((a,b) => a+b, 0) / Math.max(1, documents.length)
  }
  private fit(candidates: Passage[]) {
    const selected: Passage[] = []
    let remaining = this.budget
    for (const doc of candidates) {
      if (selected.length >= this.topK) break
      if (doc.text.length > remaining || selected.some(other => overlaps(doc, other))) continue
      selected.push(doc)
      remaining -= doc.text.length
    }
    return selected
  }
  async search(query: string, signal: AbortSignal, diagnostics?: (ranked: {reference: string; cosine: number; lexical: number; combined: number}[]) => void): Promise<Retrieval> {
    const refs = references(query)
    if (refs.length) {
      const found: Passage[] = [], adjacent: Passage[] = []
      for (const ref of refs.slice(0, this.topK)) {
        const group = this.groups.get(`${ref.book}.${ref.chapter}`) ?? []
        const verses = group.filter(v => ref.start === null || (v.verse >= ref.start && v.verse <= ref.end!))
        if (!verses.length || (ref.start !== null && (verses[0].verse !== ref.start || verses.at(-1)!.verse !== ref.end || verses.length !== ref.end! - ref.start + 1)))
          return {status: 'missing-reference', passages: []}
        if (ref.start !== null) {
          for (const neighbor of group.filter(v => v.verse === ref.start! - 1 || v.verse === ref.end! + 1))
            adjacent.push(passage(this.corpus, [neighbor]))
        }
        // Long chapter requests use bounded consecutive excerpts.
        let run: Verse[] = [], length = 0
        for (const verse of verses) {
          if (run.length && (verse.verse !== run.at(-1)!.verse + 1 || run.length >= 6 || length + verse.text.length + 1 > this.budget)) {
            found.push(passage(this.corpus, run))
            run = []
            length = 0
          }
          run.push(verse)
          length += verse.text.length + 1
        }
        if (run.length) found.push(passage(this.corpus, run))
      }
      const passages = this.fit([...found, ...adjacent])
      return { status: passages.length ? 'direct' : 'missing-reference', passages }
    }
    if (!this.vector) throw new Error('INDEX_REQUIRED')
    const [embedding] = await this.embeddings.embed(['search_query: ' + query], signal)
    const scores = this.vector.similarities(embedding)
    const lexical = new Float32Array(scores.length)
    for (const term of new Set(terms(query))) {
      const matches = this.postings.get(term) ?? []
      const idf = Math.log(1 + (scores.length - matches.length + .5) / (matches.length + .5))
      for (const [index, count] of matches) {
        lexical[index] += idf * count * 2.2 / (count + 1.2 * (.25 + .75 * this.lengths[index] / (this.average || 1)))
      }
    }
    const ranked = scores.map((cosine, i) => ({
      i, eligible: cosine >= this.threshold || (lexical[i] >= 4 && cosine >= this.threshold - .12),
      score: cosine + .22 * lexical[i] / (lexical[i] + 4),
    })).filter(r => r.eligible).sort((a,b) => b.score-a.score)
    diagnostics?.(ranked.slice(0, this.topK * 2).map(({i,score}) => ({
      reference: this.documents[i].reference, cosine: scores[i], lexical: lexical[i], combined: score,
    })))
    const candidates = ranked.slice(0, this.topK * 12).map(({i}) => {
      const doc = this.documents[i]
      const verses = this.groups.get(`${doc.book}.${doc.chapter}`)!
      return passage(this.corpus, verses.filter(v => v.verse >= doc.start-1 && v.verse <= doc.end+1))
    })
    const passages = this.fit(candidates)
    return { status: passages.length ? 'hybrid' : 'low', passages }
  }
}
