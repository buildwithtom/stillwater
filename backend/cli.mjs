import { config } from './config.mjs'
import { exclusive } from './files.mjs'
import { ingest, readCorpus } from './ingest.mjs'
import { Ollama } from './provider.mjs'
import { buildIndex } from './vectors.mjs'
import { chunks } from './runtime/scripture.js'
import { evaluate } from './runtime/evaluation.js'
import { knowledge } from './service.mjs'
import { publicError } from './errors.mjs'

const [command,...args] = process.argv.slice(2)
const abort = new AbortController()
process.once('SIGINT',() => abort.abort())
const signal = abort.signal
let cfg
try {
  cfg = await config()
  const provider = new Ollama(cfg)
  if (command === 'ingest') {
    if (args.length && !(args.length === 1 && args[0] === '--sample')) throw new Error('Use rag:ingest with no options or --sample.')
    await exclusive(() => ingest(args[0] === '--sample'))
  } else if (command === 'index') {
    await exclusive(async () => {
      const corpus = await readCorpus()
      await buildIndex(corpus,chunks(corpus,cfg.size,cfg.overlap),cfg,provider,signal)
    })
  } else {
    const library = await knowledge(cfg,provider)
    if (command === 'status') {
      const models = await provider.tags(signal).catch(() => null)
      console.log(JSON.stringify({...library.status,ollama:models ? 'reachable':'offline', models:[cfg.chat,cfg.embedding].map(name => ({
        name,installed:models ? models.some(m => m.name === name) : null,
      }))},null,2))
    } else if (command === 'search') {
      const inspect = args[0] === '--diagnostics'
      if (inspect) {
        if (cfg.appEnv !== 'development') throw new Error('Diagnostics require development mode.')
        args.shift()
      }
      if (!args.length || args.join(' ').length > 1000) throw new Error('Supply a query of at most 1000 characters.')
      console.log(JSON.stringify(await library.search(args.join(' '),signal, inspect ? rows => console.table(rows) : undefined),null,2))
    } else if (command === 'evaluate') {
      if (library.status.corpus === 'missing') throw new Error('CORPUS_REQUIRED')
      console.log(`Evaluating ${library.status.corpus}, SHA-256 ${library.status.checksum}`)
      if (library.status.index !== 'built') throw new Error('INDEX_REQUIRED')
      const {retrieved,cited,scored} = await evaluate(library,provider,signal,row => console.log(JSON.stringify(row)))
      console.log(`Expected passage retrieved on ${retrieved}/${scored} and cited on ${cited}/${scored} curated prompts. Review each claim against the printed evidence; other passages may also support it.`)
    } else throw new Error('Unknown local command.')
  }
} catch (e) {
  const mapped = cfg && publicError(e,cfg)
  console.error(mapped && mapped.code !== 'PROVIDER_ERROR' ? mapped.message : e.code === 'ENOENT' ? 'Local corpus or input is missing. See the ingestion instructions.' : e.message)
  process.exitCode = 1
}
