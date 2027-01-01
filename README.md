# SightChat

> **所见即所问** —— 网页划词 AI 对话 · 整页速读 · 视频字幕总结 · 会话知识点总结导出 Markdown · 本地长期记忆 · 图片与语音输入 · 支持云端与本地多种模型。

SightChat 是一款基于 Manifest V3 的浏览器扩展：**所见即所问**，在任意网页划词、提问、对话。所有大模型与 Embedding 密钥由你自己填写，插件**没有后端服务**，对话、长期记忆、向量和用户画像全部保存在你的浏览器本地。

[English README](./README.en.md)

## 界面预览

<p align="center">
  <img src="docs/images/hero.png" width="900" alt="所见即所问：在网页上选中一段文字后，右上角自动弹出对话面板，输入框带入选区并已填入问题">
</p>
<p align="center"><sub>所见即所问 —— 选中网页文字，面板自动弹出，选区带进输入框</sub></p>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/images/chat.png" width="280" alt="流式对话与 Markdown 渲染"><br>
      <b>流式对话与 Markdown</b><br>
      <sub>围绕选中片段追问，回答按 Markdown 实时渲染</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/images/page-summary.png" width="280" alt="整页速读结果"><br>
      <b>整页速读</b><br>
      <sub>一键概括当前网页：一句话概括、核心要点与依据、关键细节数据、术语背景、行动建议与追问角度</sub>
    </td>
  </tr>
  <tr>
    <td align="center" colspan="2">
      <img src="docs/images/video-summary.png" width="700" alt="视频字幕总结：带字幕的课程视频页面上，面板输出一句话总结、带时间戳的章节概览与关键结论"><br>
      <b>视频字幕总结</b><br>
      <sub>读取视频的完整字幕（YouTube / B 站 / TED / 带字幕的网页视频），输出带时间戳的章节概览，点击时间点直接跳转播放</sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/images/conv-menu.png" width="350" alt="自绘的会话切换下拉菜单"><br>
      <b>多会话隔离与切换</b><br>
      <sub>每个会话拥有独立的消息、摘要与长期记忆</sub>
    </td>
    <td align="center">
      <img src="docs/images/orb-tools.png" width="245" alt="悬浮球悬停展开整页速读、视频总结、设置三个快捷按钮"><br>
      <b>悬浮球快捷工具</b><br>
      <sub>球体可拖动；悬停展开整页速读、视频总结与设置</sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/images/welcome.png" width="390" alt="首次安装的引导页：选择服务商模板并填写 API Key"><br>
      <b>两步引导</b><br>
      <sub>选模板、填 Key、测试连接，再确认记忆向量即可完成</sub>
    </td>
    <td align="center">
      <img src="docs/images/settings.png" width="290" alt="设置页：大模型、高级选项、Embedding 与交互开关"><br>
      <b>设置页</b><br>
      <sub>大模型与高级选项、Embedding、交互开关集中管理</sub>
    </td>
  </tr>
</table>

<sub>截图中的示例文章与对话内容仅用于演示。</sub>

## 功能特性

- **所见即所问**：鼠标左键划选网页文本，自动带入对话上下文（输入框 / 文本域内不误触发）。
- **多会话隔离**：支持多个会话，**每个会话的消息、摘要、长期记忆、用户画像完全独立**；删除会话会同时删除它的全部记忆。
- **三层记忆**：最近 10 轮短期记忆 + 会话摘要；异步抽取的长期记忆（向量检索，带相似度阈值、时间衰减、去重合并）；增量更新的用户画像。
- **流式对话 + Markdown**：SSE 流式输出，白名单过滤渲染 Markdown（防 XSS）；模型思考时显示轮换的趣味过场（如「模型正在放风筝…」），回答完成后只保留干净的正文。
- **可调整对话面板**：黑白灰简约界面，鼠标移到面板任意一条边框或四角即可拖动调整宽高，尺寸自动记住。
- **图片输入**：点击图片图标或直接粘贴（自动压缩到长边 1536），按 OpenAI 多模态格式发送；会自动提示模型是否支持图片。
- **语音输入**：点击语音图标使用浏览器 Web Speech API 语音转文字，不经过大模型。
- **整页速读**：悬停悬浮球，点击上方快捷键即可概括当前网页正文，长文自动分块整理为「一句话概括 + 核心要点（观点与依据）+ 关键细节与数据 + 背景与术语 + 可操作建议 + 追问角度」六个板块。
- **视频字幕总结**：悬停悬浮球，点击上方快捷键即可读取 YouTube / B 站（CC 与 AI 字幕，需登录 B 站）/ TED 演讲（自动从 hls.ted.com 拉取中英文字幕轨，中文优先）/ 带字幕网页视频的完整字幕，输出「一句话总结 + 带时间戳的章节概览（每章一句话要点与展开说明）+ 核心观点与论据 + 关键细节与数据 + 术语与背景 + 结论与行动项」六个板块，点击时间点直接跳转播放（无字幕会明确提示，不录音上传；B 站字幕带一致性校验，遇到接口返回错视频字幕会取消并提示重试）。
- **导出**：让模型把当前会话整理成一份结构化 Markdown 文档（概要、结论与步骤）后下载。
- **两步完成配置**：内置常见服务商模板（OpenAI / DeepSeek / Kimi / Ollama 本地 / 其他自定义 API），引导页从连接大模型到确认记忆向量两步即可开用；本地 Embedding 模型（transformers.js）在浏览器内运行，无需额外 Key。

## 安装

### 方式一：下载 Release（推荐，开箱即用）

1. 打开仓库的 [Releases](../../releases) 页面，下载最新版本 `sightchat-vX.Y.Z.zip` 并解压。
2. 在 Chrome / Edge 地址栏输入 `chrome://extensions`（Edge 为 `edge://extensions`），打开右上角「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择解压后的文件夹。
4. 扩展图标出现在工具栏后，即可进入下一步。

### 方式二：从源码构建

```bash
git clone https://github.com/ZhouXLL/SightChat.git
cd SightChat
npm install
npm run build        # 产物在 dist/
```

然后在 `chrome://extensions` →「加载已解压的扩展程序」选择 `dist/` 目录。

## 快速开始（2 步）

1. 首次安装会自动打开**引导页**（也可以从页面顶部切换栏的「引导」重新进入）：选择服务商模板（OpenAI / DeepSeek / Kimi（Moonshot）/ Ollama（本地）/ 其他模型），粘贴你的 API Key（本地模型可留空），点「测试连接」。
2. **Embedding（记忆向量）**：默认使用本地轻量模型（首次使用自动下载约 23MB，无需 Key）；也可以改成自己的 Embedding API。

确认无误后点「完成」（之后也可以在引导页点「稍后配置」跳过），开始使用。

之后在任意 http/https 网页右侧会出现悬浮球：**用鼠标选中一段文字，对话面板会自动弹出并带入选区**；点击悬浮球可随时打开或收起面板，按住悬浮球可拖到任意位置（拖到左右边缘会自动贴边，鼠标移开后只露出半截，悬停或聚焦时完全展开）。**把鼠标停在悬浮球上或键盘聚焦它时，球体会伸长成胶囊，上方出现「整页速读」「视频总结」、下方出现「设置」三个快捷按钮**，移开鼠标即随球收起。面板底部有「划词自动弹出」开关（也可在设置页调整）。

> ⚠️ **务必加载 `dist/` 目录**（仓库根目录的 `manifest.json` 只是构建源，根目录不是可直接加载的扩展）。安装或重新构建后，**已打开的网页需要刷新一次**，悬浮球和右键菜单才会生效。

## 配置说明

| 配置                    | 说明                                                                                                                                                                                                             |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 接口地址（Base URL）    | OpenAI 兼容地址，例如 `https://api.openai.com/v1`。会自动补全 `/v1/chat/completions`，不用手写完整路径。                                                                                                         |
| API Key                 | 只保存在本机 `chrome.storage.local`，只在后台 service worker 中使用，不会出现在日志或导出文件中。                                                                                                                |
| 模型名称                | 内置常见模型的上下文窗口与图片能力表；未知模型按 8k 保守估算。                                                                                                                                                   |
| 系统提示词              | 可自由修改。                                                                                                                                                                                                     |
| 上下文窗口 / max_tokens | 发送前按「窗口 − max_tokens − 15% 余量」裁剪上下文：先截断划选原文，再丢低相似度记忆，最后丢最旧轮次（始终保留最近 2 轮）。`max_tokens` 默认 4096，填 0 则不下发该参数（沿用服务商默认上限，预算按 4096 预留）。 |
| Embedding（本地）       | transformers.js 在 offscreen 文档中运行；国内网络可在设置里填写镜像 `https://hf-mirror.com`。                                                                                                                    |
| Embedding（API）        | 填接口地址、Key、模型名即可。切换模型后需要重建向量（旧向量按模型隔离，不会被错误比对）。                                                                                                                        |
| 抽取频率                | 默认每 2 轮在后台抽取一次记忆，可关闭或改为手动「整理待处理记忆」。                                                                                                                                              |

## 权限说明

| 权限                                         | 为什么需要                                                                                                                         |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `storage`                                    | 保存你的配置与偏好（`chrome.storage.local`）。                                                                                     |
| `offscreen`                                  | 本地 Embedding 模型（ONNX/WASM）需要页面上下文，不能跑在 service worker 里。                                                       |
| `unlimitedStorage`                           | 长期记忆、向量与图片存在 IndexedDB，需要足够配额。                                                                                 |
| `contextMenus`                               | 右键菜单「用 SightChat 提问所选文本」。                                                                                            |
| `scripting` + `activeTab`                    | 右键菜单点击时若页面尚未注入内容脚本（如安装前就打开的标签页），按需补注入一次；`activeTab` 仅在右键菜单点击的当下授权当前标签页。 |
| `http://*/*` `https://*/*`（可选 host 权限） | 仅在你填写并确认模型接口地址后，按域名动态申请，用于后台转发请求。                                                                 |
| 页面注入（`content.js`）                     | 在 http/https 网页渲染悬浮球与聊天面板（Shadow DOM）。                                                                             |

不申请 `tabs`、`webRequest`、`cookies`、`history` 等任何与功能无关的权限。

## 装好后没看到悬浮球？

按顺序排查：

1. **加载的目录对不对**：必须是 `SightChat/dist`（或 Release 解压后的文件夹，里面应直接有 `manifest.json`、`background.js`、`content.js`、`assets/`、`ort/`），不是仓库根目录。
2. **刷新页面**：扩展安装 / 重载前就已打开的标签页不会自动注入内容脚本，按 `F5` 刷新即可（`chrome://`、`edge://` 扩展管理页等浏览器内置页面始终无法注入，请切到普通网页）。
3. **页面类型**：`chrome://`、`edge://`、Chrome 应用商店、PDF 阅读器等受限页面不会注入；本地 `file://` 页面需要在扩展详情里打开「允许访问文件网址」。
4. **重新加载扩展**：改过代码并重新 `npm run build` 后，要在 `chrome://extensions` 里点该扩展的「重新加载」，再刷新网页。
5. 仍不行时打开 `chrome://extensions` 的「错误」/ `service worker` 控制台查看报错；右键网页的「用 SightChat 提问所选文本」即使内容脚本未就绪也会自动补注入并弹出面板。

## 隐私

**SightChat 不收集、不上传你的 API Key、对话、记忆向量。** 完整说明见 [PRIVACY.md](./PRIVACY.md)。

- 配置在 `chrome.storage.local`；会话、消息、记忆、向量、画像、图片、任务在 IndexedDB（数据库名 `sightchat`）。
- 外部请求只有三类：你配置的模型 API、本地 Embedding 模型下载、浏览器内置语音识别。
- 在扩展管理页清除扩展数据（或移除扩展）会删除全部本地记忆与配置。
- 本地 Embedding 模型首次使用需要从 HuggingFace（或你填写的镜像）下载模型文件。

## 架构与数据流

```
网页（content script · Shadow DOM 面板）
   │  chrome.runtime.connect  Port（流式 delta / meta / done / error / jobs）
   ▼
background service worker（唯一的外部请求出口）
   ├─ IndexedDB（会话 / 消息 / 记忆 / 向量 / 画像 / 附件 / 任务）
   ├─ LLM 流式请求（OpenAI 兼容 SSE）
   ├─ Embedding：API 请求 或 → offscreen document（transformers.js）
   └─ 串行任务队列（记忆抽取 / 增量摘要，写入 jobs 表，SW 重启后恢复）
```

- 记忆按会话隔离：所有表都带 `conversationId`；召回只在当前会话的记忆集合内做暴力余弦检索。
- 删除会话：中止进行中的生成 → 取消任务 → 单事务删除 6 张表 → 启动时孤儿清理兜底。
- MV3 service worker 约 30 秒空闲即被回收：任务先落 IndexedDB 再执行，SW 每次启动都会重扫未完成任务（`src/background/queue.ts`、`src/background/index.ts` 中有注释说明）。

更完整的设计见 [docs/SPEC.md](./docs/SPEC.md)。

## 本地开发

```bash
npm install
npm run dev         # 构建（开发模式）
npm run build       # 构建到 dist/
npm run typecheck   # tsc --noEmit
npm run lint        # ESLint
npm run test        # Vitest 单元测试
npm run verify      # typecheck + lint + test + build（提交前必跑）
npm run zip         # 打包 dist 为 release/sightchat-vX.Y.Z.zip
npm run icons       # 重新生成扩展图标 PNG
```

目录结构：

```
src/
  background/   service worker：RPC、LLM 流式、embedding 代理、串行队列
  content/      Shadow DOM 面板、划词、图片、语音、导出
  offscreen/    本地 transformers.js embedding
  options/      设置 / 引导页面
  memory/       抽取、召回、上下文组装、画像
  storage/      IndexedDB 封装与配置读写
  shared/       类型、协议、URL 规范化、token 估算、Markdown 安全渲染
tests/          单元测试（vitest）
scripts/        构建、打包、图标生成脚本
docs/           设计说明（SPEC.md）与界面截图（images/）
```

## 贡献

欢迎提交 Issue 与 PR。提交前请阅读 [CONTRIBUTING.md](./CONTRIBUTING.md) 并确保 `npm run verify` 通过。

## 安全

发现安全问题时请按 [SECURITY.md](./SECURITY.md) 私下披露，不要直接公开 Issue。

## License

[MIT](./LICENSE)
