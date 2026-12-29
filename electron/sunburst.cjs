'use strict'
const { app, dialog, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { randomUUID,createHash } = require('node:crypto')
const { availability, generateWithCli, interruptCli, readResult } = require('./studio.cjs')

const idPattern = /^sunburst-[a-f0-9-]{36}$/
const phases = {
  running: '等待 Sunburst 返回成图', completed: '已收到服务返回的成图',
  failed: '请求失败', interrupted: '未收到上一次请求的回执，请先核对结果',
  cancelled: '本机已停止等待，远端可能仍会计费',
}

// The official local skill produces a single PNG. No synthetic strokes,
// partial-progress estimates or duplicate previews. New work links live
// separately so a legacy result never acquires a fabricated prompt.
class Sunburst {
  constructor(store, owner, emit) {
    this.store = store
    this.owner = owner
    this.emit = emit
    this.root = path.join(app.getPath('userData'), 'artworks')
    store.db.exec('CREATE TABLE IF NOT EXISTS sunburst(id TEXT PRIMARY KEY, name TEXT, createdAt INTEGER, updatedAt INTEGER, status TEXT, error TEXT)')
    store.db.exec('CREATE TABLE IF NOT EXISTS sunburst_link(id TEXT PRIMARY KEY,work TEXT NOT NULL,request TEXT UNIQUE,meta TEXT NOT NULL,digest TEXT)')
    store.db.prepare("UPDATE sunburst SET status='interrupted',updatedAt=? WHERE status='running'").run(Date.now())
  }
  matches(id) { return typeof id === 'string' && idPattern.test(id) }
  view(row) {
    if (!row || !this.matches(row.id)) throw new Error('找不到此 Sunburst 作品。')
    const done = row.status === 'completed'
    const poster = done ? path.join(this.root, row.id, 'artwork.png') : undefined
    const link=this.link(row.id), [width,height]=(link?.size||'1024x1024').split('x').map(Number)
    return { ...row, engine: 'sunburst', medium: 'GPT Image', mode: 'live', artist: link?.artist || 'Sunburst', phase: phases[row.status],
      workId:link?.workId,requestId:link?.requestId,artistId:link?.artistId,feedbackVersion:link?.feedbackVersion,
      roomId:link?.roomId,parentId:link?.baseJobId,
      count: 0, total: 0, seq: done ? 1 : 0, version: 1, external: false, authorized: true,
      width,height, output: poster, poster,
      canControl: row.status === 'running', canSeek: false, canRevise: false, canResume: false, canReplay: false }
  }
  get(id) { return this.view(this.store.db.prepare('SELECT * FROM sunburst WHERE id=?').get(id)) }
  list() { return this.store.db.prepare('SELECT * FROM sunburst').all().map(row => this.view(row)) }
  link(id) {
    const row=this.store.db.prepare('SELECT * FROM sunburst_link WHERE id=?').get(id)
    return row?{...JSON.parse(row.meta),workId:row.work,requestId:row.request,digest:row.digest}:undefined
  }
  byRequest(id) {
    const row=this.store.db.prepare('SELECT id FROM sunburst_link WHERE request=?').get(id)
    return row?this.get(row.id):undefined
  }
  original(id,workId,claimLegacy=false) {
    const job=this.get(id),link=this.link(id)
    if(link?.workId!==workId&&(link||!claimLegacy))throw Error('该原图不属于此作品，请在原作品中继续编辑。')
    let digest
    try {
      this.image(job)
      if(fs.lstatSync(job.poster).nlink!==1)throw Error()
      digest=createHash('sha256').update(fs.readFileSync(job.poster)).digest('hex')
    }catch{throw Error('原图不可用，文件可能已移动或删除。请选择其他完整的成图。')}
    if(link?.digest!==digest&&link)throw Error('原图已被替换，不能自动使用。请重新选择图片确认。')
    if(!link)this.store.db.prepare("INSERT INTO sunburst_link VALUES (?,?,NULL,'{}',?)").run(id,workId,digest)
    return {path:job.poster,digest,isImage:true,name:'原图'}
  }
  async start(input,scope) {
    const { prompt } = input
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 6000 || prompt.includes('\0'))
      throw new Error('请输入 1 至 6000 字的画面要求。')
    if (this.current || this.confirming) throw new Error('已有 Sunburst 任务进行中。')
    const available = availability()
    if (!available.sunburst) throw new Error(available.reason)
    // The second argument only comes from Art. Never accept renderer paths,
    // tool options or renderer-declared links in a standalone start request.
    const {size='1024x1024',quality='high',baseJobId}=scope?.meta||{}
    const files=scope?.files()||[]
    if(baseJobId&&!files.length)throw Error('缺少确认的原图，不能执行编辑。')
    this.confirming = true
    try {
      const answer = await dialog.showMessageBox(this.owner(), {
        title: '圆桌 · GPT Image', message: baseJobId?'使用 Sunburst 编辑这张原图？':'使用 Sunburst 生成一张图片？', type: 'question',
        detail: 'gpt-image-2.6-sunburst · '+size+' · '+(quality==='high'?'高质量':'中等质量')+
          '\n可能产生 API 费用。发送以下提示词'+(baseJobId?'、所选原件（不含批注）':'')+
          (files.length>Number(!!baseJobId)?'和 '+(files.length-Number(!!baseJobId))+' 张参考图':'')+'。\n\n'+prompt,
        buttons: ['取消', '确认生成一张'], defaultId: 0, cancelId: 0, noLink: true,
      })
      if (answer.response !== 1 || this.closed) throw new Error('已取消出图。')
      if(scope&&JSON.stringify(scope.files())!==JSON.stringify(files))throw Error('确认期间原图或参考已更改，本次未提交。')
    } finally { this.confirming = false }
    const id = 'sunburst-' + randomUUID()
    const start = Date.now()
    const name = String(input.name || 'Sunburst 作品').trim().slice(0, 64)
    const dir = path.join(this.root, id)
    fs.mkdirSync(this.root, { recursive: true })
    if (fs.lstatSync(this.root).isSymbolicLink()) throw new Error('作品目录不能是链接。')
    fs.mkdirSync(dir)
    const db=this.store.db
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare("INSERT INTO sunburst VALUES (?,?,?,?,'running',NULL)").run(id, name, start, start)
      if(scope)db.prepare('INSERT INTO sunburst_link VALUES (?,?,?,?,NULL)').run(id,scope.workId,scope.requestId,JSON.stringify({...scope.meta,prompt}))
      db.exec('COMMIT')
    } catch(e) { if(db.isTransaction)db.exec('ROLLBACK'); throw e }
    const job = this.current = { id, start, dir, standalone: true, size, quality, edit:!!baseJobId }
    const timer = setTimeout(() => { job.timeout = true; this.cancel(id) }, 10 * 60 * 1000)
    Promise.resolve().then(()=>generateWithCli(job, prompt, files)).then(
      url => this.finish(job, url),
      error => this.finish(job, null, error)
    ).finally(() => clearTimeout(timer)).catch(() => {})
    return this.get(id)
  }
  finish(job, url, error) {
    if (this.closed || this.current !== job) return
    this.current = null
    let state = !job.stopped && url ? 'completed' : job.stopped||job.started ? 'interrupted' : 'failed'
    let reason = job.stopped ? '已停止本机等待，远端结果和计费待确认。请核对后再操作。' : error ? (job.edit?'Sunburst 未返回编辑结果。请核对账号的编辑权限、参考格式和额度。未改为纯文字生成。':'Sunburst 未返回成图。请检查本机 CLI、连接和额度。未自动重试。') : null
    if(state==='interrupted'&&!job.stopped)reason='已启动本机图像服务，但未收到可验证的成图。请核对服务端结果、编辑权限与费用，未自动重试。'
    if(state==='completed'&&this.link(job.id)){
      try {
        const file=path.join(job.dir,'artwork.png')
        if(fs.realpathSync.native(file).toLowerCase()!==file.toLowerCase()||fs.lstatSync(file).nlink!==1)throw Error()
        this.store.db.prepare('UPDATE sunburst_link SET digest=? WHERE id=?').run(createHash('sha256').update(fs.readFileSync(file)).digest('hex'),job.id)
      }catch{state='interrupted';reason='原图校验失败，请核对本机结果。'}
    }
    this.store.db.prepare('UPDATE sunburst SET updatedAt=?,status=?,error=? WHERE id=?').run(Date.now(), state, reason, job.id)
    this.emit({ type: 'job', job: this.get(job.id), url: this.watching === job.id && state === 'completed' ? url : undefined })
  }
  cancel(id) {
    if (this.current?.id !== id) return this.get(id)
    const job = this.current
    job.stopped = true
    interruptCli(job)
    this.finish(job, null)
    return this.get(id)
  }
  image(job) {
    if (!job.poster) throw new Error('该请求还没有可用的成图。')
    if (fs.realpathSync.native(job.poster).toLowerCase() !== job.poster.toLowerCase()||fs.lstatSync(job.poster).nlink!==1)
      throw new Error('作品路径已变化，请核对原件。')
    const expected=this.link(job.id)?.digest
    if(expected&&(fs.lstatSync(job.poster).size>32*1024*1024||createHash('sha256').update(fs.readFileSync(job.poster)).digest('hex')!==expected))
      throw Error('原图已被替换，不能自动使用。请重新选择图片确认。')
    return readResult(job.poster, path.dirname(job.poster), job.createdAt)
  }
  async invoke(method, id, action) {
    const job = this.get(id)
    if (method === 'inkControl' && action === 'cancel') return this.cancel(id)
    if (method === 'inkWatch') {
      this.watching = id
      return job.poster ? { ...job, url: this.image(job) } : job
    }
    this.image(job)
    if (method === 'inkAttachment') return this.store.remember(job.poster)
    if (method === 'inkReveal') return shell.showItemInFolder(job.poster)
    if (method === 'inkExport') {
      const result = await dialog.showSaveDialog(this.owner(), {
        title: '导出 Sunburst 成图', defaultPath: 'Sunburst.png',
        filters: [{ name: 'PNG 图片', extensions: ['png'] }],
      })
      if (result.canceled || !result.filePath) return false
      if (!/\.png$/i.test(result.filePath)) throw new Error('请选择 PNG 文件名。')
      this.image(job)
      await fs.promises.copyFile(job.poster, result.filePath)
      return true
    }
    throw new Error('Sunburst 成图没有可回放或修改的笔迹工程。')
  }
  close() {
    if (this.current) this.cancel(this.current.id)
    this.closed = true
  }
}
module.exports = { Sunburst }
