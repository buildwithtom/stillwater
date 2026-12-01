import { join } from 'node:path'
import { lstat, readdir } from 'node:fs/promises'
import { data, directory, hash, publish, readFileBounded } from './files.mjs'

const maxBytes = 160 * 1024 * 1024
// One checksummed frame. Header length before aligned UTF-8 JSON, then little-endian Float32 rows.
export function pack(header, matrix) {
  const payload = Buffer.from(matrix.buffer, matrix.byteOffset, matrix.byteLength)
  const json = Buffer.from(JSON.stringify({...header, format:1, checksum:hash(payload)}))
  const offset = 4 + Math.ceil(json.length / 4) * 4
  const result = Buffer.alloc(offset + payload.length)
  result.writeUInt32LE(json.length)
  json.copy(result,4)
  payload.copy(result,offset)
  return result
}
export function unpack(buffer) {
  const size = buffer.readUInt32LE()
  const offset = 4 + Math.ceil(size / 4) * 4
  if (size > 8 * 1024 * 1024 || offset > buffer.length) throw new Error('Invalid index header.')
  const header = JSON.parse(buffer.toString('utf8',4,4+size))
  const payload = buffer.subarray(offset)
  if (header.format !== 1 || !Number.isInteger(header.dimensions) || header.dimensions < 1 || header.dimensions > 4096 ||
    !Array.isArray(header.keys) || header.keys.length * header.dimensions * 4 !== payload.length ||
    hash(payload) !== header.checksum) throw new Error('Index integrity check failed.')
  const matrix = new Float32Array(payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.length))
  return {header,matrix}
}
export function unit(row, expected = row?.length) {
  if (!Array.isArray(row) || !row.length || row.length !== expected || row.length > 4096 || !row.every(Number.isFinite)) throw new Error('INVALID_VECTOR')
  const length = Math.sqrt(row.reduce((sum,x) => sum+x*x,0))
  if (!Number.isFinite(length) || length < 1e-12) throw new Error('INVALID_VECTOR')
  return Float32Array.from(row, x => x/length)
}
const input = doc => 'search_document: ' + doc.reference + '\n' + doc.text
const keysFor = docs => docs.map(doc => hash(input(doc)))
const signature = (corpus, settings) => [corpus.checksum, settings.size, settings.overlap, 'web-chunks-v1'].join('/')
export async function readIndex(root = data) {
  try { return unpack(await readFileBounded(join(root,'index.bin'), maxBytes)) }
  catch (e) { if (e.code === 'ENOENT') return null; throw e }
}
export function openVector(index, corpus, documents, cfg) {
  if (!index) return null
  const {header,matrix} = index
  const keys = keysFor(documents)
  if (header.model !== cfg.embedding || header.signature !== signature(corpus,cfg) ||
    keys.length !== header.keys.length || keys.some((key,i) => key !== header.keys[i])) return null
  return {model:header.model, digest:header.digest, dimensions:header.dimensions, similarities(query) {
    const q = unit(query,header.dimensions)
    return keys.map((_,row) => {
      let dot = 0
      const offset = row*q.length
      for (let d = 0; d < q.length; d++) dot += q[d] * matrix[offset+d]
      return dot
    })
  }}
}
export async function buildIndex(corpus, docs, cfg, provider, signal, log = console.log, root = data) {
  const cache = join(root,'cache')
  await directory(cache)
  const digest = await provider.identity(cfg.embedding,signal)
  const prior = await readIndex(root)
  const usable = prior && prior.header.digest === digest && prior.header.model === cfg.embedding
  if (usable && openVector(prior, corpus, docs, cfg)) { log('Index already current.'); return }
  const keys = keysFor(docs)
  const existing = new Map(usable ? prior.header.keys.map((k,i) => [k,i]) : [])
  let dimensions = usable ? prior.header.dimensions : 0
  let matrix
  function allocate() {
    if (docs.length * dimensions * 4 > maxBytes - 8*1024*1024) throw new Error('Index exceeds the local disk and memory budget.')
    matrix ??= new Float32Array(docs.length * dimensions)
  }
  if (dimensions) allocate()
  const files = await readdir(cache)
  let cacheBytes = 0, entries = files.length
  if (entries > 6000) throw new Error('Archive old checkpoints before continuing.')
  for (const name of files) cacheBytes += (await lstat(join(cache,name))).size
  // Content-address completed batches. The published index remains usable throughout a rebuild.
  for (let i = 0; i < docs.length; i += cfg.batch) {
    signal.throwIfAborted()
    const missing = []
    for (let j = i; j < Math.min(i + cfg.batch,docs.length); j++) {
      const old = existing.get(keys[j])
      if (old === undefined) missing.push(j)
      else matrix.set(prior.matrix.subarray(old*dimensions,(old+1)*dimensions), j*dimensions)
    }
    if (missing.length) {
      const batchKeys = missing.map(j => keys[j])
      const file = join(cache, hash(JSON.stringify([cfg.embedding,digest,batchKeys])) + '.bin')
      const cached = await readFileBounded(file,512*1024).catch(e => { if (e.code !== 'ENOENT') throw e })
      let rows
      if (cached) {
        const entry = unpack(cached)
        if (entry.header.digest !== digest || entry.header.model !== cfg.embedding || JSON.stringify(entry.header.keys) !== JSON.stringify(batchKeys) ||
          (dimensions && entry.header.dimensions !== dimensions)) throw new Error('Incompatible checkpoint.')
        dimensions = entry.header.dimensions
        rows = entry.matrix
      } else {
        if (entries >= 6000) throw new Error('Checkpoint directory is full. Archive it before continuing.')
        const embeddings = await provider.embed(missing.map(j => input(docs[j])), signal)
        if (embeddings.length !== missing.length) throw new Error('INVALID_VECTOR')
        dimensions ||= embeddings[0]?.length
        const normalized = embeddings.map(row => unit(row,dimensions))
        rows = new Float32Array(dimensions * missing.length)
        normalized.forEach((row,j) => rows.set(row,j*dimensions))
        const packed = pack({model:cfg.embedding,digest,dimensions,keys:batchKeys},rows)
        if ((cacheBytes += packed.length) > 256 * 1024 * 1024) throw new Error('Checkpoint budget reached. Archive old checkpoints before continuing.')
        if (await provider.identity(cfg.embedding,signal) !== digest) throw new Error('Embedding model changed. Retry indexing.')
        await publish(file,packed)
        entries++
      }
      allocate()
      missing.forEach((j,n) => matrix.set(rows.subarray(n*dimensions,(n+1)*dimensions),j*dimensions))
    }
    if (i % (cfg.batch * 10) === 0 || i + cfg.batch >= docs.length) log(`Indexed ${Math.min(i+cfg.batch,docs.length)}/${docs.length}`)
  }
  if (await provider.identity(cfg.embedding,signal) !== digest) throw new Error('Embedding model changed during indexing. Retry.')
  await publish(join(root,'index.bin'),pack({signature:signature(corpus,cfg), model:cfg.embedding,digest,dimensions,keys},matrix))
}
