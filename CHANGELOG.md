# Changelog

本文件记录 SightChat 的重要变更，格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [Unreleased]

## [0.1.3] - 2026-12-25

### Fixed

- 提问后长时间等待或提示「连接中断，请重试」：MV3 service worker 在首字节返回前约 30 秒被回收。现在对话进行中内容脚本每 20 秒经 Port 发送 `ping`，worker 在有活跃对话时每 15 秒调用一次扩展 API 重置空闲计时器。
- 「设置」「记忆」按钮在部分站点点击无反应：不再使用内容脚本的 `window.open`，改为通过 RPC `ui.open` 由 worker 调用 `chrome.tabs.create` 打开 `options.html#/settings` 或 `#/memory`。

### Changed

- 贴边停靠后的半隐藏改为隐藏一半（露出 24px，鼠标悬停或聚焦时完全展开），不再只露出 12px 的细条。
- 界面改版：对话面板改为圆角输入卡片、渐变气泡与极简头部；设置页、引导页、记忆管理页改为胶囊标签栏与卡片式布局。
- 移除说明性小字：面板快捷键提示、设置页各卡片描述句、引导页副标题与步骤说明、记忆页副标题与画像格式提示（改为输入框 placeholder）。

## [0.1.2] - 2026-12-25

### Added

- 悬浮球可拖动：按住悬浮球拖动到任意位置（位置保存在 `chrome.storage.local`，刷新/重开页面后保持）；拖到左右边缘 24px 内自动吸附停靠。
- 贴边停靠 + 半隐藏：仅停靠时，鼠标移开或失焦后缩到只剩 12px 露出；悬停或键盘聚焦时滑出展开。停在页面中间时失焦不会缩。
- 面板自动避开悬浮球：打开时贴在悬浮球左侧或右侧（视悬浮球所在半屏决定），不遮挡悬浮球，点击悬浮球即可收起。

### Changed

- 精简界面文案：面板空状态、引导提示、设置页说明、记忆管理页提示和确认弹窗均改为短句；设置页移除大段隐私说明卡片（保留引导页两行摘要与 PRIVACY.md）。

### Fixed

- 鼠标点击/拖动悬浮球后按钮保留 `:focus` 导致贴边后不进入半隐藏状态；现在只有键盘聚焦（`:focus-visible`）才保持展开。

## [0.1.1] - 2026-12-25

### Added

- 划词自动弹窗：在网页上用鼠标选中文本（≥2 字、非输入框）后自动打开对话面板并带入选区；面板底部「划词自动弹出」开关与设置页「划词后自动弹出对话面板」均可关闭该行为。
- 右侧悬浮球改为完整可见的圆形按钮：打开面板时自动移到面板左侧，点击可在打开 / 收起之间切换；关闭自动弹出时变为灰色并更新提示文案。
- 右键菜单在未注入内容脚本的标签页上按需补注入 `content.js`（新增 `scripting` + `activeTab` 权限，仅作用于右键点击的当前标签页）。

### Fixed

- Shadow DOM 内 `.sc-panel` / `.sc-modal` 的 `display: flex` 覆盖了 HTML `hidden` 属性，导致面板和遮罩不按预期隐藏；新增 `.sc-root [hidden] { display: none !important; }`。
- 扩展重载后重新注入内容脚本时复用旧宿主节点的问题：注入时先移除旧宿主，并去掉会卡住重注入的全局加载标记。
- 首次加载配置完成后刷新悬浮球状态与开关。

## [0.1.0] - 2026-12-25

### Added

- Manifest V3 扩展基础：悬浮圆球 + Shadow DOM 聊天面板、划词预填、流式对话、Markdown 安全渲染。
- 多会话与隔离：会话列表、新建 / 重命名 / 删除；消息、摘要、长期记忆、画像、附件、任务全部按 `conversationId` 隔离；删除会话单事务级联删除。
- 记忆架构：10 轮短期窗口 + 增量摘要；每 N 轮异步抽取长期记忆（JSON 容错、prompt injection 过滤、去重合并、相似度阈值 + 时间衰减召回、模型/维度锁定）；画像增量 patch，每 20 轮做一次画像合并压缩。
- 上下文组装与 token 裁剪：划选原文 → 长期记忆 → 历史轮次 → 画像/摘要的裁剪优先级。
- 容错兜底：HTTP 400 时识别「模型不支持图片」并去图重试、「超出上下文」并压缩记忆/历史后重试，均通过 `notice` 提示用户。
- 记忆管理面板：按会话查看，搜索 / 标签筛选 / 分页列表，画像手动编辑与重置，单条删除、清空会话记忆、备份 JSON 导入导出。
- 模型配置：OpenAI 兼容 LLM、Embedding API 或本地 transformers.js（offscreen）；base URL 规范化；连接测试；切换 Embedding 模型后提示并重建全部记忆向量。
- 输入能力：图片粘贴 / 上传（压缩到 1536px，`assetId` 存储）、Web Speech API 语音转文字。
- 导出：当前会话 Markdown、记忆备份 JSON 导入导出。
- 首次引导（3 步）、provider 模板、模型能力表。
- MV3 service worker 回收容错：`jobs` 表持久化任务、启动重扫、孤儿清理。
- 开源工程规范：README（中/英）、PRIVACY、CONTRIBUTING、SECURITY、CHANGELOG、CI / Release workflow、Issue / PR 模板、单元测试。
