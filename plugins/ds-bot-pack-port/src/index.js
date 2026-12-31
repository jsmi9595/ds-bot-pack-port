import { mount } from './mount.js'
import { registerRoutes } from './routes.js'

export function apply(ctx, config = {}) {
  const service = ctx.dsBotPlugins
  const web = ctx.webServer ?? ctx.get?.('webServer')
  if (typeof service?.defineBotPlugin !== 'function' || typeof service?.registerPlugin !== 'function') {
    throw new Error('ds-bot-pack-port requires the DS Bot host plugin service (dsBotPlugins)')
  }
  const disposer = service.registerPlugin(service.defineBotPlugin({
    id: 'ds-bot-pack-port',
    packageName: 'ds-bot-pack-port',
    name: 'Bot 迁移箱',
    description: '在设置中把单个 Bot 或整个分组导出为可迁移的 .dsbot.json 包（资料、记忆、聊天记录、工作文件夹），并导入还原为新 Bot。',
    version: '0.6.0',
    category: 'data',
    toolPrefixes: ['bot_pack_'],
    supportsPerBot: false,
    mount: (host) => {
      const disposeRoutes = registerRoutes({ ctx: host.ctx, rt: host.rt, config, web })
      const disposeTools = mount(host, config)
      return { dispose: () => { disposeRoutes?.(); disposeTools?.() } }
    },
  }))
  return disposer
}
