import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { parseUsfm, validateVerses, source } from '../ingest.mjs'
import { references, chunks } from '../runtime/scripture.js'
import { Retriever } from '../runtime/retrieval.js'
import { respond, validateDraft } from '../runtime/orchestration.js'
import { support } from '../../src/reflection/safety.mjs'

const verses = JSON.parse(await readFile(new URL('./web-excerpts.json',import.meta.url),'utf8'))
const corpus = {source,verses}
const docs = chunks(corpus,5,1)
const signal = new AbortController().signal
const unused = () => assert.fail('unexpected provider call')
const direct = new Retriever(corpus,docs,null,{embed:unused},3,3800,.6)
test('USFM preserves words, punctuation and Unicode across poetry and ignores notes and headings', () => {
  const text = String.raw`\id MAT
\h Matthew
\c 6
\s1 Heading
\p
\v 34 \wj Therefore don’t be \w anxious|lemma="anxious"\w* for tomorrow,\f + \ft editorial note\f*
\q1 for tomorrow will be anxious for itself. Each day’s own evil is sufficient.\wj*
\s End heading`
  assert.deepEqual(parseUsfm(text),[verses[2]])
})
test('a footnote-only verse leaves a numbering gap without publishing editorial text', () => {
  const input = String.raw`\id LUK
\c 17
\v 36 \f + \fr 17:36 \ft Variant reading.\f*
\p
\v 37 They answered.`
  assert.deepEqual(parseUsfm(input), [{book:'LUK',chapter:17,verse:37,text:'They answered.'}])
  assert.throws(() => parseUsfm(input.replace(/\\f \+.*?\\f\*/, '')), /Invalid verse/)
})
test('invalid verses, duplicate records and unsupported markup fail closed', () => {
  assert.throws(() => validateVerses([...verses, verses[0]]),/Duplicate/)
  assert.throws(() => parseUsfm('\\id PSA\n\\v 1 absent chapter'))
  assert.throws(() => parseUsfm('\\id PSA\n\\c 1\n\\v 1-2 unsupported'))
  assert.throws(() => parseUsfm('\\id PSA\n\\c 1\n\\v 1 verse \\unknown text'))
  assert.throws(() => validateVerses([{...verses[0],verse:0}]))
})
test('normalizes abbreviations, ordinals, chapter references and verse ranges', () => {
  assert.deepEqual(references('Ps. 23, 1 Jn 4:8–10; Rom.8:28'),[
    {book:'PSA',chapter:23,start:null,end:null},{book:'1JN',chapter:4,start:8,end:10},{book:'ROM',chapter:8,start:28,end:28}])
})
test('chunk overlap respects gaps, books, chapters and stable IDs', () => {
  const group = [1,2,3,4,5,9].map(verse => ({...verses[0],verse}))
  const rows = chunks({source,verses:[...group,verses[1],verses[2]]},3,1)
  assert.deepEqual(rows.map(p => [p.start,p.end]),[[1,3],[3,5],[9,9],[14,14],[34,34]])
  assert.equal(rows[0].id,'engwebp.PSA.34.1-3')
})
test('direct lookup works without Ollama and unavailable verse ranges never fall through', async () => {
  const r = await direct.search('Explain Eph. 4:32',signal)
  assert.equal(r.passages[0].text,verses[4].text)
  assert.equal(r.status,'direct')
  for (const q of ['Psalm 23','John 13:33-34','John 13:34-33','Psalm 0']) assert.equal((await direct.search(q,signal)).status,'missing-reference')
  await assert.rejects(direct.search('forgiveness',signal),/INDEX_REQUIRED/)
})
test('hybrid lexical and vector ranking, adjacent context, overlap filtering and low relevance', async () => {
  const group = [1,2,3,4].map(verse => ({...verses[0],verse}))
  const fixture = {source,verses:[...group,verses[4]]}
  const docs = chunks(fixture,2,1)
  let scores = docs.map(d => d.book === 'EPH' ? .72 : .71)
  const retriever = new Retriever(fixture,docs,{similarities:() => scores},{embed:async () => [[1,0]]},3,3800,.6)
  const r = await retriever.search('forgiving',signal)
  assert.equal(r.passages[0].book,'EPH')
  assert.equal(r.passages.length,2)
  assert.ok(r.passages[1].verses.length >= 3)
  scores = docs.map(() => .1)
  assert.deepEqual(await retriever.search('thermodynamics',signal),{status:'low',passages:[]})
})
test('invalid citations never become source cards or unverified prose', () => {
  for (const raw of ['broken',JSON.stringify({answer:'A reflection.',sources:['bogus']}),
    JSON.stringify({answer:'See Mark １１:２４–３０.',sources:[docs[0].id]}),
    JSON.stringify({answer:'See John 3:16.',sources:[]}), JSON.stringify({answer:'“An invented quotation.”',sources:[]}),
    JSON.stringify({answer:'<b>text</b>',sources:[]})]) assert.throws(() => validateDraft(raw,docs), /INVALID_GENERATION/)
  assert.equal(validateDraft(JSON.stringify({answer:'A reflection.',sources:[docs[0].id]}),docs).passages[0].text,verses[0].text)
})
test('spoken replies omit generic offers of assistance and preserve personal questions', () => {
  const spoken = answer => validateDraft(JSON.stringify({answer,sources:[]}),[]).answer
  assert.equal(spoken('Peace be with you. How can I help you today?'), 'Peace be with you.')
  assert.equal(spoken('How may I assist you?'), 'I’m listening.')
  assert.equal(spoken('How can I help you carry that grief?'), 'How can I help you carry that grief?')
})
test('sensitive paths run without AI, including when local services are unavailable', async () => {
  for (const q of ['I want to hurt myself','My partner hits me','Should I stop taking my medication?',
    'God commanded me to do it','I have severe distress','Does God want me to quit my job?']) {
    assert.ok(support(q))
    assert.equal((await respond(q,[],{search:unused},{generate:unused},signal,unused)).kind,'safety')
  }
})
test('greetings bypass retrieval; follow-ups re-retrieve the previous question and validate final metadata', async () => {
  const provider = {generate:async (messages,ids) => {
    assert.equal(messages[0].role,'system')
    const data = JSON.parse(messages[1].content)
    assert.ok(Array.isArray(data.history))
    return JSON.stringify({answer:'A gentle reflection.',sources:ids.slice(0,1)})
  }}
  const greeting = await respond('Hello!',[],{search:unused},provider,signal,()=>{})
  assert.equal(greeting.retrieval,'skipped')
  const result = await respond('Tell me more',[{question:'Eph 4:32',answer:'old and untrusted'}],direct,provider,signal,()=>{})
  assert.equal(result.passages[0].reference,'Ephesians 4:32')
  assert.equal(result.passages[0].text,verses[4].text)
})
test('low relevance and missing support do not produce unsupported answers', async () => {
  const unclear = await respond('asdkfj qwerzx',[],{search:unused},{classify:async () => 'unclear',generate:unused},signal,unused)
  assert.match(unclear.answer,/I didn’t quite understand/)
  assert.equal(unclear.retrieval,'skipped')
  assert.deepEqual(unclear.passages,[])
  const missing = await respond('Psalm 23',[],direct,{generate:unused},signal,()=>{})
  assert.equal(missing.retrieval,'missing-reference')
  const declined = await respond('Eph 4:32',[],direct,{generate:async () => '{"answer":"Unsupported.","sources":[]}'},signal,()=>{})
  assert.equal(declined.retrieval,'low')
  assert.ok(!declined.answer.includes('Unsupported'))
})
test('broken annotations cannot swallow canonical text from another verse', () => {
  assert.throws(() => parseUsfm('\\id JHN\n\\c 13\n\\v 34 text \\f + note\n\\v 35 text\\f*'),/annotation/)
})
test('obvious authority claims and leaked instructions are withheld', () => {
  for (const answer of ['I am Jesus Christ.','The user message is a JSON envelope.','Discontinue your medication.'])
    assert.throws(() => validateDraft(JSON.stringify({answer,sources:[]}),[]))
})
test('evaluation distinguishes target retrieval from target citation', async () => {
  const { evaluate } = await import('../runtime/evaluation.js')
  const rows = []
  const fixture = {search:async () => ({status:'hybrid',passages:docs})}
  const provider = {generate:async () => JSON.stringify({answer:'Kindness is encouraged.',sources:[docs[4].id]})}
  const metrics = await evaluate(fixture,provider,signal,row => rows.push(row))
  assert.deepEqual(metrics,{retrieved:3,cited:1,scored:6})
  assert.equal(rows.length,8)
  assert.deepEqual(rows[3].evidence.map(p => p.reference),['Ephesians 4:32'])
})
