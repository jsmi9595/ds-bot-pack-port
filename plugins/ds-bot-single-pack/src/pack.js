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
import { basename, dirname, join, relative, resolve, sep } from 'node:path'

export const PACK_FORMAT = 'ds-bot-single-pack'
export const PACK_VERSION = 1

export const LIMITS = Object.freeze({
  maxMemoryBytes: 20 * 1024 * 1024,
  maxMemoryFiles: 500,
  maxTranscriptMessages: 2000,
  maxInstructionsChars: 200000,
  maxTailBytes: 512 * 1024,
})

const PORTABLE_KEYS = [
  'name',
  'role',
  'color',
  'avatar',
  'instructions',
  'model',
  'effort',
  'capabilities',
  'packs',
  'agentPreset',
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

export async function buildPack({ rt, ctx, config = {}, target, options = {} }) {
  const limits = { ...LIMITS, ...(config.limits ?? {}) }
  const profile = {}
  for (const key of PORTABLE_KEYS) {
    if (target[key] !== undefined) profile[key] = target[key]
  }
  if (typeof profile.instructions === 'string' && profile.instructions.length > limits.maxInstructionsChars) {
    throw new Error(`Instructions exceed ${limits.maxInstructionsChars} characters`)
  }
  const persistence = ctx.get?.('sessionPersistence')
  const payload = {
    bot: profile,
    memory: options.includeMemory === false ? [] : readMemoryTree(join(rt.home, 'memory', 'bots', target.id), limits),
    transcript: options.includeChat === false
      ? []
      : await readTranscript(persistence, target.sessionId ?? target.id, limits.maxTranscriptMessages),
    chatTail: options.includeTail === false ? null : readChatTail(rt, target.id, limits.maxTailBytes),
    schedules: options.includeSchedules === false ? [] : collectSchedules(rt, target),
  }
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
    payload,
  }
}

export function verifyPack(pack) {
  if (!pack || typeof pack !== 'object' || pack.format !== PACK_FORMAT) {
    throw new Error('Not a ds-bot-single-pack file')
  }
  if (pack.version !== PACK_VERSION) {
    throw new Error(`Unsupported pack version ${pack.version}; expected ${PACK_VERSION}`)
  }
  if (typeof pack.sha256 !== 'string' || pack.sha256 !== sha256Json(pack.payload)) {
    throw new Error('Pack checksum mismatch')
  }
  if (!pack.payload?.bot || typeof pack.payload.bot !== 'object') {
    throw new Error('Pack has no bot profile')
  }
  return pack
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
        const p = verifyPack(JSON.parse(readFileSync(abs, 'utf8')))
        meta = { botName: p.payload.bot.name, exportedAt: p.exportedAt, botId: p.source?.botId }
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
