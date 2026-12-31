# Single Bot export / import

Adds a **Settings → Single Bot export / import** page and a **Bot export / import** button in the Settings header (visible on every Bot settings page), plus three team tools through the DS Bot host plugin SDK (`dsBotPlugins`).

## UI

- `settings.section` (`id: bot-pack`): Bot selector, export options (memory / chat), pack list, import path / name override, result feedback.
- `settings.action` (`id: bot-pack-quick`): header button shown on every Settings page, including a Bot's settings form; opens the same controls in a popover and auto-selects the Bot shown in `.bt-bs-name`.
- Owner-only JSON endpoints under `/api/bot-pack/*` (`GET bots`, `GET list`, `POST export`, `POST import`), all with `auth: 'required'`.

## Tools

- `bot_pack_export` — writes a `.dsbot.json` pack for one Bot: portable profile fields, `bot/memory/bots/<id>/` files, a chat transcript read through `ctx.sessionPersistence`, the chat tail snapshot, and schedules owned by that Bot.
- `bot_pack_import` — validates the pack checksum, creates a new Bot with `rt.createBot`, restores memory files and the chat transcript (`imported-chat.md`), and attaches capabilities that exist in the target team.
- `bot_pack_list` — lists packs in the pack folder.

Authorization: only a Main Bot / owner can export another Bot or import a pack. Private Bots cannot be exported by another Bot. Approval permissions, privacy flags, browser grants, working folders (unless `include_folders` is set), and schedules are never applied on import.

Default pack folder: `<DSH_HOME>/bot/plugin-data/ds-bot-single-pack/packs/`.

Limits: 500 memory files / 20 MiB per pack, 2000 transcript messages, 512 KiB chat tail, 1 MiB HTTP request body.
