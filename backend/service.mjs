import { chunks } from './runtime/scripture.js'
import { Retriever } from './runtime/retrieval.js'
import { readCorpus } from './ingest.mjs'
import { readIndex, openVector } from './vectors.mjs'

export async function knowledge(cfg, provider) {
  let corpus
  try { corpus = await readCorpus() } catch (e) { if (e.code !== 'ENOENT') throw e }
  if (!corpus) return {status:{corpus:'missing',index:'missing'}, search() { throw new Error('CORPUS_REQUIRED') }}
  const docs = chunks(corpus,cfg.size,cfg.overlap)
  const vector = openVector(await readIndex(),corpus,docs,cfg)
  const embeddings = {async embed(texts,signal) {
    if (await provider.identity(cfg.embedding,signal) !== vector?.digest) throw new Error('INDEX_REQUIRED')
    return provider.embed(texts,signal)
  }}
  const retriever = new Retriever(corpus,docs,vector,embeddings,cfg.topK,cfg.budget,cfg.threshold)
  return {status:{corpus:corpus.coverage, verses:corpus.verses.length, chunks:docs.length,
    checksum:corpus.checksum, ingestedAt:corpus.ingestedAt, index:vector ? 'built':'requires indexing',
    embeddingModel:vector?.model, embeddingDigest:vector?.digest, dimensions:vector?.dimensions},
    search:retriever.search.bind(retriever)}
}
