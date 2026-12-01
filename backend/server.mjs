import { config } from './config.mjs'
import { Ollama } from './provider.mjs'
import { knowledge } from './service.mjs'
import { api, serverFor } from './api.mjs'

export async function start() {
  const cfg = await config()
  const provider = new Ollama(cfg)
  const library = await knowledge(cfg,provider)
  const server = serverFor(api(cfg,provider,library))
  await new Promise((resolve,reject) => { server.once('error',reject); server.listen(4317,'127.0.0.1',resolve) })
  console.log('Stillwater API at http://127.0.0.1:4317')
  return server
}
