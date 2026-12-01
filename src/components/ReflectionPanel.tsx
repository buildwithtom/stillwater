import type { FormEvent, KeyboardEvent } from 'react'
import { suggestions } from '../reflection/topics'
import type { Exchange } from '../reflection/useReflection'
import type { Passage } from '../../backend/core/types'

export function ReflectionPanel({ draft, setDraft, setComposing, submit, exchange, onVerse, busy, cancel }: {
  draft: string
  setDraft: (draft: string) => void
  setComposing: (composing: boolean) => void
  submit: (text: string) => void
  exchange: Exchange | null
  busy: boolean
  cancel: () => void
  onVerse: (passage: Passage) => void
}) {
  function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (!busy) submit(draft)
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      if (!busy) submit(draft)
    }
  }

  return (
    <section className="reflection-panel" aria-labelledby="main-heading">
      <div className="reflection-intro">
        <h1 id="main-heading">What’s on your <span>heart today?</span></h1>
        {exchange === null && <p className="intro-copy">A quiet place for questions and biblical reflection.</p>}
      </div>
      <p className="sr-only" role="status">{exchange?.state === 'loading' ? 'Considering your question.' : exchange?.state === 'generating' ? 'Preparing a reflection.' :
        exchange?.state === 'complete' || exchange?.state === 'cancelled' ? exchange.text : ''}</p>
      {exchange && (
        <article className={'answer answer--' + exchange.state} key={exchange.id} aria-label="Latest reflection">
          {exchange.state !== 'safety' && <p className="user-prompt"><span>You</span>{exchange.prompt}</p>}
          <p className="eyebrow">{exchange.state === 'safety' ? 'Personal support' : 'Stillwater reflection'}</p>
          <p className="answer-text" role={exchange.state === 'safety' || exchange.state === 'error' ? 'alert' : undefined}>{exchange.text || (exchange.state === 'generating' ? 'Preparing a reflection…' : 'Considering your question…')}</p>
          {(exchange.state === 'error' || exchange.state === 'cancelled') &&
            <button type="button" className="reference" onClick={() => submit(exchange.prompt)}>Retry reflection</button>}
          {exchange.passages.length > 0 && (
            <div className="references" aria-label="Scripture references">
              {exchange.passages.map((passage) => (
                <button key={passage.id} className="reference" type="button" onClick={() => onVerse(passage)}>
                  {passage.reference}
                </button>
              ))}
            </div>
          )}
        </article>
      )}
      <form className="composer" onSubmit={onSubmit}>
        <label className="sr-only" htmlFor="reflection-input">Share what’s on your heart</label>
        <textarea id="reflection-input" name="reflection" rows={2} maxLength={1000} autoComplete="off" value={draft}
          placeholder={exchange ? 'Continue the reflection…' : 'Share what’s on your mind…'}
          onFocus={() => setComposing(true)} onBlur={() => setComposing(false)}
          onChange={(event) => {
            setDraft(event.target.value)
            setComposing(true)
          }} onKeyDown={onKeyDown} />
        {busy ? <button type="button" className="send-button" onClick={cancel}>Cancel</button> :
        <button type="submit" className="send-button" aria-label="Send reflection" disabled={!draft.trim()}>
          Send
        </button>}
      </form>
      {exchange?.state !== 'safety' && (
        <div className="suggestions">
          <p className="eyebrow" id="suggestion-heading">{exchange ? 'Another topic' : 'Try a prompt'}</p>
          <ul aria-labelledby="suggestion-heading">
            {suggestions.map((topic) => (
              <li key={topic.id}>
                <button className="topic" type="button" disabled={busy} onClick={() => submit(topic.prompt)}>
                  {topic.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
