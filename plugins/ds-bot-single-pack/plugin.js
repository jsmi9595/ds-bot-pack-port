import { apply as applyInner } from './src/index.js'

export const name = 'ds-bot-single-pack-v2'
export const inject = ['dsBotPlugins', 'webServer']

export function apply(ctx, config = {}) {
  return applyInner(ctx, config)
}
