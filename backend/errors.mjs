export function publicError(error, cfg) {
  const codes = {
    OLLAMA_OFFLINE:[503,'Start the local Ollama runtime, then try again.'],
    CHAT_MISSING:[503,`Ollama didn't list ${cfg.chat}. Run ollama list and set OLLAMA_CHAT_MODEL in backend/.env to the installed chat model's exact tag, or install the configured model with ollama pull ${cfg.chat}.`],
    EMBED_MISSING:[503,`Ollama didn't list ${cfg.embedding}. Run ollama list and set OLLAMA_EMBEDDING_MODEL in backend/.env to the installed embedding model's exact tag, or install the configured model with ollama pull ${cfg.embedding}.`],
    MODEL_MISSING:[503,'The selected model is unavailable. Check ollama list.'],
    LOCAL_MODEL_REQUIRED:[503,'Select an installed local model. Remote models are disabled.'],
    INDEX_REQUIRED:[503,'Build the local scripture index with npm run rag:index, then restart the app.'],
    CORPUS_REQUIRED:[503,'Import the World English Bible with npm run rag:ingest, then restart the app.'],
    INVALID_GENERATION:[422,'I couldn’t verify the reflection and its sources. Please retry or ask about a specific verse.'],
    INVALID_VECTOR:[503,'The embedding dimensions are incompatible. Check the local model and rebuild the index.'],
    TIMEOUT:[504,'The local runtime took too long. Retry or select the smaller chat model.'],
    BAD_REQUEST:[400,'Send a question of 1–1,000 characters and at most three short history turns.'],
    TOO_LARGE:[413,'The request is too large. Shorten the question or conversation history.'],
    BUSY:[429,'Another local request is active. Please try again shortly.'],
    RATE_LIMIT:[429,'Too many requests. Please wait a minute before trying again.'],
    FORBIDDEN:[403,'Use the approved local app address.'], NOT_FOUND:[404,'Unknown API route.'],
    CONTENT_TYPE:[415,'Send application/json.'],
    PROVIDER_ERROR:[502,'The local model could not complete a reflection. Check Ollama and try again.'],
  }
  const code = error?.name === 'TimeoutError' ? 'TIMEOUT' : Object.hasOwn(codes,error?.message) ? error.message : 'PROVIDER_ERROR'
  const [status,message] = codes[code]
  return {status,code,message}
}
