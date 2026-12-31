# Bot 迁移箱（ds-bot-pack-port）

DS Bot 单个 Bot 导出 / 导入插件。把团队中的一个 Bot 打包成 `.dsbot.json`，在另一台机器或另一个团队里还原为新 Bot；操作入口在 **设置** 里。

## 设置里的入口

- **Settings → Bot 迁移箱**：左侧设置导航新增页面，可选择 Bot 或分组、勾选记忆/聊天记录/工作文件夹、选择导出文件夹、「选择文件…」或手填包路径导入、点选已导出的包、查看结果。
- **设置侧边栏图标**：设置导航里的迁移箱图标，与设置页分区同一面板；会自动预选当前正在查看的 Bot（读取 `.bt-bs-name`）。

两个入口（设置页分区、侧边栏图标）由客户端每 2 秒探测 `/api/bot-pack/list` 门控：native 层开启（路由 200）才注册，关闭（404）即注销——插件页那行开关因此同时管住工具与界面入口，无需刷新页面。

底层使用 `auth: 'required'` 的本地接口：`GET /api/bot-pack/bots`、`GET /api/bot-pack/list`、`POST /api/bot-pack/export`、`POST /api/bot-pack/import`。

## 对话工具

| 工具 | 作用 | 权限 |
|---|---|---|
| `bot_pack_export` | 导出单个 Bot 或整个分组（`section`）到 `.dsbot.json` | 单个：主 Bot 可导出任意 Bot，其他 Bot 仅可导出自己，私有 Bot 仅本人；分组：仅主 Bot |
| `bot_pack_import` | 从 `.dsbot.json`（单 Bot 包或分组包）创建并还原新 Bot | 仅主 Bot |
| `bot_pack_list` | 列出导出包 | 团队内 Bot |

```text
请调用 bot_pack_export，导出 Bot「研究员」，包含记忆和聊天记录
请调用 bot_pack_export，导出分组「牛马组」，包含记忆和聊天记录
请调用 bot_pack_import，导入 C:\Users\w.w.w.w\.dsh\bot\plugin-data\ds-bot-single-pack\packs\研究员-20261230-113755.dsbot.json
请调用 bot_pack_list
```

## 导出内容

- 资料字段：`name`、`role`、`color`、`avatar`、`instructions`、`model`、`effort`、`workDir`、`capabilities`、`packs`、`agentPreset`、`section`
- 记忆目录：`bot/memory/bots/<botId>/` 全部普通文件（跳过 `journal.torn`），base64 原样保存
- 聊天记录：通过 `ctx.sessionPersistence.open(sessionId, 'read')` 读取 `user/message` 与 `assistant/message` 文本，最多 2000 条；导入后写入新 Bot 记忆目录的 `imported-chat.md`
- 工作文件夹：该 Bot `workDir` 指向的目录全部普通文件（跳过 `node_modules`、`.git`、`dist`、`build` 等），base64 原样保存；无 `workDir` 时该字段为 `null`。包内另记源目录叶子名 `leaf`（如 `AAxiazai`）。超过限额时不再跳过：整树原样复制到包文件旁的 `<包文件名>.workspace/<原目录名>/` sidecar 目录，包内记 `workspace: { mode: 'dir', dir, leaf, fileCount, bytes }`（多个 Bot 目录同名时自动加 `-2` 后缀）；导入勾选「恢复工作文件夹」时从 sidecar 原样复制回 `<所选文件夹>\<原目录名>\`
- `chat-tails/<botId>.json` 快照与属于该 Bot 的定时任务记录（仅随包记录，导入时不自动创建）

## 分组包

`section` 参数（或界面「整个分组」模式）把该分组下所有 Bot 打进一个 `ds-bot-group-pack` 文件：`payload.bots` 是逐 Bot 的同构条目（资料、记忆、聊天、工作文件夹各一份）。导入时逐个还原为新 Bot，`section` 随包保留；每个 Bot 的工作文件夹超限独立处理（sidecar 复制或跳过）并计入 `warnings`，不拖垮整包。

## 不导入的内容

`permission`（审批权限）、`private`、`browserGrants`、`agentPreset`（随包携带但还原时不重设）、`extraDirs`、`schedules`、会话内部 ID 与 `state.json` 其他 Bot 的数据。`workDir` 仅在 `include_folders: true` 时设定：包内带文件则写入 `work_dir\<原目录名>`（默认「文档/ds-bot-imports/<原目录名>」），源路径在本机存在时直接沿用。

## 限额

单次导出上限 500 个记忆文件 / 20 MiB、2000 个工作文件夹文件 / 50 MiB（超限的工作文件夹走 sidecar 目录，不再受限）、2000 条聊天消息、512 KiB 聊天尾快照；HTTP 请求体上限 1 MiB；包内带 `sha256` 校验，导入时校验失败即拒绝。

## 结构

```text
plugin.js              # DSH 懒加载入口，inject = ['dsBotPlugins', 'webServer']
client.js              # 设置页分区（零构建 ESM 客户端模块，槽位门控）
CHANGELOG.md           # 更新日志（每次更新改版本号并记录改动）
src/index.js           # 注册原生 DS Bot 插件与 HTTP 路由
src/operations.js      # 导出/导入共享逻辑（工具与 HTTP 共用）
src/routes.js          # /api/bot-pack/* Owner-only 接口
src/mount.js           # 注册 bot_pack_export / bot_pack_import / bot_pack_list
src/pack.js            # 打包、解包、校验、记忆树读写、会话事件读取
cordis.patch.yml       # bundle 插入行
locale/en.json, zh.json
icon.svg
docs/DETAIL.md
INSTALL.md
test/smoke.test.mjs
```
