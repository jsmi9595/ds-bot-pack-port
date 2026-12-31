window.__ModuleLoader__.load({
  id: 'ds-bot-single-pack-v2',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const STYLE = `
.dsp-root{display:flex;flex-direction:column;gap:14px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5}
.dsp-card{padding:16px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
.dsp-title{margin:0 0 4px;font-size:15px;font-weight:600}
.dsp-hint{margin:0 0 12px;color:var(--dsw-alias-label-secondary);font-size:12px}
.dsp-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:8px 0}
.dsp-label{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsp-input,.dsp-select{flex:1;min-width:160px;padding:7px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px}
.dsp-btn{padding:7px 14px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer}
.dsp-btn:hover{border-color:var(--dsw-alias-brand-primary)}
.dsp-btn:disabled{opacity:.5;cursor:default}
.dsp-primary{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);font-weight:600}
.dsp-msg{padding:9px 11px;border-radius:8px;background:var(--dsw-alias-bg-layer-2);font-size:12px;white-space:pre-wrap;word-break:break-all}
.dsp-err{border:1px solid var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.dsp-ok{border:1px solid var(--dsw-alias-state-success-primary);color:var(--dsw-alias-label-primary)}
.dsp-list{display:flex;flex-direction:column;gap:6px;max-height:180px;overflow:auto}
.dsp-pack{display:flex;justify-content:space-between;gap:8px;padding:7px 9px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);cursor:pointer;font-size:12px}
.dsp-pack:hover{border-color:var(--dsw-alias-brand-primary)}
.dsp-empty{color:var(--dsw-alias-label-secondary);font-size:12px}
.dsp-quick-wrap{position:relative}
.dsp-popover{position:absolute;right:0;top:calc(100% + 8px);z-index:60;width:380px;max-width:90vw;padding:14px;border-radius:12px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-overlay);box-shadow:0 12px 36px rgba(0,0,0,.28)}
`

    async function callApi(path, body) {
      const init = body === undefined
        ? { method: 'GET', credentials: 'same-origin' }
        : { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      const res = await fetch(path, init)
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`)
      return data
    }

    function currentBotName() {
      try { return document.querySelector('.bt-bs-name')?.textContent?.trim() || '' } catch { return '' }
    }

    function BotPackPanel({ compact = false }) {
      const [bots, setBots] = React.useState([])
      const [packs, setPacks] = React.useState([])
      const [selected, setSelected] = React.useState('')
      const [importFile, setImportFile] = React.useState('')
      const [importName, setImportName] = React.useState('')
      const [includeMemory, setIncludeMemory] = React.useState(true)
      const [includeChat, setIncludeChat] = React.useState(true)
      const [busy, setBusy] = React.useState(false)
      const [message, setMessage] = React.useState(null)
      const [error, setError] = React.useState(null)

      const refresh = React.useCallback(async () => {
        const [botData, packData] = await Promise.all([callApi('/api/bot-pack/bots'), callApi('/api/bot-pack/list')])
        setBots(botData.bots || [])
        setPacks(packData.packs || [])
        const active = currentBotName()
        const match = (botData.bots || []).find((b) => b.name === active)
        setSelected((prev) => (prev && (botData.bots || []).some((b) => b.id === prev || b.name === prev)
          ? prev
          : match?.id || (botData.bots || [])[0]?.id || ''))
      }, [])

      React.useEffect(() => { void refresh().catch((e) => setError(e.message)) }, [refresh])

      const onExport = async () => {
        if (!selected) return setError('请先选择一个 Bot')
        setBusy(true); setError(null); setMessage(null)
        try {
          const r = await callApi('/api/bot-pack/export', { bot: selected, includeMemory, includeChat })
          setMessage(`已导出 ${r.botName}：${r.file}\n记忆文件 ${r.memoryFiles} 个 · 聊天消息 ${r.transcriptMessages} 条 · 定时任务 ${r.schedules} 条 · ${r.bytes} bytes`)
          await refresh()
        } catch (e) { setError(e.message) } finally { setBusy(false) }
      }

      const onImport = async () => {
        if (!importFile.trim()) return setError('请填写 .dsbot.json 文件路径，或从下方列表点选')
        setBusy(true); setError(null); setMessage(null)
        try {
          const r = await callApi('/api/bot-pack/import', { file: importFile.trim(), name: importName.trim() || undefined, includeMemory, includeChat })
          setMessage(`已导入 "${r.sourceName}" → "${r.botName}" (${r.botId})\n记忆文件 ${r.memoryFiles} 个 · 聊天消息 ${r.transcriptMessages} 条${r.warnings?.length ? `\n提示：${r.warnings.join('；')}` : ''}`)
          await refresh()
        } catch (e) { setError(e.message) } finally { setBusy(false) }
      }

      return h('div', { className: 'dsp-root' },
        h('div', { className: 'dsp-card' },
          h('h3', { className: 'dsp-title' }, '导出单个 Bot'),
          h('p', { className: 'dsp-hint' }, '打包该 Bot 的资料、记忆与聊天记录为 .dsbot.json，可迁移到其他团队或机器。'),
          h('div', { className: 'dsp-row' },
            h('select', {
              className: 'dsp-select', value: selected,
              onChange: (e) => setSelected(e.target.value),
              'aria-label': '选择要导出的 Bot',
            }, bots.map((b) => h('option', { key: b.id, value: b.id }, `${b.name}${b.role ? ` · ${b.role}` : ''}`))),
            h('button', { type: 'button', className: 'dsp-btn dsp-primary', disabled: busy || !selected, onClick: onExport }, busy ? '处理中…' : '导出')
          ),
          h('div', { className: 'dsp-row' },
            h('label', { className: 'dsp-label' }, h('input', { type: 'checkbox', checked: includeMemory, onChange: (e) => setIncludeMemory(e.target.checked) }), '包含记忆'),
            h('label', { className: 'dsp-label' }, h('input', { type: 'checkbox', checked: includeChat, onChange: (e) => setIncludeChat(e.target.checked) }), '包含聊天记录')
          )
        ),
        h('div', { className: 'dsp-card' },
          h('h3', { className: 'dsp-title' }, '导入为新的 Bot'),
          h('p', { className: 'dsp-hint' }, '校验 sha256 后创建新 Bot；审批权限、私有标记与工作目录不会被导入。'),
          h('div', { className: 'dsp-row' },
            h('input', {
              className: 'dsp-input', value: importFile, placeholder: 'C:\\...\\<name>.dsbot.json',
              onChange: (e) => setImportFile(e.target.value), 'aria-label': '导出包路径',
            }),
            h('button', { type: 'button', className: 'dsp-btn dsp-primary', disabled: busy || !importFile.trim(), onClick: onImport }, busy ? '处理中…' : '导入')
          ),
          h('div', { className: 'dsp-row' },
            h('input', {
              className: 'dsp-input', value: importName, placeholder: '新 Bot 名称（留空沿用包名，重名自动加后缀）',
              onChange: (e) => setImportName(e.target.value), 'aria-label': '新 Bot 名称',
            })
          ),
          h('div', { className: 'dsp-row' },
            h('label', { className: 'dsp-label' }, h('input', { type: 'checkbox', checked: includeMemory, onChange: (e) => setIncludeMemory(e.target.checked) }), '恢复记忆'),
            h('label', { className: 'dsp-label' }, h('input', { type: 'checkbox', checked: includeChat, onChange: (e) => setIncludeChat(e.target.checked) }), '恢复聊天记录')
          ),
          h('h4', { className: 'dsp-title', style: { marginTop: 10, fontSize: 12 } }, '已导出的包（点击填入路径）'),
          packs.length
            ? h('div', { className: 'dsp-list' }, packs.map((p) => h('div', {
                key: p.path, className: 'dsp-pack', onClick: () => setImportFile(p.path), title: p.path,
              }, h('span', null, p.botName || p.name), h('span', { className: 'dsp-empty' }, `${Math.round(p.bytes / 1024)} KB`))))
            : h('div', { className: 'dsp-empty' }, '暂无导出包')
        ),
        error ? h('div', { className: 'dsp-msg dsp-err' }, error) : null,
        message ? h('div', { className: 'dsp-msg dsp-ok' }, message) : null
      )
    }

    function QuickAction() {
      const [open, setOpen] = React.useState(false)
      return h('div', { className: 'dsp-quick-wrap' },
        h('button', {
          type: 'button', className: 'dsp-btn', 'aria-expanded': open,
          onClick: () => setOpen((v) => !v),
        }, 'Bot 导出 / 导入'),
        open ? h('div', { className: 'dsp-popover' }, h(BotPackPanel, { compact: true })) : null
      )
    }

    function PackIcon({ size = 15, active = false }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, 'aria-hidden': true },
        h('rect', { x: 3, y: 3, width: 9, height: 13, rx: 2 }),
        h('path', { d: 'M13 10h4m0 0-2-2m2 2-2 2' })
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.effect(() => {
          const style = document.createElement('style')
          style.textContent = STYLE
          document.head.appendChild(style)
          return () => style.remove()
        }, 'ds-bot-single-pack: style')

        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'bot-pack',
          order: 62,
          label: () => '单个 Bot 导出 / 导入',
        }, () => h('div', { className: 'bt-dsh-section' }, h(BotPackPanel))))

        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: 'bot-pack',
          order: 62,
        }, PackIcon))

        ctx.slots.inject('settings.action', () => ctx.slots.register({
          name: 'settings.action',
          id: 'bot-pack-quick',
          order: 90,
          label: () => 'Bot 导出 / 导入',
        }, () => h(QuickAction)))
      },
    }
  },
})
