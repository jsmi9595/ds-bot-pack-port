import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import {
  LIMITS,
  buildPack,
  buildGroupPack,
  copyWorkspaceTree,
  listPacks,
  renderTranscriptMarkdown,
  verifyAnyPack,
  GROUP_PACK_FORMAT,
  writeMemoryTree,
  writePackAtomic,
  writeWorkspaceTree,
} from './pack.js'

// Keep the on-disk pack folder stable across plugin renames so existing packs stay visible.
const PACK_DIR_ID = 'ds-bot-single-pack'

function safeName(name) {
  return String(name ?? 'bot')
    .replace(/[^a-z0-9\u4e00-\u9fa5._-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'bot'
}

// 导入还原工作文件夹时的子目录名：优先导出时记录的源目录叶子名（ws.leaf，如 AAxiazai），
// 其次 sidecar 目录名，再次源路径叶子名；都没有时调用方回退到 Bot 名。
function wsFolderName(ws) {
  const leaf = String(ws?.leaf ?? '').trim()
  if (leaf) return leaf
  if (ws?.dir) return String(ws.dir)
  const p = String(ws?.path ?? '').trim()
  return p ? basename(p) : ''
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
    return config.packDir ? resolve(config.packDir) : join(rt.home, 'plugin-data', PACK_DIR_ID, 'packs')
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
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-')
      const explicitOut = args.out_file || args.outFile
      const outDirArg = String(args.out_dir ?? args.outDir ?? '').trim()
      let outFile
      if (explicitOut) {
        outFile = resolve(String(explicitOut))
      } else {
        const fileName = `${safeName(target.name)}-${stamp}.dsbot.json`
        if (outDirArg) {
          const dir = resolve(outDirArg)
          mkdirSync(dir, { recursive: true })
          outFile = join(dir, fileName)
        } else {
          outFile = join(packDir(), fileName)
        }
      }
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
          includeWorkspace: args.include_workspace !== false && args.includeWorkspace !== false,
          workspacePath: String(args.workspace_path ?? args.workspacePath ?? '').trim(),
          workspaceSink: `${outFile}.workspace`,
        },
      })
      writePackAtomic(outFile, pack)
      return {
        ok: true,
        botName: target.name,
        file: outFile,
        bytes: readFileSync(outFile).length,
        memoryFiles: pack.payload.memory.length,
        transcriptMessages: pack.payload.transcript.length,
        schedules: pack.payload.schedules.length,
        workspaceFiles: pack.payload.workspace?.files?.length ?? pack.payload.workspace?.fileCount ?? 0,
        workDir: pack.payload.workspace?.path ?? null,
        warnings: Array.isArray(pack.warnings) ? pack.warnings : [],
      }
    } catch (error) {
      return { ok: false, error: `Could not export ${target.name}: ${error.message}` }
    }
  }

  async function materializeEntry(entry, { args = {}, actorId, exec, nameOverride, packFile = '' }) {
    const src = entry.bot
    const warnings = []
    const name = uniqueName(rt, nameOverride || src.name)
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
    const ws = entry.workspace ?? null
    const explicitDest = String(args.work_dir ?? args.workDir ?? '').trim()
    let workDir
    let workspaceFiles = 0
    if (wantFolders) {
      // 还原时保留源目录叶子名（如 AAxiazai）：落到 <所选文件夹>\AAxiazai\，不再拿 Bot 名当目录名。
      const folder = wsFolderName(ws)
      const docs = join(homedir(), 'Documents')
      const importRoot = join(existsSync(docs) ? docs : homedir(), 'ds-bot-imports')
      if (ws?.mode === 'dir' && ws.dir) {
        // 超限包的工作文件夹不在 JSON 里，整树放在包文件旁的 <包名>.workspace/<原目录名>/，原样复制还原。
        const sidecar = join(`${resolve(packFile)}.workspace`, String(ws.dir))
        const parent = explicitDest ? resolve(explicitDest) : importRoot
        workDir = folder ? join(parent, folder) : parent
        if (existsSync(sidecar)) {
          workspaceFiles = copyWorkspaceTree(sidecar, workDir).files
        } else {
          warnings.push(`工作文件夹 sidecar 不在包旁（${sidecar}），未还原`)
        }
      } else if (explicitDest) {
        workDir = folder ? join(resolve(explicitDest), folder) : resolve(explicitDest)
        if (ws?.files?.length) workspaceFiles = writeWorkspaceTree(workDir, ws.files, defaults)
      } else if (ws?.files?.length) {
        const srcPath = typeof ws.path === 'string' && ws.path !== '' && existsSync(ws.path) ? resolve(ws.path) : null
        if (srcPath) {
          workDir = srcPath
        } else {
          workDir = join(importRoot, folder || safeName(name))
          workspaceFiles = writeWorkspaceTree(workDir, ws.files, defaults)
        }
      } else if (typeof src.workDir === 'string' && src.workDir !== '') {
        if (existsSync(src.workDir)) workDir = resolve(src.workDir)
        else warnings.push('source working folder missing on this machine')
      }
    }
    if (workDir) {
      mkdirSync(workDir, { recursive: true })
      try {
        await rt.approveFolder?.(exec ?? {}, { path: workDir, who: { en: `the new Bot ${name}`, zh: `新 Bot ${name} ` } })
      } catch {}
    }
    const created = await rt.createBot({
      name,
      role: src.role ?? '',
      instructions: src.instructions ?? '',
      color: src.color,
      avatar: src.avatar,
      model,
      effort,
      workDir,
      section: src.section,
      createdBy: actorId,
    })
    const destDir = join(rt.home, 'memory', 'bots', created.id)
    let memoryFiles = 0
    if (args.include_memory !== false && args.includeMemory !== false) {
      memoryFiles = writeMemoryTree(destDir, entry.memory ?? [], defaults)
    }
    const capabilities = Array.isArray(src.capabilities)
      ? src.capabilities.filter((c) => typeof c === 'string' && rt.state?.capabilities?.items?.[c])
      : []
    if (capabilities.length) {
      created.capabilities = [...new Set([...(created.capabilities ?? []), ...capabilities])]
      await rt.save()
    }
    const includeChat = args.include_chat !== false && args.includeChat !== false
    if (includeChat && Array.isArray(entry.transcript) && entry.transcript.length) {
      writeFileSync(join(destDir, 'imported-chat.md'), renderTranscriptMarkdown(entry.transcript), 'utf8')
      memoryFiles += 1
    }
    if (entry.chatTail) {
      writeFileSync(join(destDir, 'imported-chat-tail.json'), entry.chatTail, 'utf8')
      memoryFiles += 1
    }
    try {
      await rt.deliver({
        toId: created.id,
        fromName: 'Bot Pack Import',
        role: 'note',
        text: `Imported from "${src.name}" on ${new Date().toISOString()}. ${entry.transcript?.length ?? 0} chat messages are saved in imported-chat.md.`,
        wake: false,
        recordExchange: false,
      })
    } catch {}
    return {
      botId: created.id,
      botName: created.name,
      sourceName: src.name,
      memoryFiles,
      transcriptMessages: entry.transcript?.length ?? 0,
      schedules: entry.schedules?.length ?? 0,
      workDir: workDir ?? null,
      workspaceFiles,
      warnings,
    }
  }

  async function importBot({ args = {}, actorId, isMain, exec }) {
    await rt.load()
    if (!isMain) return { ok: false, error: 'Only the Main Bot can import a Bot pack.' }
    const file = resolve(String(args.file ?? ''))
    if (!file || !existsSync(file)) return { ok: false, error: `Pack file not found: ${file}` }
    let pack
    try {
      pack = verifyAnyPack(JSON.parse(readFileSync(file, 'utf8')))
    } catch (error) {
      return { ok: false, error: `Invalid pack: ${error.message}` }
    }
    try {
      if (pack.format === GROUP_PACK_FORMAT) {
        const bots = []
        const warnings = []
        for (const entry of pack.payload.bots) {
          const result = await materializeEntry(entry, { args, actorId, exec, packFile: file })
          bots.push(result)
          warnings.push(...result.warnings)
        }
        return {
          ok: true,
          group: true,
          section: pack.source?.section ?? '',
          botCount: bots.length,
          bots,
          warnings,
        }
      }
      const result = await materializeEntry(pack.payload, { args, actorId, exec, nameOverride: args.name || args.nameOverride, packFile: file })
      return { ok: true, ...result }
    } catch (error) {
      return { ok: false, error: `Could not import pack: ${error.message}` }
    }
  }

  async function exportGroup({ args = {}, isMain }) {
    await rt.load()
    if (!isMain) return { ok: false, error: 'Only the Main Bot can export a whole section.' }
    const section = String(args.section ?? args.group ?? '').trim()
    if (!section) return { ok: false, error: 'section is required for a group export.' }
    try {
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-')
      const explicitOut = args.out_file || args.outFile
      const outDirArg = String(args.out_dir ?? args.outDir ?? '').trim()
      let outFile
      if (explicitOut) {
        outFile = resolve(String(explicitOut))
      } else {
        const fileName = `${safeName(section)}-${stamp}.dsbot.json`
        if (outDirArg) {
          const dir = resolve(outDirArg)
          mkdirSync(dir, { recursive: true })
          outFile = join(dir, fileName)
        } else {
          outFile = join(packDir(), fileName)
        }
      }
      const pack = await buildGroupPack({
        rt,
        ctx,
        config,
        section,
        options: {
          includeMemory: args.include_memory !== false && args.includeMemory !== false,
          includeChat: args.include_chat !== false && args.includeChat !== false,
          includeTail: args.include_tail !== false && args.includeTail !== false,
          includeSchedules: args.include_schedules !== false && args.includeSchedules !== false,
          includeWorkspace: args.include_workspace !== false && args.includeWorkspace !== false,
          workspacePath: String(args.workspace_path ?? args.workspacePath ?? '').trim(),
          workspaceSink: `${outFile}.workspace`,
        },
      })
      writePackAtomic(outFile, pack)
      return {
        ok: true,
        group: true,
        section,
        file: outFile,
        bytes: readFileSync(outFile).length,
        bots: pack.payload.bots.map((e) => ({
          name: e.bot.name,
          memoryFiles: e.memory.length,
          transcriptMessages: e.transcript.length,
          workspaceFiles: e.workspace?.files?.length ?? e.workspace?.fileCount ?? 0,
          schedules: e.schedules.length,
        })),
        warnings: Array.isArray(pack.warnings) ? pack.warnings : [],
      }
    } catch (error) {
      return { ok: false, error: `Could not export section ${section}: ${error.message}` }
    }
  }

  return {
    packDir,
    callerOf,
    exportBot,
    exportGroup,
    importBot,
    listBotPacks: (dir) => listPacks(dir || packDir()),
    ownerActorId: () => rt.state?.mainBotIds?.[0] ?? Object.keys(rt.state?.bots ?? {})[0] ?? null,
  }
}
