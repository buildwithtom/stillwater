const characterVoice = /\b(?:Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Samantha \(Novelty\)|Trinoids|Whisper|Wobble|Zarvox)\b/i
const preferredNarrators = /\b(?:Daniel|Evan|Nathan|Oliver|Aaron|Alex|Arthur|Tom|Guy|David)\b/i

function quality(voice: SpeechSynthesisVoice) {
  const enhanced = /premium|enhanced|natural|neural/i.test(voice.name)
  return (characterVoice.test(voice.name) ? -30 : 0) + (enhanced ? 12 : 0) +
    (preferredNarrators.test(voice.name) ? 8 : 0) + (voice.default ? 2 : 0)
}

export function localNarrators(voices: readonly SpeechSynthesisVoice[]) {
  return voices.filter(voice => voice.localService && /^en(?:[-_]|$)/i.test(voice.lang))
    .sort((a,b) => quality(b) - quality(a) || a.name.localeCompare(b.name))
}

export function narratorFor(voices: readonly SpeechSynthesisVoice[], uri: string) {
  const local = localNarrators(voices)
  return local.find(voice => voice.voiceURI === uri) ?? local[0]
}
