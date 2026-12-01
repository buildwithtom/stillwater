import { start } from '../backend/server.mjs'

let server, frontend
async function close() {
  server?.closeAllConnections()
  server?.close()
  await frontend?.close()
}
try {
  server = await start()
  if (process.argv[2] === 'dev') {
    const { createServer } = await import('vite')
    frontend = await createServer()
    try {
      await frontend.listen()
    } catch (error) {
      if (error.message !== 'Port 5173 is already in use') throw error
      console.log('Port 5173 is busy. Starting Stillwater on port 4173.')
      await frontend.listen(4173)
    }
    frontend.printUrls()
  }
  process.once('SIGINT',close)
  process.once('SIGTERM',close)
} catch (error) {
  await close()
  if (error.code === 'EADDRINUSE') console.error('The Stillwater API port 4317 is already in use.')
  else if (error.message === 'Port 4173 is already in use') console.error('Both Stillwater frontend ports (5173 and 4173) are busy.')
  else console.error('Startup failed. Check local configuration, corpus, index, and loopback permissions.')
  process.exitCode = 1
}
