import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, symlink, realpath, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readFileBounded } from '../files.mjs'
import { buildIndex, openVector, readIndex, unit, unpack } from '../vectors.mjs'
import { chunks } from '../runtime/scripture.js'
import { source } from '../ingest.mjs'
import { config } from '../config.mjs'

const verses = JSON.parse(await readFile(new URL('./web-excerpts.json',import.meta.url),'utf8'))
const corpus = {source,verses,checksum:'fixture'}
const docs = chunks(corpus,5,1)
const cfg = {...await config({}),batch:2}
const signal = new AbortController().signal
async function workspace(t) {
  const root = await mkdtemp(join(await realpath(tmpdir()),'stillwater-test-'))
  t.after(() => rm(root,{recursive:true,force:true}))
  return root
}
test('resumes a stopped index, reuses old rows, rejects stale identity and preserves the published file on failure', async t => {
  const root = await workspace(t)
  let calls = 0, stopped = true, digest = 'first'
  const provider = {identity:async () => digest, embed:async inputs => {
    calls++
    if (stopped && calls === 2) throw Error('interrupted')
    return inputs.map(() => [1,2])
  }}
  const build = (c = corpus,d = docs) => buildIndex(c,d,cfg,provider,signal,()=>{},root)
  await assert.rejects(build(),/interrupted/)
  assert.equal(await readIndex(root),null)
  calls = 0
  stopped = false
  await build()
  assert.equal(calls,2)
  await build()
  assert.equal(calls,2)
  const index = await readIndex(root)
  const vector = openVector(index,corpus,docs,cfg)
  assert.equal(vector.digest,'first')
  assert.ok(vector.similarities([1,2]).every(n => n > .9999))
  assert.throws(() => vector.similarities([1,2,3]), /INVALID_VECTOR/)
  assert.equal(openVector(index,corpus,docs,{...cfg,size:6}),null)
  const updated = {...corpus,checksum:'edited'}
  const changed = docs.map((d,i) => i === 1 ? {...d,text:d.text+' '} : d)
  await build(updated,changed)
  assert.equal(calls,3)
  digest = 'different'
  calls = 0
  stopped = true
  await assert.rejects(build(updated,changed),/interrupted/)
  assert.equal((await readIndex(root)).header.digest,'first')
  const bytes = await readFile(join(root,'index.bin'))
  bytes[bytes.length-1] ^= 1
  assert.throws(() => unpack(bytes),/integrity/)
})
test('invalid embeddings, symlink inputs and oversize files are rejected', async t => {
  for (const row of [[],[NaN],[0,0],[Infinity]]) assert.throws(() => unit(row),/INVALID_VECTOR/)
  const root = await workspace(t)
  await writeFile(join(root,'fixture'),'abcd')
  await symlink(join(root,'fixture'),join(root,'alias'))
  await assert.rejects(readFileBounded(join(root,'fixture'),3))
  await assert.rejects(readFileBounded(join(root,'alias'),10))
})
test('configuration rejects remote endpoints, cloud models, persistence and invalid bounds', async () => {
  for (const env of [{OLLAMA_BASE_URL:'https://example.invalid'},{OLLAMA_CHAT_MODEL:'model:cloud'},
    {LLM_PROVIDER:'cloud'},{PERSIST_CONVERSATIONS:'true'},{CHUNK_OVERLAP:'5'},{BACKEND_HOST:'0.0.0.0'},
    {TOP_K:'NaN'},{ENABLE_TELEMETRY:'true'}]) await assert.rejects(config(env))
})
