# Bot Pack Port

Adds a **Settings → Bot 迁移箱** page and a **Bot 迁移箱** button in the Settings header (visible on every Bot settings page), plus three team tools through the DS Bot host plugin SDK (`dsBotPlugins`).

## UI

- `settings.section` (`id: bot-pack-port`): Bot selector, export options (memory / chat), pack list, import path / name override, result feedback.
- `settings.action` (`id: bot-pack-port-quick`): header button shown on every Settings page, including a Bot's settings form; opens the same controls in a popover and auto-selects the Bot shown in `.bt-bs-name`.
- Owner-only JSON endpoints under `/api/bot-pack/*` (`GET bots`, `GET list`, `POST export`, `POST import`), all with `auth: 'required'`.
- Slot gating: the three client slots are registered/unregistered by a 2 s poll of `/api/bot-pack/list` (200 = native plugin mounted, 404 = disabled), so the Plugins-page toggle controls the UI entries live without a page refresh.

## Tools

- `bot_pack_export` — writes a `.dsbot.json` pack for one Bot: portable profile fields (incl. `workDir`, `section`), `bot/memory/bots/<id>/` files, a chat transcript read through `ctx.sessionPersistence`, the chat tail snapshot, schedules owned by that Bot, and the working folder contents (`workDir`, skipping node_modules/.git/dist/build etc). With `section`, every Bot in that section is packed into one `ds-bot-group-pack` (`payload.bots`); an over-limit working folder is skipped per Bot with a warning instead of failing the export.
- `bot_pack_import` — validates the pack checksum, creates a new Bot with `rt.createBot`, restores memory files and the chat transcript (`imported-chat.md`), restores the working folder when `include_folders` is set (files written under `<work_dir>/<original folder name>` keeping the source leaf name, default `<Documents>/ds-bot-imports/<original folder name>`, or the source path reused when it exists), and attaches capabilities that exist in the target team.
- `bot_pack_list` — lists packs in the pack folder.

Authorization: only a Main Bot / owner can export another Bot or import a pack. Private Bots cannot be exported by another Bot. Approval permissions, privacy flags, browser grants, and schedules are never applied on import; the working folder is restored only with `include_folders`.

Default pack folder: `<DSH_HOME>/bot/plugin-data/ds-bot-single-pack/packs/` (kept stable across the rename so existing packs remain visible).

Limits: 500 memory files / 20 MiB per pack, 2000 workspace files / 50 MiB (an oversize workspace is copied whole into a `<pack>.workspace/<original folder name>/` sidecar dir next to the pack instead of being limited), 2000 transcript messages, 512 KiB chat tail, 1 MiB HTTP request body.
