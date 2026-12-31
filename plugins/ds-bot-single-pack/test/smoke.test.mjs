import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { apply as pluginApply } from '../plugin.js'

const root = mkdtempSync(join(tmpdir(), 'ds-bot-single-pack-test-'))
const botHome = join(root, 'bot')
mkdirSync(join(botHome, 'memory', 'bots'), { recursive: true })
mkdirSync(join(botHome, 'chat-tails'), { recursive: true })

const mainId = 'session-main'
const specialistId = 'session-specialist'
const state = {
  mainBotIds: [mainId],
  bots: {
    [mainId]: { id: mainId, name: 'Main', role: 'Main Bot', instructions: 'Run the team', sessionId: mainId },
    [specialistId]: {
      id: specialistId,
      name: '研究员',
      role: 'Researcher',
      instructions: 'Research topics',
      model: 'deepseek/chat',
      effort: 'high',
      capabilities: ['probe-skill'],
      packs: [],
      sessionId: specialistId,
    },
  },
  capabilities: { items: { 'probe-skill': { name: 'probe-skill', kind: 'skill' } } },
  schedules: [{ id: 's1', botId: specialistId, prompt: 'daily' }],
}

const events = [
  { type: 'user/message', seq: 0, time: 1700000000000, data: { message: { role: 'user', content: [{ type: 'text', text: 'Hello' }] } } },
  { type: 'assistant/message', seq: 1, time: 1700000001000, data: { message: { role: 'assistant', content: [{ type: 'text', text: 'Hi there' }] } } },
]

const deliveryLog = []
const rt = {
  home: botHome,
  state,
  async load() {},
  async save() {},
  selfOf: (sid) => sid,
  botOf: (id) => state.bots[id],
  isMain: (id) => state.mainBotIds.includes(id),
  findBot: (ref) => Object.values(state.bots).find((b) => b.id === ref || b.name === ref),
  async resolveModel(ref) {
    if (!ref.startsWith('deepseek/')) throw new Error(`Unknown model ${ref}`)
    return ref
  },
  async createBot(patch) {
    const id = `session-${randomUUID()}`
    const bot = { id, name: patch.name, role: patch.role ?? '', instructions: patch.instructions ?? '', sessionId: id, capabilities: [], packs: [] }
    state.bots[id] = bot
    mkdirSync(join(botHome, 'memory', 'bots', id), { recursive: true })
    return bot
  },
  async deliver(entry) { deliveryLog.push(entry) },
}

const persistence = {
  async open(id, access) {
    assert.equal(access, 'read')
    return {
      id,
      async read(offset, length) { return { events: events.slice(offset, offset + length) } },
      async close() {},
    }
  },
}

let descriptor
let tools = []
const registeredRoutes = []
const ctx = {
  dsBotPlugins: {
    defineBotPlugin: (spec) => spec,
    registerPlugin(spec) {
      descriptor = spec
      return () => { descriptor = null }
    },
  },
  get(service) {
    if (service === 'sessionPersistence') return persistence
    if (service === 'webServer') {
      return {
        register(route) {
          registeredRoutes.push(route)
          return () => {}
        },
      }
    }
    return undefined
  },
}

const host = {
  rt,
  ctx,
  defineTool: (spec) => spec,
  registerTool(def) {
    tools.push(def)
    return () => { tools = tools.filter((t) => t !== def) }
  },
}

const srcMemory = join(botHome, 'memory', 'bots', specialistId)
mkdirSync(join(srcMemory, 'tidy'), { recursive: true })
writeFileSync(join(srcMemory, 'MEMORY.md'), '# Notes\nLikes concise answers.\n', 'utf8')
writeFileSync(join(srcMemory, 'tidy', 'fact.json'), '{"k":"v"}\n', 'utf8')
writeFileSync(join(srcMemory, 'journal.torn'), 'torn', 'utf8')
writeFileSync(join(botHome, 'chat-tails', `${specialistId}.json`), '{"tail":1}\n', 'utf8')

const disposer = await pluginApply(ctx, {})
assert.ok(descriptor, 'plugin descriptor registered')
const handle = descriptor.mount(host)
assert.deepEqual(tools.map((t) => t.name), ['bot_pack_export', 'bot_pack_import', 'bot_pack_list'])
assert.deepEqual(registeredRoutes.map((r) => r.path), [
  '/api/bot-pack/bots',
  '/api/bot-pack/list',
  '/api/bot-pack/export',
  '/api/bot-pack/import',
])
assert.ok(registeredRoutes.every((r) => r.auth === 'required'), 'all routes owner-only')

const byName = (n) => tools.find((t) => t.name === n)
async function route(path, body) {
  const r = registeredRoutes.find((x) => x.path === path)
  const req = body === undefined ? null : { async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(body)) } }
  const res = {
    status: 0,
    payload: '',
    writeHead(status) { this.status = status },
    end(text) { this.payload = text },
  }
  await r.handler(req, res)
  return { status: res.status, data: JSON.parse(res.payload) }
}

const exportOut = join(root, 'export.dsbot.json')
const exported = await byName('bot_pack_export').execute({ bot: '研究员', out_file: exportOut }, { agent: { id: mainId } })
assert.match(exported, /Exported 研究员/)
const raw = readFileSync(exportOut, 'utf8')
const pack = JSON.parse(raw)
assert.equal(pack.format, 'ds-bot-single-pack')
assert.equal(pack.version, 1)
assert.equal(pack.payload.memory.length, 2, 'journal.torn skipped')
assert.equal(pack.payload.transcript.length, 2)
assert.equal(pack.payload.schedules.length, 1)
assert.equal(pack.payload.bot.model, 'deepseek/chat')

const denied = await byName('bot_pack_export').execute({ bot: 'Main' }, { agent: { id: specialistId } })
assert.match(denied, /Only the Main Bot/)
const selfExport = await byName('bot_pack_export').execute({}, { agent: { id: specialistId } })
assert.match(selfExport, /Exported 研究员/)
const deniedImport = await byName('bot_pack_import').execute({ file: exportOut }, { agent: { id: specialistId } })
assert.match(deniedImport, /Only the Main Bot/)

const imported = await byName('bot_pack_import').execute({ file: exportOut }, { agent: { id: mainId } })
assert.match(imported, /Imported "研究员"/)
assert.match(imported, /name changed to "研究员 \(导入2\)"/)
const created = Object.values(state.bots).find((b) => b.name === '研究员 (导入2)')
assert.ok(created, 'imported bot created')
assert.equal(created.instructions, 'Research topics')
assert.deepEqual(created.capabilities, ['probe-skill'])
assert.equal(readFileSync(join(botHome, 'memory', 'bots', created.id, 'MEMORY.md'), 'utf8'), '# Notes\nLikes concise answers.\n')
assert.match(readFileSync(join(botHome, 'memory', 'bots', created.id, 'imported-chat.md'), 'utf8'), /Hi there/)
assert.equal(deliveryLog.length, 1)
assert.equal(deliveryLog[0].wake, false)

const listed = await byName('bot_pack_list').execute({}, { agent: { id: mainId } })
assert.match(listed, /研究员-.*\.dsbot\.json/)

const tampered = join(root, 'tampered.dsbot.json')
writeFileSync(tampered, JSON.stringify({ ...pack, payload: { ...pack.payload, bot: { ...pack.payload.bot, name: 'Hacked' } } }))
const bad = await byName('bot_pack_import').execute({ file: tampered }, { agent: { id: mainId } })
assert.match(bad, /checksum mismatch/)

const botsRoute = await route('/api/bot-pack/bots')
assert.equal(botsRoute.status, 200)
assert.ok(botsRoute.data.bots.some((b) => b.name === '研究员'))
const httpExport = await route('/api/bot-pack/export', { bot: '研究员' })
assert.equal(httpExport.status, 200)
assert.equal(httpExport.data.ok, true)
assert.equal(httpExport.data.transcriptMessages, 2)
const httpList = await route('/api/bot-pack/list')
assert.ok(httpList.data.packs.some((p) => p.path === httpExport.data.file))
const httpImport = await route('/api/bot-pack/import', { file: httpExport.data.file, name: 'ViaUI' })
assert.equal(httpImport.status, 200)
assert.equal(httpImport.data.botName, 'ViaUI')
assert.equal(httpImport.data.memoryFiles, 4)

handle?.dispose?.()
disposer?.()
rmSync(root, { recursive: true, force: true })
console.log('smoke test passed: tools, HTTP routes, authorization, checksum, memory and transcript restore')
