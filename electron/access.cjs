'use strict'
// Local policy authority. No grant or account identifier lives in app JSON.
// The renderer only holds a revision, never a permission to supply a policy.
const { randomUUID, createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { resolveFolder, localPath } = require('./storage.cjs')
const valid = id => typeof id === 'string' && /^[\w-]{1,120}$/.test(id) && !(id in Object.prototype)
const same = (a,b) => !!a && !!b && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
const names = { ask:'请求批准', auto:'代我审批', full:'完全访问权限' }
const unavailable = '无法确认当前 Codex 账号或本机安全存储，工作任务保持只读。'
const invalidated = '本机授权、账号或工作目录已变化。请重新确认后再发送。'
const safeLabel = s => String(s || '').replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,96)
const target = ({personId,roomId='',cwd=''}) => {
  if (!valid(personId) || (roomId!=='' && !valid(roomId)) || typeof cwd!=='string')
    throw Error('人物或会话标识无效。')
  return {personId,roomId,cwd}
}
function directory(cwd) {
  const real=resolveFolder(cwd)
  if (!same(cwd,real) || same(real,path.parse(real).root)) throw Error('请选择具体的本机目录，不能使用根目录或链接。')
  const s=fs.statSync(real,{bigint:true})
  return {cwd:real,stamp:[s.dev,s.ino,s.birthtimeNs].join('/')}
}
// A strict grant must not gain aliases to another directory. Fail closed on
// inaccessible or unbounded trees. Runtime containment still relies on the OS sandbox.
async function inspectTree(root) {
  const dirs=[root]
  let count=0
  while (dirs.length) {
    const dir=dirs.pop()
    try {
      const entries=await fs.promises.opendir(dir)
      for await (const entry of entries) {
        const file=path.join(dir,entry.name)
        if (++count>100000 || !localPath(file) || entry.isSymbolicLink()) throw Error()
        const info=await fs.promises.lstat(file)
        if (info.isSymbolicLink() || (!info.isDirectory() && (!info.isFile() || info.nlink!==1))) throw Error()
        if (info.isDirectory()) {
          if (!same(file,await fs.promises.realpath(file))) throw Error()
          dirs.push(file)
        }
      }
    } catch { throw Error('无法确认目录边界。请检查目录联接、符号链接、硬链接、不可访问项，或选择小于十万项的独立目录。') }
  }
}
async function accountKey(rpc) {
  const {account}=await rpc.call('account/read',{refreshToken:false},12000)
  if(account?.type!=='chatgpt'||typeof account.email!=='string'||!account.email.trim()) throw Error(unavailable)
  return createHash('sha256').update(JSON.stringify([account.type,account.email.trim().toLowerCase(),account.workspaceName||''])).digest('hex')
}
function policy(kind,cwd) {
  const full=kind==='full', read=kind==='readOnly'
  const approvalPolicy=full||kind==='strict'?'never':'on-request'
  const approvalsReviewer=kind==='auto'?'auto_review':'user'
  const sandbox=full?'danger-full-access':read?'read-only':'workspace-write'
  const sandboxPolicy=full?{type:'dangerFullAccess'}:read?{type:'readOnly',networkAccess:false}:
    {type:'workspaceWrite',writableRoots:[cwd],networkAccess:false,excludeTmpdirEnvVar:true,excludeSlashTmp:true}
  return {approvalPolicy,approvalsReviewer,sandbox,sandboxPolicy}
}
function restriction(requirements,ready,kind) {
  if (!requirements.known) return '当前 Codex 无法核实管理策略，请在更新连接后重试。'
  if(kind!=='full'&&!ready) return 'Windows 工作区沙箱未就绪。请在 Codex 中检查设置。'
  const p=policy(kind,'')
  for(const [key,value] of [['allowedApprovalPolicies',p.approvalPolicy],['allowedSandboxModes',p.sandbox],['allowedApprovalsReviewers',p.approvalsReviewer]]){
    const values=requirements.data?.[key]
    if(values!=null&&(!Array.isArray(values)||!values.includes(value)))return '当前管理策略不允许此执行方式。'
  }
  return ''
}
async function context(rpc) {
  const [account,req,windows]=await Promise.all([accountKey(rpc),
    rpc.call('configRequirements/read',{}).catch(()=>null),
    rpc.call('windowsSandbox/readiness',{}).catch(()=>null)])
  const requirements={known:!!req&&Object.hasOwn(req,'requirements'),data:req?.requirements}
  const disabled={}
  for(const kind of ['ask','auto','full','strict']){
    const why=restriction(requirements,windows?.status==='ready',kind)
    if(why)disabled[kind]=why
  }
  return {account,disabled}
}
const keyArgs=(account,t)=>[account,t.personId,t.roomId]
class Access {
  constructor(store,catalog,crypto,confirm,onChange) {
    this.db=store.db; this.catalog=catalog; this.crypto=crypto; this.confirm=confirm; this.onChange=onChange
    this.changes=0
    this.unsupported=new Map()
  }
  async current(rpc) {
    if(!this.crypto.isEncryptionAvailable())throw Error(unavailable)
    const ctx=await context(rpc||await this.catalog.connect())
    Object.assign(ctx.disabled,this.unsupported.get(ctx.account))
    return ctx
  }
  reject(grant,why) {
    if(!grant || grant.kind==='strict')return
    const {account,kind}=grant
    this.unsupported.set(account,{...this.unsupported.get(account),[kind]:why})
  }
  row(account,t) {
    const row=this.db.prepare('SELECT sealed FROM device_access WHERE account=? AND person=? AND room=?').get(...keyArgs(account,t))
    if(!row)return
    try{
      const data=JSON.parse(this.crypto.decryptString(Buffer.from(row.sealed)))
      if(data.account===account&&data.personId===t.personId&&data.roomId===t.roomId&&Object.hasOwn(names,data.mode))return data
    }catch{}
    throw Error('本机授权记录无法核实，已禁用。请先撤销。')
  }
  selected(account,t) {
    const own=this.row(account,t)
    if(own)return own
    if(t.roomId){
      const denied=this.db.prepare('SELECT sealed FROM device_access WHERE account=? AND person=? AND room=?').get(...keyArgs('-',t))
      if(denied)return {roomId:t.roomId,mode:'ask',revision:Buffer.from(denied.sealed).toString(),granted:false}
    }
    return (t.roomId?this.row(account,{...t,roomId:''}):undefined)
  }
  describe(t,ctx) {
    const record=this.selected(ctx.account,t)
    const mode=record?.mode||'ask', strict=record?.strict===true
    const kind=strict?'strict':mode
    const {strict:strictReason,...disabled}=ctx.disabled
    let reason=ctx.disabled[kind]||''
    if(!reason&&!record?.granted)reason='尚未授予写入权限，本次只读。'
    if(!reason&&mode!=='full'){
      try{
        const root=directory(t.cwd)
        if(!same(root.cwd,record.cwd)||root.stamp!==record.stamp)throw Error()
      }catch{reason='工作目录已改变、不可用或与授权不符。请重新确认，本次只读。'}
    }
    return {mode,scope:record?.roomId?'room':'card',revision:record?.revision||'none',
      cwd:t.cwd,boundCwd:record?.cwd||'',strict,reason,granted:!reason,disabled,strictReason}
  }
  async read(input) {
    const t=target(input)
    try{return this.describe(t,await this.current())}
    catch{
      return {mode:'ask',scope:'card',revision:'none',cwd:t.cwd,strict:false,reason:unavailable,
        granted:false,disabled:{ask:unavailable,auto:unavailable,full:unavailable}}
    }
  }
  affected(account,id) {
    // Use the persisted room names only when composing the native prompt.
    const row=this.db.prepare('SELECT body FROM snapshot WHERE id=1').get()
    const rooms=row?JSON.parse(row.body).rooms||[]:[]
    return rooms.filter(r=>!r.demo&&r.members?.some(m=>m.personId===id)&&!this.selected(account,{personId:id,roomId:r.id})?.roomId)
      .map(r=>safeLabel(r.name))
  }
  async set(input) {
    const t=target(input), request=input.mode
    if(!Object.hasOwn(names,request)&&request!=='revoke'&&!(request==='follow'&&t.roomId))throw Error('权限选项无效。')
    const before=this.changes
    let ctx
    try{ctx=await this.current()}catch{
      // Revocation must be possible offline. Clear every local account for the
      // requested identity; no record is created from an unknown account.
      if(request!=='revoke')throw Error(unavailable)
      if(t.roomId){
        // A deleted override would follow a potentially broader default.
        // Mark the local member denied on every account, even when offline.
        this.db.prepare('INSERT OR REPLACE INTO device_access VALUES (?,?,?,?)')
          .run('-',t.personId,t.roomId,Buffer.from(randomUUID()))
        this.db.prepare("DELETE FROM device_access WHERE person=? AND room=? AND account<>'-'").run(t.personId,t.roomId)
        this.changes++
        this.onChange?.(g=>g.personId===t.personId&&g.roomId===t.roomId)
      }else this.clear({personId:t.personId})
      return this.read(t)
    }
    const {account}=ctx
    const prior=this.describe(t,ctx)
    if(prior.revision!==input.revision||before!==this.changes)throw Error(invalidated)
    const follow=request==='follow'
    const inherited=follow?this.selected(account,{...t,roomId:''}):undefined
    const mode=follow?inherited?.mode||'ask':request==='revoke'?'ask':request
    const strict=mode!=='full'&&request!=='revoke'&&(follow?!!inherited?.strict:input.strict===true)
    const kind=strict?'strict':mode
    const granted=follow?!!inherited?.granted:request!=='revoke'&&(mode==='full'||!!t.cwd)
    let root
    if(granted){
      if(ctx.disabled[kind])throw Error(ctx.disabled[kind])
      if(mode!=='full'&&!follow)root=directory(t.cwd)
      const affected=t.roomId?[safeLabel(input.roomName)||'本会话']:Array.from(new Set([
        ...this.affected(account,t.personId),...(Array.isArray(input.affectedRooms)?input.affectedRooms.map(safeLabel):[])
      ]))
      const detail=[
        '人物　'+(safeLabel(input.personName)||t.personId),
        t.roomId?'仅本会话　'+affected[0]:'影响所有跟随该卡的会话，含以后加入的会话。当前跟随　'+(affected.join('、')||'无'),
        mode==='full'?'该人物可在系统账号权限内读取、修改、删除起始目录外的文件，并访问网络。常规操作无需再次批准。起始目录不限制访问。':
          '工作目录　'+(root?.cwd||inherited.cwd)+'\n允许创建、修改、删除目录内文件。'+
          (strict?'越界写入直接拒绝，可能仍可读取外部文件。独立外部工具停用。':mode==='auto'?
            'Codex 自动审查可批准部分越界操作。无法确认时不会自行放行。':'需扩大范围的操作可能请求你审批。'),
        '仅作用于本人主动发起的工作任务。保存在本机，直到撤销或变更。已完成的写入不会回滚。'
      ].join('\n\n')
      if(!(await this.confirm({message:(follow?'恢复跟随并启用':'启用')+'「'+(strict?'仅当前目录可写':names[mode])+'」？',detail})))return null
      const verified=await this.current()
      if(account!==verified.account||verified.disabled[kind])throw Error(invalidated)
      if(root&&directory(t.cwd).stamp!==root.stamp)throw Error(invalidated)
    }
    if(before!==this.changes)throw Error(invalidated)
    if(follow)this.db.prepare('DELETE FROM device_access WHERE account=? AND person=? AND room=?').run(...keyArgs(account,t))
    else{
      const record={...t,account,mode,strict,granted,cwd:root?.cwd||'',stamp:root?.stamp,revision:randomUUID()}
      this.db.prepare('INSERT OR REPLACE INTO device_access VALUES (?,?,?,?)').run(...keyArgs(account,t),this.crypto.encryptString(JSON.stringify(record)))
    }
    if(follow)this.db.prepare('DELETE FROM device_access WHERE account=? AND person=? AND room=?').run(...keyArgs('-',t))
    this.changes++
    this.onChange?.(g=>g.account===account&&g.personId===t.personId&&(t.roomId?g.roomId===t.roomId:g.scope==='card'))
    return this.describe(t,ctx)
  }
  clear({all,personId,roomId}) {
    if(all!==true&&(!personId&&!roomId || personId&&!valid(personId)||roomId&&!valid(roomId)))throw Error('清理范围无效。')
    const match=g=>all===true||(!personId||personId===g.personId)&&(!roomId||roomId===g.roomId)
    const terms=[],args=[]
    if(!all&&personId){terms.push('person=?');args.push(personId)}
    if(!all&&roomId){terms.push('room=?');args.push(roomId)}
    this.db.prepare('DELETE FROM device_access'+(terms.length?' WHERE '+terms.join(' AND '):'')).run(...args)
    this.changes++
    this.onChange?.(match)
  }
  async authorize(options,rpc) {
    const {revision,personId,roomId}=options.access
    if(!roomId||!revision||revision==='none')throw Error(invalidated)
    const t=target({personId,roomId,cwd:options.cwd})
    const ctx=await this.current(rpc)
    const v=this.describe(t,ctx)
    if(revision!==v.revision||!v.granted)throw Error(v.reason||invalidated)
    const grant={...t,account:ctx.account,revision,scope:v.scope,kind:v.strict?'strict':v.mode}
    if(v.strict)await inspectTree(t.cwd)
    this.validate(grant)
    return grant
  }
  validate(grant) {
    const v=this.describe(grant,{account:grant.account,disabled:{}})
    if(!v.granted||v.revision!==grant.revision)throw Error(invalidated)
  }
  async recheck(grant,rpc) {
    if(await accountKey(rpc)!==grant.account)throw Error(invalidated)
    this.validate(grant)
  }
}

async function configure(rpc,params,kind) {
  const {approvalPolicy,approvalsReviewer,sandbox}=policy(kind,params.cwd)
  Object.assign(params,{sandbox,approvalPolicy,approvalsReviewer})
  if(kind==='full'||kind==='readOnly')return
  params.runtimeWorkspaceRoots=[params.cwd]
  params.config={...params.config,'sandbox_workspace_write.writable_roots':[params.cwd],
    'sandbox_workspace_write.exclude_tmpdir_env_var':true,'sandbox_workspace_write.exclude_slash_tmp':true,
    'sandbox_workspace_write.network_access':false}
  if(kind!=='strict')return
  await disableExternalTools(rpc,params)
}
async function disableExternalTools(rpc,params) {
  // Never copy config values (which may include private settings) to another
  // method. Build only per-thread booleans for known independent providers.
  const {config}=await rpc.call('config/read',{cwd:params.cwd,includeLayers:false})
  for(const section of ['plugins','mcp_servers']){
    for(const key of Object.keys(config[section]||{})){
      if(!/^[a-zA-Z0-9_@-]+$/.test(key))throw Error('无法安全禁用当前外部工具，本次请求未发送。')
      params.config[section+'.'+key+'.enabled']=false
    }
  }
  Object.assign(params.config,{'features.apps':false,'features.multi_agent':false,
    'features.js_repl':false,'features.hooks':false,web_search:'disabled'})
}
function verifyPolicy(setup,kind,cwd) {
  const expected=policy(kind,cwd)
  const sb=setup.sandbox
  if(sb?.type!==expected.sandboxPolicy.type || setup.approvalPolicy!==expected.approvalPolicy ||
      setup.approvalsReviewer!==expected.approvalsReviewer ||
      (kind!=='full' && sb.networkAccess!==false))
    throw Error('Codex 未确认所选沙箱、审批方式或网络策略。已拦截本次请求。')
  if(kind!=='readOnly'&&!same(cwd,setup.cwd))throw Error('Codex 未确认任务起始目录。')
  if(sb.type==='workspaceWrite'&&(!sb.excludeTmpdirEnvVar||!sb.excludeSlashTmp||
      !Array.isArray(sb.writableRoots)||!sb.writableRoots.every(p=>same(p,cwd))||
      !Array.isArray(setup.runtimeWorkspaceRoots)||setup.runtimeWorkspaceRoots.length!==1||
      !same(setup.runtimeWorkspaceRoots[0],cwd)))throw Error('工作区可写范围或临时目录限制与授权不一致，已停止。')
}
async function ensureNoTools(rpc,threadId) {
  const list=await rpc.call('mcpServerStatus/list',{threadId,detail:'toolsAndAuthOnly',limit:100})
  if(list.nextCursor || !Array.isArray(list.data) || list.data.some(m=>m.runtimeStatus!=='disabled'||Object.keys(m.tools||{}).length))
    throw Error('无法确认外部工具已全部停用，本次请求未发送。')
}
module.exports={Access,policy,configure,verifyPolicy,ensureNoTools,accountKey,disableExternalTools}

