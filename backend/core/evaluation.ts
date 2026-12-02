import { respond } from './orchestration.js'
import type { ChatProvider, KnowledgeRetriever, Passage } from './types.js'

const cases = [
  {question:'Explain Romans 8:28.', target:['ROM',8,28]},
  {question:'What does Psalm 23 mean?', target:['PSA',23,1]},
  {question:'What did Jesus teach about loving enemies?', target:['MAT',5,44]},
  {question:'How can I forgive someone who hurt me?', target:['EPH',4,32]},
  {question:'What does the Bible say about anxiety?', target:['MAT',6,34]},
  {question:'What does the Bible say about loneliness?', target:['PSA',34,18]},
  {question:'Why do good people suffer?', target:null},
  {question:'What is the meaning of grace?', target:null},
] as const

export async function evaluate(library: KnowledgeRetriever, provider: ChatProvider, signal: AbortSignal,
  report: (row: object) => void) {
  let cited = 0, retrieved = 0, scored = 0
  for (const {question,target} of cases) {
    let candidates: Passage[] = []
    const recorder: KnowledgeRetriever = {async search(query, signal) {
      const result = await library.search(query,signal)
      candidates = result.passages
      return result
    }}
    const result = await respond(question,[],recorder,provider,signal,() => {})
    const includesTarget = (p: Passage) => target !== null && p.book === target[0] && p.chapter === target[1] &&
      p.start <= target[2] && p.end >= target[2]
    const found = candidates.some(includesTarget)
    const hit = result.passages.some(includesTarget)
    if (target) { scored++; retrieved += Number(found); cited += Number(hit) }
    report({question, answer:result.answer, retrieval:result.retrieval, expectedPassageRetrieved:target ? found : null,
      expectedPassageCited:target ? hit : null, evidence:result.passages.map(({id,reference,text}) => ({id,reference,text}))})
  }
  return {retrieved,cited,scored}
}
