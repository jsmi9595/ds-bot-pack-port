import { createOperations } from './operations.js'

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

export function registerRoutes({ ctx, rt, config = {} }) {
  const web = ctx.get?.('webServer')
  if (!web) return () => {}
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
          private: b.private === true,
        }))
        json(res, 200, { bots, packDir: ops.packDir() })
      },
    },
    {
      kind: 'exact',
      path: '/api/bot-pack/list',
      auth: 'required',
      async handler(req, res) {
        await rt.load()
        json(res, 200, { packs: ops.listBotPacks() })
      },
    },
    {
      kind: 'exact',
      path: '/api/bot-pack/export',
      auth: 'required',
      async handler(req, res) {
        try {
          const args = await readJson(req)
          const result = await ops.exportBot({ args, actorId: ops.ownerActorId(), isMain: true })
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

  const offs = routes.map((route) => web.register(route))
  return () => {
    for (const off of offs) {
      try { off?.() } catch {}
    }
  }
}
