import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createOperations } from './operations.js'
import { sectionNameOf } from './pack.js'

const MAX_BODY = 1024 * 1024

function json(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

async function readJson(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > MAX_BODY) throw new Error('Request body exceeds 1 MiB')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  return text ? JSON.parse(text) : {}
}

export function registerRoutes({ ctx, rt, config = {}, web: fallbackWeb = null }) {
  const ops = createOperations({ rt, ctx, config })

  const routes = [
    {
      kind: 'exact',
      path: '/api/bot-pack/bots',
      auth: 'required',
      async handler(req, res) {
        await rt.load()
        const bots = Object.values(rt.state?.bots ?? {}).map((b) => ({
          id: b.id,
          name: b.name,
          role: b.role ?? '',
          section: sectionNameOf(rt, b),
          private: b.private === true,
        }))
        const sections = [...new Set(bots.map((b) => b.section).filter((s) => s !== ''))].sort()
        json(res, 200, { bots, sections, packDir: ops.packDir() })
      },
    },
    {
      kind: 'exact',
      path: '/api/bot-pack/list',
      auth: 'required',
      async handler(req, res) {
        await rt.load()
        let dir
        if (req) dir = await readJson(req).catch(() => ({})).then((body) => body.dir)
        json(res, 200, { packs: ops.listBotPacks(dir) })
      },
    },
    {
      kind: 'exact',
      path: '/api/bot-pack/export',
      auth: 'required',
      async handler(req, res) {
        try {
          const args = await readJson(req)
          const result = String(args.section ?? args.group ?? '').trim()
            ? await ops.exportGroup({ args, isMain: true })
            : await ops.exportBot({ args, actorId: ops.ownerActorId(), isMain: true })
          json(res, result.ok ? 200 : 400, result)
        } catch (error) {
          json(res, 400, { ok: false, error: error.message })
        }
      },
    },
    {
      kind: 'exact',
      path: '/api/bot-pack/import',
      auth: 'required',
      async handler(req, res) {
        try {
          const args = await readJson(req)
          const result = await ops.importBot({ args, actorId: ops.ownerActorId(), isMain: true })
          json(res, result.ok ? 200 : 400, result)
        } catch (error) {
          json(res, 400, { ok: false, error: error.message })
        }
      },
    },
  ]

  // The disposer below is the only teardown path: ctx.inject's return value is
  // not a reliable dispose in cordis v4, and sub.effect teardown never ran on
  // native unmount, so routes leaked and stayed registered after the plugin
  // was toggled off. Track the offs ourselves and expose an explicit dispose.
  let offRoutes = []
  const bind = (web) => {
    if (typeof web?.register !== 'function') return
    for (const off of offRoutes) { try { off?.() } catch {} }
    offRoutes = routes.map((route) => web.register(route))
    const markerDir = join(rt.home, 'plugin-data', 'ds-bot-pack-port')
    try {
      mkdirSync(markerDir, { recursive: true })
      writeFileSync(join(markerDir, 'routes.ready'), routes.map((r) => r.path).join('\n') + '\n', 'utf8')
    } catch {}
  }
  const dispose = () => {
    for (const off of offRoutes) { try { off?.() } catch {} }
    offRoutes = []
  }

  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], (sub) => {
      bind(sub.webServer ?? sub.get?.('webServer') ?? fallbackWeb)
    })
    return dispose
  }
  if (fallbackWeb) bind(fallbackWeb)
  return dispose
}
