# 在其他设备安装 ds-bot-single-pack-v2 (0.3.0)

前置：目标设备已安装 DS Bot 0.4.15 + DeepSeek Harness 0.3.0-rc.5（或兼容版本），且 DS Bot 已启用。

1. 把整个解压目录放在**本机固定目录**（不要放在 UNC 网络路径或映射盘上，宿主无法穿越 UNC junction）。推荐：
   - Windows：`C:\Users\<用户名>\.dsh\bot\workspace\plugins\ds-bot-single-pack`
   - macOS/Linux：`~/.dsh/bot/workspace/plugins/ds-bot-single-pack`
2. 安装（任选其一）：
   - 界面：DS Bot **Settings → Plugins → Add plugin**，选择解压后的目录；首次激活若显示 `consent-required`，在同一页点批准。
   - 命令行：`dsh plugin --profile <profile> add "<解压目录绝对路径>"`
   - 或让主 Bot 调用 `plugin_manager`：`install_bundle`，target 为解压目录绝对路径。
3. 验证：设置左侧出现「单个 Bot 导出 / 导入」，设置右上角出现「Bot 导出 / 导入」按钮；点开后 Bot 下拉框列出团队全部 Bot。
4. 迁移 Bot：把源机 `<DSH_HOME>/bot/plugin-data/ds-bot-single-pack/packs/*.dsbot.json` 复制到目标机同目录，在设置页点包条目填入路径后「导入」，或直接粘贴绝对路径。

包格式 `.dsbot.json` 带 sha256 校验；导入会创建新 Bot，不会覆盖目标团队已有 Bot；审批权限、私有标记与工作目录不会带入。
