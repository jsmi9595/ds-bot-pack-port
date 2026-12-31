import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
    [mainId]: { id: mainId, name: 'Main', role: 'Main Bot', instructions: 'Run the team', sectionId: 'sec-niuma', sessionId: mainId },
    [specialistId]: {
      id: specialistId,
      name: '研究员',
      role: 'Researcher',
      instructions: 'Research topics',
      sectionId: 'sec-niuma',
      model: 'deepseek/chat',
      effort: 'high',
      workDir: join(root, 'src-work'),
      capabilities: ['probe-skill'],
      packs: [],
      sessionId: specialistId,
    },
  },
  capabilities: { items: { 'probe-skill': { name: 'probe-skill', kind: 'skill' } } },
  schedules: [{ id: 's1', botId: specialistId, prompt: 'daily' }],
  sections: [{ id: 'sec-niuma', name: '牛马组' }],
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
    if (patch.workDir) bot.workDir = patch.workDir
    if (patch.section) bot.sectionId = state.sections.find((s) => s.name === patch.section)?.id ?? patch.section
    state.bots[id] = bot
    mkdirSync(join(botHome, 'memory', 'bots', id), { recursive: true })
    return bot
  },
  async deliver(entry) { deliveryLog.push(entry) },
  async approveFolder() {},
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
const webServer = {
  register(route) {
    registeredRoutes.push(route)
    return () => {}
  },
}
const ctx = {
  dsBotPlugins: {
    defineBotPlugin: (spec) => spec,
    registerPlugin(spec) {
      descriptor = spec
      return () => { descriptor = null }
    },
  },
  inject(_services, cb) {
    return cb({
      webServer,
      get: (service) => (service === 'webServer' ? webServer : undefined),
      effect: (fn) => fn(),
    })
  },
  get(service) {
    if (service === 'sessionPersistence') return persistence
    if (service === 'webServer') return webServer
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

const srcWork = join(root, 'src-work')
mkdirSync(join(srcWork, 'sub'), { recursive: true })
mkdirSync(join(srcWork, 'node_modules'), { recursive: true })
mkdirSync(join(srcWork, '.git'), { recursive: true })
writeFileSync(join(srcWork, 'a.txt'), 'alpha\n', 'utf8')
writeFileSync(join(srcWork, 'sub', 'b.txt'), 'beta\n', 'utf8')
writeFileSync(join(srcWork, 'node_modules', 'x.js'), 'skip\n', 'utf8')
writeFileSync(join(srcWork, '.git', 'config'), 'skip\n', 'utf8')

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
  const chunks = []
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
assert.equal(pack.payload.workspace.path, join(root, 'src-work'))
assert.equal(pack.payload.workspace.leaf, 'src-work', 'source leaf name is recorded')
assert.deepEqual(pack.payload.workspace.files.map((f) => f.path).sort(), ['a.txt', 'sub/b.txt'], 'node_modules and .git skipped')

const denied = await byName('bot_pack_export').execute({ bot: 'Main' }, { agent: { id: specialistId } })
assert.match(denied, /Only the Main Bot/)
const customDir = join(root, 'custom-exports')
const dirExport = await byName('bot_pack_export').execute({ bot: '研究员', out_dir: customDir }, { agent: { id: mainId } })
assert.ok(dirExport.includes(customDir), 'out_dir honored')
const dirList = await byName('bot_pack_list').execute({ dir: customDir }, { agent: { id: mainId } })
assert.match(dirList, /研究员-.*\.dsbot\.json/)
const dirRoute = await route('/api/bot-pack/list', { dir: customDir })
assert.ok(dirRoute.data.packs.some((p) => p.path.includes(customDir)), 'list route honors dir body')
const subExportOut = join(root, 'sub.dsbot.json')
const subExport = await byName('bot_pack_export').execute({ bot: '研究员', out_file: subExportOut, workspace_path: 'sub' }, { agent: { id: mainId } })
assert.match(subExport, /Exported 研究员/)
const subPack = JSON.parse(readFileSync(subExportOut, 'utf8'))
assert.equal(subPack.payload.workspace.path, join(root, 'src-work', 'sub'))
assert.equal(subPack.payload.workspace.leaf, 'sub', 'workspace_path leaf is recorded')
assert.deepEqual(subPack.payload.workspace.files.map((f) => f.path), ['b.txt'])
const escExport = await byName('bot_pack_export').execute({ bot: '研究员', workspace_path: '../evil' }, { agent: { id: mainId } })
assert.match(escExport, /escapes the working folder/)
const strictTools = []
await pluginApply(ctx, { limits: { maxWorkspaceFiles: 1 } })
const strictDisposer = descriptor.mount({ ...host, registerTool(def) { strictTools.push(def); return () => {} } })
const strictExport = await strictTools.find((t) => t.name === 'bot_pack_export').execute({ bot: '研究员' }, { agent: { id: mainId } })
assert.match(strictExport, /Exported 研究员/)
assert.match(strictExport, /工作文件夹超限/)
const packsDir = join(botHome, 'plugin-data', 'ds-bot-single-pack', 'packs')
const sidecarDirs = readdirSync(packsDir).filter((n) => n.endsWith('.dsbot.json.workspace'))
assert.equal(sidecarDirs.length, 1, 'oversize workspace copied to sidecar dir next to pack')
assert.equal(readFileSync(join(packsDir, sidecarDirs[0], 'src-work', 'a.txt'), 'utf8'), 'alpha\n')
assert.equal(readFileSync(join(packsDir, sidecarDirs[0], 'src-work', 'sub', 'b.txt'), 'utf8'), 'beta\n')
strictDisposer?.dispose?.()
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

const wsImport = await byName('bot_pack_import').execute({ file: exportOut, include_folders: true, work_dir: join(root, 'dest-work') }, { agent: { id: mainId } })
assert.match(wsImport, /2 working folder files/)
const wsBot = Object.values(state.bots).find((b) => b.name.endsWith('(导入3)'))
assert.ok(wsBot, 'workspace-imported bot created')
assert.equal(wsBot.workDir, join(root, 'dest-work', 'src-work'), 'original folder name kept under the chosen parent')
assert.equal(readFileSync(join(root, 'dest-work', 'src-work', 'a.txt'), 'utf8'), 'alpha\n')
assert.equal(readFileSync(join(root, 'dest-work', 'src-work', 'sub', 'b.txt'), 'utf8'), 'beta\n')

const wsReuse = await byName('bot_pack_import').execute({ file: exportOut, include_folders: true }, { agent: { id: mainId } })
assert.match(wsReuse, /Imported "研究员"/)
const reuseBot = Object.values(state.bots).find((b) => b.name.endsWith('(导入4)'))
assert.ok(reuseBot, 'reuse-imported bot created')
assert.equal(reuseBot.workDir, join(root, 'src-work'), 'existing source path reused')

const sidecarTools = []
const sidecarDisposer = descriptor.mount({ ...host, registerTool(def) { sidecarTools.push(def); return () => {} } })
const sidecarOut = join(root, 'sidecar.dsbot.json')
const sidecarExport = await sidecarTools.find((t) => t.name === 'bot_pack_export').execute({ bot: '研究员', out_file: sidecarOut }, { agent: { id: mainId } })
assert.match(sidecarExport, /工作文件夹超限/)
sidecarDisposer?.dispose?.()
const sidecarPack = JSON.parse(readFileSync(sidecarOut, 'utf8'))
assert.equal(sidecarPack.payload.workspace.mode, 'dir')
assert.equal(sidecarPack.payload.workspace.fileCount, 2)
assert.equal(sidecarPack.payload.workspace.files, undefined, 'dir mode keeps the pack JSON small')
assert.equal(readFileSync(join(`${sidecarOut}.workspace`, 'src-work', 'a.txt'), 'utf8'), 'alpha\n')
assert.equal(readFileSync(join(`${sidecarOut}.workspace`, 'src-work', 'sub', 'b.txt'), 'utf8'), 'beta\n')
const sidecarImport = await byName('bot_pack_import').execute({ file: sidecarOut, include_folders: true, work_dir: join(root, 'sidecar-dest') }, { agent: { id: mainId } })
assert.match(sidecarImport, /2 working folder files/)
const sidecarBot = Object.values(state.bots).find((b) => b.name.endsWith('(导入5)'))
assert.ok(sidecarBot, 'sidecar-imported bot created')
assert.equal(sidecarBot.workDir, join(root, 'sidecar-dest', 'src-work'), 'sidecar import keeps the original folder name')
assert.equal(readFileSync(join(root, 'sidecar-dest', 'src-work', 'a.txt'), 'utf8'), 'alpha\n')
assert.equal(readFileSync(join(root, 'sidecar-dest', 'src-work', 'sub', 'b.txt'), 'utf8'), 'beta\n')

for (const id of Object.keys(state.bots)) { if (id !== mainId && id !== specialistId) delete state.bots[id] }
const groupOut = join(root, 'group.dsbot.json')
const groupExport = await byName('bot_pack_export').execute({ section: '牛马组', out_file: groupOut }, { agent: { id: mainId } })
assert.match(groupExport, /Exported section "牛马组" \(2 Bots/)
const groupPack = JSON.parse(readFileSync(groupOut, 'utf8'))
assert.equal(groupPack.format, 'ds-bot-group-pack')
assert.equal(groupPack.payload.bots.length, 2)
assert.equal(groupPack.source.section, '牛马组')
const researcherEntry = groupPack.payload.bots.find((e) => e.bot.name === '研究员')
assert.equal(researcherEntry.memory.length, 2)
assert.equal(researcherEntry.bot.section, '牛马组', 'section is portable')
const deniedGroup = await byName('bot_pack_export').execute({ section: '牛马组' }, { agent: { id: specialistId } })
assert.match(deniedGroup, /Only the Main Bot/)
const knownIds = new Set(Object.keys(state.bots))
const groupImport = await byName('bot_pack_import').execute({ file: groupOut }, { agent: { id: mainId } })
assert.match(groupImport, /Imported section "牛马组" \(2 Bots/)
const groupBots = Object.values(state.bots).filter((b) => !knownIds.has(b.id))
assert.equal(groupBots.length, 2, 'group import created exactly two Bots')
assert.ok(groupBots.every((b) => state.sections.find((s) => s.id === b.sectionId)?.name === '牛马组'), 'imported Bots keep their section')

const tampered = join(root, 'tampered.dsbot.json')
writeFileSync(tampered, JSON.stringify({ ...pack, payload: { ...pack.payload, bot: { ...pack.payload.bot, name: 'Hacked' } } }))
const bad = await byName('bot_pack_import').execute({ file: tampered }, { agent: { id: mainId } })
assert.match(bad, /checksum mismatch/)

const botsRoute = await route('/api/bot-pack/bots')
assert.equal(botsRoute.status, 200)
assert.ok(botsRoute.data.bots.some((b) => b.name === '研究员'))
assert.ok(botsRoute.data.sections.includes('牛马组'), 'bots route exposes sections')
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
console.log('smoke test passed: tools, HTTP routes, authorization, checksum, memory, transcript and workspace restore')
