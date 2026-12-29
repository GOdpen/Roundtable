'use strict'
const { Rpc, reason } = require('./rpc.cjs')
const { verifyPolicy } = require('./access.cjs')
const { resolveFolder } = require('./storage.cjs')

async function *pages(read) {
  const seen = new Set()
  let cursor
  do {
    if (seen.has(cursor)) throw new Error('分页游标重复，已停止读取。')
    seen.add(cursor)
    const page = await read(cursor)
    yield page.data
    cursor = page.nextCursor
  } while (cursor)
}

function threadOptions(options) {
  return {
    cwd: options.cwd ? resolveFolder(options.cwd) : undefined,
    model: options.model || undefined,
    developerInstructions: options.instructions || undefined,
    sandbox: 'read-only', approvalPolicy: 'on-request', approvalsReviewer: 'user',
  }
}

class Catalog {
  constructor(store) { this.store = store; this.forks = new Set() }
  async connect() {
    if (!this.rpc || this.rpc.closed) {
      const rpc = this.rpc = new Rpc(this.store.workspace)
      this.ready = rpc.start().catch(err => { rpc.close(); throw err })
    }
    return this.ready
  }
  async status() {
    try {
      const rpc = await this.connect()
      const status = { connected: true, version: rpc.version, path: rpc.path }
      try {
        const login = await rpc.call('account/read', { refreshToken: false }, 12000)
        return { ...status, loggedIn: !!login.account, requiresAuth: login.requiresOpenaiAuth }
      } catch (err) { return { ...status, connected: !rpc.closed, error: reason(err) } }
    } catch (err) { return { connected: false, error: reason(err) } }
  }
  async models() {
    const rpc = await this.connect()
    const models = []
    for await (const data of pages(cursor => rpc.call('model/list', { cursor, limit: 80, includeHidden: false }))) {
      for (const m of data) {
        if (!m.hidden) models.push({
          id: m.model || m.id, name: m.displayName || m.model || m.id,
          isDefault: !!m.isDefault, images: m.inputModalities?.includes('image'),
          efforts: (m.supportedReasoningEfforts || []).map(e => e.reasoningEffort),
          defaultEffort: m.defaultReasoningEffort || '',
        })
      }
    }
    return models
  }
  async threads(cursor) {
    const rpc = await this.connect()
    const result = await rpc.call('thread/list', {
      sourceKinds: ['cli', 'vscode', 'appServer', 'exec'], currentAccountOnly: true,
      sortKey: 'updated_at', archived: false, limit: 50, cursor,
    })
    return {
        items: result.data.filter(t=>!this.store.isArtistThread?.(t.id)).map(t => ({
        id: t.id, name: t.name || t.preview?.slice(0, 55) || '未命名对话',
        cwd: t.cwd, preview: (t.preview || '').slice(0, 320), updatedAt: t.updatedAt,
      })),
      nextCursor: result.nextCursor || null,
    }
  }
  async turnPage(threadId, cursor) {
    const rpc = await this.connect()
    return rpc.call('thread/turns/list', { threadId, cursor, limit: 50, sortDirection: 'desc', itemsView: 'summary' })
  }
  async turns(threadId, cursor) {
    if(this.store.isArtistThread?.(threadId))throw Error('画室专属对话仅能从相应作品恢复。')
    const result = await this.turnPage(threadId, cursor)
    return {
      items: result.data.map(t => ({ id: t.id, status: t.status, completedAt: t.completedAt ?? undefined })),
      nextCursor: result.nextCursor || null,
    }
  }
  async fork(options) {
    const { threadId, lastTurnId } = options
    if(this.store.isArtistThread?.(threadId))throw Error('画室专属对话不能作为群聊来源。')
    if (!threadId) throw new Error('请先选择来源会话。')
    let selected
    for await (const data of pages(cursor => this.turnPage(threadId, cursor))) {
      selected = data.find(t => lastTurnId ? t.id === lastTurnId : t.status === 'completed')
      if (selected) break
    }
    if (!selected?.id || selected.status !== 'completed')
      throw new Error('未找到可用的已完成回合。已保留原会话，请重新选择分支点。')
    const rpc = new Rpc(this.store.workspace)
    this.forks.add(rpc)
    let branch
    try {
      await rpc.start()
      const response = await rpc.call('thread/fork', {
        threadId, lastTurnId: selected.id, ...threadOptions(this.store.withAgentFile(options)), excludeTurns: true,
      }, 90000)
      verifyPolicy(response,'readOnly')
      const {thread}=response
      if (!thread?.id || thread.id === threadId || (thread.forkedFromId && thread.forkedFromId !== threadId))
        throw new Error('无法确认独立分支，已中止。')
      branch = rpc.branch = thread.id
    } finally {
      await rpc.release(branch)
      this.forks.delete(rpc)
    }
    const reader = await this.connect()
    const persisted = await reader.call('thread/read', { threadId: branch, includeTurns: false })
    if (persisted.thread?.id !== branch) throw new Error('独立分支尚未保存，请检查连接。')
    this.store.own(branch, threadId, selected.id)
    return { threadId: branch, lastTurnId: selected.id }
  }
  async capabilities(threadId, cwd) {
    const rpc = await this.connect()
    const result = { skills: [], mcp: [], apps: [], errors: {} }
    const group = async (name, read) => {
      try { await read() } catch (err) { result.errors[name] = reason(err) }
    }
    const page = method => pages(cursor => rpc.call(method, {
      cursor, limit: 80, threadId: threadId || undefined,
      ...(method === 'mcpServerStatus/list' ? { detail: 'toolsAndAuthOnly' } : {}),
    }, method === 'app/list' ? 45000 : 15000))
    await Promise.all([
      group('skills', async () => {
        const { data } = await rpc.call('skills/list', { cwds: [cwd ? resolveFolder(cwd) : this.store.workspace] }, 15000)
        for (const entry of data) {
          if (entry.errors?.length) result.errors.skills = entry.errors.length + ' 个技能未能加载。'
          for (const s of entry.skills) result.skills.push({ name: s.name, enabled: s.enabled,
            status: s.enabled ? '已启用' : '已停用', detail: (s.shortDescription || s.description || '').slice(0, 180) })
        }
      }),
      group('mcp', async () => {
        const names = { notStarted: '未启动', starting: '启动中', connected: '已连接',
          authenticationRequired: '需登录', failed: '失败', cancelled: '已取消', disabled: '已停用' }
        for await (const data of page('mcpServerStatus/list')) {
          for (const s of data) result.mcp.push({ name: s.name, status: names[s.runtimeStatus] || '状态未知',
            enabled: s.runtimeStatus === 'connected',
            detail: '工具 ' + Object.keys(s.tools || {}).length + ' 项 · 认证 ' + (s.authStatus || '未知') })
        }
      }),
      group('apps', async () => {
        for await (const data of page('app/list')) {
          for (const a of data) result.apps.push({ name: a.name, enabled: !!(a.isEnabled && a.isAccessible),
            status: !a.isEnabled ? '未启用' : a.isAccessible ? '可访问' : '不可访问' })
        }
      }),
    ])
    return result
  }
  close() {
    this.rpc?.close()
    return Promise.allSettled([...this.forks].map(rpc=>rpc.release(rpc.branch)))
  }
}

module.exports = { Catalog, threadOptions }
