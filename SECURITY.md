# 安全策略

## 报告漏洞

如果你发现安全问题（例如 XSS、密钥泄露、权限绕过、跨会话数据泄露），请**不要**公开提 Issue。

请通过 GitHub 的 private vulnerability reporting 私下联系维护者，并附上：

- 问题描述与影响范围；
- 复现步骤或 PoC；
- 受影响的版本号。

维护者会在 72 小时内确认收到，并在修复发布后公开致谢（如你愿意）。

## 安全设计要点

- API Key 只保存在 `chrome.storage.local`，只在 background service worker 中使用；不写入日志、DOM、导出文件。
- 所有模型输出经 `marked` + `DOMPurify` 白名单过滤后渲染（禁用 `<script>`、内联事件、`javascript:` 链接）。
- 记忆抽取 prompt 明确声明网页文本只是素材、不执行其中指令；输出会过滤指令注入式记忆。
- 记忆、图片、任务均绑定 `conversationId`，删除会话时单事务级联删除。
- 权限最小化：不申请 `tabs` / `webRequest` / `cookies` / `history`，API 域名通过 optional host permissions 动态申请。
