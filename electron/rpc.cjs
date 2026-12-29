'use strict'
const { spawn, execFile } = require('node:child_process')
const { promisify } = require('node:util')
const readline = require('node:readline')
const { existsSync } = require('node:fs')
const path = require('node:path')
const { localPath } = require('./storage.cjs')

const exec = promisify(execFile)
let cached
async function executable() {
  const override = process.env.ROUND_TABLE_CODEX_PATH
  if (override) {
    if (!localPath(override) || !override.toLowerCase().endsWith('.exe') || !existsSync(override))
      throw new Error('ROUND_TABLE_CODEX_PATH 必须指向本机 Codex 可执行文件。')
    return override
  }
  if (cached && existsSync(cached)) return cached
  const ps = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const query = '[Console]::OutputEncoding=[Text.Encoding]::UTF8; (Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation'
  const { stdout } = await exec(ps, ['-NoProfile', '-NonInteractive', '-Command', query],
    { windowsHide: true, timeout: 12000 }).catch(() => ({ stdout: '' }))
  const dir = stdout.trim()
  const file = path.join(dir, 'app', 'resources', 'codex.exe')
  if (!localPath(dir) || !existsSync(file))
    throw new Error('未找到官方 Codex。请安装桌面应用或设置 ROUND_TABLE_CODEX_PATH。')
  return cached = file
}

// Never log protocol payloads. The CLI may include personal text even in its diagnostics.
function reason(err) {
  return String(err?.message || err || 'Codex 连接失败。')
    .replace(/(bearer\s+|sk-|token[=:]\s*)[^\s"']+/gi, '$1***').slice(0, 450)
}

class Rpc {
  constructor(cwd, experimentalApi = false) {
    this.cwd = cwd
    this.experimentalApi = experimentalApi
    this.calls = new Map()
    this.seq = 0
    this.closed = false
  }
  async start() {
    const file = this.path = await executable()
    if (this.closed) throw new Error('已停止连接。')
    const proc = this.proc = spawn(file, ['app-server', '--stdio'], {
      windowsHide: true, cwd: this.cwd, stdio: ['pipe', 'pipe', 'ignore'],
    })
    this.exited = new Promise(resolve => {
      proc.once('exit', resolve)
      proc.once('error', () => { if (!proc.pid) resolve() })
    })
    proc.once('error', () => this.close('无法启动 Codex。'))
    proc.once('exit', () => this.close('Codex 进程意外退出。'))
    proc.stdin.on('error', () => this.close('与 Codex 的连接已断开。'))
    const lines = readline.createInterface({ input: proc.stdout, crlfDelay: Infinity })
    lines.on('line', line => {
      if (!line.trim() || this.closed) return
      try { this.receive(JSON.parse(line)) }
      catch { this.close('Codex 协议响应异常，已停止。') }
    })
    lines.on('error', () => this.close('Codex 消息读取失败。'))
    const hello = await this.call('initialize', {
      clientInfo: { name: 'roundtable_desktop', title: '圆桌', version: require('../package.json').version },
      capabilities: { experimentalApi: this.experimentalApi, requestAttestation: false },
    })
    this.send({ method: 'initialized', params: {} })
    this.home = hello.codexHome
    this.version = hello.userAgent?.split(' ')[0]
    return this
  }
  send(value) {
    if (!this.closed && this.proc?.stdin.writable)
      this.proc.stdin.write(JSON.stringify(value) + '\n')
  }
  call(method, params, timeout = 30000) {
    if (this.closed) return Promise.reject(new Error('Codex 连接已关闭。'))
    return new Promise((resolve, reject) => {
      const id = ++this.seq
      const timer = setTimeout(() => {
        this.calls.delete(id)
        reject(new Error(method + ' 响应超时。'))
      }, timeout)
      this.calls.set(id, { resolve, reject, timer, method })
      this.send({ method, id, params })
    })
  }
  receive(msg) {
    if (msg.method) {
      if (msg.id == null) this.notify?.(msg.method, msg.params || {})
      else if (this.request) this.request(msg)
      else this.refuse(msg)
      return
    }
    const action = this.calls.get(msg.id)
    if (!action) return
    clearTimeout(action.timer)
    this.calls.delete(msg.id)
    if (msg.error) action.reject(new Error(action.method + ' · ' + reason(msg.error)))
    else action.resolve(msg.result)
  }
  refuse({ id, method }) {
    const result = {
      'item/commandExecution/requestApproval': { decision: 'decline' },
      'item/fileChange/requestApproval': { decision: 'decline' },
      'item/permissions/requestApproval': { permissions: {}, scope: 'turn' },
      'item/tool/requestUserInput': { answers: {} },
      'mcpServer/elicitation/request': { action: 'decline', content: null, _meta: null },
      'applyPatchApproval': { decision: 'denied' },
      'execCommandApproval': { decision: 'denied' },
    }
    if (Object.hasOwn(result, method)) this.send({ id, result: result[method] })
    else this.send({ id, error: { code: -32601, message: 'Unsupported client request' } })
  }
  release(threadId) {
    return this.releasing ??= this.drain(threadId)
  }
  async drain(threadId) {
    if (!this.proc) { this.close(); return }
    if (!this.closed && threadId) {
      const ack=await this.call('thread/unsubscribe', { threadId }, 3500).catch(() => null)
      this.unsubscribed=ack?.status==='unsubscribed'
    }
    // EOF allows the app server to finish its rollout before releasing the
    // thread writer. "unsubscribed" alone does not signal writer termination.
    if (!this.closed) this.proc.stdin.end()
    const deadline = setTimeout(() => this.close(), 3500)
    try { await this.exited; this.released=true }
    finally { clearTimeout(deadline) }
  }
  close(message = '已停止连接。') {
    if (this.closed) return
    this.closed = true
    for (const action of this.calls.values()) {
      clearTimeout(action.timer)
      action.reject(new Error(message))
    }
    this.calls.clear()
    this.proc?.stdin.end()
    if (this.proc?.exitCode === null && !this.proc.killed) this.proc.kill()
    this.disconnected?.(message)
  }
}
module.exports = { Rpc, reason }
