import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  LIMITS,
  buildPack,
  listPacks,
  renderTranscriptMarkdown,
  verifyPack,
  writeMemoryTree,
  writePackAtomic,
} from './pack.js'

const PLUGIN_ID = 'ds-bot-single-pack'

function safeName(name) {
  return String(name ?? 'bot')
    .replace(/[^a-z0-9\u4e00-\u9fa5._-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'bot'
}

function uniqueName(rt, base) {
  const raw = String(base ?? '').trim().slice(0, 40) || 'Imported Bot'
  let candidate = raw
  let n = 2
  while (rt.findBot?.(candidate)) {
    const suffix = ` (导入${n})`
    candidate = `${raw.slice(0, 40 - suffix.length)}${suffix}`
    n += 1
  }
  return candidate
}

export function createOperations({ rt, ctx, config = {} }) {
  const defaults = { ...LIMITS, ...(config.limits ?? {}) }

  function packDir() {
    return config.packDir ? resolve(config.packDir) : join(rt.home, 'plugin-data', PLUGIN_ID, 'packs')
  }

  function callerOf(exec) {
    const id = rt.selfOf?.(exec?.agent?.id)
    const bot = id ? rt.botOf?.(id) : undefined
    return { id, bot, isMain: id ? rt.isMain?.(id) === true : false }
  }

  async function exportBot({ args = {}, actorId, isMain }) {
    await rt.load()
    const callerBot = actorId ? rt.botOf?.(actorId) : undefined
    if (!callerBot) return { ok: false, error: 'Only Bots on the team can export a Bot pack.' }
    const target = args.bot ? rt.findBot(args.bot) : callerBot
    if (!target) return { ok: false, error: `No Bot named ${args.bot}.` }
    if (target.id !== actorId && !isMain) {
      return { ok: false, error: 'Only the Main Bot can export another Bot. Leave out bot to export yourself.' }
    }
    if (target.private === true && target.id !== actorId) {
      return { ok: false, error: 'Private Bots cannot be exported by another Bot.' }
    }
    try {
      const pack = await buildPack({
        rt,
        ctx,
        config,
        target,
        options: {
          includeMemory: args.include_memory !== false && args.includeMemory !== false,
          includeChat: args.include_chat !== false && args.includeChat !== false,
          includeTail: args.include_tail !== false && args.includeTail !== false,
          includeSchedules: args.include_schedules !== false && args.includeSchedules !== false,
        },
      })
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-')
      const explicitOut = args.out_file || args.outFile
      const outFile = explicitOut
        ? resolve(String(explicitOut))
        : join(packDir(), `${safeName(target.name)}-${stamp}.dsbot.json`)
      writePackAtomic(outFile, pack)
      return {
        ok: true,
        botName: target.name,
        file: outFile,
        bytes: readFileSync(outFile).length,
        memoryFiles: pack.payload.memory.length,
        transcriptMessages: pack.payload.transcript.length,
        schedules: pack.payload.schedules.length,
      }
    } catch (error) {
      return { ok: false, error: `Could not export ${target.name}: ${error.message}` }
    }
  }

  async function importBot({ args = {}, actorId, isMain }) {
    await rt.load()
    if (!isMain) return { ok: false, error: 'Only the Main Bot can import a Bot pack.' }
    const file = resolve(String(args.file ?? ''))
    if (!file || !existsSync(file)) return { ok: false, error: `Pack file not found: ${file}` }
    let pack
    try {
      pack = verifyPack(JSON.parse(readFileSync(file, 'utf8')))
    } catch (error) {
      return { ok: false, error: `Invalid pack: ${error.message}` }
    }
    const src = pack.payload.bot
    const warnings = []
    const name = uniqueName(rt, args.name || src.name)
    if (name !== src.name) warnings.push(`name changed to "${name}"`)
    let model = src.model
    if (model) {
      try {
        model = await rt.resolveModel(model)
      } catch (error) {
        warnings.push(`model "${src.model}" unavailable, using default (${error.message})`)
        model = undefined
      }
    }
    let effort = src.effort
    if (effort && !model) {
      warnings.push('thinking level dropped with unavailable model')
      effort = undefined
    }
    const wantFolders = args.include_folders === true || args.includeFolders === true
    const workDir = wantFolders && src.workDir && existsSync(src.workDir) ? src.workDir : undefined
    if (wantFolders && src.workDir && !workDir) warnings.push('source working folder missing on this machine')
    try {
      const created = await rt.createBot({
        name,
        role: src.role ?? '',
        instructions: src.instructions ?? '',
        color: src.color,
        avatar: src.avatar,
        model,
        effort,
        workDir,
        createdBy: actorId,
      })
      const destDir = join(rt.home, 'memory', 'bots', created.id)
      let memoryFiles = 0
      if (args.include_memory !== false && args.includeMemory !== false) {
        memoryFiles = writeMemoryTree(destDir, pack.payload.memory ?? [], defaults)
      }
      const capabilities = Array.isArray(src.capabilities)
        ? src.capabilities.filter((c) => typeof c === 'string' && rt.state?.capabilities?.items?.[c])
        : []
      if (capabilities.length) {
        created.capabilities = [...new Set([...(created.capabilities ?? []), ...capabilities])]
        await rt.save()
      }
      const includeChat = args.include_chat !== false && args.includeChat !== false
      if (includeChat && Array.isArray(pack.payload.transcript) && pack.payload.transcript.length) {
        writeFileSync(join(destDir, 'imported-chat.md'), renderTranscriptMarkdown(pack.payload.transcript), 'utf8')
        memoryFiles += 1
      }
      if (pack.payload.chatTail) {
        writeFileSync(join(destDir, 'imported-chat-tail.json'), pack.payload.chatTail, 'utf8')
        memoryFiles += 1
      }
      try {
        await rt.deliver({
          toId: created.id,
          fromName: 'Bot Pack Import',
          role: 'note',
          text: `Imported from "${pack.source?.botName ?? src.name}" on ${pack.exportedAt}. ${pack.payload.transcript?.length ?? 0} chat messages are saved in imported-chat.md.`,
          wake: false,
          recordExchange: false,
        })
      } catch {}
      return {
        ok: true,
        botId: created.id,
        botName: created.name,
        sourceName: pack.source?.botName ?? src.name,
        memoryFiles,
        transcriptMessages: pack.payload.transcript?.length ?? 0,
        schedules: pack.payload.schedules?.length ?? 0,
        warnings,
      }
    } catch (error) {
      return { ok: false, error: `Could not import pack: ${error.message}` }
    }
  }

  return {
    packDir,
    callerOf,
    exportBot,
    importBot,
    listBotPacks: (dir) => listPacks(dir || packDir()),
    ownerActorId: () => rt.state?.mainBotIds?.[0] ?? Object.keys(rt.state?.bots ?? {})[0] ?? null,
  }
}
