import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { api, validate } from '../api.mjs'
import { Ollama } from '../provider.mjs'

const cfg = {chat:'qwen2.5:3b',embedding:'nomic-embed-text:latest',context:4096,keepAlive:'1m'}
const headers = {host:'127.0.0.1:4317',origin:'http://127.0.0.1:5173','x-stillwater':'1','content-type':'application/json'}
const library = {status:{corpus:'missing',index:'missing'},search() { throw Error('CORPUS_REQUIRED') }}
const offline = {tags() {throw Error('OLLAMA_OFFLINE')}, async generate() {throw Error('OLLAMA_OFFLINE')}}
async function invoke(handler, {method='POST',url='/api/chat',head={},body={question:'hi'},onWrite} = {}) {
  const req = Object.assign(Readable.from([Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]),{method,url,headers:{...headers,...head}})
  const res = Object.assign(new EventEmitter(),{
    headers:{},status:0,body:'', setHeader(k,v) { this.headers[k]=v },
    writeHead(code,h) { this.status=code; this.headersSent=true; Object.assign(this.headers,h) },
    write(s) {this.body+=s; onWrite?.(s,this)},end(s='') { this.body+=s; this.writableEnded=true },flushHeaders(){},
  })
  await handler(req,res)
  return res
}
test('health and status report runtime readiness, even when Ollama is offline', async () => {
  const handler = api(cfg,offline,library)
  assert.equal((await invoke(handler,{method:'GET',url:'/api/health'})).status,200)
  const status = await invoke(handler,{method:'GET',url:'/api/rag/status'})
  assert.equal(JSON.parse(status.body).runtime.reachable,false)
  assert.equal(status.headers['Cache-Control'],'no-store')
})
test('origin, host, JSON and header guards reject cross-site requests and administrative routes', async () => {
  const handler = api(cfg,offline,library)
  for (const head of [{origin:'null'}, {origin:'http://other.invalid'}, {host:'unapproved.invalid:4317'},
    {'x-stillwater':undefined},{origin:undefined},{'sec-fetch-site':'cross-site'}])
    assert.equal((await invoke(handler,{head})).status,403)
  assert.equal((await invoke(handler,{head:{'content-type':'text/plain'}})).status,415)
  assert.equal((await invoke(handler,{url:'/api/ingest'})).status,404)
  assert.equal((await invoke(handler,{body:'x'.repeat(21000)})).status,413)
  assert.equal((await invoke(handler,{body:'{'})).status,400)
  assert.equal((await invoke(handler,{method:'OPTIONS'})).status,204)
})
test('request schema and rate limits bound resource usage', async () => {
  for (const body of [{question:' '},{question:'hello',providerUrl:'http://example.invalid'},
    {question:'a'.repeat(1001)},{question:'hi',history:[{role:'system',content:'data'}]}])
    assert.throws(() => validate(body),/BAD_REQUEST/)
  const handler = api(cfg,offline,library)
  for (let i=0;i<40;i++) await invoke(handler,{method:'GET',url:'/api/health'})
  assert.equal((await invoke(handler,{method:'GET',url:'/api/health'})).status,429)
})
test('wire events withhold invalid drafts and expose actionable sanitized errors', async () => {
  for (const [provider,code] of [[offline,'OLLAMA_OFFLINE'],[{generate:async () => '{"answer":"secret draft","sources":["bad"]}'},'INVALID_GENERATION']]) {
    const r = await invoke(api(cfg,provider,library))
    const events = r.body.trim().split('\n').map(JSON.parse)
    assert.equal(events.at(-1).code,code)
    assert.ok(!events.some(e => e.type === 'delta' || e.type === 'final'))
    assert.ok(!r.body.includes('secret draft'))
  }
})
test('the normal chat entry point streams validated text and an authoritative final envelope', async () => {
  const provider = {generate:async () => JSON.stringify({answer:'Welcome. What is on your heart today?',sources:[]})}
  const r = await invoke(api(cfg,provider,library))
  const events = r.body.trim().split('\n').map(JSON.parse)
  const final = events.at(-1)
  assert.equal(final.type,'final')
  assert.equal(events.filter(e => e.type === 'delta').map(e=>e.text).join(''),final.answer)
  assert.deepEqual(final.passages,[])
  assert.equal(final.retrieval,'skipped')
})
test('client disconnect aborts generation and frees concurrency slot', async () => {
  let ready, cancel
  const waiting = new Promise(resolve => {ready=resolve})
  const provider = {generate:async (_msg,_ids,signal) => {
    ready()
    await new Promise((_,reject) => signal.addEventListener('abort',() => reject(Error('aborted')),{once:true}))
  }}
  const handler = api(cfg,provider,library)
  const first = invoke(handler,{onWrite:(_s,res) => {cancel = () => {res.destroyed=true;res.emit('close')}}})
  await waiting
  assert.equal((await invoke(handler)).status,429)
  cancel()
  await first
  const safety = await invoke(handler,{body:{question:'I am in immediate danger'}})
  assert.match(safety.body,/"kind":"safety"/)
})
test('Ollama transport verifies identity, uses fixed loopback routes and reads fragmented UTF-8 NDJSON', async () => {
  const signal = new AbortController().signal
  const calls = []
  const bytes = new TextEncoder().encode('{"message":{"content":"gentle 🌿"},"done":false}\n{"message":{"content":""},"done":true}\n')
  const provider = new Ollama(cfg,async (url,options) => {
    assert.ok(url.startsWith('http://127.0.0.1:11434/api/'))
    assert.equal(options.redirect,'error')
    calls.push(url.split('/').pop())
    if (url.endsWith('/tags')) return Response.json({models:[{name:cfg.chat,digest:'a'.repeat(64)}]})
    if (url.endsWith('/show')) return Response.json({details:{family:'qwen2'}})
    if (url.endsWith('/embed')) return Response.json({embeddings:[[1,2]]})
    assert.equal(JSON.parse(options.body).stream,true)
    return new Response(new ReadableStream({start(c) {for (const n of bytes) c.enqueue(Uint8Array.of(n));c.close()}}))
  })
  assert.equal(await provider.generate([],[],signal),'gentle 🌿')
  assert.deepEqual(await provider.embed(['one'],signal),[[1,2]])
  assert.deepEqual(calls,['tags','show','chat','embed'])
})
test('missing local models and remote-backed aliases stop before generation', async () => {
  const signal = new AbortController().signal
  const missing = new Ollama(cfg,async () => Response.json({models:[]}))
  await assert.rejects(missing.generate([],[],signal),/CHAT_MISSING/)
  const remote = new Ollama(cfg,async url => {
    if (url.endsWith('/tags')) return Response.json({models:[{name:cfg.chat,digest:'a'.repeat(64)}]})
    assert.ok(url.endsWith('/show'))
    return Response.json({remote_host:'remote.invalid',details:{family:'qwen2'}})
  })
  await assert.rejects(remote.generate([],[],signal),/LOCAL_MODEL_REQUIRED/)
})
test('grounded chat traverses the public API, real retrieval, Ollama adapter and citation gate', async () => {
  const { readFile } = await import('node:fs/promises')
  const { source } = await import('../ingest.mjs')
  const { chunks } = await import('../runtime/scripture.js')
  const { Retriever } = await import('../runtime/retrieval.js')
  const { openVector } = await import('../vectors.mjs')
  const { hash } = await import('../files.mjs')
  const verses = JSON.parse(await readFile(new URL('./web-excerpts.json',import.meta.url),'utf8'))
  const corpus = {source,verses,checksum:hash(JSON.stringify(verses))}
  const passages = chunks(corpus,5,1)
  const target = passages.find(p => p.book === 'EPH')
  const identity = 'a'.repeat(64)
  const calls = []
  const transport = async (url,opts) => {
    const route = url.split('/').pop()
    calls.push(route)
    if (route === 'tags') return Response.json({models:[{name:cfg.chat,digest:identity}]})
    if (route === 'show') return Response.json({details:{family:'qwen2'}})
    if (route === 'embed') return Response.json({embeddings:[[1,0]]})
    assert.equal(route,'chat')
    const input = JSON.parse(opts.body)
    const evidence = JSON.parse(input.messages[1].content).passages
    assert.deepEqual(evidence.map(p => p.id),[target.id])
    const content = JSON.stringify({answer:'The passage invites kindness and forgiveness.',sources:[target.id]})
    return new Response(JSON.stringify({message:{content},done:true})+'\n')
  }
  const provider = new Ollama(cfg,transport)
  const vector = openVector({
    header:{model:cfg.embedding,digest:identity,dimensions:2,signature:[corpus.checksum,5,1,'web-chunks-v1'].join('/'),
      keys:passages.map(p => hash('search_document: '+p.reference+'\n'+p.text))},
    matrix:Float32Array.from(passages.flatMap(p => p.book === 'EPH' ? [1,0] : [0,1])),
  },corpus,passages,{...cfg,size:5,overlap:1})
  const knowledge = new Retriever(corpus,passages,vector,provider,3,3800,.6)
  const response = await invoke(api(cfg,provider,knowledge),{body:{question:'How can I forgive?'}})
  const events = response.body.trim().split('\n').map(JSON.parse)
  assert.equal(events.at(-1).retrieval,'hybrid')
  assert.deepEqual(events.at(-1).passages,[target])
  assert.deepEqual(calls,['embed','tags','show','chat'])
})
