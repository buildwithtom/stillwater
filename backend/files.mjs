import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, rename, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash, randomUUID } from 'node:crypto'

export const base = fileURLToPath(new URL('.', import.meta.url))
export const data = join(base, 'private')
export const hash = bytes => createHash('sha256').update(bytes).digest('hex')
export async function directory(path) {
  if (await realpath(dirname(path)) !== dirname(path)) throw new Error('Unsafe parent directory.')
  await mkdir(path, { mode: 0o700 }).catch(e => { if (e.code !== 'EEXIST') throw e })
  if (!(await lstat(path)).isDirectory()) throw new Error('Expected a real project directory.')
}
export async function readFileBounded(path, limit) {
  if (await realpath(dirname(path)) !== dirname(path)) throw new Error('Unsafe input directory.')
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw new Error('Input exceeds local file limits.')
    const bytes = Buffer.alloc(stat.size)
    let offset = 0
    while (offset < bytes.length) {
      const {bytesRead} = await file.read(bytes, offset, bytes.length-offset, offset)
      if (!bytesRead) throw new Error('Input changed during read.')
      offset += bytesRead
    }
    if ((await file.stat()).size !== bytes.length) throw new Error('Input changed during read.')
    return bytes
  } finally { await file.close() }
}
export async function publish(path, bytes) {
  if (await realpath(dirname(path)) !== dirname(path)) throw new Error('Unsafe output directory.')
  const tmp = join(dirname(path), '.writing-' + randomUUID())
  const file = await open(tmp, 'wx', 0o600)
  try {
    try { await file.writeFile(bytes); await file.sync() } finally { await file.close() }
    await rename(tmp, path)
  } catch (e) { await unlink(tmp).catch(() => {}); throw e }
}
export async function exclusive(task) {
  await directory(data)
  const path = join(data, 'writer.lock')
  const lock = await open(path, 'wx', 0o600).catch(e => {
    if (e.code === 'EEXIST') throw new Error('An ingestion or indexing lock exists. See README for recovery.')
    throw e
  })
  try { await lock.writeFile(String(process.pid)); return await task() }
  finally { await lock.close(); await unlink(path) }
}
