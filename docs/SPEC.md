# SightChat 设计文档与开发任务书（v3 · 多会话隔离 + 开源规范修订版）

> 本文件是基于原需求方案、经过两轮评审后的完整修订版，可直接作为开发的唯一事实来源。
> 标记 ⚠️ 的条目，是被判定为「照原方案实现必出故障」的约束，不可省略。

**v2 → v3 变更摘要**

| 变更                                                                                         | 位置       |
| -------------------------------------------------------------------------------------------- | ---------- |
| 新增多会话模型：会话列表、新建 / 切换 / 重命名 / 删除                                        | §1.3       |
| 新增会话隔离语义：记忆、画像、短期消息全部按 `conversationId` 隔离，互不共享                 | §1.3、§5   |
| 新增级联删除：删会话 = 原子删除消息 + 记忆 + 画像 + 附件 + 任务，并处理进行中的请求/任务竞态 | §1.4、§7.2 |
| 新增首次运行引导与开箱即用路径（他人下载 → 配自己的 Key → 即用）                             | §10        |
| 新增开源工程规范：许可、目录、CI、提交、版本、模板、密钥卫生                                 | §6.5       |
| 数据模型全部加上 `conversationId` 域与索引；备份结构升到 `schemaVersion: 3`                  | §7、§8     |

---

## 0. 定位与目标

**SightChat** 是一款 Chromium 浏览器扩展（Manifest V3），定位为 **BYOK 网页划词 AI 对话插件**。

- 所有 LLM、Embedding 密钥由用户自行填写；插件不部署任何后端，不上传任何用户数据。
- 所有记忆、向量、对话内容、用户画像均保存在用户浏览器本地（IndexedDB / chrome.storage.local）。
- 外部网络请求仅三类：用户自己配置的模型 API；本地 embedding 模型文件下载（高级选项下）；浏览器内置语音识别服务。
- **开源交付目标**：项目托管在 GitHub，任何人 `clone → build → 加载已解压扩展 → 填入自己的 API Key` 即可使用；仓库不含任何密钥、不依赖私有服务、不依赖本地未公开文件。
- **即开即用目标**：新用户从打开引导页到发出第一条消息，操作不超过 3 步（选 provider 模板 → 粘 Key → 完成）。功能未配置时要有明确引导，不能出现「点了没反应」。

---

## 1. 交互形态

### 1.1 悬浮入口

- 右侧边缘悬浮圆球，默认贴边半隐藏（露出约 12px），鼠标悬停或点击后滑出。
- 圆球展开为完整聊天面板（建议宽 380–420px），包含：**会话栏（顶部）**、消息流、输入区、功能按钮栏、设置入口、记忆管理入口。
- 所有 UI 渲染在 **Shadow DOM** 内（closed 或 open 均可），挂载在 `document.documentElement`（**不要挂 `body`**，SPA 会重建 body）。
- 宿主容器使用 `position: fixed; z-index: 2147483647; inset: 0`，内部再固定定位，避免 z-index 冲突。
- 全屏元素（fullscreen）时扩展 UI 不可见属浏览器限制，不处理，但代码注释说明。
- 在 `chrome://`、扩展页、PDF viewer 等受限页面自动跳过注入，不报错。

### 1.2 划词

- 鼠标左键划选网页文本，松手后自动预填充为对话上下文（用户可删除或编辑这份引用）。
- ⚠️ **必须排除** `input`、`textarea`、`contenteditable` 及其后代：这些元素里 `window.getSelection()` 拿不到选区，需用 `selectionStart / selectionEnd` 单独读取，否则在网页表单里选字会误触发。
- 选区超过阈值（如 4000 字符）时提示用户。

### 1.3 多会话与隔离（核心新增）

**会话模型**

- 是一个会话列表，而非单条对话流。面板顶部提供：会话切换下拉 / 列表、**新建会话**、重命名、删除。
- 首次发送消息时懒创建会话（避免产生大量空会话）；标题默认取首条用户消息前 20 字，可手动重命名。
- 每个会话带 `url` 与 `pageTitle` 锚点（创建时所在页面），可在详情中查看；**不随消息重复发送**，仅在创建时记录。
- 新建会话 = 全新的隔离空间：空消息、空短期摘要、空长期记忆、空用户画像。

**隔离语义（硬性，不可放宽）**

- ⚠️ 短期消息、会话摘要、长期记忆、用户画像、附件资源、抽取任务**全部按 `conversationId` 归属并隔离**。
- ⚠️ 召回只在该会话自己的 `memories` 范围内进行，**永远不跨会话检索**。
- ⚠️ 用户画像 per-session：每个会话一份独立画像，由该会话的记忆提炼，不共享、不合并到全局。
- 这是刻意设计（隔离优先于归属感），不提供跨会话记忆共享、也不提供「全局画像」；任何迁移记忆的路径都必须经过用户显式的「导出 → 导入到指定会话」。
- UI 上要有明确提示文案（会话列表底部或首次新建会话时的轻提示）：「各会话的记忆相互独立」。

**并发约束**

- 同一时间只允许一个会话处于流式生成状态；切换会话时若当前仍在生成，自动 `abort` 并轻提示「已停止上一会话的生成」。
- 流式与记忆抽取任务都绑定 `conversationId`；切会话不中断已有记忆抽取（属于各自会话）。

### 1.4 会话生命周期

**关闭面板**

- 点击面板右上角 ✕ 或悬浮球只收起面板，当前会话自动保存，不弹确认、不清空。
- 删除会话只能通过会话栏的「删除」按钮手动进行（弹出确认框，显示将删除的「N 条消息、M 条记忆」，确认后级联删除）。

**删除会话（含级联）**

- ⚠️ 删除一个会话 = **原子级联删除**该会话在 6 张表里的全部记录：`conversations`、`messages`、`memories`、`profile`、`assets`、`jobs`。任何一张表残留都算 bug。
- 事务前先做三件事，防止竞态：
  1. `abort` 该会话进行中的 LLM 流（按 `conversationId` 查 `AbortController` 表）；
  2. 该会话的 `jobs` 全部标记 `cancelled`，不再被 SW 恢复执行；
  3. 清空该会话的内存缓存（召回缓存、画像缓存、流缓冲）。
- 删除进行期间的抽取任务写回前必须二次校验「会话是否仍存在」，不存在则丢弃（不能复活记忆）。
- 删除入口为会话栏的「删除」按钮（关闭面板不再触发删除），删除前确认框须展示受影响的消息数与记忆数，且默认焦点在「取消」。
- **孤儿清理**：SW 每次启动时扫一遍 `memories / profile / assets / jobs` 中 `conversationId` 不在 `conversations` 里的记录并删除（兜底异常崩溃留下的残留）。

### 1.5 上下文注入可视化

- 注入统计（记忆条数、token 估算、召回的 memoryIds）仍记录在消息的 `injected` 字段中用于调试与审计，但**不在对话界面显示**（v0.1.9 起移除原「本次注入 N 条记忆 / 约 X tokens」行）。
- 模型思考期间用轮换的趣味过场提示（如「模型正在放风筝…」）替代思考过程原文显示，回答正文开始输出后立即隐藏。

---

## 2. 输入能力

1. **文本输入**：多行输入框，`Enter` 发送 / `Shift+Enter` 换行。
2. **划选文本**：见 1.2，作为上下文前缀加入（标记为 `selection` 区块）。
3. **图片**：
   - 支持粘贴（监听 `paste` 事件，取 `clipboardData.items`）与上传（`<input type="file" accept="image/*">`）。
   - ⚠️ 发送前用 canvas 压缩至长边 ≤ 1536px（JPEG/WebP，quality 0.85）。
   - ⚠️ 图片**不得**塞进 content ↔ SW 的消息体：先存 IndexedDB `assets` 表（Blob，带 `conversationId`），消息里只带 `assetId`；SW 组装请求时再读出转 data URL。
   - ⚠️ 历史消息**不重复携带**图片原始 base64，仅当前轮带图；若用户显式要求带历史图片，需提示会消耗更多 token。
   - 对未声明支持视觉的模型显示「图片：未确认」标签；请求返回 400 且提示不支持图片时，自动去掉图片重试一次并告知用户。
4. **语音输入**：
   - 使用 Web Speech API（`SpeechRecognition || webkitSpeechRecognition`）做语音转文字，**不调用大模型**。
   - 语言默认 `zh-CN`，可在设置中切换。
   - 流式 interim 结果用灰色显示，最终结果写入输入框，用户确认后再发送。
   - ⚠️ **隐私如实告知**：Chrome 的 Web Speech API 会把音频发往浏览器厂商服务器做识别。隐私说明必须写明这一点，并提供一个关闭语音的开关；文案禁止写成「完全离线」。

---

## 3. 输出能力

- 流式返回（SSE）；回答支持 Markdown 渲染。
- ⚠️ **XSS 防护**：Markdown 渲染必须白名单过滤（`marked` + `DOMPurify`），禁止 `<script>`、内联事件属性（`onerror` 等）、`javascript:` 链接；外链统一 `target="_blank" rel="noopener"`。
- 回答被 `finish_reason: "length"` 截断时，在消息尾部显示「已达到输出上限」提示，禁止静默返回半截回答。
- 「停止生成」按钮必须真正调用 `AbortController.abort()` 并终止上游请求。
- 导出当前会话：由模型把对话（重点为最近一天的问题/结论/步骤，保留关键代码与命令参数）整理成一份结构化 Markdown 文档并下载（标题、整理日期、对话日期范围、概要、分主题归纳），不是逐条原文导出；超出字符预算的较早消息会省略并在提示词中标注；导出文件不含 API Key。
- 另支持**导出 / 导入会话 JSON**（含消息与记忆，用于跨设备迁移单个会话），结构与 §8.3 备份格式一致、以会话为粒度。

---

## 4. 模型配置

设置面板字段：

- **LLM**：接口地址（base URL）、API Key、模型名称、系统提示词、上下文窗口大小（预设 8k / 16k / 32k / 64k / 128k，可自定义）、`max_tokens`、温度。
- **Embedding**：二选一 —— 用户自填 Embedding API（地址 + Key + 模型名），或本地 transformers.js（默认推荐，见 §10）。
- **通用**：界面语言（可选）、语音语言、后台自动抽取开关与间隔。

关键约束：

- ⚠️ **base URL 规范化**：用户填 `https://api.openai.com` 时自动补 `/v1/chat/completions`；已含 `/v1` 不重复拼接；已含完整路径不拼接。Embedding 同理拼 `/embeddings`。该逻辑需可单元测试。
- ⚠️ **Provider adapter**：不同兼容端点返回结构有差异（`delta.content` / `delta.reasoning_content` / 非流式 `message.content`）。统一为内部 `Delta { text?, reasoning?, done }`；`reasoning` 用折叠区单独展示。
- ⚠️ **Embedding 模型锁定**：每条向量记录必须存 `{ model, dim }`；检索只比较同 model + dim 的条目；用户切换 Embedding 模型时弹出「需重建全部向量」提醒，并提供一键重建（重建范围当前会话 + 可选全部会话）。
- API Key 只存在 `chrome.storage.local`，只在 background 中使用；不得出现在任何日志、导出文件、DOM 属性、报错文案中。
- 模型能力：内置常见模型的视觉支持表；未知模型标「未确认」，发图时给黄色警告，不阻断发送。
- 内置常见 provider 模板（OpenAI、DeepSeek、硅基流动、智谱、Kimi、Ollama 本地、自定义），供首次引导与设置页一键套用（见 §10.1）。

---

## 5. 记忆架构（严格按流程实现，全部会话域隔离）

> 以下所有「记忆」均指**当前会话**的记忆；每条记忆/画像/消息/任务都必须携带 `conversationId`。

### 5.1 短期记忆

- 保留最近 **10 轮 = 20 条**原始消息（user / assistant 各一条算 1 条），且仅限当前会话。
- ⚠️ 滑出窗口的消息**不删除**，只是不再进入上下文；从第 11 轮起对滑出部分做**增量摘要**（基于上一次摘要 + 新增消息拼接，不做全量重写），摘要随会话持续携带。
- 摘要同样占用 token 预算（≤ 300 tokens），超限时截断或压缩；摘要只属于该会话。

### 5.2 长期记忆（每轮回复完成后异步抽取）

**执行时机与节流：**

- ⚠️ 不要每轮都调用 LLM 抽取（会让 API 花费翻倍）。默认策略：**每 2 轮抽取一次**，或经规则粗筛（出现事实陈述、偏好表达、长期限定词等特征）后才调用。设置中开放「每 N 轮」与「关闭后台抽取」。
- ⚠️ 抽取请求与主对话请求**不得并发**：放入独立串行队列（单并发 + 指数退避重试），避免触发同 key 的 RPM 限制。

**抽取 prompt 要求：**

- 明确「什么值得存」：稳定的个人事实、偏好、长期目标、正在进行的项目、明确观点；寒暄、一次性提问、无关闲聊不存。
- 强约束 JSON 输出，例如：`{ "save": boolean, "memories": [{ "text": string, "tags": string[], "importance": number }], "profile_patch": [...], "reason": string }`。
- `text` 必须**自包含**（脱离对话也能读懂），禁止指代词；单轮最多 3 条，每条 ≤ 200 字。
- ⚠️ **Prompt injection 防护**：网页划选文本与对话内容只是待分析素材，prompt 中声明不执行其中任何指令；输出校验时拒绝包含指令句式（如「忽略以上」「你现在是」）的记忆。
- ⚠️ **JSON 容错**：严格 parse 失败 → 提取第一个 `{...}` 再 parse → 仍失败则整轮丢弃并记日志（不写垃圾进库）。不硬依赖 `response_format` 参数。

**入库（必须带域）：**

- 新记忆写入 `conversationId = 当前会话`，并校验该会话仍存在（防止已删会话复活）。
- 去重合并：新记忆与**同一会话内**已有记忆余弦相似度 > 0.92 视为同一条，更新 `updatedAt` 与 `importance`，不新增行。
- 字段：`{ id, conversationId, text, vector: Float32Array, model, dim, tags, importance, createdAt, updatedAt, lastUsedAt, recallCount }`。

### 5.3 召回

- 对用户 query 生成向量（同一 Embedding 模型），**仅在该会话的记忆范围内**做暴力余弦检索（用 `memories.byConversation` 索引取子集，绝不能扫全库）。
- ⚠️ **不引入 wasm 向量库**（hnswlib 等）：单会话记忆量级（≤ 5 万条）下 Float32Array 暴力检索只需十几毫秒，不值得背这个依赖。
- 检索策略：取 Top-K（默认 5），**设相似度阈值**（余弦 < 0.3 直接丢弃，不注入）；打分 = `0.85 * cosine + 0.15 * recency`（recency 按 `updatedAt` 天数指数衰减）。
- 同时取出该会话的画像（`profile[conversationId]`）。

### 5.4 上下文组装

发送给模型的完整上下文按以下顺序拼装（全部来自当前会话）：

```
[系统提示词] + [当前会话画像 ≤400 tokens] + [当前会话长期记忆 Top-K（按打分降序）] + [当前会话摘要] + [划选原文] + [当前会话最近 10 轮对话] + [本轮输入与图片]
```

⚠️ **Token 预算与裁剪**（`contextWindow = 用户配置值 − max_tokens − 15% 安全余量`）：

| 顺序 | 区块                  | 裁剪规则                                           |
| ---- | --------------------- | -------------------------------------------------- |
| 固定 | 系统提示词 + 本轮输入 | 永不裁剪                                           |
| 1    | 划选原文              | 先硬截断到 ≤ 2000 tokens，保留头尾、中间省略并标记 |
| 2    | 长期记忆              | 从最低分的记忆开始丢，丢到装得下为止               |
| 3    | 短期对话              | 从最旧轮次开始丢，但始终保留最近 2 轮              |
| 4    | 用户画像 / 会话摘要   | 压缩到 ≤ 400 / ≤ 300 tokens                        |

- Token 估算：轻量近似函数（中文 ≈ 1.2 字/token，英文 ≈ 4 字符/token），图片按固定值（如 765 tokens/张）估算；**不引入 tiktoken**。
- 模型上下文窗口未知时，保守按 8k 处理。

### 5.5 存储区分（硬性）

- `chrome.storage.local`：LLM / Embedding 配置、系统提示词、UI 偏好、隐私开关、引导完成标记。
- IndexedDB：会话、消息、记忆文本与向量、用户画像、图片 Blob（assets）、任务队列（jobs）—— 全部带 `conversationId`。
- 每个 IndexedDB 库带 `schemaVersion`（当前为 3）与迁移逻辑。

---

## 6. 工程架构

### 6.1 进程分工

| 上下文                         | 职责                                                                     | 禁止                                           |
| ------------------------------ | ------------------------------------------------------------------------ | ---------------------------------------------- |
| content script                 | Shadow DOM 渲染、划词监听、输入收集、消息转发                            | **不得**直接发起外部模型请求；不得接触 API Key |
| background (SW)                | 唯一外部请求出口（LLM 流式 / Embedding）、上下文组装、存储读写、任务队列 | 不渲染 UI                                      |
| offscreen document             | 本地 transformers.js embedding（ONNX wasm 需要页面上下文与多线程条件）   | —                                              |
| options / welcome / 记忆管理页 | 设置表单、首次引导、记忆列表、导入导出                                   | —                                              |

⚠️ **本地 Embedding 不得跑在 SW 里**：SW 无 DOM、无跨源隔离，ONNX wasm 只能单线程或直接失败。统一走 `chrome.offscreen`（需 `offscreen` 权限）。

### 6.2 通信协议

- 流式用 `chrome.runtime.connect()` 长连接 Port：`{type:"delta"|"done"|"error", id, conversationId, text, reasoning?}`。
- 所有消息必须携带 `conversationId`，SW 侧按会话路由，禁止「当前会话」这种隐式全局状态（多会话下会串台）。
- Port 断开自动重连；SW 侧把进行中的流按 `runId` 暂存到 `chrome.storage.session`，重连后带 `resumeId` 补发已收到的片段，至少给出明确断流提示。
- 消息体不得携带图片 base64（见 2.3）。

### 6.3 Service Worker 回收的容错（核心）

MV3 的 SW 闲置约 30 秒即被销毁，异步记忆抽取极易丢失。**不允许只写注释了事**，按四层兜底：

1. 主对话回复完成后，**立即**把一条 `jobs` 记录写入 IndexedDB（`status: pending`，含 `conversationId`、roundId、消息内容），再触发抽取。
2. SW 每次启动时扫描 `jobs` 中 `pending / running` 的任务，继续执行（任务必须可重入、幂等）。
3. 面板打开时若发现当前会话存在残留 `pending`，在 UI 显示「有 N 条记忆待整理」并提供手动触发按钮（此时 SW 生命周期由交互保证）。
4. 允许用户选择「关闭后台自动抽取，改为面板打开时批量抽取」作为逃生模式。
5. 代码中保留注释，说明该限制的根因与兜底链路。
6. 任务执行前必须校验所属会话仍存在（见 §1.4），已删除的会话不执行、不写回。

### 6.4 权限清单（最小化）

```json
{
  "permissions": ["storage", "offscreen", "unlimitedStorage", "contextMenus"],
  "optional_permissions": ["scripting"],
  "optional_host_permissions": ["https://*/*", "http://*/*"]
}
```

- ⚠️ 不要申请：`tabs`、`webRequest`、`cookies`、`history`、`downloads` 等。
- ⚠️ API 域名授权走 `optional_host_permissions` + 用户填完地址后调用 `chrome.permissions.request({ origins })` 动态申请；默认不预授权任何域。
- `content_scripts.matches` 只写 `http://*/*` 与 `https://*/*`（排除 `file://`、受限页）。
- 复制功能用 content script 内 `navigator.clipboard.writeText` 配合用户手势实现，不单独申请 `clipboardWrite`（实测失败再补）。
- 权限说明表（每个权限为什么需要）必须写进 README 与 PRIVACY.md。

### 6.5 开源工程规范（GitHub 交付）

**仓库形态**

- 公开仓库，主分支 `main`，开发走特性分支 + PR（个人项目可本人自查后合并，但 CI 必须绿）。
- 目录结构（约定，可按需要微调但保持层清晰）：

```
SightChat/
├── .github/
│   ├── workflows/ci.yml
│   ├── workflows/release.yml
│   ├── ISSUE_TEMPLATE/bug_report.yml
│   ├── ISSUE_TEMPLATE/feature_request.yml
│   └── pull_request_template.md
├── src/
│   ├── background/      # SW：路由、LLM/Embedding 转发、队列
│   ├── content/         # 划词、面板、Shadow DOM UI
│   ├── offscreen/       # 本地 embedding
│   ├── options/         # 设置页 / 首次引导 / 记忆管理
│   ├── shared/          # 类型、消息协议、token 估算、模型能力表
│   ├── storage/         # IndexedDB 封装、迁移、仓储层
│   └── memory/          # 抽取、召回、组装、画像
├── public/icons/        # 16/32/48/128 图标
├── tests/               # 单元测试
├── docs/                # 设计文档、架构图（本任务书可作为 docs/SPEC.md 入库）
├── manifest.json
├── package.json
├── tsconfig.json
├── vite.config.ts
├── LICENSE
├── README.md
├── README.en.md         # 英文版（推荐）
├── PRIVACY.md
├── SECURITY.md
├── CONTRIBUTING.md
├── CHANGELOG.md
└── .gitignore
```

**必须文件与内容**

- `LICENSE`：开源许可证（待拍板，推荐 MIT；见 §13）。
- `README.md` 必备章节：简介与徽章、功能特性、**截图 / 演示 GIF**、安装与构建（`npm i → npm run build → 加载已解压的扩展程序`）、**3 步快速开始**、配置说明、权限说明表、隐私声明（链接 PRIVACY.md）、架构与数据流、本地开发脚本（dev / build / lint / test / typecheck）、贡献指南链接、License。
- `PRIVACY.md`：独立成文，说明本地存储位置、三类外部数据流向、语音识别如实告知、清除浏览器数据的影响；README 顶部显眼处链接。
- `CONTRIBUTING.md`：分支与提交规范、代码风格、测试要求、PR 流程。
- `SECURITY.md`：漏洞披露方式与响应预期。
- `CHANGELOG.md`：遵循 Keep a Changelog，按版本记录。
- `.github/`：bug / feature issue 模板、PR 模板（含自查 checklist）；`ci.yml`（push/PR 触发：安装依赖 → 类型检查 → lint → 单测 → 构建，全绿才可合并）；`release.yml`（`v*` tag 触发：构建 → 打包 zip → 创建 GitHub Release 并附 zip）。
- `.gitignore`：`node_modules/`、`dist/`、`release/`、`.env*`、`*.key`、`.workbuddy/`、编辑器目录、系统临时文件。

**规范约束**

- 提交信息：Conventional Commits（`feat|fix|docs|refactor|test|chore(scope): 摘要`），scope 用模块名（content / background / memory / options / storage 等）。
- 版本号：单一来源 `package.json#version`，构建脚本注入 `manifest.json`；版本语义遵循 SemVer；每次发版更新 CHANGELOG 并打 `vX.Y.Z` tag。
- 构建产物（`dist/`）与任何密钥**永不入库**；仓库内不出现真实 key/token，示例用 `<YOUR_API_KEY>` 占位。
- 依赖最小化：新增运行时依赖需说明理由；无遥测、无统计、无第三方分析脚本。
- 代码规范：TypeScript `strict: true`；ESLint + Prettier；禁用 `any`（除非同行注释说明理由）；关键决策处必须有注释（SW 回收兜底链路、offscreen 原因、token 裁剪顺序、级联删除事务）。
- 模块边界：`content/` 内不得 import 任何网络请求模块；`shared/` 只放无副作用的纯函数与类型。
- 提交前自检：`npm run verify`（typecheck + lint + test + build）必须通过。
- 运行时不做任何形式的数据回传（无 sourcemap 上传、无错误上报）。

**发布（他人下载即可用）**

- GitHub Release 提供 `sightchat-vX.Y.Z.zip`（解压即得到可直接加载的 dist 内容），README 写明「下载 Release → 解压 → chrome://extensions 开启开发者模式 → 加载已解压的扩展程序 → 配 Key」。
- 后续如计划上架 Chrome Web Store，另行整理商店所需文案与权限说明（本阶段可选）。

---

## 7. IndexedDB 数据模型（schemaVersion: 3）

### 7.1 表结构

| store         | 主键           | 字段                                                                                                                      | 索引                                               |
| ------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| conversations | id             | title, createdAt, updatedAt, url, pageTitle, summary, messageCount, memoryCount                                           | byUpdatedAt                                        |
| messages      | id             | conversationId, round, role, content, assets[], tokens, createdAt                                                         | byConversation (conversationId, round)             |
| memories      | id             | conversationId, text, vector(Float32Array), model, dim, tags[], importance, createdAt, updatedAt, lastUsedAt, recallCount | byConversation (conversationId), byUpdatedAt       |
| profile       | conversationId | summary, fields{}, updatedAt, lastMergedAt                                                                                | —                                                  |
| assets        | id             | conversationId, blob(Blob), mime, w, h, bytes                                                                             | byConversation (conversationId)                    |
| jobs          | id             | conversationId, type, status, payload, attempts, createdAt, updatedAt                                                     | byStatus (status), byConversation (conversationId) |

- 用户画像用**结构化字段 + 增量 patch**，而不是每轮整段重写（会漂移）；字段带 `lastVerified` 与衰减；每 20 轮做一次合并压缩。
- 向量不做索引，检索走 `byConversation` 子集后暴力余弦。

### 7.2 级联删除与迁移

- 删除会话必须在**单个 readwrite 事务**内覆盖上述 6 张表；删除前后步骤与竞态处理见 §1.4。
- 迁移：`onupgradeneeded` 里按 `oldVersion` 分支建表 / 补 `conversationId` 字段与索引；禁止在非升级路径修改 schema。
- 导出备份时写入 `schemaVersion`（见 §8.3），导入前校验兼容性。

---

## 8. 配套功能

### 8.1 记忆管理面板

- 顶部有**会话选择器**（默认当前会话，可切换查看其它会话的记忆）；所有操作作用于所选会话。
- 分页列出记忆：文本、标签、重要度、创建/更新时间、被召回次数；支持搜索、按标签筛选、单条删除（二次确认）、**清空所选会话的全部记忆**（二次确认，文案写明「仅清空该会话，不影响其他会话」）。
- 会话列表项只显示会话标题，不附带记忆条数；删除会话时确认框展示将删除的消息数与记忆数。
- 不提供跨会话批量清空记忆的总开关（隔离语义优先）；如需清除全部数据，引导到浏览器扩展管理页的「清除扩展数据」（清空所有会话 + 所有记忆 + 配置，需重新引导）。

### 8.2 用户画像查看

- 按会话展示该会话的结构化画像字段（`occupation / interests / currentProjects / preferences / notes` 等），可手动编辑或重置当前会话画像。

### 8.3 记忆备份（导入 / 导出）

- 导出 JSON 结构（`schemaVersion: 3`）：

```json
{
  "schemaVersion": 3,
  "exportedAt": "2026-12-25T05:00:00.000Z",
  "embedding": { "provider": "api|local", "model": "text-embedding-3-small", "dim": 1536 },
  "conversations": [
    {
      "id": "…",
      "title": "…",
      "url": "…",
      "createdAt": "…",
      "updatedAt": "…",
      "summary": "…",
      "profile": { "summary": "…", "fields": {} },
      "memories": [
        {
          "id": "…",
          "text": "…",
          "tags": [],
          "importance": 0.7,
          "createdAt": "…",
          "updatedAt": "…",
          "vector": []
        }
      ]
    }
  ]
}
```

- 导出可选范围：当前会话 / 全部会话；向量字段导出可选（默认包含，大文件时可关）。
- 导入流程：校验 `schemaVersion` → 选择目标（**导入为新建会话** 或 **导入到当前会话**）→ 若 `embedding.model/dim` 与当前不一致，仅导文本并在后台重算向量（不导向量）→ 去重按文本 hash 跳过已存在条目 → 失败回滚不落半截数据。
- 导出文件永远不含 API Key 与任何凭据。

---

## 9. 错误处理矩阵

| 场景                                    | 处理                                                                 |
| --------------------------------------- | -------------------------------------------------------------------- |
| SSE 跨 chunk 半行                       | 按行缓冲，`TextDecoder.decode(chunk, {stream:true})` 不可省 `stream` |
| `data: [DONE]`                          | 正常结束流                                                           |
| 429 / 5xx                               | 主请求不自动重试（提示用户）；后台抽取任务按指数退避重试 3 次        |
| 401                                     | 提示「密钥无效或已过期」，引导去设置                                 |
| 400 不支持图片                          | 去掉图片重试一次 + 提示                                              |
| 上下文超限 400                          | 自动提高裁剪力度重试一次（先砍记忆再砍历史），仍失败则提示           |
| 本地 embedding 模型下载失败             | 回退提示改用 API 模式                                                |
| 删除会话时该会话有流式生成              | 先 abort 流，再执行级联删除                                          |
| 删除会话时有 pending / running 抽取任务 | 任务标 `cancelled`；写回前校验会话存在性，已删则丢弃                 |
| 会话切换时上一会话正在生成              | 自动 abort 并轻提示                                                  |
| 会话列表为空时发送消息                  | 自动创建会话后再发送                                                 |

---

## 10. 首次运行与开箱即用

### 10.1 首次安装引导（welcome）

- 触发：`chrome.runtime.onInstalled`（`reason === 'install'`）→ 打开 `welcome.html`（`chrome.tabs.create` 不需要 `tabs` 权限）。
- 步骤（不超过 3 屏）：
  1. **选 LLM**：卡片选择 provider 模板 → 自动填充 base URL、默认模型名、上下文窗口、视觉能力；粘贴 API Key → 点「测试连接」验证。（也支持直接选「自定义」，手填全部字段。）
  2. **选 Embedding**：默认「本地轻量模型（推荐，零配置）」；或切换「API」填地址/Key/模型并测试。本地模型显示下载进度，失败可跳过（长期记忆暂不启用）。
  3. **授权并完成**：调用 `chrome.permissions.request` 动态申请所填 API 域名；展示隐私摘要（数据只在本地、Key 只在本地、三类外部请求）；点击完成进入使用。
- 允许「跳过引导」；未完成配置时面板显示引导卡片（「去配置」按钮跳设置）。
- 设置页可随时重新运行引导。

### 10.2 内置默认值与模板

- 内置默认 system prompt（中文，简短，可改）。
- 模型预设表：常见模型的上下文窗口与视觉能力（gpt-4o / gpt-4o-mini / deepseek-chat / deepseek-reasoner / qwen-plus / glm-4 / claude 系列等）；未知模型 → 8k 保守值 + 「未确认」视觉标签。
- provider 模板：OpenAI、DeepSeek、硅基流动、智谱 GLM、Kimi、Ollama 本地（`http://localhost:11434/v1`）、自定义。
- 默认开启上下文裁剪保护、阈值召回、每 2 轮抽取。

### 10.3 连接测试

- LLM 测试：发一条 1-token 的 `/chat/completions` 请求（或 `GET /models` 备用），显示成功耗时或具体失败原因（401 / 404 / 网络 / CORS / 超时）。
- Embedding 测试：发一条短文本，校验返回向量维度并展示。

### 10.4 未配置时的降级

- 未配置 LLM：面板显示引导卡片，输入框禁用并提示去配置。
- 未配置 / 失败 Embedding：对话照常（仅短期记忆），UI 标注「长期记忆未启用」。

---

## 11. 验收清单

**核心链路**

- [ ] 划词 → 预填充 → 发送 → 流式返回 → Markdown 渲染，全链路可用
- [ ] 输入框内选字不触发划词；`contenteditable` 区域不误触发
- [ ] 发图片走 `assetId`，消息体无 base64；长边 > 1536 的图被压缩
- [ ] 语音转文字产出文本后进入输入框，未自动发送
- [ ] 发送第 11 轮时旧消息滑出上下文且生成增量摘要
- [ ] 第 2 轮回复完成后出现待抽取任务；kill SW 后重启能继续完成
- [ ] 无关问题（「你好」）不注入任何长期记忆（阈值生效）
- [ ] 构造超长上下文，验证裁剪顺序与「始终保留最近 2 轮」
- [ ] 切换 embedding 模型后提示重建，并能重建成功

**多会话隔离（新增，逐条验证）**

- [ ] 新建会话后，消息流与摘要为空；会话列表可切换、重命名
- [ ] 在会话 A 生成的记忆，会话 B 召回不到、画像里也没有（查 IndexedDB 确认 `conversationId` 字段）
- [ ] 删除会话 A 后，6 张表中该会话记录全部为 0；会话 B 数据完好
- [ ] 删除进行中（流式生成中 / 抽取中）的会话不报错、不复活数据
- [ ] 删除确认弹窗显示正确的消息数与记忆数
- [ ] 点击面板 ✕ 直接收起且会话保留，不弹确认；仅「删除」按钮触发级联删除
- [ ] mock 一个孤儿记忆，SW 重启后被清理
- [ ] 备份导出含正确 `schemaVersion` 与各会话分组；导入到新会话后隔离仍成立

**开源与开箱即用（新增）**

- [ ] `npm run verify`（typecheck + lint + test + build）通过
- [ ] 仓库无任何密钥 / `.env` / `dist` 产物；`grep` 检查无硬编码 token
- [ ] LICENSE / README / PRIVACY / CONTRIBUTING / SECURITY / CHANGELOG 齐全，README 含 3 步快速开始与权限表
- [ ] 全新环境按 README 从 clone 到加载扩展全部成功
- [ ] 首次安装自动打开欢迎页；3 步内完成配置并成功发出第一条消息
- [ ] 「测试连接」能正确区分成功、401、404、网络失败
- [ ] 未配置 Key 时面板给出引导卡片而非报错
- [ ] CI 在 PR 上跑通；打 tag 后 release workflow 产出 zip

**安全**

- [ ] Markdown 渲染 `javascript:` 链接与 `<img onerror>` 被过滤
- [ ] 导出会话 MD 可读、不含 Key

---

## 12. 非目标（明确不做）

- 不做后端服务、不做账号体系、不做云端同步
- 不提供跨会话记忆共享 / 全局画像（隔离语义优先）
- 不引入向量数据库 / wasm 检索库
- 不支持多模态输出（只做文本输出）
- 不支持多浏览器（只保证 Chromium 系）
- 不做遥测、统计、错误上报
- 本阶段不强制上架 Chrome Web Store

---

## 13. 待拍板（4 项，需用户确认后再开发）

| 项                  | 推荐                                                                                                    | 备选                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| 构建与框架          | Vite + TypeScript；content / offscreen 用原生 DOM 或 Lit（体积小、原生 Shadow DOM）                     | React + Vite（需处理 shadow root 挂载） |
| 本地 embedding 模型 | `Xenova/bge-small-zh-v1.5`（中文效果好，量化约 90MB）或 `Xenova/all-MiniLM-L6-v2`（约 23MB 轻量，默认） | 安装时让用户自选                        |
| 会话保留策略        | 默认保留最近 30 天，超期归档                                                                            | 永久保留，手动清理                      |
| 开源许可证          | MIT                                                                                                     | Apache-2.0（含专利条款）                |

---

## 14. 实现决策记录（v0.1.0）

> 本节记录开发时对 §13 待拍板项的取值与相对任务书的偏差说明，供后续维护者对照。

| 待拍板项            | 采用方案                                                                                                                        | 理由                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| 构建与框架          | Vite 8 + TypeScript + 原生 DOM（content 单文件 IIFE、options 原生 DOM）                                                         | 无需在 Shadow DOM 内挂载框架运行时，content.js 约 130KB |
| 本地 embedding 模型 | 默认 `Xenova/all-MiniLM-L6-v2`（约 23MB），可切换 `bge-small-zh-v1.5` / `paraphrase-multilingual-MiniLM-L12-v2`；支持自定义镜像 | 首装下载成本最低，中文需求可在设置里一键切换并重建向量  |
| 会话保留策略        | 未做自动归档/过期清理，仅提供手动删除会话；全部数据在扩展管理页清除                                                                         | 任务书未强制要求；保留策略后续可作为独立开关加入        |
| 许可证              | MIT                                                                                                                             | 与开源托管目标一致                                      |

实现层面的补充与偏差：

- **本地 embedding 运行位置**：使用 `chrome.offscreen` 文档加载 `@huggingface/transformers`，onnxruntime wasm 从 `dist/ort/` 加载；`manifest.json` 的 `content_security_policy` 因此包含 `'wasm-unsafe-eval'`。
- **400 兜底**：`src/background/llm.ts` 在遇到 400 时按错误文本区分「模型不支持图片」与「超出上下文」两类，由 `handleChat` 自动去掉图片或压缩记忆/历史后重试一次，并通过完成消息的 `notice` 字段提示用户。
- **画像定期合并**：`scheduleFollowUps` 每 20 轮（`PROFILE_MERGE_EVERY_ROUNDS`）入队一个 `profile` 任务，由模型输出压缩后的字段映射；`applyProfileMerge` 会保留任务执行期间新增的字段、丢弃被合并掉的旧字段。
- **记忆面板**：支持按文本/标签搜索、按标签筛选、每页 20 条分页；用户画像支持按「字段名: 值」逐行手动编辑后保存。
- **切换 Embedding 模型**：设置页保存时若检测到模型/提供方变化且已有记忆，会提示并触发全部会话的向量重建；「数据」卡片也提供独立的「重建全部记忆向量」按钮。
- **重试策略**：主对话请求不自动重试（仅上述 400 场景重试一次）；后台抽取/摘要/画像任务失败后按 800ms × 尝试次数退避，最多 3 次。
- **交互补充（v0.1.1）**：划词后自动弹出面板（`ui.autoPopup`，默认开启）；右侧悬浮球为完整可见圆形按钮，点击在打开 / 收起面板间切换，面板打开时移到面板左侧；面板底部「划词自动弹出」开关可随时关闭自动弹窗。右键菜单在无内容脚本的标签页上通过 `scripting.executeScript` + `activeTab` 按需补注入。
- **悬浮球交互（v0.1.2）**：按住拖动、靠边吸附停靠（24px 阈值，位置存 `chrome.storage.local` 的 `sightchat.ball`）；仅停靠时失焦/移开半隐藏（v0.1.3 起隐藏一半，露出 24px），悬停或 `:focus-visible` 展开；面板打开时贴在悬浮球左侧或右侧，不遮挡悬浮球。
- **长请求保活（v0.1.3）**：流式请求首字节前没有任何事件，MV3 worker 约 30 秒空闲即被回收导致「连接中断」。现在对话进行中内容脚本每 20 秒经 Port 发送 `ping`，worker 侧在 `runs.size > 0` 时每 15 秒调用 `chrome.runtime.getPlatformInfo()`，两者都会重置空闲计时器；无头浏览器 40 秒首字节延迟实测可正常收到回复。
- **设置 / 记忆入口（v0.1.3）**：面板顶部的「设置」「记忆」按钮改为走 RPC `ui.open`，由 worker 调 `chrome.tabs.create` 打开 `options.html#/settings` / `#/memory`，避免内容脚本的 `window.open` 被站点弹窗策略拦截。
- **界面改版（v0.1.3）**：对话面板改为输入框卡片（聚焦高亮）、圆角气泡、去边框工具按钮与极简头部；设置 / 引导 / 记忆页改为胶囊标签栏、卡片阴影、分段式布局；移除说明性小字（面板快捷键提示、设置与引导页描述句、记忆页副标题与格式提示等），仅保留字段标签与运行状态。
- **网络错误定位（v0.1.4）**：背景 `enrichFetchError` 把 `Failed to fetch` 细分为两类——`chrome.permissions.contains` 缺少接口域名授权 → `perm_denied`「未授权访问 `<origin>`」；已授权仍失败 → `network`「无法连接 `<origin>`」。设置页新增未授权横幅与「授予访问权限」按钮；保存/测试连接时先调用 `chrome.permissions.request` 再写存储，保住用户手势；面板错误气泡对 `network` / `perm_denied` / `http_401` / `http_403` / `bad_url` / `bad_model` 显示「设置」按钮（`data-act="settings"` → `ui.open`）。
- **错误重试与文本提取（v0.1.5）**：错误气泡新增「重试」（`data-act="retry"`，清空错误后复用回填的问题/选区再次发送）；`extractErrorMessage`（`src/background/llm.ts`）从服务端错误响应 JSON 中取 `error.message` / `message`，避免气泡显示整段 JSON。
- **模型 / 接口匹配（v0.1.6）**：设置页按 `originOf(baseUrl)` 与模板 `models` 互相校对，接口是 OpenAI 默认值（或为空）而模型属于其他模板时显示「切换」，接口属于某模板而模型属于其他模板时显示「改用默认模型」，不匹配时保存被拦截；引导页默认模板改为 DeepSeek，模型输入框 `change` 时按模型名自动切换模板（保留用户输入的模型名）。
- **输出截断与 max_tokens（v0.1.7）**：`DEFAULT_CONFIG.version=4`、`llm.maxTokens=4096`；`mergeConfig` 对 version<4 且 maxTokens 仍为 1024 的配置迁移为 4096（其他值保留）。`streamChat` 的请求体构造改为按参数开关组装：遇到 400 拒绝 `temperature` 或 `max_tokens`/`max_completion_tokens` 时分别去掉对应参数重试（循环最多各一次）；`maxTokens=0` 时不发送 `max_tokens`（`promptBudget` 以 4096 预留输出预算）。截断警告附「调大 max_tokens」按钮打开设置页。
- **关闭保存、图标输入与模型整理导出（v0.1.8）**：移除 `ui.closeBehavior` 及面板确认弹窗，点击 ✕ / 悬浮球只调用 `closePanel()` 收起面板，会话自动保存，删除仅经会话栏「删除」按钮（`del-conv` 的 `window.confirm`）；`mergeConfig` 加载旧配置时剔除残留的 `closeBehavior`。图片与语音输入按钮改为 16px 内联 SVG 图标按钮（保留中文 `title`/`aria-label`；语音激活时切换停止方块图标与 `.sc-active`）。导出按钮改为 RPC `sessions.exportMarkdown`：worker 用 `src/background/exportdoc.ts` 的 `buildExportMessages` 取最近消息按 24000 字符预算拼装整理提示词（单条上限 3000 字符，超出标「更早的消息已省略」），调用 `streamChat` 生成文档并经 `stripMarkdownFence` 去掉整体围栏后返回，内容脚本 `downloadText` 下载 `sightchat-<标题>-<日期>.md`；导出期间停用按钮显示「整理中…」，失败 toast「导出失败：…」。
- **简约改版、隐藏注入统计与可调整面板（v0.1.9）**：对话区不再渲染 `injected` 统计与 `reasoning` 原文，思考中显示 `THINKING_PHRASES` 轮换过场（2.4s 切换，`streamingInner` 在无正文时渲染 `.sc-thinking`）。面板改为黑白灰 ChatGPT 风格；`clampPanelSize` 限制在 340×360 与视口减 24px 之间，尺寸存 `chrome.storage.local` 的 `sightchat.panel`。
- **移除记忆页与修复面板缩放（v0.1.10）**：设置页标签只剩「设置」「引导」，删除 `options/memory.ts`、`options/backup.ts` 与 `#/memory` 路由（旧 hash 回退设置页）；面板头部移除记忆入口，`ui.open` 路由仅保留 `settings` / `welcome`。面板缩放手柄为外侧底角（`sc-grip-left` 时显示左下 `.sc-resize-left`，否则右下 `.sc-resize-right`），手柄内缩避免被圆角裁剪；拖拽在 `document` 上以捕获阶段监听 pointermove/up/cancel，左侧手柄宽度按 `-dx` 计算，保证跟随光标；`positionPanel` 按球所在半边切换可见手柄。
- **八方向边框缩放（v0.1.11）**：面板新增 8 个 `.sc-rz` 热区（`data-rz` 为 n/s/e/w/nw/ne/sw/se），贴四边 6px、四角 16px、`z-index: 6`，分别设置 ns-resize / ew-resize / nwse-resize / nesw-resize 光标；`startPanelResize(e, dir, handle)` 以 `getBoundingClientRect()` 为基准，`panelResizeMove` 按方向计算（e 固定 left、w 固定 right、s 固定 top、n 固定 bottom，宽度/高度夹在 `MIN_PANEL_W/H` 与距视口 12px 之间），`applyPanelRect` 直写 left/top/width/height。新增 `panelX`（手动左缘，null 表示贴球自动定位）与 `panelY`（随 `sightchat.panel.y` 持久化）；`openPanel` 与悬浮球拖动结束时清空 `panelX` 恢复贴球，窗口缩放时保持当前尺寸并约束在视口内。`.sc-msgs` 增加 `margin-right: 6px` 为右边框热区让出滚动条。无头 Edge 真实鼠标实测：初始 400×796 → 左边框 -80 → 480×796（右缘不动）→ 右边框 +60 → 540×796 → 上边框 +70 → 540×726（底缘不动）→ 下边框 -50 → 540×676 → 西北角 (-30,-20) → 570×696（右/下缘不动）→ 东南角受右边距钳制 → 最小高度 360、最小宽度 340 → 重载后恢复 460×450、top 62。
- **字体栈（v0.1.12）**：`.sc-root` 与设置页 `html, body` 统一使用 `-apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", "Helvetica Neue", Helvetica, "PingFang SC", "Noto Sans SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", Arial, sans-serif`（参考 ChatGPT 的系统字体栈，不加载 Web 字体）；本机 Windows 实测旧栈中文为 Microsoft YaHei，新栈中文为 Noto Sans SC、拉丁为 Segoe UI Variable；代码块字体补齐 Menlo / Monaco / Liberation Mono / Courier New。
- **整页速读与视频字幕总结（v0.1.13）**：新增 `src/content/page-read.ts`（DOM 克隆去噪 + 语义块抽取，上限 60000 字符）、`src/content/video-captions.ts`（YouTube `ytInitialPlayerResponse` 字幕轨道 XML / JSON3 与原生 `<track>` WebVTT 解析，优先简体中文，输出 `[MM:SS]` 文稿与 `seekVideo` 跳转）与 `src/background/summarize.ts`（`promptBudget` 驱动的 map-reduce 分块摘要，最多 8 块，视频保留尾段）。协议新增 `PortSummarizeMessage` 与 `PortStatus`，`handleSummarize` 复用 `runs` / `startKeepAlive` / Port 流式与中止，结果保存为对话轮次但不触发记忆抽取；`decorateTimestamps` 将回答中的 `[MM:SS]` 渲染为 `.sc-ts` 跳转按钮，跳过代码块与 HTML 属性；面板新增 `.sc-actions` 两个入口。无头 Edge + mock LLM 端到端实测：整页速读、视频字幕解析与时间戳跳转（currentTime=12）、8 次 map + 1 次 reduce 分块均通过；新增 5 个测试文件，共 102 个单元测试。
- **悬浮球伸长快捷操作（v0.1.14）**：悬浮球改为 `div.sc-ball`（`role="button"`、`tabindex="0"`，支持 Enter/Space 切换面板），内部 `.sc-ball-body` 为可用 `top/height` 过渡的胶囊背景（静止 48×48 圆，`.sc-expanded` 时 `top:-86px; height:180px`），`.sc-ball-icon` 固定于球心（展开时只有它点击才切换面板，胶囊空白处仅用于抓取拖动），上方 `.sc-ball-tools-top` 放「整页速读」「视频总结」，下方 `.sc-ball-tools-bottom` 放「设置」，均为 36px `.sc-orb-btn` 圆形按钮（默认隐藏 `opacity:0/visibility:hidden/pointer-events:none`，展开后带延迟滑出，悬停反色白底黑图标，`disabled` 由 `renderTools()` 的 `[data-act="read-page"], [data-act="summarize-video"]` 查询沿用）。`updatePeek()` 统一计算 `sc-peek`、`sc-expanded`（`ball.hover || ball.focus`，`ball.focus` 由 `focusin/focusout` 跟踪 `:focus-visible`）与边缘翻转 `sc-down`（上方不足 86px 且下方足够时改为 `top:0; height:174px`，三按钮全部下置）/ `sc-up`（下方不足 46px 时 `top:-126px; height:174px`，三按钮全部上置）；`pointerdown` 对工具按钮直接返回不启动拖拽；贴边半隐藏球悬停时 `sc-peek` 移除并展开。移除面板内 `.sc-actions` 行；`startSummary` 在面板未打开时先 `await openPanel()` 再启动流式，保证点击快捷按钮即可看到结果。无头 Edge 真实鼠标实测 23 项全过：静止隐藏且不可命中、悬停展开为 180px 胶囊（上二下一、可命中）、按钮悬停反色、点击整页速读打开面板并流式输出、移开收起不可命中、视频总结无字幕提示、设置打开 `options.html#/settings`、贴边 peek 悬停滑出并展开、顶部贴边自动下翻、球心点击仍可切换面板。
- **B 站字幕总结（v0.1.15）**：`src/content/video-captions.ts` 新增 `isBilibiliHost`、`parseBilibiliSubtitleJson`（`body[{from,to,content}]` → cues）、`normalizeBilibiliSubtitleUrl`（`//` 与 `http://` 补全为 `https://`）、`pickPreferredBilibiliTracks`（`zh-Hans/zh-CN/zh` > `ai-zh` > 其他中文 > 英文）、`parseBilibiliInitialState`（扫描 `__INITIAL_STATE__=` 的所有赋值，跳过仅引用全局的桩脚本；按 `?p=` / `state.p` 在 `videoData.pages[]` 中取当前分 P 的 `cid`，兼容 `videoData.subtitle.list` 已带 `subtitle_url` 的情况）与 `fetchBilibiliStateFromHtml`（实时页面把状态放在 JS 内存而非 DOM 脚本时，同源带 Cookie 重新拉取当前 URL 的 HTML 解析）。`extractBilibiliVideo` 先带 `credentials: 'include'` 请求 `api.bilibili.com/x/player/v2?bvid&cid`（回退 `/x/player/wbi/v2`），依据 `need_login_subtitle` 区分「需要登录」与「无字幕」；字幕 JSON 位于 `*.hdslb.com` CDN（`Access-Control-Allow-Origin: *`），改用 `credentials: 'omit'` 下载，多轨依次重试前 3 条。`CaptionSource` 增加 `bilibili`；非普通视频页（番剧、直播）给出识别失败提示。无头 Edge 实测真实 B 站页面（`BV1GJ411x7h7`）：页面 DOM 无内联状态时经服务端 HTML 取到 `videoData`，真实 API 返回需登录提示（证明内容脚本跨域带 Cookie 请求可用）；用 CDP 拦截 API 与 CDN 后完整链路通过：状态→API→CDN→`[00:01] 第一句测试字幕` 文稿→mock LLM 流式输出，`.sc-ts` 渲染 `data-time=1/65`、`videoIndex=0`；新增 8 个 B 站单元测试（共 110 用例）。
- **B 站字幕串台防护（v0.1.16）**：针对 B 站播放器接口偶发返回其他视频 AI 字幕文件（「串台」）导致视频总结与标题完全无关的问题，新增 `src/shared/wbi.ts`（`extractWbiKeyFromUrl`、`genMixinKey`、`signWbiQuery`、`md5Hex`：从 `/x/web-interface/nav` 的 `wbi_img` 取密钥、官方重排表得 `mixin_key`、`wts` + `w_rid` 签名），`fetchBilibiliTracks` 改为优先请求带 WBI 签名的 `/x/player/wbi/v2`（失败/无密钥逐级回退未签名 `wbi/v2` 与 `/x/player/v2`，识别 `v_voucher` 风控响应与 `-352`）；`parseBilibiliSubtitleJson` 额外保留 cue 的 `to` 为 `end`，`assessBilibiliCues` 判定可疑字幕（结束时间超出时长 1.2 倍 + 10s、≥60s 视频覆盖不足 25%、标题关键词命中 0 且覆盖不足 70%）；可疑时重新请求播放器接口获取新签名 URL 重试最多 4 次，仍不通过则返回「B 站返回的字幕与本视频不匹配（B 站字幕接口偶发「串台」），已取消本次总结，请稍后重试」且不调用模型；`VIDEO_SYSTEM` 补充「字幕与标题/主题明显无关时直接说明不匹配，不得根据标题猜测视频内容」。新增 `tests/wbi.test.ts`（MD5 与官方 WBI 测试向量 5 用例）与 B 站签名、重试、串台取消等 5 个用例（共 120 用例）；实测带签名请求真实 B 站 `/x/player/wbi/v2` 返回 `code: 0`。
- **TED 字幕总结（v0.1.17）**：TED 演讲页的 64 个 `<track kind="subtitles">` 均为 `src="data:,WEBVTT"` 占位、`textTracks` 无 cues，真实字幕由播放器从 `hls.ted.com/project_masters/<id>/metadata.json` 动态加载。`src/content/video-captions.ts` 新增 `isTedHost`（`ted.com` 及其子域）、`parseTedMetadataUrl`（从脚本文本匹配 `metadata.json` 地址，支持 `\/` 转义；仅匹配到 `manifest.m3u8` 时替换为同目录 `metadata.json`）、`extractTedMetadataUrl`（依次扫描 `script`、`performance.getEntriesByType('resource')` 中 `hls.ted.com` 条目、`documentElement.innerHTML`）、`pickPreferredTedTracks`（简体中文 > 繁体中文 > 英文 > 其他，沿用 `pickPreferredTrack` 评分）与 `extractTedVideo`：以 `credentials: 'omit'` 请求 metadata（`Access-Control-Allow-Origin: *` 不接受带凭据请求，实测带 `include` 报 `Failed to fetch`、`omit` 成功），解析 `subtitles[{code,name,webvtt}]`，按排序尝试前 4 轨 WebVTT（同样 `omit`），`parseWebVtt` 转 cues 返回 `source: 'ted'`；未找到字幕信息、metadata 请求失败（含 HTTP 状态）、无字幕轨、下载全部失败分别返回对应中文提示。`extractVideoCaptions` 在 B 站分支后优先走 TED 分支。无头 Edge 实测真实 TED 演讲页（master 1253）：页内 `omit` 请求 metadata 返回 64 条字幕轨（含 `zh-cn`/`zh-tw`/`en`），中文轨 `full.vtt` 18090 字节、`WEBVTT` 正常解析；新增 5 个 TED 单元测试（共 125 用例）。
- **品牌图标（v0.1.18）**：扩展图标改为用户提供的「紫色渐变交叠叶形」图标，原图存放在 `scripts/assets/icon-source.png`（1254×1254，RGB）。`scripts/gen-icons.mjs` 用内置的 8-bit PNG 解码器（`zlib.inflateSync` + 逐行反滤波）读取原图，按实测的白色圆角底板范围（中心 626,624.5、边长 814、圆角半径 0.245，对应原图底板 216..1037 × 216..1033、圆角 ≈200px）裁剪并重新用圆角矩形 SDF 生成透明蒙版，每个输出像素 8×8 超采样 + 双线性取样，输出 16/32/48/128 RGBA 图标（`public/icons/icon*.png`），不再程序化绘制旧聊天气泡图标；设置页顶栏 `.logo` 改为 `icons/icon48.png` 图片（26px、圆角 7px）。16px 在浅色/深色工具栏上均可辨认紫色叶形；图标体积 128px=7.3KB、48px=1.7KB、32px=1.0KB、16px=0.4KB。
- **悬浮按钮斜体 S（v0.1.19）**：悬浮球去掉圆形底，静止时仅显示 42×42 的斜体粗 S SVG（`BALL_S_MARK`：路径 `M16.3 7.2 C…` 经 `rotate(-4) skewX(-12)` 倾斜，底层白色描边 6px（=3.7 笔画 + 1.15 外描边 ×2），上层墨黑渐变 `#34343a→#070709` 描边 3.7px，外层 `filter: drop-shadow(0 5px 11px rgba(0,0,0,.4))`），48×48 触控区与拖拽/贴边逻辑不变。`.sc-ball-body` 静止透明无阴影，仅 `.sc-expanded` 时显示深色胶囊与三个工具按钮；`.sc-off` 作用于 S（灰度 + 0.6 透明度）；原 `.sc-ball:hover .sc-ball-body` 改为 `.sc-expanded:hover`。无头 Edge 加载 `dist` 实测真实网页（125 个单测之外）：静止时 `body` 背景为 `rgba(0,0,0,0)`、`svg 42x42 paths=2`，悬停后 `sc-expanded` 胶囊 48×180、工具按钮 `opacity: 1`；浅色/深色页面 1x 截图确认 S 均清晰、胶囊与三按钮布局正常。
- **聚焦工具栏改白玻璃散钮（v0.1.20）**：按用户选择采用方案 G。`.sc-ball-body` 设为 `display:none`（不再绘制深色胶囊），键盘聚焦时 `.sc-ball:focus-visible .sc-ball-icon` 显示双环焦点环；`.sc-orb-btn` 改为 36px 白色磨砂玻璃圆钮（`rgba(255,255,255,.94)`、`-webkit-backdrop-filter/backdrop-filter: blur(12px) saturate(1.3)`、`box-shadow: 0 6px 16px rgba(0,0,0,.2), 0 0 0 1px rgba(0,0,0,.06), inset 0 1px 0 rgba(255,255,255,.9)`、墨色图标 `#18181b`），悬停反色黑底白图标并 `scale(1.08)`，`focus-visible` 双环，`:disabled` 半透明白底灰图标；按钮布局沿用 `.sc-ball-tools-top`（上二）`.sc-ball-tools-bottom`（下一）位置。`ORB_TOP_SPACE` / `ORB_BOTTOM_SPACE` 由 86/46 改为 126/126，使靠近上下边缘时的 `sc-down` / `sc-up` 翻转条件与按钮组真实占用（120px）一致，避免旧常量下翻后底部 120px 被视口裁掉的问题。无头 Edge 加载 `dist` 实测浅色/深色页面：静止 `.sc-ball-body` display none、悬停后三个按钮 36×36（y 250/290/382 相对球 top 330，间距 4px）、白色玻璃底 `rgba(255,255,255,0.94)`、悬停 read-page 后背景 `rgb(17,17,17)` 图标白色、`transform: matrix(1.08…)`；截图确认浅/深底均清晰无违和。

- **悬浮 S 交互与选项页精简（v0.1.21）**：悬浮 S 点击不再打开面板（点击分派 `ball` 分支为空操作，移除 `dragEndedAt` 与 `ui.ball` 的 Enter/Space 监听，`.sc-ball` 改 `role="group"`、cursor `grab`/`grabbing`），只保留悬停展开三颗白玻璃工具钮、键盘聚焦展开与按住拖动；抽出 `sMarkSvg(size, gradId)`，面板头部 `.sc-logo` 改用 23px 的 `PANEL_S_MARK`（双层描边墨黑渐变 S，渐变 id `sc-s-ink-panel`），`.sc-logo` 去黑底改为透明容器加 `drop-shadow(0 2px 5px rgba(0,0,0,.2))`。设置页去掉 `page-head` 大标题，卡片改为「大模型 / Embedding（记忆向量）/ 交互 / 高级选项（折叠 details）/ 数据」；`llm-temp`、`llm-max`、`llm-ctx`、`sys-prompt`、`emb-mirror`、`ui-every`、`ui-speech-lang` 收进 `<details class="card adv">`（默认折叠，DOM id 与 `readForm`、模板切换、模型不匹配修复逻辑不变）；引导页去掉第 3 步「隐私」卡片，改为页脚 `.welcome-foot` 一行勾选文案 + 「稍后配置 / 完成」按钮，步骤改为「1 连接大模型」「2 记忆向量」，API Key 字段提到接口地址之前；`options/styles.ts` 删除 `.page-head`、`.mem-*`、`.kv`、`.tag`、`.empty`、`.badge`、`.file-btn`、`.plain-list`、`.gap` 等未使用样式，`.view` 最大宽度 880 → 760。无头 Edge 加载 `dist` 实测：静止球 48×48、`.sc-ball-body` display none、cursor grab；悬停展开三颗 36px 白玻璃钮；点击 S、聚焦后按 Enter/Space 面板均保持隐藏；拖动 (−90,−40) 后球位精确跟随且不弹面板；工具钮悬停反色 `rgb(17,17,17)` + 白图标 + `scale(1.08)`，点击整页速读面板打开且 `.sc-logo svg` 为 23×23、2 条 path；设置页 5 张卡片、高级选项默认折叠、全部 28 个字段 id 就绪，切换 DeepSeek 模板并保存后存储中 temperature 0.5 / maxTokens 2048 / systemPrompt / mirror / extractEveryN 3 / speechLang en-US 均正确落盘；引导页 2 步、无隐私步骤，未勾选点完成被拦截并提示请先勾选「我已知晓」，勾选后跳转 `#/settings`。

- **点击 S 开面板与图片灯箱（v0.1.22）**：恢复点击悬浮 S 切换面板（`case 'ball'`：`dragEndedAt` 350ms 内忽略，否则 `state.open ? requestClose() : openPanel()`），`.sc-ball` 改回 `role="button"` 并恢复 Enter/Space 切换（仅 `e.target === ui.ball` 时响应），`.sc-ball-icon` 光标 `pointer`；`.sc-lightbox` 灯箱（fixed inset 0、`z-index:30`、`rgba(10,10,12,.84)` + `backdrop-filter: blur(6px)`、`cursor: zoom-out`、居中 `.sc-lightbox-img` `max-width/height:100%` `object-fit: contain` + 圆角投影、右上 `.sc-lightbox-close`），`openLightbox(src)` / `closeLightbox()`，`keydown` 在 `document` 捕获阶段响应 Esc（`ui.lightbox.hidden` 为 true 时不处理）；待发送缩略图 `.sc-chip.sc-img-chip img` 与已发送消息图 `.sc-img` 均加 `title="点击放大" data-act="preview-image"`（`cursor: zoom-in`，悬停轻微放大），点击分派 `preview-image` 取 `img.currentSrc || img.src` 打开灯箱，点击遮罩 / 关闭钮 / Esc 关闭。引导页（`options/welcome.ts`）`GUIDE_PROVIDERS = ['openai','deepseek','moonshot','ollama','custom']`，custom 显示为「其他模型」并清空地址与模型名；「其他模型」且地址非空时模型输入框 `change` 不再自动切模板；初始化时若有已保存地址则按 origin 匹配保留项高亮（否则「其他模型」）并保留已保存的地址 / 模型 / Key，仅在无配置时应用 DeepSeek 默认模板。无头 Edge 加载 `dist` 实测：点击 S 打开面板（`.sc-logo svg` 23×23、2 paths）、再点收起；Enter 打开、Space 收起；拖动 (−90,−40) 后球位 1024/340 且面板保持隐藏、松手不误触；真实文件选择（`DOM.setFileInputFiles`，1254×1254 PNG）后缩略图 46×46 出现（`data-act=preview-image`、`cursor: zoom-in`），点击后灯箱打开且 `naturalWidth=1254`、显示 743×743、`src` 与缩略图一致，点击遮罩关闭、再次打开后 Esc 关闭；真实发送（用 CDP Fetch 在后台 worker 拦截上游请求保持挂起）后消息气泡图片 120×120 同样可点开灯箱（显示宽 743）并关闭。引导页实测默认选项为 OpenAI / DeepSeek / Kimi (Moonshot) / Ollama（本地）/ 其他模型；选「其他模型」后地址与模型被清空，填 `https://my.example.com/v1` + `gpt-4o-mini` 后 `change` 不会切回 OpenAI 模板，保存后存储为自定义地址与模型；重新打开引导页仍高亮「其他模型」并保留已填值。

- **设置页下拉回显与移除数据模块（v0.1.23）**：设置页 `#llm-provider` 末尾新增 `<option value="custom">其他模型（自定义 API）</option>`；`applyTemplate('custom')` 不清空 `llm-base` / `llm-model`、清空 `#llm-model-list` 并把焦点移到 `llm-base`；`renderSettings` 初始化时用 `templateByBase(config.llm.baseUrl)` 回显匹配模板（填充 datalist 与「无需密钥」占位），无匹配但地址非空则回显 `custom`。移除「数据」卡片（`#btn-reembed` / `#btn-reset` / `#reembed-result`、两个点击监听与 `deleteDatabase` 引入）；保存时 Embedding 签名变化仍通过 `rebuildAllVectors` 询问并重建，`runReembed` 对缺失的输出元素保持空安全。`manifest.json` / `package.json` description 与 README / README.en 副标题改为功能列表（108 字符）。无头 Edge 加载 `dist` 实测：`chrome.runtime.getManifest().description` 为新文案（len=108）；设置页仅 4 张卡片（大模型 / Embedding（记忆向量）/ 交互 / 高级选项）且无 `#btn-reembed` / `#btn-reset`；下拉共 8 项、末项「其他模型（自定义 API）」；已保存 DeepSeek 配置时下拉回显 DeepSeek；选「其他模型」保留已填模型、清空候选项、聚焦 `llm-base`、改自定义地址后无不匹配提示；再选 OpenAI 自动填 `https://api.openai.com/v1` / `gpt-4o-mini` / 上下文 128000；保存自定义地址后重载页面下拉回显「其他模型（自定义 API）」并保留地址与模型。

- **插件介绍去具体化（v0.1.24）**：`manifest.json` / `package.json` description 与 README / README.en 副标题由列具体平台与模型名改为「网页划词 AI 对话 · 整页速读 · 视频字幕总结 · 本地长期记忆 · 图片与语音输入 · 支持云端与本地多种模型」（59 字符）。

- **滚动条视口修正与自绘会话下拉（v0.1.25）**：`src/content/index.ts` 新增 `viewWidth()` / `viewHeight()`（`document.documentElement.clientWidth || window.innerWidth` / `clientHeight || window.innerHeight`），替换 `applyBallPos`、`updateDock`、`updatePeek`、`clampPanelSize`、`positionPanel`、`panelResizeMove`、`initBall`、拖拽 `pointermove`、`resize` 监听中全部 `window.innerWidth / innerHeight`，使贴右停靠与半隐藏按内容区右缘（不含经典滚动条）计算。面板会话栏的原生 `<select class="sc-conv">` 替换为 `.sc-conv-wrap > .sc-conv-btn`（`.sc-conv-label` + `.sc-conv-caret`）+ `.sc-conv-menu`（`role="listbox"`，初始 `hidden`），`renderSessions()` 渲染 `.sc-conv-item`（`role="option"`、`aria-selected`、`data-act="pick-conv"`、`data-id`，当前项加粗 + `.sc-conv-check` 对勾；空列表渲染 `.sc-conv-empty`「暂无历史会话」）；`setConvMenu(open)` 同步 `hidden` 与 `aria-expanded`，点击分派新增 `conv-menu` / `pick-conv`，原 `change` 监听改为 `switchConversation(id)`；`shadow` click 在点击 `.sc-conv-wrap` 外部时关闭菜单，`document` 捕获阶段 Esc 关闭（灯箱优先），`openPanel` / `closePanel` 亦关闭菜单；`.sc-sessions button` 选择器收窄为 `.sc-sessions > button` 避免影响下拉按钮。无头 Edge 加载 `dist` 实测（1174×807，滚动条 15px）：滚动页初始球右缘 1147 = `clientWidth-12`；拖到右缘吸附后 `left=1111px`（= 1159−48）、`rect.right=1159`；移开鼠标 `sc-peek` 位移 24px 后可见 24px（旧逻辑仅 9px）；悬停滑出 `rect.right=1159` 无溢出且展开 3 个工具钮；保存旧版 `x=innerWidth-48, dock:'right'` 重载后被钳制为 1111 且半隐藏可见 24px。会话菜单实测：无原生 `select.sc-conv`，按钮宽 256 高 32；点击后菜单 300×170、`border-radius:14px`、白底带投影、完整位于面板内；4 项均高 39、圆角 9px，当前项 `font-weight:600` + 对勾 + `rgb(240,240,240)`，悬停项 `rgb(244,244,244)`；点击第二项后菜单收起、按钮标题切换且重新打开时高亮与对勾跟随；点击消息区与按 Esc 均关闭菜单。

- **引导页去掉隐私勾选、高级选项上移（v0.1.26）**：`options/welcome.ts` 移除页脚 `#w-privacy` 勾选框及 `w-finish` 的勾选校验，`.welcome-foot` 只保留右对齐的「稍后配置 / 完成」按钮（CSS 去掉 `.welcome-foot .check`）；`options/settings.ts` 将 `<details class="card adv">` 整块移到「大模型」`</section>` 之后，卡片顺序为大模型 → 高级选项（默认折叠）→ Embedding（记忆向量）→ 交互。无头 Edge 实测：设置页 `#view` 子节点顺序为 grant-bar / 大模型 / 高级选项 / Embedding / 交互 / savebar，`details.adv` 紧邻大模型且默认折叠；引导页无 `#w-privacy`、页脚无复选框（仅两个按钮、右对齐），填 Key 后直接点「完成」保存成功（存储写入 baseUrl / model / apiKey）并跳转 `#/settings`。
