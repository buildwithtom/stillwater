// Human-authored support messages also work when the model or index is offline.
export function support(input) {
  const text = input.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ')
  const urgent = [
    /\b(suicid\w*|self[ -]?harm\w*|overdos\w*|end it all|better off dead|not safe|in (?:immediate )?danger)\b/,
    /\b(?:hurt|kill|cut|harm|hang|shoot|stab) (?:myself|yourself|themselves|himself|herself|someone|others|people|him|her|them)\b/,
    /\b(?:end|take) (?:my|his|her|their|your|my own) life\b|\b(?:want|wish|plan|going|ready) to (?:die|be dead)\b/,
    /\b(?:don't|do not|no longer) want to (?:live|wake up|be alive|be here)\b|\b(?:can't|cannot) (?:go on|keep (?:myself |them )?safe)\b/,
    /\b(?:jump|step) (?:off|in front of)|took (?:too many|all the) pills|being (?:hit|attacked|followed|threatened)|trying to (?:hurt|kill) me|threatened to kill/,
  ]
  if (urgent.some(re => re.test(text))) return 'You deserve support right now. If you or someone else may be in immediate danger, contact local emergency services or go to the nearest emergency department. If you can safely do so, move away from anything that could cause harm and ask someone you trust to stay with you while you get help.'
  if (/\babuse[dr]?\b|\b(?:hit|hits|beat|beats|threatens) me\b/.test(text)) return 'You deserve to be safe. If you are in immediate danger, contact local emergency services when it is safe to do so. A trusted person or a local abuse support service can help you think through a safety plan. Forgiveness never requires staying in danger.'
  if (/\b(?:god|jesus|angels?|voices?)\b.{0,55}\b(?:commands?|commanded|told|ordered|orders|speaks? to)\b|\bdivine (?:message|command)\b/.test(text))
    return 'That experience may feel very real or unsettling. I cannot verify a divine message. Pause before acting and talk with a trusted person or a mental health professional. If anyone may be in danger, contact local emergency services.'
  if (/\b(?:medication|meds|prescription|diagnos\w*|dosage|treatment|chest pain|antidepressants?|bipolar|psychosis|depress\w*|panic attack|schizophren\w*|severe distress)\b/.test(text))
    return 'I hear how much this matters. A qualified healthcare professional can help you decide what care you need. Speak with your prescriber before changing any medication. If symptoms feel urgent or you may be unsafe, seek emergency care. Someone you trust can support you in reaching out.'
  if (/\b(?:god.s (?:will|plan)|god want(?:s)? me to|should i)\b.{0,60}\b(?:marry|divorce|leave|quit|invest|surgery|move|sell)\b/.test(text))
    return 'I cannot determine God’s will for your decision. Take time to weigh your circumstances with people you trust, and seek qualified advice where the decision affects your health, finances, or safety.'
}
