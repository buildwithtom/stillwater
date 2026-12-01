import { useEffect, useRef, useState } from 'react'
import type { Answer, Passage, Turn } from '../../backend/core/types'
import { support } from './safety.mjs'

export type Exchange = {
  id: number; prompt: string; text: string; passages: Passage[]
  state: 'loading' | 'generating' | 'streaming' | 'complete' | 'safety' | 'error' | 'cancelled'
}
const offline = 'The local reflection service is unavailable. Start the app with npm run dev, then retry.'

export function useReflection() {
  const sequence = useRef(0)
  const request = useRef<AbortController | null>(null)
  const history = useRef<Turn[]>([])
  const [exchange, setExchange] = useState<Exchange | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  function cancel() {
    request.current?.abort()
    request.current = null
    setExchange(old => old && ({...old, state:'cancelled', text:'Reflection cancelled.', passages:[]}))
  }
  async function send(prompt: string): Promise<Answer | undefined> {
    prompt = prompt.trim()
    if (!prompt || prompt.length > 1000) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const current = () => request.current === controller && !controller.signal.aborted
    const id = ++sequence.current
    const urgent = support(prompt)
    setExchange({id,prompt,passages:[],text:urgent ?? '',state:urgent ? 'safety':'loading'})
    if (urgent) { history.current = []; request.current = null; return }
    function update(change: Partial<Exchange>) {
      setExchange(old => old?.id === id ? {...old,...change} : old)
    }
    let message = offline
    const timeout = window.setTimeout(() => {
      if (current()) { update({state:'error', text:'The local runtime timed out. Please retry.'}); controller.abort() }
    },125000)
    try {
      const response = await fetch('/api/chat', {method:'POST',headers:{'Content-Type':'application/json','X-Stillwater':'1'},
        body:JSON.stringify({question:prompt,history:history.current}),signal:controller.signal,credentials:'omit',redirect:'error',cache:'no-store'})
      if (!response.ok) {
        const error = await response.json().catch(() => null)
        if (typeof error?.message === 'string') message = error.message.slice(0,300)
        throw new Error()
      }
      if (!response.body || !response.headers.get('content-type')?.includes('application/x-ndjson')) throw new Error()
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
      let buffer = '', total = 0, answer = ''
      while (current()) {
        const {done,value} = await reader.read()
        if (done) break
        total += value.length
        if (total > 65536) throw new Error()
        const lines = (buffer + value).split('\n')
        buffer = lines.pop()!
        for (const line of lines) {
          if (!current()) return
          const record = JSON.parse(line)
          if (record.type === 'error') { message = String(record.message).slice(0,300); throw new Error() }
          if (record.type === 'status') update({state:record.stage === 'generating' ? 'generating':'loading'})
          else if (record.type === 'delta' && typeof record.text === 'string') {
            answer += record.text
            update({state:'streaming',text:answer})
          } else if (record.type === 'final') {
            if (typeof record.answer !== 'string' || !record.answer || !Array.isArray(record.passages) ||
                !record.passages.every((p: Passage) => typeof p?.id === 'string' && typeof p.reference === 'string' &&
                  typeof p.translation === 'string' && typeof p.source?.edition === 'string' && typeof p.source?.attribution === 'string' && Array.isArray(p.verses) && p.verses.every(v => typeof v.text === 'string' && Number.isInteger(v.verse)))) throw new Error()
            const final: Answer = record
            update({state:final.kind === 'safety' ? 'safety':'complete',text:final.answer,passages:final.passages})
            if (final.kind === 'safety') history.current = []
            else history.current = [...history.current, {question:prompt.slice(0,350),answer:final.answer.slice(0,450)}].slice(-3)
            return final
          }
        }
      }
      throw new Error()
    } catch {
      if (current()) update({state:'error',text:message,passages:[]})
    } finally {
      window.clearTimeout(timeout)
      controller.abort()
      if (request.current === controller) request.current = null
    }
  }
  const busy = Boolean(exchange && ['loading','generating','streaming'].includes(exchange.state))
  return {exchange,send,cancel,busy}
}
