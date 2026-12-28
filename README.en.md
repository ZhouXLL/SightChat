# SightChat

> Select-to-chat AI assistant · page summaries · Bilibili / YouTube / TED video summarization · local long-term memory · image & voice input · OpenAI, DeepSeek, Kimi, Ollama and more.

SightChat is a Manifest V3 browser extension: select text on any webpage, ask questions, and chat. You supply your own LLM / Embedding keys. There is **no server**: conversations, long-term memories, vectors and the user profile all live in your browser's local storage.

[中文 README](./README.md)

## Features

- **Select-to-ask**: left-click select any text on a page and it is attached as context (never triggers inside inputs / textareas / contenteditable).
- **Isolated conversations**: multiple sessions, each with its **own messages, summary, long-term memories and profile**. Deleting a session deletes all of its memories (single-transaction cascade).
- **Three-layer memory**: last 10 rounds of raw messages + rolling summary; asynchronously extracted long-term memories (vector recall with similarity threshold, time decay and de-duplication); incrementally patched user profile.
- **Streaming + Markdown**: SSE streaming with a strict sanitizing Markdown renderer. While the model is thinking, a rotating playful placeholder (e.g. "the model is flying a kite…") is shown; once the answer starts, only clean content remains.
- **Resizable chat panel**: minimal monochrome UI; hover any edge or corner of the panel and drag to resize, and the size is remembered.
- **Image input**: click the image icon or paste (auto-compressed to 1536px), sent in OpenAI multimodal format; warns when the model's vision support is unknown.
- **Voice input**: click the voice icon to use the browser Web Speech API → text, no LLM involved.
- **One-click page summary**: hover the floating orb and click the top quick-action button to distill the current article into a TL;DR, key points and notable details, with automatic chunking for long pages.
- **Video caption summary**: hover the floating orb and click the top quick-action button to read YouTube / Bilibili (CC and AI captions; Bilibili requires a signed-in session) / TED talks (subtitle tracks are fetched from hls.ted.com, Chinese preferred) / WebVTT captions and produce timestamped chapters you can click to seek directly (no captions = clear notice, no audio upload; Bilibili captions are checked against the video and a mismatched subtitle is rejected with a retry hint).
- **Export**: asks the model to turn the current chat into a structured Markdown document (summary, conclusions, steps) and downloads it.
- **Works in 3 steps**: built-in provider templates; local embedding model (transformers.js) runs inside the browser with no extra key.

## Install

**From a Release (quickest)**

1. Download `sightchat-vX.Y.Z.zip` from [Releases](../../releases) and unzip it.
2. Open `chrome://extensions`, enable Developer mode.
3. Click "Load unpacked" and pick the unzipped folder.

**From source**

```bash
git clone https://github.com/<your-name>/SightChat.git
cd SightChat
npm install
npm run build      # outputs to dist/
```

Load `dist/` as an unpacked extension.

## Quick start

1. The welcome page opens on first install: pick a provider template (OpenAI / DeepSeek / SiliconFlow / Zhipu GLM / Kimi / Ollama / custom), paste your API key, click **Test connection**.
2. **Embedding**: keep the default local model (downloads ~23 MB once, no key needed) or switch to your own Embedding API.
3. Accept the privacy note and click **Finish**.

A floating orb appears on the right edge of web pages: **select any text with the mouse and the chat panel pops up automatically with the selection attached**. Click the orb to open or collapse the panel at any time; press and drag it to move it anywhere (dropping it at the left/right edge docks it, and it half-hides once the pointer leaves). **Hover or keyboard-focus the orb and it stretches into a capsule with quick-action buttons — page summary and video summary above, Settings below** — which disappear again as soon as the pointer leaves. The "auto popup on selection" switch in the panel footer (or in Settings) turns the auto popup off.

> ⚠️ **Load the `dist/` folder** (the root `manifest.json` is build input; the repo root is not a loadable extension). Reload already-open tabs once after installing or rebuilding.

## Permissions

| Permission                                              | Why                                                                                                                                                                        |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `storage`                                               | Store your configuration and preferences (`chrome.storage.local`).                                                                                                         |
| `offscreen`                                             | The local embedding model (ONNX/WASM) needs a DOM context; it cannot run inside the service worker.                                                                        |
| `unlimitedStorage`                                      | Memories, vectors and images live in IndexedDB.                                                                                                                            |
| `contextMenus`                                          | Right-click "Ask SightChat about selection".                                                                                                                               |
| `scripting` + `activeTab`                               | Context-menu clicks inject the content script on demand for tabs opened before the extension; `activeTab` is granted only for the current tab at the moment of that click. |
| `http://*/*`, `https://*/*` (optional host permissions) | Requested dynamically per API origin once you enter a base URL, so the background can forward requests.                                                                    |
| Content script on http/https pages                      | Renders the floating orb and the Shadow DOM panel.                                                                                                                         |

No `tabs`, `webRequest`, `cookies` or `history` permissions are requested.

## No floating orb after installing?

1. **Check the folder**: load `dist/` (or the unzipped Release folder containing `manifest.json`, `background.js`, `content.js`, `assets/`, `ort/`), not the repository root.
2. **Refresh the page**: tabs that were open before the extension was installed/reloaded do not get the content script automatically. Also `chrome://` / `edge://` pages and the browser's extension pages can never be injected — test on a normal website.
3. **Restricted pages**: Chrome Web Store, PDF viewer and `file://` pages (unless "Allow access to file URLs" is enabled) are not injected.
4. **After rebuilding**: click "Reload" on the extension card in `chrome://extensions`, then refresh the web page.
5. Right-click → "Ask SightChat about selection" still works on tabs without a content script: it injects `content.js` on demand via `scripting` + `activeTab`.

## Privacy

SightChat **never collects or uploads your API keys, conversations or memory vectors**. See [PRIVACY.md](./PRIVACY.md) for the full notice. The only outbound network traffic is: the model API you configure, the local embedding model download (HuggingFace or your mirror), and the browser's built-in speech recognition service.

## Development

```bash
npm install
npm run dev         # build (dev mode)
npm run build       # build to dist/
npm run typecheck   # tsc --noEmit
npm run lint        # ESLint
npm run test        # Vitest unit tests
npm run verify      # typecheck + lint + test + build (run before committing)
```

Design document: [docs/SPEC.md](./docs/SPEC.md) (Chinese).

## Contributing

Issues and PRs are welcome. Read [CONTRIBUTING.md](./CONTRIBUTING.md) and make sure `npm run verify` passes.

## License

[MIT](./LICENSE)
