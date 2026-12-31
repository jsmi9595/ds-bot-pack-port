import { resolve } from 'node:path'
import { createOperations } from './operations.js'

export function mount(host, config = {}) {
  const { rt } = host
  const ops = createOperations({ rt, ctx: host.ctx, config })
  const disposers = []

  disposers.push(host.registerTool(host.defineTool({
    name: 'bot_pack_export',
    description: 'Export one Bot (profile, memory, chat transcript) into a portable .dsbot.json pack file. Main Bots may export any Bot; other Bots may export only themselves.',
    parameters: {
      bot: { type: 'string', description: 'Bot name or id to export; leave out to export yourself' },
      out_file: { type: 'string', description: 'Absolute output path ending in .dsbot.json; defaults to the plugin pack folder' },
      include_memory: { type: 'boolean', description: 'Include the Bot memory files (default true)' },
      include_chat: { type: 'boolean', description: 'Include the Bot chat transcript (default true)' },
      include_tail: { type: 'boolean', description: 'Include the chat tail snapshot (default true)' },
      include_schedules: { type: 'boolean', description: 'Include schedules owned by the Bot (default true)' },
    },
    async execute(args = {}, exec) {
      const caller = ops.callerOf(exec)
      const result = await ops.exportBot({ args, actorId: caller.id, isMain: caller.isMain })
      if (!result.ok) return result.error
      return `Exported ${result.botName} to ${result.file} (${result.memoryFiles} memory files, ${result.transcriptMessages} chat messages, ${result.schedules} schedules).`
    },
  })))

  disposers.push(host.registerTool(host.defineTool({
    name: 'bot_pack_import',
    description: 'Import a .dsbot.json pack as a new Bot on the team. Main Bot only. Profile, memory and chat transcript are restored; approval permissions and folder access are never imported.',
    parameters: {
      file: { type: 'string', required: true, description: 'Absolute path to a .dsbot.json pack file' },
      name: { type: 'string', description: 'Override the imported Bot name' },
      include_memory: { type: 'boolean', description: 'Restore memory files (default true)' },
      include_chat: { type: 'boolean', description: 'Save the chat transcript into the new Bot memory (default true)' },
      include_folders: { type: 'boolean', description: 'Try to keep the source working folder (default false)' },
    },
    async execute(args = {}, exec) {
      const caller = ops.callerOf(exec)
      const result = await ops.importBot({ args, actorId: caller.id, isMain: caller.isMain })
      if (!result.ok) return result.error
      return `Imported "${result.sourceName}" as "${result.botName}" (${result.botId}). Restored ${result.memoryFiles} memory files and ${result.transcriptMessages} chat messages.${result.warnings.length ? ` Warnings: ${result.warnings.join('; ')}.` : ''} Schedules in pack: ${result.schedules} (not auto-created).`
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
