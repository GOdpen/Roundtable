'use strict'
const { app, BrowserWindow, clipboard, dialog, ipcMain, shell, session, Menu } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { pathToFileURL, fileURLToPath } = require('node:url')
const { Storage, localActions, localPath } = require('./storage.cjs')
const { Studio } = require('./studio.cjs')
const { Runs } = require('./runs.cjs')
const { Access } = require('./access.cjs')
const { Catalog } = require('./catalog.cjs')
const { Migration } = require('./migration.cjs')

const preview=!app.isPackaged&&process.env.ROUND_TABLE_LOCAL_PREVIEW==='1'
app.setName(preview?'圆桌 · 本地预览':'圆桌')
app.setAppUserModelId(preview?'cn.roundtable.localpreview':'cn.roundtable.desktop')
if(preview){
  const root=fs.realpathSync.native(app.getAppPath())
  function folder(base,name){
    const location=path.join(base,name)
    fs.mkdirSync(location,{recursive:true})
    if(fs.lstatSync(location).isSymbolicLink()||fs.realpathSync.native(location).toLowerCase()!==location.toLowerCase())
      throw Error('预览资料目录不能是链接。')
    return location
  }
  const dir=folder(folder(root,'.local'),'atelier-preview')
  process.env.ROUND_TABLE_DATA_DIR=folder(dir,'profile')
  process.env.ROUNDTABLE_INK_TEST_HOME=folder(dir,'ink')
  process.env.ROUNDTABLE_AVATAR_ROOT=folder(dir,'references')
}
const userData = process.env.ROUND_TABLE_DATA_DIR || path.join(app.getPath('appData'), '圆桌')
if (!localPath(userData)) throw new Error('ROUND_TABLE_DATA_DIR 需要本机绝对路径。')
fs.mkdirSync(path.join(userData, 'session'), { recursive: true })
app.setPath('userData', userData)
app.setPath('sessionData', path.join(userData, 'session'))

const dev = !app.isPackaged && !preview && process.env.ROUND_TABLE_DEV_URL
const dist = path.resolve(__dirname, '..', 'dist')
const entry = dev || pathToFileURL(path.join(dist, 'index.html')).href
if (dev && !/^http:\/\/127\.0\.0\.1:\d+\/$/.test(dev)) throw new Error('非法开发服务器地址。')

let win, store, runs, studio, catalog, closeTimer, access
let ink, planner, design, sunburst, art
let closing = false
let allowClose = false
function trusted(event) {
  return win && !win.isDestroyed() && event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame &&
    event.senderFrame.url.split(/[?#]/)[0] === entry
}
function send(name, data) {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('roundtable:' + name, data)
}
async function confirmWrite(task) {
  const detail = [
    '成员　' + (task.memberName || '当前执行者'),
    '模型　' + (task.model || '连接默认') + (task.effort ? ' / ' + task.effort : ''),
    '目录　' + task.cwd,
    '附件　' + (task.files.map(f => f.name).join('、') || '无'),
    '本次允许在上述目录及其子目录中创建、修改或删除文件。任务结束后授权失效。',
    '发给执行者的内容\n' + String(task.text || '').slice(-700),
  ].join('\n\n')
  const result = await dialog.showMessageBox(win, {
    type: 'warning', title: '圆桌 · 单次授权', message: '允许本次任务写入工作目录？', detail,
    buttons: ['取消', '仅本次允许'], defaultId: 0, cancelId: 0, noLink: true,
  })
  return result.response === 1
}
async function finishClose(saved) {
  if (!closing || allowClose || !closeTimer) return
  clearTimeout(closeTimer)
  closeTimer = null
  if (!saved) {
    const result = await dialog.showMessageBox(win, {
      type: 'warning', title: '圆桌', message: '未确认最后一次保存成功。',
      detail: '退出可能丢失最近的修改。', buttons: ['返回圆桌', '仍然退出'], cancelId: 0, defaultId: 0, noLink: true,
    })
    if (result.response !== 1) { closing = false; return }
  }
  // Drain writers before destroying the last window. Windows can stop
  // dispatching async work after the last native window has closed.
  if(runs.active.size||runs.holds.size||catalog.forks.size||art?.busy){
    await Promise.allSettled([art?.close(),runs.close(),catalog.close()])
  }
  allowClose = true
  win.close()
}

function registerHandlers() {
  const local = localActions(store, () => win, { dialog, nativeImage: require('electron').nativeImage, shell, app })
  const roots=[]
  // Overrides (including QA profiles) never discover the real user profile.
  if(!process.env.ROUND_TABLE_DATA_DIR){
    const dir=app.getAppPath()
    const release=path.resolve(dir,'../../..')
    const project=!app.isPackaged?dir:path.basename(release)==='release'?path.dirname(release):null
    if(project)roots.push({name:'独立预览资料库',kind:'preview',dir:path.join(project,'.local','atelier-preview','profile')})
  }
  const migration=new Migration(store,{roots,dialog,owner:()=>win,progress:p=>send('migrationProgress',p),
    exportJson:(name,data)=>local.exportJson(name,data),
    busy:()=>closing||runs.active.size||runs.holds.size||catalog.forks.size||studio.job||studio.runs?.active.size||
      design?.current||ink?.children.size||sunburst?.current||sunburst?.confirming||art?.busy})
  const actions = { ...local, ...studio.actions(), run: opts => {
    if(closing)throw Error('正在退出圆桌，未启动任务。')
    return runs.run(opts)
  } }
  actions.migration=(op,p)=>migration.invoke(op,p)
  actions.permission = target => access.read(target)
  actions.setPermission = target => access.set(target)
  actions.clearPermissions = target => access.clear(target)
  actions.allowActive = (id,ok) => runs.allowActive(id,ok===true && !closing &&
    win && !win.isDestroyed() && win.isFocused() && win.isVisible() && !win.isMinimized())
  // The preload consumes one physical copy-button activation per request.
  // Never expose the system clipboard, reads, rich formats or page permissions.
  actions.copyText = (kind, text) => {
    if (!['remark', 'prompt', 'message', 'code', 'path'].includes(kind) ||
        typeof text !== 'string' || !text || text.includes('\0'))
      throw new Error('没有可复制的纯文本。')
    if (Buffer.byteLength(text, 'utf8') > 4 * 1024 * 1024)
      throw new Error('文本超过 4 MB，请选取部分内容复制。')
    clipboard.writeText(text)
  }
  // Missing drawing dependencies must never block a chat or prevent startup.
  const inkMethods = ['inkList', 'inkWatch', 'inkControl', 'inkStart', 'inkSeek', 'inkReplay', 'inkResume', 'inkFork',
    'inkReveal', 'inkExport', 'inkAttachment','inkStudio']
  let drawing
  const forward = event => {
    send('ink', event)
    try { art?.observe(event.job) } catch { /* Query again on reopen. */ }
  }
  const images = () => sunburst ??= new (require('./sunburst.cjs').Sunburst)(store, () => win, forward)
  const atelier = () => art ??= new (require('./art.cjs').Art)(store, catalog, () => {
    getDrawing()
    return ink
  }, images, work => send('art', work))
  actions.art = (op, payload) => {
    if(closing&&op!=='save')throw Error('正在退出圆桌。')
    return atelier().invoke(op,payload)
  }
  const getDrawing = () => {
    if (!drawing) {
      const { Ink } = require('./ink.cjs')
      const { Planner } = require('./planner.cjs')
      planner ??= new Planner(store, atelier())
      ink ??= new Ink(store, () => win, forward, planner, catalog)
      drawing = ink.actions()
    }
    return drawing
  }
  actions.inkSupport = () => {
    try { getDrawing(); return true }
    catch { return false }
  }
  for (const name of inkMethods) actions[name] = async (...args) => {
    images()
    if (name === 'inkStart' && args[0]?.engine === 'sunburst') return sunburst.start(args[0])
    if (name === 'inkList') {
      const local = sunburst.list()
      if (!actions.inkSupport()) return local
      return [...local, ...await drawing.inkList()]
    }
    if (name === 'inkWatch') {
      sunburst.watching = null
      if (sunburst.matches(args[0])) await drawing?.inkWatch(null)
      if (!args[0] && !drawing) return null
    }
    if (sunburst.matches(args[0])) return sunburst.invoke(name, ...args)
    if (!actions.inkSupport()) throw new Error('内置画室组件不可用。请检查程序目录中的 ink 文件是否完整。')
    if(name==='inkResume'||name==='inkStudio'&&args[0]==='resume'){
      const jobId=name==='inkResume'?args[0]:args[1]?.jobId
      const job=ink.list().find(item=>item.id===jobId)
      if(job?.canResume&&!job.external&&job.source==='codex'){
        const artists=job.stages?.length?job.stages.map(s=>s.artistId):[job.artistId]
        const exists=store.db.prepare("SELECT COUNT(*) AS n FROM snapshot s,json_each(s.body,'$.people') p WHERE s.id=1 AND json_extract(p.value,'$.id')=?")
        if(artists.some(id=>id&&exists.get(id).n!==1))
          throw Error('历史接力中的原画师已缺失。仍可打开或回放手稿，请明确选择新画师后另开作品。')
      }
    }
    return drawing[name](...args)
  }
  actions.design = (op, payload) => {
    if (!design) {
      const { Design } = require('./design.cjs')
      design = new Design(store, () => win, event => send('event', event))
    }
    return design.invoke(op, payload)
  }
  for (const name of ['status', 'models', 'capabilities', 'threads', 'turns', 'fork']) actions[name] = catalog[name].bind(catalog)
  for (const name of ['stop', 'answer', 'holdInfo', 'holdThread', 'releaseThread']) actions[name] = runs[name].bind(runs)
  for (const [name, action] of Object.entries(actions)) {
    ipcMain.handle('roundtable:' + name, (event, ...args) => {
      if (!trusted(event)) throw new Error('非法窗口请求。')
      if(closing&&['holdThread','fork','setPermission'].includes(name))throw Error('正在退出圆桌，请稍后再试。')
      return action.apply(local, args)
    })
  }
  ipcMain.on('roundtable:confirmClose', (event, saved) => { if (trusted(event)) void finishClose(saved === true) })
}

function secureSession() {
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((_contents, _permission, respond) => respond(false))
  ses.setPermissionCheckHandler(() => false)
  ses.on('will-download', event => event.preventDefault())
  const csp = [
    "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", "font-src 'self' data:", "object-src 'none'",
    "base-uri 'none'", "frame-src 'none'", "form-action 'none'",
    dev ? "connect-src 'self' " + dev.replace('http:', 'ws:') : "connect-src 'none'",
  ].join('; ')
  ses.webRequest.onHeadersReceived((details, reply) => reply({
    responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] },
  }))
  ses.webRequest.onBeforeRequest((details, reply) => {
    const url = details.url
    let ok = url.startsWith('data:') || url.startsWith('blob:')
    if (dev) ok ||= url.startsWith(dev) || url.startsWith(dev.replace('http:', 'ws:'))
    else if (url.startsWith('file:')) {
      try {
        const rel = path.relative(dist, fileURLToPath(url))
        ok = !path.isAbsolute(rel) && !rel.startsWith('..') && !rel.includes(':')
      } catch {}
    }
    reply({ cancel: !ok })
  })
}

async function launch() {
  store = new Storage(userData)
  catalog = new Catalog(store)
  access = new Access(store, catalog, require('electron').safeStorage, async prompt => {
    if (closing || !win || win.isDestroyed() || !win.isVisible()) return false
    const response = await dialog.showMessageBox(win, {
      type: 'warning', title: '圆桌 · 本机人物权限', ...prompt,
      buttons: ['取消', '确认授权'], defaultId: 0, cancelId: 0, noLink: true,
    })
    return !closing && response.response === 1
  }, match => runs.revoke(match))
  runs = new Runs(store, event => send('event', event), confirmWrite, access)
  studio = new Studio(store, () => win, event => send('event', event))
  secureSession()
  Menu.setApplicationMenu(null)
  registerHandlers()
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 940, minHeight: 640, show: false,
    title: app.getName(), backgroundColor: '#f7f7fc',
    icon: path.join(__dirname, 'roundtable.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true,
      nodeIntegration: false, sandbox: true, webSecurity: true, webviewTag: false,
      devTools: !app.isPackaged, navigateOnDragDrop: false,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  if(preview)win.on('page-title-updated',event=>event.preventDefault())
  win.webContents.on('will-navigate', event => event.preventDefault())
  win.webContents.on('will-attach-webview', event => event.preventDefault())
  win.webContents.on('render-process-gone', () => { runs.close(); studio.close(); allowClose = true })
  win.on('close', event => {
    if (allowClose) return
    event.preventDefault()
    if (closing) return
    closing = true
    closeTimer = setTimeout(() => void finishClose(false), 8000)
    send('closing')
  })
  win.once('closed', () => { ink?.close(); app.quit() })
  win.once('ready-to-show', () => win.show())
  await win.loadURL(entry)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (!win || win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  })
  app.on('window-all-closed', () => app.quit())
  let drained=false,draining=false
  app.on('will-quit', event => {
    if(drained)return
    if(draining){event.preventDefault();return}
    const waiting=runs?.active.size||runs?.holds.size||catalog?.forks.size||art?.busy
    if(waiting)event.preventDefault()
    draining=true
    const closingServices=[]
    for (const service of [design, ink, planner, sunburst, art, runs, studio,catalog]) {
      try { closingServices.push(service?.close?.()) } catch {}
    }
    if(!waiting){
      drained=true
      try{store?.close()}catch{}
      return
    }
    // Keep the event loop alive for our own unsubscribe + EOF, not other
    // apps' writers. Each Rpc also has a bounded local shutdown deadline.
    const done=()=>{
      if(drained)return
      drained=true
      try{store?.close()}catch{}
      app.quit()
    }
    const deadline=setTimeout(done,8500)
    Promise.allSettled(closingServices).finally(()=>{clearTimeout(deadline);setImmediate(done)})
  })
  app.whenReady().then(launch).catch(err => {
    dialog.showErrorBox('圆桌启动失败', String(err?.message || '请检查应用与数据目录。').slice(0, 400))
    app.exit(1)
  })
}
