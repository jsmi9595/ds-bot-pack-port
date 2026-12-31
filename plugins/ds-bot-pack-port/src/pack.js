import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { copyFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export const PACK_FORMAT = 'ds-bot-single-pack'
export const GROUP_PACK_FORMAT = 'ds-bot-group-pack'
export const PACK_VERSION = 1

export const LIMITS = Object.freeze({
  maxMemoryBytes: 20 * 1024 * 1024,
  maxMemoryFiles: 500,
  maxTranscriptMessages: 2000,
  maxInstructionsChars: 200000,
  maxTailBytes: 512 * 1024,
  maxWorkspaceBytes: 50 * 1024 * 1024,
  maxWorkspaceFiles: 2000,
})

const PORTABLE_KEYS = [
  'name',
  'role',
  'color',
  'avatar',
  'instructions',
  'model',
  'effort',
  'workDir',
  'capabilities',
  'packs',
  'agentPreset',
  'section',
]

export function sha256Json(value) {
  return createHash('sha256').update(JSON.stringify(value), 'utf8').digest('hex')
}

export function safeRelPath(path) {
  const s = String(path ?? '').replace(/\\/g, '/')
  if (!s || s.startsWith('/') || /^[a-z]:/i.test(s) || s.split('/').includes('..') || s.includes('\0')) {
    throw new Error(`Unsafe pack path: ${path}`)
  }
  return s
}

export function extractText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text)
    }
  }
  return parts.join('\n')
}

export function readMemoryTree(baseDir, limits = {}) {
  const maxBytes = limits.maxMemoryBytes ?? LIMITS.maxMemoryBytes
  const maxFiles = limits.maxMemoryFiles ?? LIMITS.maxMemoryFiles
  if (!baseDir || !existsSync(baseDir)) return []
  const entries = []
  let total = 0
  function walk(dir) {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      if (entries.length >= maxFiles) throw new Error(`Memory exceeds ${maxFiles} files`)
      const abs = join(dir, item.name)
      if (item.isSymbolicLink()) continue
      if (item.isDirectory()) {
        if (item.name === 'journal.torn' || item.name === 'node_modules') continue
        walk(abs)
      } else if (item.isFile()) {
        if (item.name === 'journal.torn') continue
        const buf = readFileSync(abs)
        total += buf.length
        if (total > maxBytes) throw new Error(`Memory exceeds ${maxBytes} bytes`)
        entries.push({
          path: relative(baseDir, abs).split(sep).join('/'),
          base64: buf.toString('base64'),
          bytes: buf.length,
        })
      }
    }
  }
  walk(baseDir)
  return entries
}

export function writeMemoryTree(baseDir, entries, limits = {}) {
  const maxBytes = limits.maxMemoryBytes ?? LIMITS.maxMemoryBytes
  const maxFiles = limits.maxMemoryFiles ?? LIMITS.maxMemoryFiles
  if (!Array.isArray(entries)) return 0
  if (entries.length > maxFiles) throw new Error(`Pack has ${entries.length} memory files, limit ${maxFiles}`)
  const root = resolve(baseDir)
  let total = 0
  let written = 0
  for (const entry of entries) {
    const rel = safeRelPath(entry?.path)
    const buf = Buffer.from(String(entry?.base64 ?? ''), 'base64')
    total += buf.length
    if (total > maxBytes) throw new Error(`Pack memory exceeds ${maxBytes} bytes`)
    const dest = resolve(root, rel)
    if (dest !== root && !dest.startsWith(root + sep)) throw new Error(`Unsafe pack path: ${rel}`)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, buf)
    written += 1
  }
  return written
}

const WORKSPACE_SKIP_DIRS = new Set([
  'node_modules', '.git', '__pycache__', '.venv', 'venv', 'dist', 'build',
  '.next', '.nuxt', '.cache', '.turbo', '.parcel-cache', 'coverage', 'target', 'obj',
])
const WORKSPACE_SKIP_FILES = new Set(['.DS_Store', 'Thumbs.db'])

export function readWorkspaceTree(baseDir, limits = {}) {
  const maxBytes = limits.maxWorkspaceBytes ?? LIMITS.maxWorkspaceBytes
  const maxFiles = limits.maxWorkspaceFiles ?? LIMITS.maxWorkspaceFiles
  if (!baseDir || !existsSync(baseDir)) return []
  const entries = []
  let total = 0
  function walk(dir) {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      if (entries.length >= maxFiles) throw new Error(`Working folder exceeds ${maxFiles} files`)
      if (item.isSymbolicLink()) continue
      const abs = join(dir, item.name)
      if (item.isDirectory()) {
        if (WORKSPACE_SKIP_DIRS.has(item.name)) continue
        walk(abs)
      } else if (item.isFile()) {
        if (WORKSPACE_SKIP_FILES.has(item.name)) continue
        const buf = readFileSync(abs)
        total += buf.length
        if (total > maxBytes) throw new Error(`Working folder exceeds ${maxBytes} bytes`)
        entries.push({
          path: relative(baseDir, abs).split(sep).join('/'),
          base64: buf.toString('base64'),
          bytes: buf.length,
        })
      }
    }
  }
  walk(baseDir)
  return entries
}

// 超限工作目录的兜底：整树原样复制到 sidecar 目录（同一套跳过规则，不设数量/大小限额）。
export function copyWorkspaceTree(baseDir, destDir) {
  const src = resolve(baseDir)
  const dest = resolve(destDir)
  let files = 0
  let bytes = 0
  function walk(dir) {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      if (item.isSymbolicLink()) continue
      const abs = join(dir, item.name)
      if (item.isDirectory()) {
        if (WORKSPACE_SKIP_DIRS.has(item.name)) continue
        walk(abs)
      } else if (item.isFile()) {
        if (WORKSPACE_SKIP_FILES.has(item.name)) continue
        const to = join(dest, relative(src, abs))
        mkdirSync(dirname(to), { recursive: true })
        copyFileSync(abs, to)
        files += 1
        bytes += statSync(abs).size
      }
    }
  }
  walk(src)
  return { files, bytes }
}

export function writeWorkspaceTree(destDir, entries, limits = {}) {
  const maxBytes = limits.maxWorkspaceBytes ?? LIMITS.maxWorkspaceBytes
  const maxFiles = limits.maxWorkspaceFiles ?? LIMITS.maxWorkspaceFiles
  if (!Array.isArray(entries)) return 0
  if (entries.length > maxFiles) throw new Error(`Pack has ${entries.length} workspace files, limit ${maxFiles}`)
  const root = resolve(destDir)
  let total = 0
  let written = 0
  for (const entry of entries) {
    const rel = safeRelPath(entry?.path)
    const buf = Buffer.from(String(entry?.base64 ?? ''), 'base64')
    total += buf.length
    if (total > maxBytes) throw new Error(`Pack workspace exceeds ${maxBytes} bytes`)
    const dest = resolve(root, rel)
    if (dest !== root && !dest.startsWith(root + sep)) throw new Error(`Unsafe pack path: ${rel}`)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, buf)
    written += 1
  }
  return written
}

function readWorkspacePayload(target, limits, workspacePath = '', warnings = null, sinkDir = '') {
  const base = typeof target.workDir === 'string' && target.workDir !== '' ? resolve(target.workDir) : null
  if (!base || !existsSync(base)) return null
  let dir = base
  const sub = String(workspacePath ?? '').trim()
  if (sub) {
    dir = isAbsolute(sub) ? resolve(sub) : resolve(base, sub)
    if (dir !== base && !dir.startsWith(base + sep)) {
      throw new Error(`workspace_path escapes the working folder: ${sub}`)
    }
  }
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    throw new Error(`workspace_path not found: ${sub}`)
  }
  // leaf = 源目录叶子名（如 AAxiazai）：sidecar 目录名与导入还原的子目录名都沿用它。
  const leaf = basename(dir) || 'workspace'
  try {
    return { path: dir, leaf, files: readWorkspaceTree(dir, limits) }
  } catch (error) {
    // 超限不再拖垮整个导出：给了 sidecar 目录就整树复制过去，否则跳过并留警告。
    const sink = String(sinkDir ?? '').trim()
    if (!sink) {
      if (warnings) {
        warnings.push(`工作文件夹未打包（${error.message}），可用 workspace_path 指定子文件夹`)
        return null
      }
      throw error
    }
    // 同名叶子（多个 Bot 工作目录同名）加序号后缀，避免 sidecar 互相覆盖。
    let dirName = leaf
    let n = 2
    while (existsSync(join(sink, dirName))) {
      dirName = `${leaf}-${n}`
      n += 1
    }
    const destDir = join(sink, dirName)
    mkdirSync(destDir, { recursive: true })
    const copied = copyWorkspaceTree(dir, destDir)
    if (warnings) {
      warnings.push(`工作文件夹超限（${error.message}），已整树复制到包旁目录 ${dirName}/（${copied.files} 个文件，${(copied.bytes / 1048576).toFixed(1)} MiB）`)
    }
    return { path: dir, leaf, mode: 'dir', dir: dirName, fileCount: copied.files, bytes: copied.bytes }
  }
}

export async function readTranscript(persistence, sessionId, maxMessages = LIMITS.maxTranscriptMessages) {
  if (!persistence || typeof persistence.open !== 'function' || !sessionId) return []
  const handle = await persistence.open(sessionId, 'read')
  try {
    const out = []
    let offset = 0
    const pageSize = 500
    while (out.length < maxMessages) {
      const { events } = await handle.read(offset, pageSize)
      if (!Array.isArray(events) || events.length === 0) break
      for (const ev of events) {
        if (ev.type !== 'user/message' && ev.type !== 'assistant/message') continue
        const text = extractText(ev.data?.message?.content)
        if (!text.trim()) continue
        out.push({
          role: ev.type === 'user/message' ? 'user' : 'assistant',
          time: ev.time ?? null,
          text,
        })
      }
      offset += events.length
      if (events.length < pageSize) break
    }
    return out.slice(-maxMessages)
  } finally {
    await handle.close?.()
  }
}

export function readChatTail(rt, botId, maxBytes = LIMITS.maxTailBytes) {
  const file = join(rt.home, 'chat-tails', `${botId}.json`)
  if (!existsSync(file)) return null
  const buf = readFileSync(file)
  if (buf.length > maxBytes) return null
  return buf.toString('utf8')
}

export function collectSchedules(rt, bot) {
  const raw = rt.state?.schedules
  const list = Array.isArray(raw) ? raw : Object.values(raw ?? {})
  return list.filter((item) => item && typeof item === 'object'
    && (item.botId === bot.id || item.sessionId === bot.sessionId || item.target?.botId === bot.id))
}

/** Bot 存的是 sectionId，名字要经 state.sections 反查；导出与路由都用这个。 */
export function sectionNameOf(rt, bot) {
  const id = bot?.sectionId
  if (!id) return ''
  return (rt.state?.sections ?? []).find((s) => s?.id === id)?.name ?? ''
}

async function buildEntryPayload({ rt, ctx, config, target, options, warnings }) {
  const limits = { ...LIMITS, ...(config.limits ?? {}) }
  const profile = {}
  for (const key of PORTABLE_KEYS) {
    if (target[key] !== undefined) profile[key] = target[key]
  }
  if (profile.section === undefined) {
    const secName = sectionNameOf(rt, target)
    if (secName) profile.section = secName
  }
  if (typeof profile.instructions === 'string' && profile.instructions.length > limits.maxInstructionsChars) {
    throw new Error(`Instructions of ${target.name} exceed ${limits.maxInstructionsChars} characters`)
  }
  const persistence = ctx.get?.('sessionPersistence')
  return {
    bot: profile,
    memory: options.includeMemory === false ? [] : readMemoryTree(join(rt.home, 'memory', 'bots', target.id), limits),
    transcript: options.includeChat === false
      ? []
      : await readTranscript(persistence, target.sessionId ?? target.id, limits.maxTranscriptMessages),
    chatTail: options.includeTail === false ? null : readChatTail(rt, target.id, limits.maxTailBytes),
    schedules: options.includeSchedules === false ? [] : collectSchedules(rt, target),
    workspace: options.includeWorkspace === false ? null : readWorkspacePayload(target, limits, options.workspacePath, warnings, options.workspaceSink ?? ''),
  }
}

export async function buildPack({ rt, ctx, config = {}, target, options = {} }) {
  const warnings = []
  const payload = await buildEntryPayload({ rt, ctx, config, target, options, warnings })
  return {
    format: PACK_FORMAT,
    version: PACK_VERSION,
    exportedAt: new Date().toISOString(),
    source: {
      botId: target.id,
      botName: target.name,
      sessionId: target.sessionId ?? target.id,
      homeName: basename(rt.home),
    },
    sha256: sha256Json(payload),
    warnings,
    payload,
  }
}

export function sectionBots(rt, section) {
  const want = String(section ?? '').trim()
  return Object.values(rt.state?.bots ?? {}).filter((b) => b && sectionNameOf(rt, b) === want)
}

export async function buildGroupPack({ rt, ctx, config = {}, section, options = {} }) {
  const bots = sectionBots(rt, section)
  if (!bots.length) throw new Error(`No Bots in section "${section}"`)
  const warnings = []
  const entries = []
  for (const target of bots) {
    entries.push(await buildEntryPayload({ rt, ctx, config, target, options, warnings }))
  }
  const payload = { bots: entries }
  return {
    format: GROUP_PACK_FORMAT,
    version: PACK_VERSION,
    exportedAt: new Date().toISOString(),
    source: { section: String(section).trim(), botCount: entries.length, homeName: basename(rt.home) },
    sha256: sha256Json(payload),
    warnings,
    payload,
  }
}

function verifyHeader(pack, format) {
  if (!pack || typeof pack !== 'object' || pack.format !== format) {
    throw new Error(`Not a ${format} file`)
  }
  if (pack.version !== PACK_VERSION) {
    throw new Error(`Unsupported pack version ${pack.version}; expected ${PACK_VERSION}`)
  }
  if (typeof pack.sha256 !== 'string' || pack.sha256 !== sha256Json(pack.payload)) {
    throw new Error('Pack checksum mismatch')
  }
}

export function verifyPack(pack) {
  verifyHeader(pack, PACK_FORMAT)
  if (!pack.payload?.bot || typeof pack.payload.bot !== 'object') {
    throw new Error('Pack has no bot profile')
  }
  return pack
}

export function verifyGroupPack(pack) {
  verifyHeader(pack, GROUP_PACK_FORMAT)
  if (!Array.isArray(pack.payload?.bots) || !pack.payload.bots.length) {
    throw new Error('Group pack has no bots')
  }
  for (const entry of pack.payload.bots) {
    if (!entry?.bot || typeof entry.bot !== 'object') throw new Error('Group pack entry has no bot profile')
  }
  return pack
}

export function verifyAnyPack(pack) {
  if (pack && typeof pack === 'object' && pack.format === GROUP_PACK_FORMAT) return verifyGroupPack(pack)
  return verifyPack(pack)
}

export function writePackAtomic(file, pack) {
  const abs = resolve(file)
  mkdirSync(dirname(abs), { recursive: true })
  const tmp = `${abs}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
  writeFileSync(tmp, JSON.stringify(pack, null, 2) + '\n', 'utf8')
  renameSync(tmp, abs)
  return abs
}

export function listPacks(dir) {
  if (!dir || !existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.dsbot.json'))
    .map((e) => {
      const abs = join(dir, e.name)
      const st = statSync(abs)
      let meta = {}
      try {
        const p = verifyAnyPack(JSON.parse(readFileSync(abs, 'utf8')))
        meta = p.format === GROUP_PACK_FORMAT
          ? { group: true, section: p.source?.section ?? '', botCount: p.payload.bots.length, botNames: p.payload.bots.map((x) => x.bot?.name).join('、'), exportedAt: p.exportedAt }
          : { botName: p.payload.bot.name, exportedAt: p.exportedAt, botId: p.source?.botId }
      } catch {}
      return { name: e.name, path: abs, bytes: st.size, ...meta }
    })
    .sort((a, b) => b.bytes - a.bytes)
}

export function renderTranscriptMarkdown(transcript) {
  const lines = [
    '# Imported chat transcript',
    '',
    'Conversation history carried by the Bot pack.',
    '',
  ]
  for (const item of transcript ?? []) {
    const when = item.time ? new Date(item.time).toISOString() : ''
    lines.push(`## ${item.role === 'user' ? 'User' : 'Assistant'}${when ? ` (${when})` : ''}`, '')
    lines.push(String(item.text ?? '').trim(), '')
  }
  return lines.join('\n')
}
