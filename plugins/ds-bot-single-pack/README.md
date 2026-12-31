# ds-bot-single-pack

单个 Bot 导出 / 导入插件。把 DS Bot 团队中的一个 Bot 打包成 `.dsbot.json`，在另一台机器或另一个团队里还原为新 Bot；操作入口已放进 **设置** 里。

## 设置里的入口

- **Settings → 单个 Bot 导出 / 导入**：左侧设置导航新增页面，可选择 Bot、勾选记忆/聊天记录、导出、填写包路径导入、点选已导出的包、查看结果。
- **设置右上角「Bot 导出 / 导入」按钮**：在每个设置页面（包括 `Team → Bots` 里某个 Bot 的设置页）都可见，点开即用；会自动预选当前正在查看的 Bot（读取 `.bt-bs-name`）。

底层使用 `auth: 'required'` 的本地接口：`GET /api/bot-pack/bots`、`GET /api/bot-pack/list`、`POST /api/bot-pack/export`、`POST /api/bot-pack/import`。

## 对话工具

| 工具 | 作用 | 权限 |
|---|---|---|
| `bot_pack_export` | 导出单个 Bot 到 `.dsbot.json` | 主 Bot 可导出任意 Bot；其他 Bot 仅可导出自己；私有 Bot 仅本人 |
| `bot_pack_import` | 从 `.dsbot.json` 创建并还原新 Bot | 仅主 Bot |
| `bot_pack_list` | 列出导出包 | 团队内 Bot |

```text
请调用 bot_pack_export，导出 Bot「研究员」，包含记忆和聊天记录
请调用 bot_pack_import，导入 C:\Users\w.w.w.w\.dsh\bot\plugin-data\ds-bot-single-pack\packs\研究员-20261230-113755.dsbot.json
请调用 bot_pack_list
```

## 导出内容

- 资料字段：`name`、`role`、`color`、`avatar`、`instructions`、`model`、`effort`、`capabilities`、`packs`、`agentPreset`
- 记忆目录：`bot/memory/bots/<botId>/` 全部普通文件（跳过 `journal.torn`），base64 原样保存
- 聊天记录：通过 `ctx.sessionPersistence.open(sessionId, 'read')` 读取 `user/message` 与 `assistant/message` 文本，最多 2000 条；导入后写入新 Bot 记忆目录的 `imported-chat.md`
- `chat-tails/<botId>.json` 快照与属于该 Bot 的定时任务记录（仅随包记录，导入时不自动创建）

## 不导入的内容

`permission`（审批权限）、`private`、`browserGrants`、`agentPreset`、`workDir`/`extraDirs`（`include_folders: true` 且目标路径存在时才尝试设定工作目录）、`schedules`、会话内部 ID 与 `state.json` 其他 Bot 的数据。

## 限额

单次导出上限 500 个记忆文件 / 20 MiB、2000 条聊天消息、512 KiB 聊天尾快照；HTTP 请求体上限 1 MiB；包内带 `sha256` 校验，导入时校验失败即拒绝。

## 结构

```text
plugin.js              # DSH 懒加载入口，inject = ['dsBotPlugins', 'webServer']
client.js              # 设置页 + 设置顶栏按钮（零构建 ESM 客户端模块）
src/index.js           # 注册原生 DS Bot 插件与 HTTP 路由
src/operations.js      # 导出/导入共享逻辑（工具与 HTTP 共用）
src/routes.js          # /api/bot-pack/* Owner-only 接口
src/mount.js           # 注册 bot_pack_export / bot_pack_import / bot_pack_list
src/pack.js            # 打包、解包、校验、记忆树读写、会话事件读取
cordis.patch.yml       # bundle 插入行
locale/en.json, zh.json
icon.svg
docs/DETAIL.md
test/smoke.test.mjs
```
