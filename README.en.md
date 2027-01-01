# SightChat

> **What you see is what you ask** — select-to-chat AI assistant · page summaries · video caption summaries · chat export to Markdown · local long-term memory · image & voice input · works with cloud and local models.

SightChat is a Manifest V3 browser extension built on one idea: **what you see is what you ask**. Select text on any webpage, ask questions, and chat. You supply your own LLM / Embedding keys. There is **no server**: conversations, long-term memories, vectors and the user profile all live in your browser's local storage.

[中文 README](./README.md)

## Screenshots

<p align="center">
  <img src="docs/images/hero.png" width="900" alt="What you see is what you ask: selecting a paragraph on a web page pops the panel open with the selection attached">
</p>
<p align="center"><sub>What you see is what you ask — select text on any page, the panel pops up with the selection attached</sub></p>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/images/chat.png" width="280" alt="Streaming chat with Markdown rendering"><br>
      <b>Streaming chat + Markdown</b><br>
      <sub>Ask a follow-up about the selection; answers render as Markdown</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/images/page-summary.png" width="280" alt="Page summary result"><br>
      <b>One-click page summary</b><br>
      <sub>TL;DR + key points + notable details for the current page</sub>
    </td>
  </tr>
  <tr>
    <td align="center" colspan="2">
      <img src="docs/images/video-summary.png" width="700" alt="Video caption summary: on a captioned course video page the panel shows a TL;DR, timestamped chapter outline and key takeaway"><br>
      <b>Video caption summary</b><br>
      <sub>Reads the full caption track (YouTube / Bilibili / TED / any page with caption tracks) and produces timestamped chapters you can click to seek</sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/images/conv-menu.png" width="350" alt="Custom conversation dropdown menu"><br>
      <b>Isolated conversations</b><br>
      <sub>Every session keeps its own messages, summary and long-term memory</sub>
    </td>
    <td align="center">
      <img src="docs/images/orb-tools.png" width="245" alt="Hovering the orb expands page summary, video summary and settings buttons"><br>
      <b>Orb quick actions</b><br>
      <sub>Drag the orb anywhere; hover to reveal page summary, video summary and settings</sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/images/welcome.png" width="390" alt="Welcome page: pick a provider template and paste an API key"><br>
      <b>Two-step setup</b><br>
      <sub>Pick a template, paste a key, test the connection, then confirm embeddings</sub>
    </td>
    <td align="center">
      <img src="docs/images/settings.png" width="290" alt="Settings page: LLM, advanced options, embedding and interaction switches"><br>
      <b>Settings</b><br>
      <sub>LLM and advanced options, embeddings and interaction switches in one place</sub>
    </td>
  </tr>
</table>

<sub>The demo article and chat content in the screenshots are for illustration only.</sub>

## Features

- **What you see is what you ask**: left-click select any text on a page and it is attached as context (never triggers inside inputs / textareas / contenteditable).
- **Isolated conversations**: multiple sessions, each with its **own messages, summary, long-term memories and profile**. Deleting a session deletes all of its memories (single-transaction cascade).
- **Three-layer memory**: last 10 rounds of raw messages + rolling summary; asynchronously extracted long-term memories (vector recall with similarity threshold, time decay and de-duplication); incrementally patched user profile.
- **Streaming + Markdown**: SSE streaming with a strict sanitizing Markdown renderer. While the model is thinking, a rotating playful placeholder (e.g. "the model is flying a kite…") is shown; once the answer starts, only clean content remains.
- **Resizable chat panel**: minimal monochrome UI; hover any edge or corner of the panel and drag to resize, and the size is remembered.
- **Image input**: click the image icon or paste (auto-compressed to 1536px), sent in OpenAI multimodal format; warns when the model's vision support is unknown.
- **Voice input**: click the voice icon to use the browser Web Speech API → text, no LLM involved.
- **One-click page summary**: hover the floating orb and click the top quick-action button to distill the current article into six sections — TL;DR, key points with supporting evidence, notable details and figures, background and terms, actionable suggestions, and follow-up questions — with automatic chunking for long pages.
- **Video caption summary**: hover the floating orb and click the top quick-action button to read YouTube / Bilibili (CC and AI captions; Bilibili requires a signed-in session) / TED talks (subtitle tracks are fetched from hls.ted.com, Chinese preferred) / WebVTT captions and produce six sections — TL;DR, timestamped chapter outline (each chapter with a one-line point plus a short elaboration), core claims and arguments, key details and data, terms and background, and conclusions/action items — with timestamps you can click to seek directly (no captions = clear notice, no audio upload; Bilibili captions are checked against the video and a mismatched subtitle is rejected with a retry hint).
- **Export**: asks the model to turn the current chat into a structured Markdown document (summary, conclusions, steps) and downloads it.
- **Two-step setup**: built-in provider templates (OpenAI / DeepSeek / Kimi / Ollama local / custom API); the welcome page walks from connecting the LLM to confirming memory embeddings in two steps; the local embedding model (transformers.js) runs inside the browser with no extra key.

## Install

**From a Release (quickest)**

1. Download `sightchat-vX.Y.Z.zip` from [Releases](../../releases) and unzip it.
2. Open `chrome://extensions`, enable Developer mode.
3. Click "Load unpacked" and pick the unzipped folder.

**From source**

```bash
git clone https://github.com/ZhouXLL/SightChat.git
cd SightChat
npm install
npm run build      # outputs to dist/
```

Load `dist/` as an unpacked extension.

## Quick start

1. The welcome page opens on first install (you can also reopen it from the **Guide** tab in the top bar): pick a provider template (OpenAI / DeepSeek / Kimi (Moonshot) / Ollama (local) / Other), paste your API key (not needed for local models) and click **Test connection**.
2. **Embedding**: keep the default local model (downloads ~23 MB once, no key needed) or switch to your own Embedding API.

Click **Finish** (or **Set up later** to skip) and start using SightChat.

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
