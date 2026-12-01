import { useState } from 'react'
import { CourtyardStage } from './components/CourtyardStage'
import { Modal } from './components/Modal'
import { ReflectionPanel } from './components/ReflectionPanel'
import type { Passage } from '../backend/core/types'
import { useReflection } from './reflection/useReflection'
import { useAvatarState, useReducedMotion } from './scene/useAvatarState'
import { useSpeech } from './speech/useSpeech'

export function App() {
  const [draft, setDraft] = useState('')
  const [composing, setComposing] = useState(false)
  const [modal, setModal] = useState<Passage | 'about' | 'narration' | null>(null)
  const reducedMotion = useReducedMotion()
  const { exchange, send, busy, cancel } = useReflection()
  const speech = useSpeech(reducedMotion)
  const voiceAvailable = Boolean(speech.voice)
  const voiceLabel = voiceAvailable ? (speech.enabled ? 'Voice on' : 'Voice off')
    : speech.discovering ? 'Checking voice…' : 'Voice unavailable'
  const canReplay = exchange?.state === 'complete'
  const avatar = useAvatarState(speech.phase, exchange?.state === 'complete' ? exchange.id : 0, composing, reducedMotion)
  const state = busy ? 'thinking' : avatar

  async function submit(text: string) {
    if (!text.trim()) return
    speech.reset()
    setDraft('')
    setComposing(false)
    const final = await send(text)
    if (final?.kind === 'reflection') speech.play(final.answer)
  }

  return (
    <div className="site">
      <a className="skip-link" href="#reflection-input">Skip to reflection</a>
      <header className="site-header">
        <span className="brand">Stillwater</span>
        <button type="button" className="about-button" onClick={() => setModal('about')}>About</button>
      </header>

      <main className="experience">
        <CourtyardStage state={state} reducedMotion={reducedMotion} mouth={speech.mouth} phase={speech.phase}
          words={speech.words} index={speech.index} notice={speech.notice} hasResponse={canReplay}
          voiceLabel={voiceLabel} voiceAvailable={voiceAvailable} voiceOn={speech.enabled} onVoice={speech.toggleVoice} onNarration={() => setModal('narration')}
          replay={() => { if (exchange && canReplay) speech.play(exchange.text) }}
          pause={speech.togglePause} stop={speech.stop} />
        <ReflectionPanel draft={draft} setDraft={setDraft} setComposing={setComposing} submit={submit}
          busy={busy} cancel={cancel} exchange={exchange} onVerse={setModal} />
      </main>

      {modal === 'about' && (
        <Modal title="About Stillwater" eyebrow="Local prototype" dismiss={() => setModal(null)}>
          <p>Stillwater uses local AI to reflect on biblical teachings. The avatar is an artistic depiction of Jesus Christ. Its generated words are personal reflections and carry no divine authority.</p>
          <p>Stillwater is intended for personal reflection. For pastoral care, practical support, or professional advice, reach out to someone you trust.</p>
          <p>The local service receives your question and up to three recent exchanges. Closing or reloading this tab clears its conversation. Select a cited passage to read the source text. An available on-device English voice can read the reflection aloud.</p>
        </Modal>
      )}
      {modal === 'narration' && (
        <Modal title="Narration" eyebrow="Courtyard voice" dismiss={() => { speech.stopPreview(); setModal(null) }}>
          {voiceAvailable ? <div className="narration-settings">
            <label>Voice
              <select value={speech.preferences.voiceURI} onChange={e => speech.configure(e.target.value, speech.preferences.rate)}>
                <option value="">Automatic · {speech.narrators[0].name}</option>
                {speech.narrators.map(v => <option key={v.voiceURI} value={v.voiceURI}>{v.name} · {v.lang}</option>)}
              </select>
            </label>
            <label>Speaking pace
              <select value={speech.preferences.rate} onChange={e => speech.configure(speech.preferences.voiceURI, Number(e.target.value))}>
                <option value={0.85}>Unhurried</option>
                <option value={0.96}>Conversational</option>
                <option value={1.08}>Brisk</option>
              </select>
            </label>
            <button type="button" className="topic" disabled={busy} onClick={() => speech.previewing
              ? speech.stopPreview() : speech.play('Peace be with you. How has your day been?', true)}>
              {speech.previewing ? 'Stop sample' : 'Hear a sample'}
            </button>
            {speech.notice && <p role="status">{speech.notice}</p>}
          </div> : <p role="status">{speech.discovering ? 'Checking on-device voices…' : 'Your browser has no on-device English voice available. You can still read each reply.'}</p>}
        </Modal>
      )}
      {modal && typeof modal === 'object' && (
        <Modal title={modal.reference} eyebrow={modal.translation} dismiss={() => setModal(null)}>
          <blockquote>{modal.verses.map(v => <span key={v.verse}><sup>{v.verse}</sup> {v.text} </span>)}</blockquote>
          <p className="source-link">{modal.source.edition} · {modal.source.attribution}</p>
        </Modal>
      )}
    </div>
  )
}
