# SightChat

> BYOK (bring-your-own-key) AI chat while you read — Chrome extension with local memory, no backend, your data stays in the browser.

SightChat is a Manifest V3 browser extension: select text on any webpage, ask questions, and chat. You supply your own LLM / Embedding keys. There is **no server**: conversations, long-term memories, vectors and the user profile all live in your browser's local storage.

[中文 README](./README.md)

## Features

- **Select-to-ask**: left-click select any text on a page and it is attached as context (never triggers inside inputs / textareas / contenteditable).
- **Isolated conversations**: multiple sessions, each with its **own messages, summary, long-term memories and profile**. Deleting a session deletes all of its memories (single-transaction cascade).
- **Three-layer memory**: last 10 rounds of raw messages + rolling summary; asynchronously extracted long-term memories (vector recall with similarity threshold, time decay and de-duplication); incrementally patched user profile.
- **Streaming + Markdown**: SSE streaming with a strict sanitizing Markdown renderer. Every answer shows how many memories / tokens were injected.
- **Image input**: paste or upload (auto-compressed to 1536px), sent in OpenAI multimodal format; warns when the model's vision support is unknown.
- **Voice input**: browser Web Speech API → text, no LLM involved.
- **Export**: export the current chat as Markdown; export / import memory backups as JSON.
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

A floating orb appears on the right edge of web pages. Hover to slide it out, click to open the panel.

## Permissions

| Permission                                              | Why                                                                                                     |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `storage`                                               | Store your configuration and preferences (`chrome.storage.local`).                                      |
| `offscreen`                                             | The local embedding model (ONNX/WASM) needs a DOM context; it cannot run inside the service worker.     |
| `unlimitedStorage`                                      | Memories, vectors and images live in IndexedDB.                                                         |
| `contextMenus`                                          | Right-click "Ask SightChat about selection".                                                            |
| `http://*/*`, `https://*/*` (optional host permissions) | Requested dynamically per API origin once you enter a base URL, so the background can forward requests. |
| Content script on http/https pages                      | Renders the floating orb and the Shadow DOM panel.                                                      |

No `tabs`, `webRequest`, `cookies` or `history` permissions are requested.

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
