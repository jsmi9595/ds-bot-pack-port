import { resolve } from 'node:path'
import { createOperations } from './operations.js'

export function mount(host, config = {}) {
  const { rt } = host
  const ops = createOperations({ rt, ctx: host.ctx, config })
  const disposers = []

  disposers.push(host.registerTool(host.defineTool({
    name: 'bot_pack_export',
    description: 'Export one Bot (profile, memory, chat transcript, working folder) into a portable .dsbot.json pack file. Main Bots may export any Bot; other Bots may export only themselves.',
    parameters: {
      bot: { type: 'string', description: 'Bot name or id to export; leave out to export yourself' },
      section: { type: 'string', description: 'Export a whole section (分组): every Bot whose section matches, into one group pack; takes precedence over bot' },
      out_file: { type: 'string', description: 'Absolute output path ending in .dsbot.json; defaults to the plugin pack folder' },
      out_dir: { type: 'string', description: 'Destination folder for the pack file; created if missing; the file name is <Bot>-<timestamp>.dsbot.json; overrides the default pack folder' },
      include_memory: { type: 'boolean', description: 'Include the Bot memory files (default true)' },
      include_chat: { type: 'boolean', description: 'Include the Bot chat transcript (default true)' },
      include_tail: { type: 'boolean', description: 'Include the chat tail snapshot (default true)' },
      include_schedules: { type: 'boolean', description: 'Include schedules owned by the Bot (default true)' },
      include_workspace: { type: 'boolean', description: 'Include the Bot working folder contents, skipping node_modules/.git/dist/build etc (default true)' },
      workspace_path: { type: 'string', description: 'Subfolder of the Bot workDir to pack (relative, or absolute inside it); leave empty for the whole working folder. A tree over the limits is skipped with a warning instead of failing the export' },
    },
    async execute(args = {}, exec) {
      const caller = ops.callerOf(exec)
      if (String(args.section ?? args.group ?? '').trim()) {
        const result = await ops.exportGroup({ args, isMain: caller.isMain })
        if (!result.ok) return result.error
        const lines = result.bots.map((b) => `${b.name} (${b.memoryFiles}m/${b.transcriptMessages}c/${b.workspaceFiles}w)`).join(', ')
        return `Exported section "${result.section}" (${result.bots.length} Bots: ${lines}) to ${result.file} (${result.bytes} bytes).${result.warnings?.length ? ` Warnings: ${result.warnings.join('; ')}.` : ''}`
      }
      const result = await ops.exportBot({ args, actorId: caller.id, isMain: caller.isMain })
      if (!result.ok) return result.error
      return `Exported ${result.botName} to ${result.file} (${result.memoryFiles} memory files, ${result.transcriptMessages} chat messages, ${result.workspaceFiles} workspace files, ${result.schedules} schedules).${result.warnings?.length ? ` Warnings: ${result.warnings.join('; ')}.` : ''}`
    },
  })))

  disposers.push(host.registerTool(host.defineTool({
    name: 'bot_pack_import',
    description: 'Import a .dsbot.json pack (single-Bot or group/section pack) as new Bot(s) on the team. Main Bot only. Profile, memory, chat transcript and (with include_folders) the working folder are restored; approval permissions are never imported.',
    parameters: {
      file: { type: 'string', required: true, description: 'Absolute path to a .dsbot.json pack file' },
      name: { type: 'string', description: 'Override the imported Bot name' },
      include_memory: { type: 'boolean', description: 'Restore memory files (default true)' },
      include_chat: { type: 'boolean', description: 'Save the chat transcript into the new Bot memory (default true)' },
      include_folders: { type: 'boolean', description: 'Restore the working folder, keeping the original folder name as a subfolder (e.g. AAxiazai): under work_dir when given, otherwise <Documents>/ds-bot-imports; the source path is reused when it exists on this machine (default false)' },
      work_dir: { type: 'string', description: 'Parent folder for the working files; contents land in <work_dir>\\<original folder name>; defaults to <Documents>/ds-bot-imports, reusing the source path when it exists' },
    },
    async execute(args = {}, exec) {
      const caller = ops.callerOf(exec)
      const result = await ops.importBot({ args, actorId: caller.id, isMain: caller.isMain, exec })
      if (!result.ok) return result.error
      if (result.group) {
        const lines = result.bots.map((b) => `"${b.sourceName}"→"${b.botName}"`).join(', ')
        return `Imported section "${result.section}" (${result.botCount} Bots: ${lines}).${result.warnings.length ? ` Warnings: ${result.warnings.join('; ')}.` : ''}`
      }
      return `Imported "${result.sourceName}" as "${result.botName}" (${result.botId}). Restored ${result.memoryFiles} memory files, ${result.transcriptMessages} chat messages${result.workspaceFiles ? ` and ${result.workspaceFiles} working folder files${result.workDir ? ` at ${result.workDir}` : ''}` : ''}.${result.warnings.length ? ` Warnings: ${result.warnings.join('; ')}.` : ''} Schedules in pack: ${result.schedules} (not auto-created).`
    },
  })))

  disposers.push(host.registerTool(host.defineTool({
    name: 'bot_pack_list',
    description: 'List exported .dsbot.json packs stored in the plugin pack folder.',
    parameters: {
      dir: { type: 'string', description: 'Directory to scan; defaults to the plugin pack folder' },
    },
    execute(args = {}, exec) {
      const caller = ops.callerOf(exec)
      if (!caller.bot) return 'Only Bots on the team can list packs.'
      const dir = args.dir ? resolve(String(args.dir)) : ops.packDir()
      const packs = ops.listBotPacks(dir)
      if (!packs.length) return `No packs in ${dir}.`
      return packs.map((p) => `${p.name} | ${p.botName ?? '?'} | ${p.bytes} bytes | ${p.exportedAt ?? '?'}`).join('\n')
    },
  })))

  return () => {
    for (const d of disposers.reverse()) {
      try { d?.() } catch {}
    }
  }
}
