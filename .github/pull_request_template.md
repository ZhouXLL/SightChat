## 变更说明

<!-- 这个 PR 做了什么、为什么 -->

## 自查清单

- [ ] `npm run verify`（typecheck + lint + test + build）已通过
- [ ] 没有提交 `dist/`、`release/`、`.env` 或任何真实 API Key / token
- [ ] 新增 / 修改的行为有对应的单元测试（或 PR 中写明了手工验证步骤）
- [ ] 涉及渲染的内容经过 `renderMarkdown`（过滤 XSS）
- [ ] 涉及 IndexedDB 结构变更时，已在 `onupgradeneeded` 中做了版本分支
- [ ] 符合 [CONTRIBUTING.md](../CONTRIBUTING.md) 的提交与代码规范

## 关联 Issue

<!-- 例如 Closes #12 -->
