import { join } from 'node:path'
import { base, readFileBounded } from './files.mjs'

export async function config(env = process.env) {
  const options = {}
  const file = await readFileBounded(join(base, '.env'), 4096).catch(e => { if (e.code !== 'ENOENT') throw e })
  for (const line of file?.toString().split(/\r?\n/) ?? []) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    const entry = /^([A-Z_0-9]+)=([^\s#]+)$/.exec(line.trim())
    if (!entry) throw new Error('Invalid backend/.env setting.')
    options[entry[1]] = entry[2]
  }
  const value = (key, fallback) => env[key] ?? options[key] ?? fallback
  for (const [key, expected] of Object.entries({
    LLM_PROVIDER:'ollama', EMBEDDING_PROVIDER:'ollama', VECTOR_STORE_PROVIDER:'local', SCRIPTURE_SOURCE:'engwebp',
    ENABLE_CLOUD_AI:'false', ENABLE_TELEMETRY:'false', PERSIST_CONVERSATIONS:'false',
    BACKEND_HOST:'127.0.0.1', OLLAMA_BASE_URL:'http://127.0.0.1:11434',
  })) if (value(key, expected) !== expected) throw new Error(`Unsupported ${key} setting. Local-only mode is required.`)
  function number(key, def, min, max, integer = true) {
    const n = Number(value(key, def))
    if (!Number.isFinite(n) || (integer && !Number.isInteger(n)) || n < min || n > max) throw new Error('Invalid ' + key)
    return n
  }
  function model(key, def) {
    const name = value(key, def)
    if (!/^[a-z0-9][a-z0-9_.-]{0,63}(:[a-z0-9_.-]{1,48})?$/.test(name) || name.includes('cloud')) throw new Error('Invalid local model selection.')
    return name.includes(':') ? name : name + ':latest'
  }
  const size = number('CHUNK_VERSES',5,1,12)
  const appEnv = value('APP_ENV','development')
  const keepAlive = value('OLLAMA_KEEP_ALIVE','1m')
  if (!['development','production','test'].includes(appEnv) || !['0','30s','1m','2m','5m'].includes(keepAlive)) throw new Error('Invalid environment or model retention.')
  return {appEnv, chat: model('OLLAMA_CHAT_MODEL','qwen2.5:3b'), embedding: model('OLLAMA_EMBEDDING_MODEL','nomic-embed-text'),
    size, overlap:number('CHUNK_OVERLAP',1,0,size-1), batch:number('EMBED_BATCH',8,1,16),
    topK:number('TOP_K',3,1,6), threshold:number('MIN_COSINE',.60,0,1,false),
    context:number('OLLAMA_CONTEXT',4096,4096,8192), keepAlive, budget:3800}
}
