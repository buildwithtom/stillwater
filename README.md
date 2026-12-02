# Stillwater · JesusAI

Stillwater is a local scripture-grounded conversation app with a Jesus-inspired artistic avatar. React and Three.js render the courtyard. A Node backend retrieves World English Bible passages, asks a local Ollama model for a short reflection, and checks the selected sources before displaying or speaking it. Select a reference to read the exact verses.

## Try the checkout offline

Use Node 20.19+ on the 20.x line, or Node 22.12+, with npm. Run these commands from the repository root. The existing checkout has the locked dependencies installed. The six-verse sample comes from the project's original WEB source cards. Sample ingestion explicitly publishes that sample as the active corpus, so use it on a fresh workspace.

```sh
npm test
python3 -B -m unittest discover -s backend/tests -p 'test_*.py'
npm run typecheck
npm run rag:ingest -- --sample
npm run rag:search -- "Explain Eph. 4:32"
npm run rag:status
```

Direct lookup works with only the corpus. Natural-language retrieval needs the matching embedding index, and generated reflections need the chat model. The status command reports the active coverage and model availability. Static safety messages also work when the backend is unavailable.

On a fresh checkout, review the existing package manifest, lockfile, lifecycle scripts and current advisories before authorizing installation. An approved, reproducible install in an empty checkout is `npm ci --ignore-scripts --no-audit --no-fund`. It fetches the locked packages from the npm registry into project-local `node_modules`. Some platforms may require a separately reviewed native build step. The RAG backend adds zero npm packages. It uses the existing TypeScript compiler and Node's HTTP, fetch, crypto and filesystem APIs.

## Prepare local Ollama manually

1. Download the macOS distribution from the official site, verify the signed application with macOS, and check `ollama --version`. The version must support the local chat and batch embedding APIs, structured JSON output, and the local-only switch. Quit any already-running Ollama app before launching the foreground server below. [Official macOS installation](https://docs.ollama.com/macos) · [Local-only mode](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features)
2. In a terminal, start one foreground Ollama process scoped to loopback. The environment applies to this invocation. Check the startup output for local-only mode. If the installed release doesn't support the switch, update it manually before using the app. Leave debug or request-body logging disabled.

   ```sh
   OLLAMA_NO_CLOUD=1 OLLAMA_HOST=127.0.0.1:11434 OLLAMA_NUM_PARALLEL=1 OLLAMA_MAX_LOADED_MODELS=1 ollama serve
   ```

3. After approving the model downloads, use a second terminal. The Ollama registry supplies model weights to Ollama's own model store. Allow roughly 2 GB for the default chat weights and 275 MB for embeddings. The 1.5B alternative is about 1 GB. Sizes depend on the tag and quantization. Pulls disclose connection metadata to the registry. Check the model cards and licence terms. [Qwen 2.5](https://ollama.com/library/qwen2.5) · [Nomic Embed Text](https://ollama.com/library/nomic-embed-text)

   ```sh
   ollama pull qwen2.5:3b
   ollama pull nomic-embed-text
   ollama list
   curl --noproxy '*' http://127.0.0.1:11434/api/tags
   ```

4. Defaults work without an environment file. To customize, create the backend-specific file once, then edit it locally.

   ```sh
   cp -n backend/.env.example backend/.env
   ```

   For a smaller chat model, manually pull `qwen2.5:1.5b` and set `OLLAMA_CHAT_MODEL=qwen2.5:1.5b`. Use plain `KEY=value` entries. Process environment values take precedence. The backend accepts only the supported local providers and loopback endpoint. Downloads and automatic retries are disabled in the application. Retry is a user action. Ollama streams the draft to the backend with a 90-second inference deadline.

## Obtain and ingest the Bible

The initial source is the updated, Protestant 66-book World English Bible, edition ID `engwebp`, public domain. The official USFM ZIP is estimated at 3–8 MB compressed. The extractor caps the archive at 16 MiB, the extracted text at 64 MiB, and each book at 5 MiB. Check the edition and actual size at the publisher before downloading. [Edition, distribution and licence](https://ebible.org/details.php?id=engwebp) · [Official USFM archive](https://ebible.org/Scriptures/engwebp_usfm.zip)

Create the project data directory. After approving the download, save that exact archive as `backend/private/engwebp_usfm.zip`. Use an existing Python 3 for the optional standard-library ZIP staging helper. Alternatively place already-reviewed USFM files directly into `backend/private/usfm/`. The helper stages regular scripture files under controlled names, checks size limits and ZIP integrity, and refuses to overwrite an existing source directory.

```sh
mkdir -p -m 700 backend/private
shasum -a 256 backend/private/engwebp_usfm.zip
python3 scripts/unpack_web.py
npm run rag:ingest
npm run rag:index
npm run rag:search -- "Explain Romans 8:28."
npm run rag:search -- --diagnostics "What did Jesus teach about loving enemies?"
```

Compare the archive hash with the publisher's checksum if one is provided. The importer records SHA-256 for the raw book files and the normalized verse corpus, ingest date, translation, edition, canon, attribution, licence and source URL. A locally computed checksum identifies the input used for the build. Publisher authenticity depends on obtaining the official edition over HTTPS.

The USFM reader handles numbered chapters and verses, wrapped text, poetry, common character and word markup, and footnotes and cross-references. It excludes headings and editorial notes. It preserves Unicode wording and punctuation while normalizing layout whitespace. Unsupported verse bridges or markup stop import. Each canonical record is identified by edition, book, chapter and verse. The importer checks duplicates, record bounds, and the presence of all 1,189 expected chapters across the 66 books before publishing a full import. Additional translations require a reviewed source descriptor, canon mapping and parser fixtures. An arbitrary local file carries no automatic provenance.

## Start and verify the conversation

```sh
npm run dev
```

Open the **Local** URL printed by Vite. The default is **http://127.0.0.1:5173**. When that port is busy, Stillwater uses **http://127.0.0.1:4173**. Use the printed port for both the URL and the Origin header in the chat check below. This one command compiles the backend core and starts Vite and the API in the same foreground process. Ollama runs in its own foreground terminal. Startup reads one immutable corpus/index snapshot. Restart the app after a successful ingest or reindex. Enter submits, and Shift+Enter adds a line. Cancel interrupts retrieval or generation. Retry repeats a failed request using the last completed history. Replay, pause, mute and stop use the existing avatar and speech timing. New reflections use an English voice the browser reports as local. Text remains available on devices without one.

```sh
curl --noproxy '*' http://127.0.0.1:4317/api/health
curl --noproxy '*' http://127.0.0.1:4317/api/rag/status
curl --noproxy '*' -N http://127.0.0.1:5173/api/chat \
  -H 'Origin: http://127.0.0.1:5173' -H 'X-Stillwater: 1' \
  -H 'Content-Type: application/json' --data '{"question":"Explain Romans 8:28.","history":[]}'
npm run rag:evaluate
lsof -nP -iTCP:5173 -iTCP:4173 -iTCP:4317 -iTCP:11434 -sTCP:LISTEN
```

All three listeners should show `127.0.0.1`. In the browser, open a source card, ask “Tell me more”, cancel a new request, and retry. Test a greeting with the index unavailable, and test a clear high-risk statement with Ollama stopped. The latter should immediately show support text without narration. Verify lip movement and pause/resume with a local voice enabled. In the browser network panel, the application should request only its own assets and API.

The evaluation uses eight fixed example questions. On six prompts it checks retrieval and final citations against curated target passages. Other references can also be appropriate. Inspect each printed answer beside its exact evidence. Mark each biblical claim supported, partially supported or unsupported and record any unsupported interpretation, overclaim, or missing context. Repeat on the same model digest, corpus checksum, and settings when tuning retrieval. Citation membership is machine-checked. Semantic support and pastoral quality need human review.

## Retrieval and persistence

| Component | Behavior |
| --- | --- |
| Canonical scripture | `backend/private/corpus.json` holds ordered verses independently of chunk size. |
| Chunks | Five adjacent verses by default, one verse of overlap. Chunks stop at chapter, book and numbering gaps. Source IDs include edition, book, chapter and verse range. |
| Direct lookup | Recognizes book names and common abbreviations, chapter requests and same-chapter verse ranges. Requested verses take priority, followed by adjacent context when it fits. Long chapter requests use bounded excerpts. A missing explicit reference returns a limitation. |
| Hybrid retrieval | Exact cosine search over normalized Float32 vectors, BM25 lexical scores and a configurable relevance floor. Overlapping results are deduplicated and adjacent verses added. Default top K is three with a 3,800-character scripture budget. Development CLI diagnostics show candidate scores. |
| Provider | Ollama `/api/tags` and `/api/show` check installed local identity. `/api/embed` embeds in batches using Nomic search prefixes. `/api/chat` requests a constrained structured response. Model names, context window, batch size and keep-alive are server settings. [Ollama API](https://docs.ollama.com/api/introduction) |
| Index | `index.bin` stores a checksummed Float32 matrix, dimensions, document keys, embedding name and digest, and corpus/chunk signature. Content-addressed batch checkpoints survive interruptions. Existing compatible rows are reused across corpus changes. A single writer lock and atomic rename protect the published snapshot. |
| Generation | The TypeScript orchestration core accepts chat and retriever interfaces. The user message carries separately named history, evidence and question fields. The system prompt stays server-side. History contains at most three bounded turns held by the tab. |
| Citation gate | Only IDs from the current retrieval are accepted. Invalid IDs, recognizable free-written references, quotation markers and malformed drafts are withheld. Text deltas start after validation. The final event carries the exact source records. |
| Safety | Shared deterministic checks run in the tab and backend for common crisis, abuse, medical and spiritual-authority patterns. Immediate support uses location-neutral emergency guidance. |

On an M1, roughly 8,000 chunks × 768 dimensions × 4 bytes is about 24 MiB for vector values. Allow roughly 100–200 MiB for the corpus, index, checkpoints and temporary writes under typical defaults, in addition to the source and model weights. Exact size depends on the import. The index limit is 160 MiB and the checkpoint budget is 256 MiB. Indexing takes one bounded batch at a time. Model inference and context can use several GB of unified memory. On an 8 GB machine start with the smaller chat model, one loaded model, and the default 4,096-token context. Run full indexing separately from interactive chat.

A contiguous exact search at this scale avoids a database server, native vector library or a SQLite extension. It scans the matrix per query and loads it into process memory. The contracts in `backend/core/types.ts` allow replacement of chat, embeddings, vector storage and retrieval without changing the UI. The full corpus and live model performance require benchmarking on the target Mac.

## API and operational security

| Route | Result |
| --- | --- |
| GET `/api/health` | Process liveness. |
| GET `/api/rag/status` | Corpus coverage, index identity, runtime connectivity and configured model availability. |
| POST `/api/chat` | JSON request with `question` and optional `history: [{question, answer}]`. NDJSON stream with `status`, validated `delta`, then `final` or `error`. Final includes `kind`, `answer`, `retrieval` and authoritative `passages`. |

The API checks the Host, an exact browser Origin, fetch metadata, JSON content type, and `X-Stillwater: 1`. Only the loopback development and preview origins are allowed. The browser uses a same-origin proxy and sends no credentials. Requests allow 1,000 question characters, three short history turns and a 20 KiB body. The server admits one chat at a time, 40 requests/minute across the local API and at most 12 connections. Ordinary requests cannot select files, commands, tools, credentials or provider URLs. The transport uses a literal loopback address and rejects redirects. Vite restricts filesystem serving. The frontend uses React text rendering, locally hosted assets and a content security policy.

A pre-stream failure uses an HTTP error with `{code,message}`. After headers have been sent, inspect the terminal NDJSON event. Disconnecting aborts the provider request. Service logs omit conversations. Session history lives in tab memory, and the API has no session database. Indexing and import are local CLI operations. Keep backend settings in `backend/.env` and project data inside `backend/private/`. Keep all credential-bearing configuration out of `VITE_*` variables. The browser bundle is public.

**Remaining risks.** Origin and Host checks protect browser requests but do not authenticate local programs. A compromised local account, browser extension or Ollama daemon can access local data. Keep Ollama's cloud features and verbose logging disabled. Rule-based safeguards can miss indirect language or interrupt benign conversations. Model output can still contain unsupported interpretations or unsafe advice. The system checks source membership and rejects common citation errors, but meaning and intent cannot be fully validated by pattern matching. Similarity thresholds require evaluation against the chosen edition and models. Do not change installed model tags while a request or indexing run is active.

## Troubleshooting and reversible cleanup

- **Runtime unavailable or model missing.** Check `ollama list`, the local tags endpoint and `npm run rag:status`. A greeting needs only the chat model. For direct references select a verse present in the active corpus. A six-verse sample does not cover Psalm 23 or Romans 8:28.
- **Index unavailable or stale.** Run `npm run rag:index` and restart the dev process. Repeat after changing embedding models, chunk settings, or corpus data. Interrupted runs reuse verified checkpoints. For a stale `backend/private/writer.lock`, stop the app and confirm the PID in the lock is no longer indexing or ingesting before moving the lock aside. Inspect any failed staging directory before moving it.
- **Citation verification failed.** The model may have emitted a free-written verse reference, an unknown ID, quoted text or malformed JSON. Retry with a specific passage. Inspect evidence privately with `npm run rag:search`. The app never substitutes an unrelated verse.
- **403 or failed connection.** Use the exact `127.0.0.1` URL printed at startup. Start the backend alongside preview with `npm run backend` in a separate terminal. Dev startup requires port 4317 and either 5173 or 4173. Close the intended process yourself or inspect it with `lsof`.
- **Slow generation.** Use the 1.5B model, close other model workloads, and keep one inference active. Ollama may release a model after the configured keep-alive interval. `ollama ps` shows loaded models.
- **Shutdown.** Press Ctrl+C in the project and Ollama terminals. End an explicitly loaded model with `ollama stop qwen2.5:3b` if needed. The app installs no background service.
- **Rebuild from scratch.** With writers and servers stopped, create a new backup directory inside `backend/private/`, move `index.bin` and `cache/` there if present, then run `npm run rag:index`. Keep `corpus.json` and the source dataset for rebuilding. Restore the backup to roll back. To retire all generated data, inspect `backend/private/` and move that directory to Trash manually. The next normal startup reports a missing corpus.
- **Model removal.** Run `ollama list` first. If you explicitly want to remove these shared Ollama models, use `ollama rm qwen2.5:3b` and `ollama rm nomic-embed-text`. Other projects using those tags will need them again. No cleanup command runs automatically.

## Deployment boundary

`npm run build` typechecks the UI, compiles the core to `backend/runtime/`, and builds the static frontend into `dist/`. Serve only that frontend directory on a Cloudflare-compatible static host. Package the Node runner with `scripts/local.mjs`, `backend/` (including compiled runtime), the shared `src/reflection/safety.mjs`, and the root ESM package manifest. Provision the verified corpus/index separately. Route same-origin `/api/` to an independently deployed backend. The current backend runner intentionally supports local loopback only. A public deployment needs explicitly configured production origins and host validation, TLS, authentication, per-user and shared quotas, proxy streaming/timeouts, minimal log retention, service-level resource controls and an operational abuse response. Do not point a hosted frontend at a user's local Ollama.

A future cloud adapter implements the same server-side generation and embedding contracts and is enabled by an explicit policy change, server credentials and consent to transmit the required data. The current build rejects unsupported provider selections. Keep model-specific vector indexes separate. Hosting or cloud-provider changes require a separate deployment decision.

## Install a professionally rigged character

1. Place a licensed, self-contained GLB at `public/models/avatar.glb`. A local GLTF also works if all of its buffers and textures are shipped alongside it. Use an uncompressed export with standard glTF materials and embedded textures where possible. Draco and Meshopt decoders are disabled to keep asset loading self-contained.
2. Create `.env.local`, set the model path, then restart the dev server or rebuild.

   ```dotenv
   VITE_AVATAR_URL=models/avatar.glb
   VITE_AVATAR_SCALE=1
   VITE_AVATAR_OFFSET_Y=0
   ```

3. Export with +Y up and the character facing +Z. The frame looks at roughly Y=1.36 and the stand-in’s eyes are around Y=1.7. Tune scale and vertical offset to bring the eyes into the same area. The courtyard and camera live in [CourtyardScene.tsx](src/scene/CourtyardScene.tsx). Model binding lives in [ModelAvatar.tsx](src/scene/ModelAvatar.tsx).
4. Use common facial target names such as `jawOpen`, `viseme_aa`, `viseme_EE`, `viseme_ou`, `viseme_PP`, `eyeBlinkLeft`, and `eyeBlinkRight`. The loader normalizes names and supports common aliases. A `Jaw` bone can drive opening when an open-mouth target is absent. A `Head` bone can receive procedural gestures.
5. Optionally export looping clips named `Idle`, `Listening`, `Thinking`, and `Speaking`. Keep speech and blink morph weights out of the clips if you want Stillwater to drive them at runtime. Check the result with reduced motion, muted playback, and a spoken reflection. A model-load failure returns to the bundled stand-in.

## Assets and licenses

| Asset | Source and terms |
| --- | --- |
| Courtyard still and portrait surface texture | Original generated artwork created for this prototype. The same local WebP supplies the still and the projected texture. |
| Geometry, stone, bark, clay textures, and Stillwater mark | Created for this project. |
| Baskervville and IBM Plex Sans | Self-hosted Fontsource variable fonts, SIL Open Font License 1.1. [Baskervville notice](public/licenses/baskervville.txt) and [IBM Plex Sans notice](public/licenses/ibm-plex-sans.txt). |
| Bundled narration | Generated locally with the [Kokoro-82M model and its stock `am_michael` voice](https://huggingface.co/hexgrad/Kokoro-82M), Apache 2.0. [License notice](public/licenses/kokoro.txt). |
| English pronunciations | A local subset of the [CMU Pronouncing Dictionary](https://github.com/cmusphinx/cmudict), with two added biblical book names and expanded numbers. [Carnegie Mellon University license](public/licenses/cmudict.txt). |
| Lucide interface icons | ISC and included upstream notices. [License](public/licenses/lucide.txt). |
| Scripture | World English Bible, updated 66-book edition, public domain. [Edition and license](https://ebible.org/engwebp/). |


The original six source cards supply the offline WEB excerpt fixture. Bundled recordings and their local rendering script remain available for the original written reflections. Live reflections use the existing speech and mouth-animation pipeline.
