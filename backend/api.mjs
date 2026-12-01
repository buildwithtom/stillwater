import { createServer } from 'node:http'
import { setTimeout as pause } from 'node:timers/promises'
import { respond } from './runtime/orchestration.js'
import { publicError } from './errors.mjs'

export const origins = ['http://127.0.0.1:5173','http://127.0.0.1:4173']
const host = '127.0.0.1:4317'
const bodyLimit = 20 * 1024
const plain = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v)
export function validate(body) {
  const allowed = (obj, names) => obj && typeof obj === 'object' && !Array.isArray(obj) && Object.keys(obj).every(key => names.includes(key))
  if (!allowed(body,['question','history']) || !plain(body.question,1000)) throw new Error('BAD_REQUEST')
  const history = body.history === undefined ? [] : body.history
  if (!Array.isArray(history) || history.length > 3 || !history.every(t => allowed(t,['question','answer']) && plain(t.question,350) && plain(t.answer,450)))
    throw new Error('BAD_REQUEST')
  return {question:body.question.trim(),history}
}
async function readBody(req) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] ?? '')) throw new Error('CONTENT_TYPE')
  if (Number(req.headers['content-length']) > bodyLimit) throw new Error('TOO_LARGE')
  const parts = []
  let size = 0
  for await (const part of req.iterator({destroyOnReturn:false})) {
    if ((size += part.length) > bodyLimit) throw new Error('TOO_LARGE')
    parts.push(part)
  }
  try { return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts))) } catch { throw new Error('BAD_REQUEST') }
}
export function api(cfg, provider, knowledge) {
  let active = 0, count = 0, windowStart = 0, statusActive = false
  return async (req,res) => {
    const controller = new AbortController()
    const stop = () => controller.abort()
    res.on('close',stop)
    const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(120000)])
    let reserved = false
    const event = record => res.write(JSON.stringify(record) + '\n')
    const json = (status,obj) => { res.writeHead(status,{'Content-Type':'application/json'}); res.end(JSON.stringify(obj)) }
    try {
      res.setHeader('Cache-Control','no-store')
      res.setHeader('X-Content-Type-Options','nosniff')
      res.setHeader('Vary','Origin')
      const origin = req.headers.origin
      if (req.headers.host !== host || (origin !== undefined && !origins.includes(origin)) ||
        req.headers['sec-fetch-site'] === 'cross-site') throw new Error('FORBIDDEN')
      if (origin) res.setHeader('Access-Control-Allow-Origin',origin)
      if (req.method === 'OPTIONS' && origins.includes(origin) && req.url === '/api/chat') {
        res.writeHead(204,{'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Content-Type, X-Stillwater'})
        return res.end()
      }
      if (Date.now() - windowStart >= 60000) { windowStart = Date.now(); count = 0 }
      if (++count > 40) throw new Error('RATE_LIMIT')
      if (req.method === 'GET' && req.url === '/api/health') return json(200,{status:'ok'})
      if (req.method === 'GET' && req.url === '/api/rag/status') {
        if (statusActive) throw new Error('BUSY')
        statusActive = true
        try {
          let runtime
          try {
            const tags = await provider.tags(signal)
            const installed = name => tags.some(m => m.name === name && !m.remote_model && !m.remote_host)
            const embedding = tags.find(m => m.name === cfg.embedding)
            runtime = {reachable:true,chatInstalled:installed(cfg.chat),embeddingInstalled:installed(cfg.embedding),
              indexMatchesModel:Boolean(embedding && embedding.digest === knowledge.status.embeddingDigest)}
          } catch { runtime = {reachable:false} }
          return json(200,{...knowledge.status,chatModel:cfg.chat,selectedEmbedding:cfg.embedding,runtime})
        } finally { statusActive = false }
      }
      if (req.method !== 'POST' || req.url !== '/api/chat') throw new Error('NOT_FOUND')
      if (!origins.includes(origin) || req.headers['x-stillwater'] !== '1') throw new Error('FORBIDDEN')
      if (active) throw new Error('BUSY')
      active++
      reserved = true
      const {question,history} = validate(await readBody(req))
      res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','X-Accel-Buffering':'no'})
      res.flushHeaders()
      const final = await respond(question,history,knowledge,provider,signal,stage => event({type:'status',stage}))
      signal.throwIfAborted()
      // Stream only verified prose. Speech and source cards wait for the final envelope.
      for (const part of final.answer.match(/\S+\s*/gu)?.reduce((groups,word) => {
        if (!groups.length || groups.at(-1).length >= 36) groups.push('')
        groups[groups.length-1] += word
        return groups
      },[]) ?? []) {
        event({type:'delta',text:part})
        if (final.kind !== 'safety') await pause(18,undefined,{signal})
      }
      event({type:'final',...final})
      res.end()
    } catch (e) {
      if (res.destroyed || res.writableEnded) return
      const {status,...error} = publicError(e,cfg)
      if (res.headersSent) { event({type:'error',...error}); res.end() }
      else { res.setHeader('Connection','close'); json(status,error) }
    } finally {
      if (reserved) active--
      res.off('close',stop)
    }
  }
}
export function serverFor(handler) {
  const server = createServer({maxHeaderSize:8192,requestTimeout:10000,headersTimeout:8000,connectionsCheckingInterval:2000},handler)
  server.maxConnections = 12
  server.keepAliveTimeout = 3000
  server.setTimeout(125000, socket => socket.destroy())
  return server
}
