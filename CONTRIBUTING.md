# 贡献指南

感谢你愿意为 SightChat 出力！以下是参与开发的最小约定。

## 开发流程

1. Fork 仓库并 clone 到本地。
2. 从 `main` 切出特性分支：`feat/xxx`、`fix/xxx`、`docs/xxx`。
3. 安装依赖：`npm install`（Node.js 22+）。
4. 开发并自测：`npm run verify`（typecheck + lint + test + build）必须通过。
5. 提交 PR，填写 PR 模板中的自查清单；CI 全绿后由维护者合并。

## 提交规范

使用 [Conventional Commits](https://www.conventionalcommits.org/)：

```
feat(memory): 支持记忆相似度阈值筛选
fix(background): 修复 SSE 跨 chunk 半行解析
docs(readme): 补充权限说明
test(recall): 补充 rankMemories 单测
chore(deps): 升级 vite
```

scope 建议使用模块名：`content` / `background` / `memory` / `storage` / `options` / `shared` / `offscreen`。

## 代码约定

- TypeScript `strict` 模式；不要使用 `any`，确需使用时在同一行注释理由。
- 关键决策必须写注释：service worker 回收兜底、offscreen 原因、token 裁剪顺序、级联删除事务。
- 模块边界：`src/content/` 不得直接发起外部网络请求、不得接触 API Key；`src/shared/` 只放无副作用的纯函数与类型。
- 所有渲染到页面的模型输出必须经过 `renderMarkdown`（marked + DOMPurify 白名单）。
- 新增运行时依赖需在 PR 中说明理由；不要引入遥测 / 分析类依赖。
- 不要提交 `dist/`、`release/`、`.env`、任何真实密钥或 token。

## 测试

- 纯函数（URL 规范化、token 估算、JSON 容错、召回打分、上下文裁剪、画像 patch）必须有 Vitest 单测。
- 涉及 `chrome.*` API 的代码不强制单测，但 PR 描述中请写明手工验证步骤。

## 发布（维护者）

1. 更新 `CHANGELOG.md`。
2. `npm version patch|minor|major`（`package.json` 是唯一版本来源，构建时注入 `manifest.json`）。
3. 推送 `vX.Y.Z` tag，`release.yml` 会自动构建并创建 GitHub Release。
