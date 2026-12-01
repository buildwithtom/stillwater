import { references } from './scripture.js'
import type { ChatProvider, Turn } from './types.js'

export type Intent = 'conversation' | 'scripture'

export function isSmallTalk(question: string) {
  const words = question.toLowerCase().normalize('NFKC').replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim()
  const greeting = /^(?:hello|hi|hey|good (?:morning|evening|afternoon|night))\b\s*(?:(?:there|jesus|stillwater|friend)\b\s*)?/
  const rest = words.replace(greeting, '')
  if (words && !rest) return true
  return /^(?:how (?:are you|are you doing|have you been|is it going)|hows (?:it going|your day)|whats up|nice to meet you|good to see you|thank you(?: so much)?|thanks|okay|ok|amen|bye|goodbye)(?: today| this morning| jesus| my friend)?$/.test(rest)
}

const scriptureTopic = /\b(?:bible|biblical|scriptures?|gospels?|verses?|psalms?|god|jesus|christ|pray(?:er|ing)?|theolog\w*|faith|grace|forgiv\w*|lonel\w*|anxi(?:ous|ety)|grief|gratitude|suffer\w*)\b/i
const followup = /^(?:yes[.!? ]*$|why[.!? ]*$|how so\b|tell me more\b|go on\b|what (?:next|should i do next|can i do next|does (?:it|that|this))\b|(?:can you )?(?:explain|expand on) (?:it|this|that)\b|how (?:does|do|can|would) (?:that|this|i apply)\b)/i

export async function route(question: string, history: Turn[], chat: ChatProvider, signal: AbortSignal) {
  if (isSmallTalk(question)) return {intent:'conversation', query:question} as const
  let query = question
  if (followup.test(question) && !references(question).length) {
    const previous = history.slice().reverse().find(turn => !followup.test(turn.question) && !isSmallTalk(turn.question))
    if (previous) query = previous.question + '\n' + question
  }
  if (references(query).length || scriptureTopic.test(query)) return {intent:'scripture', query} as const
  const intent = await chat.classify(question, history, signal)
  return {intent, query}
}
