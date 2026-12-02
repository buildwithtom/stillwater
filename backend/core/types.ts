export type Verse = { book: string; chapter: number; verse: number; text: string }
export type Source = {
  id: string; translation: string; edition: string; canon: string; attribution: string; licence: string; url: string
}
export type Corpus = {
  source: Source; checksum: string; ingestedAt: string; verses: Verse[]
}
export type Passage = {
  id: string; source: Source; translation: string; book: string; chapter: number;
  start: number; end: number; reference: string; text: string; verses: Verse[]
}
export type Turn = { question: string; answer: string }
export type ChatMessage = { role: 'system' | 'user'; content: string }
export type Intent = 'conversation' | 'scripture' | 'unclear'
export interface ChatProvider {
  classify(question: string, history: Turn[], signal: AbortSignal): Promise<Intent>
  generate(messages: ChatMessage[], ids: string[], signal: AbortSignal): Promise<string>
}
export interface EmbeddingProvider {
  embed(texts: string[], signal: AbortSignal): Promise<number[][]>
}
export interface VectorStore {
  model: string; digest: string; dimensions: number
  similarities(query: number[]): number[]
}
export type Retrieval = { status: 'direct' | 'hybrid' | 'low' | 'missing-reference'; passages: Passage[] }
export interface KnowledgeRetriever {
  search(query: string, signal: AbortSignal): Promise<Retrieval>
}
export type Answer = {
  kind: 'reflection' | 'safety'; answer: string; passages: Passage[];
  retrieval: Retrieval['status'] | 'skipped'
}
