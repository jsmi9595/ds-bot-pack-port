window.__ModuleLoader__.load({
  id: 'ds-bot-pack-port',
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

    // 桌面壳 preload 暴露的原生文件夹选择桥；网页环境退回 uiWorkspace 服务。
    let appCtx = null
    async function pickDir() {
      const bridge = globalThis.__DSH_DIRECTORY_PICKER__
      if (bridge && typeof bridge.pick === 'function') return bridge.pick()
      const ws = appCtx?.uiWorkspace
      if (ws && typeof ws.pickDirectory === 'function') return ws.pickDirectory()
      throw new Error('当前环境没有可用的文件夹选择器，请手动输入路径')
    }

    // 桌面壳 preload 暴露宿主路径桥（__DSH_HOST_PATHS__.pathFor，壳内附件转 @path 芯片同款桥）：
    // 把 <input type="file"> 选中的 File 解析成绝对路径；纯浏览器退 File.path，再没有就解析不出。
    function hostPathFor(file) {
      const bridge = globalThis.__DSH_HOST_PATHS__
      if (bridge && typeof bridge.pathFor === 'function') {
        try {
          const p = bridge.pathFor(file)
          if (p) return p
        } catch {}
      }
      if (typeof file?.path === 'string' && file.path) return file.path
      return ''
    }

    function BotPackPanel() {
      const [bots, setBots] = React.useState([])
      const [sections, setSections] = React.useState([])
      const [mode, setMode] = React.useState('bot')
      const [section, setSection] = React.useState('')
      const [packs, setPacks] = React.useState([])
      const [selected, setSelected] = React.useState('')
      const [importFile, setImportFile] = React.useState('')
      const [importName, setImportName] = React.useState('')
      const [includeMemory, setIncludeMemory] = React.useState(true)
      const [includeChat, setIncludeChat] = React.useState(true)
      const [includeWorkspace, setIncludeWorkspace] = React.useState(true)
      const [includeFolders, setIncludeFolders] = React.useState(false)
      const [importWorkDir, setImportWorkDir] = React.useState('')
      const [exportDir, setExportDir] = React.useState('')
      const [workspaceSub, setWorkspaceSub] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [message, setMessage] = React.useState(null)
      const [error, setError] = React.useState(null)
      const packFileRef = React.useRef(null)

      const refresh = React.useCallback(async () => {
        const [botData, packData] = await Promise.all([
          callApi('/api/bot-pack/bots'),
          callApi('/api/bot-pack/list', { dir: exportDir.trim() || undefined }),
        ])
        setBots(botData.bots || [])
        setSections(botData.sections || [])
        setSection((prev) => (prev && (botData.sections || []).includes(prev) ? prev : (botData.sections || [])[0] || ''))
        setPacks(packData.packs || [])
        const active = currentBotName()
        const match = (botData.bots || []).find((b) => b.name === active)
        setSelected((prev) => (prev && (botData.bots || []).some((b) => b.id === prev || b.name === prev)
          ? prev
          : match?.id || (botData.bots || [])[0]?.id || ''))
      }, [exportDir])

      React.useEffect(() => { void refresh().catch((e) => setError(e.message)) }, [refresh])

      const onPickDir = async (setter) => {
        setError(null)
        try {
          const path = await pickDir()
          if (path) setter(path)
        } catch (e) { setError(e.message) }
      }

      const onExport = async () => {
        const isGroup = mode === 'group'
        if (isGroup && !section) return setError('请先选择一个分组')
        if (!isGroup && !selected) return setError('请先选择一个 Bot')
        setBusy(true); setError(null); setMessage(null)
        try {
          const common = { includeMemory, includeChat, includeWorkspace, out_dir: exportDir.trim() || undefined, workspace_path: workspaceSub.trim() || undefined }
          const r = await callApi('/api/bot-pack/export', isGroup ? { section, ...common } : { bot: selected, ...common })
          if (r.group) {
            const lines = (r.bots || []).map((b) => `${b.name}（记忆 ${b.memoryFiles} · 聊天 ${b.transcriptMessages} · 工作文件夹 ${b.workspaceFiles}）`).join('\n')
            setMessage(`已导出分组「${r.section}」（${(r.bots || []).length} 个 Bot）：${r.file}\n${lines}\n共 ${r.bytes} bytes${r.warnings?.length ? `\n提示：${r.warnings.join('；')}` : ''}`)
          } else {
            setMessage(`已导出 ${r.botName}：${r.file}\n记忆文件 ${r.memoryFiles} 个 · 聊天消息 ${r.transcriptMessages} 条 · 工作文件夹 ${r.workspaceFiles ?? 0} 个文件 · 定时任务 ${r.schedules} 条 · ${r.bytes} bytes${r.warnings?.length ? `\n提示：${r.warnings.join('；')}` : ''}`)
          }
          await refresh()
        } catch (e) { setError(e.message) } finally { setBusy(false) }
      }

      const onImport = async () => {
        if (!importFile.trim()) return setError('请填写 .dsbot.json 文件路径，或从下方列表点选')
        setBusy(true); setError(null); setMessage(null)
        try {
          const r = await callApi('/api/bot-pack/import', { file: importFile.trim(), name: importName.trim() || undefined, includeMemory, includeChat, includeFolders, work_dir: importWorkDir.trim() || undefined })
          if (r.group) {
            const lines = (r.bots || []).map((b) => `"${b.sourceName}" → "${b.botName}"（记忆 ${b.memoryFiles} · 聊天 ${b.transcriptMessages}${b.workspaceFiles ? ` · 工作文件夹 ${b.workspaceFiles}` : ''}）`).join('\n')
            setMessage(`已导入分组「${r.section}」（${r.botCount} 个 Bot）\n${lines}${r.warnings?.length ? `\n提示：${r.warnings.join('；')}` : ''}`)
          } else {
            setMessage(`已导入 "${r.sourceName}" → "${r.botName}" (${r.botId})\n记忆文件 ${r.memoryFiles} 个 · 聊天消息 ${r.transcriptMessages} 条${r.workspaceFiles ? ` · 工作文件夹 ${r.workspaceFiles} 个文件（${r.workDir}）` : ''}${r.warnings?.length ? `\n提示：${r.warnings.join('；')}` : ''}`)
          }
          await refresh()
        } catch (e) { setError(e.message) } finally { setBusy(false) }
      }

      return h('div', { className: 'dsp-root' },
        h('div', { className: 'dsp-card' },
          h('h3', { className: 'dsp-title' }, '导出 Bot 或分组'),
          h('p', { className: 'dsp-hint' }, '打包 Bot（或整个分组）的资料、记忆与聊天记录为 .dsbot.json，可迁移到其他团队或机器。目标文件夹留空则写入插件默认包目录。'),
          h('div', { className: 'dsp-row' },
            h('input', {
              className: 'dsp-input', value: exportDir, placeholder: '导出到文件夹（留空=插件默认包目录；不存在会自动创建）',
              onChange: (e) => setExportDir(e.target.value), 'aria-label': '导出目标文件夹',
            }),
            h('button', { type: 'button', className: 'dsp-btn', disabled: busy, onClick: () => void onPickDir(setExportDir) }, '选择文件夹…')
          ),
          h('div', { className: 'dsp-row' },
            h('input', {
              className: 'dsp-input', value: workspaceSub, placeholder: '工作目录子文件夹（可选：只打包这个子目录，如 artex-audit；留空=整个工作目录，超限时整树复制到包旁 sidecar 目录，以原目录名命名）',
              onChange: (e) => setWorkspaceSub(e.target.value), 'aria-label': '工作目录子文件夹',
            }),
            h('button', { type: 'button', className: 'dsp-btn', disabled: busy, onClick: () => void onPickDir(setWorkspaceSub) }, '选择…')
          ),
          h('div', { className: 'dsp-row' },
            h('select', {
              className: 'dsp-select', value: mode, style: { flex: '0 0 auto', minWidth: 110 },
              onChange: (e) => setMode(e.target.value), 'aria-label': '导出范围',
            },
              h('option', { value: 'bot' }, '单个 Bot'),
              h('option', { value: 'group' }, '整个分组'),
            ),
            mode === 'group'
              ? h('select', {
                  className: 'dsp-select', value: section,
                  onChange: (e) => setSection(e.target.value), 'aria-label': '选择分组',
                }, sections.length
                  ? sections.map((s) => h('option', { key: s, value: s }, s))
                  : h('option', { value: '' }, '（没有分组）'))
              : h('select', {
                  className: 'dsp-select', value: selected,
                  onChange: (e) => setSelected(e.target.value), 'aria-label': '选择要导出的 Bot',
                }, bots.map((b) => h('option', { key: b.id, value: b.id }, `${b.name}${b.role ? ` · ${b.role}` : ''}`))),
            h('button', { type: 'button', className: 'dsp-btn dsp-primary', disabled: busy || (mode === 'group' ? !section : !selected), onClick: onExport }, busy ? '处理中…' : '导出')
          ),
          h('div', { className: 'dsp-row' },
            h('label', { className: 'dsp-label' }, h('input', { type: 'checkbox', checked: includeMemory, onChange: (e) => setIncludeMemory(e.target.checked) }), '包含记忆'),
            h('label', { className: 'dsp-label' }, h('input', { type: 'checkbox', checked: includeChat, onChange: (e) => setIncludeChat(e.target.checked) }), '包含聊天记录'),
            h('label', { className: 'dsp-label' }, h('input', { type: 'checkbox', checked: includeWorkspace, onChange: (e) => setIncludeWorkspace(e.target.checked) }), '包含工作文件夹')
          )
        ),
        h('div', { className: 'dsp-card' },
          h('h3', { className: 'dsp-title' }, '导入为新的 Bot'),
          h('p', { className: 'dsp-hint' }, '校验 sha256 后创建新 Bot；审批权限与私有标记不会被导入；工作文件夹需勾选恢复，内容落到「所选文件夹\\原目录名」（留空=文档/ds-bot-imports\\原目录名）。'),
          h('div', { className: 'dsp-row' },
            h('input', {
              className: 'dsp-input', value: importFile, placeholder: 'C:\\...\\<name>.dsbot.json（手填或点「选择文件…」）',
              onChange: (e) => setImportFile(e.target.value), 'aria-label': '导出包路径',
            }),
            h('button', { type: 'button', className: 'dsp-btn', disabled: busy, onClick: () => packFileRef.current?.click() }, '选择文件…'),
            h('button', { type: 'button', className: 'dsp-btn dsp-primary', disabled: busy || !importFile.trim(), onClick: onImport }, busy ? '处理中…' : '导入')
          ),
          h('input', {
            ref: packFileRef, type: 'file', style: { display: 'none' },
            accept: '.dsbot.json,.json', 'aria-label': '选择导出包文件',
            onChange: (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              const p = hostPathFor(f)
              if (p) { setImportFile(p); setError(null) } else setError('当前环境拿不到文件路径（无宿主路径桥），请手动输入')
            },
          }),
          h('div', { className: 'dsp-row' },
            h('input', {
              className: 'dsp-input', value: importName, placeholder: '新 Bot 名称（留空沿用包名，重名自动加后缀）',
              onChange: (e) => setImportName(e.target.value), 'aria-label': '新 Bot 名称',
            })
          ),
          h('div', { className: 'dsp-row' },
            h('label', { className: 'dsp-label' }, h('input', { type: 'checkbox', checked: includeMemory, onChange: (e) => setIncludeMemory(e.target.checked) }), '恢复记忆'),
            h('label', { className: 'dsp-label' }, h('input', { type: 'checkbox', checked: includeChat, onChange: (e) => setIncludeChat(e.target.checked) }), '恢复聊天记录'),
            h('label', { className: 'dsp-label' }, h('input', { type: 'checkbox', checked: includeFolders, onChange: (e) => setIncludeFolders(e.target.checked) }), '恢复工作文件夹')
          ),
          h('div', { className: 'dsp-row' },
            h('input', {
              className: 'dsp-input', value: importWorkDir, placeholder: '工作文件夹存放位置（选父文件夹，内容落到 父文件夹\\原目录名；留空=文档/ds-bot-imports\\原目录名）',
              onChange: (e) => setImportWorkDir(e.target.value), 'aria-label': '工作文件夹目标路径',
            }),
            h('button', { type: 'button', className: 'dsp-btn', disabled: busy, onClick: () => void onPickDir(setImportWorkDir) }, '选择文件夹…')
          ),
          h('h4', { className: 'dsp-title', style: { marginTop: 10, fontSize: 12 } }, '已导出的包（点击填入路径）'),
          packs.length
            ? h('div', { className: 'dsp-list' }, packs.map((p) => h('div', {
                key: p.path, className: 'dsp-pack', onClick: () => setImportFile(p.path), title: p.path,
              }, h('span', null, p.botNames || p.botName || p.name), h('span', { className: 'dsp-empty' }, `${Math.round(p.bytes / 1024)} KB`))))
            : h('div', { className: 'dsp-empty' }, '暂无导出包')
        ),
        error ? h('div', { className: 'dsp-msg dsp-err' }, error) : null,
        message ? h('div', { className: 'dsp-msg dsp-ok' }, message) : null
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
        appCtx = ctx
        ctx.effect(() => {
          const style = document.createElement('style')
          style.textContent = STYLE
          document.head.appendChild(style)
          return () => style.remove()
        }, 'ds-bot-pack-port: style')

        // 插件页那行开关是 DS Bot native 层，这两个槽位属于 DSH 客户端层；native 开关
        // 装卸不会触碰已加载页面的槽位，所以客户端自己门控：每 2 秒探测一次插件自己的
        // owner 路由 /api/bot-pack/list —— 200 = native 已挂载（路由活着），404 = 已关闭。
        const SLOT_DEFS = [
          [{ name: 'settings.section', id: 'bot-pack-port', order: 62, label: () => 'Bot 迁移箱' }, () => h('div', { className: 'bt-dsh-section' }, h(BotPackPanel))],
          [{ name: 'settings.section.icon', id: 'bot-pack-port', order: 62 }, PackIcon],
        ]
        let slotDisposers = []
        let nativeOn = null
        const clearSlots = () => {
          for (const dispose of slotDisposers) { try { dispose() } catch {} }
          slotDisposers = []
        }
        const registerSlots = () => {
          const made = []
          try {
            for (const [options, component] of SLOT_DEFS) {
              const dispose = ctx.slots.register(options, component)
              if (typeof dispose === 'function') made.push(dispose)
            }
            slotDisposers = made
            return true
          } catch {
            clearSlots()
            return false
          }
        }
        const syncSlots = async () => {
          let on
          try {
            const res = await fetch('/api/bot-pack/list', { credentials: 'same-origin', cache: 'no-store' })
            const ct = res.headers.get('content-type') ?? ''
            on = res.ok && ct.includes('json')
          } catch { return }
          if (on === nativeOn) return
          nativeOn = on
          clearSlots()
          if (on && !registerSlots()) nativeOn = null
        }
        void syncSlots()
        const slotGateTimer = setInterval(() => void syncSlots(), 2000)
        ctx.effect(() => () => { clearInterval(slotGateTimer); clearSlots() }, 'ds-bot-pack-port: slot gate')
      },
    }
  },
})
