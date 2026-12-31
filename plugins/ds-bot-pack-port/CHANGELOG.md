# 更新日志（Changelog）

版本约定：**每次更新都改版本号，并在这里写清楚改了哪些东西**。功能批量升次版本号（0.5.0 → 0.6.0），修补缺陷升修订号（0.5.0 → 0.5.1）。版本号三处同步改：`package.json`、`src/index.js` 的 `version`、仓库根 `registry.json` 条目的 `version`——catalog 安装与「检查更新」读的是 package.json / registry.json 的版本，插件页显示的是 `src/index.js` 的。

## 0.6.0 — 2026-12-31

- 导入新增「选择文件…」：隐藏 `<input type="file">`（accept `.dsbot.json,.json`）+ 桌面壳 `__DSH_HOST_PATHS__.pathFor`（`webUtils.getPathForFile`，壳内附件转 `@path` 芯片同款桥）把选中文件解析成绝对路径填入包路径；纯浏览器环境退 `File.path`，再拿不到则提示手动输入

## 0.5.0 — 2026-12-31

- 导出可选目标文件夹：`out_dir` 参数 + 界面「选择文件夹…」原生选择器（`window.__DSH_DIRECTORY_PICKER__`，网页环境退回 uiWorkspace）
- 分组导出：`section` 参数 / 界面「整个分组」模式，一个分组一个 `ds-bot-group-pack`；导入逐个还原，`section` 随包保留；分组名经 `sectionId → state.sections` 反查
- 超限工作文件夹兜底：不再跳过——整树原样复制到包旁 `<包名>.dsbot.json.workspace\<原目录名>\` sidecar 目录（无限额），包内记 `workspace: { mode: 'dir', dir, leaf, fileCount, bytes }`；导入勾「恢复工作文件夹」时原样复制回去
- 工作文件夹目录名保留：包内记源目录叶子名 `leaf`（如 `AAxiazai`），sidecar 目录以原目录名命名（同名自动加 `-2` 后缀）；导入时内容落到 `<所选文件夹>\<原目录名>\`，不再用 Bot 名当目录名
- 仓库根新增 `registry.json`（schemaVersion 1）作为插件目录源，安装 spec `github:jsmi9595/ds-bot-pack-port#main&path:plugins/ds-bot-pack-port`
- 同步 GitHub 仓库 jsmi9595/ds-bot-pack-port，配 `scripts/push-github.ps1`
- README / docs/DETAIL 同步

## 0.4.0 及更早 — 2026-12-30（开发期未逐一记录，合并补记）

- 初版：单 Bot 导出/导入（资料、记忆、聊天记录、工作文件夹 base64 入包），`bot_pack_export` / `bot_pack_import` / `bot_pack_list` 工具，sha256 校验，限额（记忆 500 文件 / 20 MiB、工作文件夹 2000 文件 / 50 MiB、聊天 2000 条）
- 设置页分区 + 侧边栏图标入口；右上角按钮移除；槽位门控（客户端每 2 秒探测 `/api/bot-pack/list`，200=开 / 404=关，插件页开关同时管住工具与界面入口）
- `workspace_path` 子目录导出；界面改单卡片、全中文文案
