import { mount } from './mount.js'
import { registerRoutes } from './routes.js'

export function apply(ctx, config = {}) {
  const service = ctx.dsBotPlugins
  if (typeof service?.defineBotPlugin !== 'function' || typeof service?.registerPlugin !== 'function') {
    throw new Error('ds-bot-single-pack requires the DS Bot host plugin service (dsBotPlugins)')
  }
  return service.registerPlugin(service.defineBotPlugin({
    id: 'ds-bot-single-pack-v2',
    name: 'Single Bot export / import',
    description: 'Export one Bot to a portable .dsbot.json pack and import it into any team.',
    version: '0.3.0',
    category: 'data',
    toolPrefixes: ['bot_pack_'],
    supportsPerBot: false,
    mount: (host) => {
      const disposeRoutes = registerRoutes({ ctx: host.ctx, rt: host.rt, config })
      const disposeTools = mount(host, config)
      return { dispose: () => { disposeRoutes?.(); disposeTools?.() } }
    },
  }))
}
