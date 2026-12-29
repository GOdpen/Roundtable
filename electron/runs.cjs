'use strict'
const { randomUUID, createHash } = require('node:crypto')
const { setTimeout: delay } = require('node:timers/promises')
const path = require('node:path')
const { Rpc, reason } = require('./rpc.cjs')
const { threadOptions } = require('./catalog.cjs')
const {policy,configure,verifyPolicy,ensureNoTools,accountKey,disableExternalTools}=require('./access.cjs')
const { resolveFolder } = require('./storage.cjs')
const STOP_UNCONFIRMED = '未收到 Codex 的中断回执，请核对实际结果后再决定是否重试。'

// Only cumulative snapshots belong here. Neither 'last' nor the cached and
// reasoning subtotals may be added to the provider's total.
const keys = ['total','input','output','cached','reasoning']
const zero = Object.fromEntries(keys.map(k => [k,0]))
const counters=v=>({total:v?.totalTokens,input:v?.inputTokens,output:v?.outputTokens,cached:v?.cachedInputTokens,reasoning:v?.reasoningOutputTokens})
const validCounts=v=>keys.every(k=>Number.isSafeInteger(v[k])&&v[k]>=0)&&v.cached<=v.input&&v.reasoning<=v.output
function observe(job,p) {
  if (!p.turnId || p.turnId !== job.turnId || p.threadId !== job.threadId) return
  const next=counters(p.tokenUsage?.total), last=counters(p.tokenUsage?.last)
  job.lastUsage=validCounts(last)&&last.total>0&&keys.every(k=>last[k]<=next[k])?last:undefined
  if (!validCounts(next)||keys.some(k=>next[k]<(job.endUsage||job.startUsage||zero)[k])) {
    job.invalidUsage = true
    return
  }
  job.endUsage = next
}
function settle(job,baselines) {
  const a = job.startUsage, b = job.endUsage
  if (!b || !job.turnId || job.invalidUsage) {
    job.usageReason=job.invalidUsage?'累计计数异常或发生回退':'没有可归属本回合的计量回执'
    return
  }
  if (!job.ephemeral) baselines.set(job.threadId,{ turnId:job.turnId,total:b,
    ...(job.stableRole&&!job.compacted?{role:job.stableRole}:{}) })
  if (!a) { job.usageReason='缺少已验证的同分支前一回合基线';return }
  const delta=Object.fromEntries(keys.map(k => [k,b[k]-a[k]]))
  if (!validCounts(delta)||delta.total===0||job.lastUsage&&keys.some(k=>job.lastUsage[k]>delta[k])) {
    job.usageReason='累计差值与本回合计量不一致'
    return
  }
  return delta
}

// A dedicated process per turn unless a user explicitly holds one local branch.
// A held process is never reassigned. Any authority or identity change, accepted
// escalation or unsuccessful turn retires the process and its subscriptions.
class Runs {
  constructor(store, emit, confirm, access) {
    this.access = access
    this.store = store
    this.emit = emit
    this.confirm = confirm
    this.active = new Map()
    this.pending = new Map()
    this.baselines = new Map()
    this.holds = new Map()
  }
  holdInfo(threadId) {
    const current=this.holds.get(threadId)
    if(!current)return {state:'idle'}
    return {state:current.state,reason:current.reason}
  }
  signature(options,cwd) {
    const {instructions}=this.store.withAgentFile(options)
    return createHash('sha256').update(JSON.stringify([
      options.roomId,options.personId,options.threadId,cwd,options.interaction||'work',
      options.agentFileId||'',instructions||'',options.model||'',options.effort||'',
      options.access?.personId,options.access?.roomId,options.access?.revision
    ])).digest('hex')
  }
  async holdThread(options) {
    const {personId,roomId,threadId,access}=options
    if(!roomId||!personId||!threadId||!this.store.owns(threadId)||
       access&&(access.personId!==personId||access.roomId!==roomId))throw Error('只能保持本人的本群分支。')
    if(this.store.db){
      const row=this.store.db.prepare('SELECT body FROM snapshot WHERE id=1').get()
      const rooms=row?JSON.parse(row.body).rooms:[]
      const room=rooms.find(r=>r.id===roomId)
      const member=room?.members?.find(m=>m.personId===personId)
      if(!member||room.demo||room.blank||member.threadId!==threadId||member.sourceThreadId===threadId||
          (room.interaction||'work')!==(options.interaction||'work'))throw Error('本机记录中的成员或分支已变化，请刷新后再试。')
    }
    const existing=this.holds.get(threadId)
    if(existing&&existing.state!=='error'){
      if(existing.personId!==personId||existing.roomId!==roomId)throw Error('此分支已由其他身份保持。')
      return this.holdInfo(threadId)
    }
    if([...this.active.values()].some(j=>j.threadId===threadId))throw Error('请等本次任务结束后再保持连接。')
    const lease={threadId,personId,roomId,state:'waiting',reason:'正在连接分支，尚未发送消息。'}
    this.holds.set(threadId,lease)
    try{
      const result=await this.run({...options,runId:randomUUID(),allowWrite:false,ephemeral:false,automatic:false,files:[],text:''},null,lease)
      if(result.error&&!lease.retiring)throw Error(result.error)
    }catch(e){
      if(!lease.retiring){lease.state='error';lease.reason=reason(e)}
    }
    if(lease.retiring&&this.holds.get(threadId)===lease)this.holds.delete(threadId)
    return this.holdInfo(threadId)
  }
  async releaseThread(id) {
    const h=this.holds.get(id)
    if(!h)return {state:'idle'}
    h.retiring=true
    h.state='releasing'
    clearInterval(h.timer)
    if(h.job){
      if(h.job.holding)this.stop(h.job.id)
      h.reason=h.job.holding?'正在停止等待':'本轮结束后释放给 Codex'
      return this.holdInfo(id)
    }
    if(h.rpc)await h.rpc.release(id)
    if(this.holds.get(id)===h)this.holds.delete(id)
    return {state:'idle'}
  }
  idle(h) {
    h.state='held'
    h.reason='本群分支已由圆桌保持'
    const rpc=h.rpc
    rpc.request=undefined
    rpc.notify=(name,p)=>{
      if(name==='account/updated'&&p.reason!=='workspaceRoutingReady'||name==='thread/closed'&&p.threadId===h.threadId)
        void this.releaseThread(h.threadId)
    }
    rpc.disconnected=()=>{if(!h.retiring)void this.releaseThread(h.threadId)}
    clearInterval(h.timer)
    h.timer=setInterval(async()=>{
      if(h.checking||h.job||h.retiring)return
      h.checking=true
      try{
        if(await accountKey(rpc)!==h.account)throw Error()
      }catch{if(this.holds.get(h.threadId)===h)void this.releaseThread(h.threadId)}
      finally{h.checking=false}
    },30000)
    h.timer.unref?.()
  }
  revoke(match) {
    for(const h of this.holds.values())if(match(h.grant||h))void this.releaseThread(h.threadId)
    for(const job of this.active.values()){
      if(job.grant&&match(job.grant)){
        job.revoked=true
        this.event(job,'status',{text:'授权已撤销，正在停止。已写入的文件不会自动回滚。'})
        this.stop(job.id)
      }
    }
  }
  accepted(job) {
    if(!job.timing || !job.submitted || job.timing.acceptedAt)return
    job.timing.acceptedAt=Date.now()
    if(!job.stopped&&!job.activity)this.event(job,'status',{text:'已提交，等待首段回复'})
  }
  firstText(job) {
    if(!job.timing||job.timing.firstTextAt)return
    job.timing.firstTextAt=Date.now()
    job.activity=true
  }
  checkActive(job) {
    return new Promise(resolve=>{
      const timer=setTimeout(()=>job.check?.(false),3000)
      job.check=ok=>{ clearTimeout(timer); delete job.check; resolve(ok===true&&!job.stopped) }
      this.event(job,'checkActive',{})
    })
  }
  allowActive(id,ok) {
    this.active.get(id)?.check?.(ok)
  }
  event(job, type, fields) {
    if(job.holding) {
      if(type==='status'&&fields.text)job.holding.reason=fields.text
      return
    }
    this.emit({ runId: job.id, threadId: job.threadId, type,
      ...(type==='status'?{timing:{...job.timing},effective:job.effective,accessReason:job.accessReason}:{}), ...fields })
  }
  async resume(job, params) {
    // Only a failed writer acquisition can be retried. No turn has started.
    const pause = [200,500,1000,1800,3000,4000]
    const occupied='这条分支正由其他连接占用。请先结束另一处正在进行的任务再重试，本次尚未发送。'
    let deadline
    for (let attempt = 0; ; ++attempt) {
      if(job.stopped)throw Error('已停止等待分支。')
      const remaining=deadline?deadline-Date.now():90000
      if(remaining<=0)throw Error(occupied)
      if(job.grant)this.access.validate(job.grant)
      try { return await job.rpc.call('thread/resume', params, Math.min(90000,remaining)) }
      catch (err) {
        if(deadline&&!job.stopped&&(Date.now()>=deadline||err.message.includes('响应超时')))throw Error(occupied)
        if (job.stopped || job.submitted || !err.message.includes('thread ' + params.threadId + ' already has an active writer')) throw err
        deadline??=Date.now()+75000
        if(deadline-Date.now()<=100)throw Error(occupied)
        job.lockWait=new AbortController()
        this.event(job,'status',{text:attempt<4?'分支被占用，等待自动释放（尚未发送，可停止）':'等待分支释放，请先在其他客户端结束任务并切离此会话（尚未发送，可停止）'})
        try{await delay(Math.min(pause[attempt]||5000,Math.max(0,deadline-Date.now()-100)),undefined,{signal:job.lockWait.signal})}
        finally{job.lockWait=undefined}
      }
    }
  }
  async run(options, studio, holding) {
    const { runId: id, threadId, ephemeral, allowWrite } = options
    const interaction = options.interaction ?? 'work'
    const automatic = options.automatic===true
    const scoped=!!options.access
    if(scoped&&((options.roomId&&options.access.roomId!==options.roomId)||(options.personId&&options.access.personId!==options.personId)))
      throw Error('人物或会话与授权不一致，已拦截。')
    if(scoped&&(!this.access||interaction!=='work'||automatic||studio||ephemeral))
      throw Error('只有主动发起的工作任务能使用本机授权。')
    if (automatic && (studio || interaction!=='chat' || threadId || !ephemeral || options.cwd ||
        options.agentFileId || allowWrite || options.files?.length))
      throw new Error('主动搭话只允许使用独立的只读临时闲聊。')
    if (!['work', 'chat', 'rp'].includes(interaction)) throw new Error('无效会话模式。')
    if (interaction !== 'work' && (allowWrite || options.files?.length))
      throw new Error('闲聊与 RP 只读。请切换至工作模式再使用附件或写入授权。')
    if (!id || this.active.has(id)) throw new Error('运行标识无效或重复。')
    if (threadId && (!this.store.owns(threadId) || ephemeral)) throw new Error('未验证本机分支。请重新选择来源会话并创建独立分支。')
    if (allowWrite && !scoped && (!options.cwd || ephemeral)) throw new Error('写入前必须选择工作目录，试聊只读。')
    const cwd = resolveFolder(options.cwd || this.store.workspace)
    if (allowWrite && !scoped && path.parse(cwd).root === cwd) throw new Error('请指定具体项目目录。')
    for (const other of this.active.values()) {
      if (threadId && other.threadId === threadId) throw new Error('该分支有任务正在执行。')
      if (!scoped && allowWrite && other.write && (other.grant?.kind==='full'||inside(other.cwd, cwd) || inside(cwd, other.cwd)))
        throw new Error('该目录有未完成的写入任务，请稍后重试。')
    }
    const files = studio?.files || [...new Set((options.files || []).map(f => f.path))].map(file => this.store.verify(file))
    // Existing rollouts can retain their initial instructions on resume.
    // Publish the current card separately as application context on that turn.
    const updateRole = !!threadId && !studio && !!(options.instructions || options.agentFileId)
    const current=holding?undefined:this.holds.get(threadId)
    let lease=holding
    if(holding)holding.signature=this.signature(options,cwd)
    if(current&&current.state!=='error'){
      let reuse=false
      try{
        reuse=current.state==='held'&&!current.job&&!current.retiring&&!current.rpc.closed&&
          !automatic&&!studio&&!allowWrite&&!ephemeral&&current.signature===this.signature(options,cwd)
      }finally{if(!reuse)await this.releaseThread(threadId)}
      if(reuse)lease=current
      else return this.run(options,studio)
    }
    const reuse=lease&&!holding
    const artist = studio?.artistScope
    const rpc = reuse?lease.rpc:new Rpc(this.store.workspace, updateRole || scoped || !!holding || !!artist)
    const job = { id, cwd, studio, interaction, automatic, ephemeral, threadId: threadId || '', rpc,
      messages: new Map(), changes: new Map(), phase: 'setup', timing:{}, write: !scoped&&allowWrite===true }
    this.active.set(id, job)
    if(lease){
      job.holding=holding
      lease.job=job
      lease.rpc=rpc
      clearInterval(lease.timer)
    }
    try {
      if (job.write && !(await this.confirm({ ...options, files, cwd }))) throw new Error('本次写入未获批准。')
      if (job.stopped) return this.result(job, 'interrupted')
      this.event(job,'status',{text:reuse?'正在核对圆桌保持的连接':'正在启动 Codex 连接'})
      if(!reuse)await rpc.start()
      else rpc.disconnected=undefined
      if(lease){
        const account=await accountKey(rpc)
        if(reuse&&lease.account!==account)throw Error('账号已变化，已释放旧连接。请核实账号后重试。')
        lease.account=account
      }
      if (job.stopped) return this.result(job, 'interrupted')
      job.timing.readyAt=Date.now()
      if(scoped){
        this.event(job,'status',{text:'正在核对本机授权和执行范围'})
        job.grant=await this.access.authorize(options,rpc)
        if(job.stopped)return this.result(job,'interrupted')
        const conflict=[...this.active.values()].some(other=>other!==job&&other.write&&
          (job.grant.kind==='full'||other.grant?.kind==='full'||inside(other.cwd,cwd)||inside(cwd,other.cwd)))
        if(conflict)throw Error('与进行中的写入任务范围重叠，请稍后重试。')
        job.write=true
      }
      const kind=job.grant?.kind||'readOnly'
      const params = threadOptions(this.store.withAgentFile({ ...options, cwd }))
      if(artist){
        if(allowWrite || scoped || options.agentFileId || options.agentInline || await accountKey(rpc)!==artist.account)
          throw Error('画室账号或授权范围已改变，未发送。请核对账号。')
        params.config={'features.shell_tool':false,'features.image_generation':false}
        await disableExternalTools(rpc,params)
      }
      if(scoped)await configure(rpc,params,kind)
      if(job.stopped)return this.result(job,'interrupted')
      if(job.grant)this.access.validate(job.grant)
      if (automatic) params.config = { web_search:'disabled', 'features.shell_tool':false, 'features.apps':false }
      this.event(job,'status',{text:reuse?'正在核验已保持的分支':threadId?'正在恢复会话':'正在创建会话'})
      const baseline=this.baselines.get(threadId)
      const setup = reuse?lease.setup:threadId
        ? await this.resume(job, { ...params, threadId, excludeTurns: true,
          ...(baseline?{initialTurnsPage:{limit:1,sortDirection:'desc',itemsView:'summary'}}:{}) })
        : await rpc.call('thread/start', { ...params, ephemeral: ephemeral === true }, 90000)
      const actual = setup.thread?.id
      if (!actual || (threadId && actual !== threadId)) throw new Error('返回的分支标识不一致，已停止。')
      job.loaded=actual
      if (!threadId && !ephemeral) {
        if(artist)artist.register(actual)
        else this.store.own(actual)
      }
      job.threadId = actual
      if (!ephemeral) this.event(job, 'thread', {})
      try{verifyPolicy(setup,kind,cwd)}
      catch(e){this.access?.reject(job.grant,e.message);throw e}
      if(kind==='strict'||artist)await ensureNoTools(rpc,actual)
      if(artist) {
        if(path.resolve(cwd).toLowerCase()!==path.resolve(setup.cwd||'').toLowerCase() || await accountKey(rpc)!==artist.account)
          throw Error('无法确认画室工作目录或账号，已停止提交。')
        artist.verify()
      }
      if(job.grant)await this.access.recheck(job.grant,rpc)
      job.timing.threadAt=Date.now()
      if(lease){
        if(lease.signature!==this.signature(options,cwd))throw Error('保持连接期间人物或指令已变化。')
        if(scoped&&job.grant.account!==lease.account)throw Error('保持连接期间账号已变化。')
        if(holding){
          if(job.stopped||lease.retiring)return this.result(job,'interrupted')
          const {sandbox,approvalPolicy,approvalsReviewer,runtimeWorkspaceRoots}=setup
          lease.setup={thread:{id:actual},cwd:setup.cwd,model:setup.model,sandbox,approvalPolicy,approvalsReviewer,runtimeWorkspaceRoots}
          lease.lastTurn=setup.initialTurnsPage?.data?.[0]?.id
          lease.grant=job.grant
          job.keep=true
          return {status:'held'}
        }
      }
      if (job.stopped) return this.result(job, 'interrupted')
      const input = this.inputs(options.text, files)
      if (automatic && !(await this.checkActive(job))) return this.result(job,'interrupted')
      if (job.stopped) return this.result(job,'interrupted')
      const done = new Promise(resolve => { job.finish = resolve })
      rpc.notify = (name, data) => {
        if(name==='account/updated'&&data.reason!=='workspaceRoutingReady'&&(lease||job.grant||artist)){
          job.accessReason='账号状态已改变，正在停止并释放连接。'
          this.stop(job.id)
        }else this.notify(job,name,data)
      }
      rpc.request = msg => this.request(job, msg)
      rpc.disconnected = message => job.finish({ status: job.stopped ? 'interrupted' : 'failed',
        disconnected: true, error: { message } })
      job.phase = 'starting'
      const latest=setup.initialTurnsPage?.data?.[0]
      const verified=!!baseline&&(reuse?lease.lastTurn===baseline.turnId:latest?.id===baseline.turnId&&latest.status==='completed')
      job.startUsage = threadId ? (verified?baseline.total:undefined) : zero
      this.baselines.delete(actual)
      // Resume can preserve an old card. Only elide the second copy when
      // this process created the original with exactly the same verified role
      // and every intervening turn preserved it. Forked IDs have no fingerprint.
      const fingerprint=createHash('sha256').update(JSON.stringify([params.developerInstructions,
        options.agentFileId,interaction,cwd,options.model,setup.model,options.effort,kind,job.write,
        job.grant?.revision,job.grant?.account,job.grant?.personId,job.grant?.roomId])).digest('hex')
      if(!studio&&!ephemeral&&(!threadId||verified&&baseline.role===fingerprint))job.stableRole=fingerprint
      // Per TurnStartParams, omitted additionalContext retains the current
      // set on this loaded thread. Never assume an overlay survived a cold
      // resume, compaction, role change, or replacement of the connection.
      const sameOverlay=reuse&&lease.overlay===fingerprint
      const applied=policy(job.write&&!job.grant?'ask':kind,cwd)
      job.submitted=true
      this.event(job,'status',{text:'正在提交回合'})
      const { turn } = await rpc.call('turn/start', {
        threadId: actual, cwd, input, model: options.model || undefined, effort: options.effort || undefined,
        outputSchema: studio?.outputSchema,
        additionalContext: updateRole && !job.stableRole && !sameOverlay ? {
          'roundtable.role': { kind: 'application',
            value: '以下是本轮有效的人物设定，取代历史中旧的人物设定和旧人物指令文件。工作区规则和授权边界始终有效。\n' + params.developerInstructions },
        } : undefined,
        approvalPolicy:applied.approvalPolicy, approvalsReviewer:applied.approvalsReviewer,
        sandboxPolicy:applied.sandboxPolicy,
      }, 90000)
      if (!turn?.id || (job.turnId && job.turnId !== turn.id)) throw new Error('无法确认 Codex 回合。')
      job.turnId = turn.id
      if(!job.write||job.grant)job.effective=kind
      this.accepted(job)
      if (turn.id===baseline?.turnId) job.invalidUsage=true
      studio?.onSubmitted?.(turn.id)
      job.phase = 'active'
      if (turn.status !== 'inProgress') job.finish(turn)
      if (job.stopped) this.interrupt(job)
      const final = await done
      if(!final.disconnected&&final.id===job.turnId)job.timing.finishedAt=Date.now()
      for (const item of final.items || []) this.complete(job, item)
      if (final.disconnected || !final.id || final.id !== job.turnId)
        return {...this.result(job, 'interrupted', job.stopped ? STOP_UNCONFIRMED : 'Codex 连接中断，未收到回合结果。请核对实际执行情况。'),unconfirmed:true}
      const status = ['completed', 'interrupted'].includes(final.status) ? final.status : 'failed'
      const result = this.result(job, status, status === 'failed' ? reason(final.error || job.error || '本次运行失败。') : undefined)
      if(final.id===job.turnId&&status==='completed'&&(!studio||studio.trackUsage)){
        result.usage=settle(job,this.baselines)
        if(!result.usage){
          result.usageReason=job.usageReason
          if(!job.invalidUsage&&job.lastUsage)result.lastUsage=job.lastUsage
        }
      }
      // The current Codex Turn schema normally supplies neither field. Thread
      // configuration and rerouting notices are not receipts for this turn.
      if (final.id === job.turnId) {
        for (const key of ['actualModel', 'actualEffort']) {
          if (typeof final[key] === 'string' && final[key].trim()) result[key] = final[key].trim()
        }
      }
      if(reuse&&status==='completed'&&!result.unconfirmed&&!job.approved&&!job.revoked&&!job.compacted&&!job.rerouted){
        lease.lastTurn=job.turnId
        if(updateRole&&!job.stableRole)lease.overlay=fingerprint
        job.keep=true
      }
      return result
    } catch (err) {
      if(scoped&&!job.submitted)job.accessReason=reason(err)
      if (job.stopped) return {...this.result(job, 'interrupted', job.phase === 'setup' ? undefined : STOP_UNCONFIRMED),unconfirmed:job.phase !== 'setup'}
      if (job.phase !== 'setup' && (rpc.closed || /响应超时|无法确认 Codex 回合/.test(err?.message || '')))
        return {...this.result(job,'interrupted',reason(err)),unconfirmed:true}
      return this.result(job, 'failed', reason(err))
    } finally {
      const unsubscribe = !!job.loaded
      job.phase = 'releasing'
      clearTimeout(job.abortTimer)
      this.declineAll(job)
      if(lease)lease.job=null
      if(lease&&job.keep&&!rpc.closed&&!job.stopped&&!lease.retiring){
        if(!holding)job.timing.kept=true
        this.idle(lease)
        this.active.delete(id)
      }else{
        if(job.timing.finishedAt&&!job.stopped)this.event(job,'status',{text:'已收到结果，正在释放会话'})
        if(lease){lease.state='releasing';rpc.disconnected=undefined}
        try { await rpc.release(unsubscribe ? job.loaded : undefined) }
        finally {
          job.timing.releaseAt=Date.now()
          this.active.delete(id)
          if(lease&&!holding&&this.holds.get(threadId)===lease)this.holds.delete(threadId)
        }
      }
    }
  }
  inputs(text, files) {
    const refs = files.filter(f => !f.isImage && !text?.includes(f.path)).map(f => f.path)
    const prompt = [text, refs.length ? '以下本地文件或目录仅供按需读取，附件不会授予写权限。\n' + refs.join('\n') : ''].filter(Boolean).join('\n\n')
    return [
      ...(prompt ? [{ type: 'text', text: prompt, text_elements: [] }] : []),
      ...files.filter(f => f.isImage).map(f => ({ type: 'localImage', path: f.path })),
    ]
  }
  result(job, status, error) {
    const all = Array.from(job.messages.values())
    const final = all.filter(m => m.phase === 'final_answer')
    const text = (final.length ? final : all).map(m => m.text).join('\n\n')
    return { timing:job.timing,effective:job.effective,accessReason:job.revoked?'已撤销本机授权。已完成的写入不会回滚。':job.accessReason,
      threadId: job.threadId, turnId:job.turnId, sent:job.phase!=='setup', status, text, error }
  }
  complete(job, item) {
    if (item?.type === 'imageGeneration') job.studio?.capture?.(item, job.rpc.home)
    if (item?.type === 'agentMessage' && item.text) this.firstText(job)
    if (item?.type === 'agentMessage' && item.text) job.messages.set(item.id, { text: item.text, phase: item.phase })
  }
  notify(job, name, p) {
    if (p.threadId !== job.threadId) return
    const turnId = p.turnId || p.turn?.id
    if (turnId && job.turnId && turnId !== job.turnId) return
    if (name === 'turn/started' && p.turn?.id) {
      job.turnId = p.turn.id
      this.accepted(job)
      if (job.stopped) this.interrupt(job)
    }
    switch (name) {
      case 'thread/compacted': job.compacted=true;break
      case 'thread/tokenUsage/updated': observe(job,p);break
      case 'item/agentMessage/delta': {
        if(p.delta)this.firstText(job)
        let msg = job.messages.get(p.itemId)
        if (!msg) {
          msg = { text: '' }
          job.messages.set(p.itemId, msg)
        }
        const gap = job.lastItem && job.lastItem !== p.itemId ? '\n\n' : ''
        job.lastItem = p.itemId
        msg.text += p.delta
        this.event(job, 'delta', { text: gap + p.delta })
        break
      }
      case 'item/started': {
        const item = p.item
        if (item.type === 'fileChange') job.changes.set(item.id, item.changes)
        const label = { imageGeneration: '正在绘制头像', commandExecution: '正在运行命令', fileChange: '正在处理文件', agentMessage: '正在回复',
          reasoning: '正在思考', mcpToolCall: '正在使用工具', webSearch: '正在搜索', contextCompaction: '正在压缩上下文' }[item.type]
        if(item.type==='contextCompaction')job.compacted=true
        if(label)job.activity=true
        if (label) this.event(job, 'status', { text: label })
        break
      }
      case 'item/completed': this.complete(job, p.item); break
      case 'model/rerouted':
        job.rerouted=true
        this.event(job, 'rerouted', { fromModel: p.fromModel, toModel: p.toModel, reason: p.reason }); break
      case 'serverRequest/resolved':
        for (const [id, entry] of this.pending) if (entry.job === job && entry.msg.id === p.requestId) {
          this.forget(id)
          this.event(job, 'status', { approvalId:id, text:'此审批已由服务端结束' })
        }
        break
      case 'error':
        job.error = reason(p.error)
        this.event(job, p.willRetry ? 'status' : 'error', { text: job.error }); break
      case 'turn/completed': job.finish(p.turn); break
    }
  }
  request(job, msg) {
    const p = msg.params || {}
    const reject = () => job.rpc.refuse(msg)
    if(job.grant&&job.grant.kind!=='ask'){
      job.accessReason='此次请求不允许额外放权，已拒绝。'
      this.event(job,'status',{text:job.accessReason})
      return reject()
    }
    if (job.studio || job.automatic || job.interaction !== 'work') return reject()
    if (job.stopped || !p.turnId || p.threadId !== job.threadId || (job.turnId && p.turnId !== job.turnId)) return reject()
    let text, details
    if (msg.method === 'item/commandExecution/requestApproval') {
      // An accepted command may run outside the sandbox. Limit the approval UI
      // to simple, recognized read operations. Never accept policy amendments.
      if (p.networkApprovalContext || (p.kind && p.kind !== 'command') || !p.command || !p.cwd ||
          !inside(job.cwd, p.cwd) || !p.commandActions?.length ||
          !p.commandActions.every(a => ['read', 'listFiles', 'search'].includes(a.type)) ||
          /[;&|\x60$<>\r\n]|\b(?:sudo|runas|invoke-expression|iex|remove-item|del|rm|curl|wget)\b/i.test(p.command)) return reject()
      text = '单次命令审批（可能在沙箱外执行）'
      details = p.cwd + '\n' + p.command
    } else if (msg.method === 'item/fileChange/requestApproval') {
      const changes = job.changes.get(p.itemId)
      if (!job.write || p.grantRoot || !changes?.length ||
          changes.some(c => !inside(job.cwd, c.path) || (c.kind?.move_path && !inside(job.cwd, c.kind.move_path)))) return reject()
      text = '批准本次文件变更'
      details = changes.map(c => c.path + '\n' + (c.diff || '')).join('\n')
    } else return reject()
    if ([...this.pending.values()].filter(entry => entry.job === job).length >= 8) return reject()
    job.activity=true
    const approvalId = randomUUID()
    const timer = setTimeout(() => { if (this.pending.has(approvalId)) this.answer(approvalId, false) }, 180000)
    this.pending.set(approvalId, { job, msg, timer })
    this.event(job, 'approval', { approvalId, text, details })
  }
  forget(id) {
    const entry = this.pending.get(id)
    if (entry) { clearTimeout(entry.timer); this.pending.delete(id) }
    return entry
  }
  answer(id, allowed) {
    const entry = this.forget(id)
    if (!entry) throw new Error('审批已结束或超时。')
    const { job, msg } = entry
    const accept = allowed === true && !job.stopped
    if(accept)job.approved=true
    job.rpc.send({ id: msg.id, result: { decision: accept ? 'accept' : 'decline' } })
    this.event(job, 'status', { approvalId:id, text: accept ? '已单次批准' : '已拒绝' })
  }
  declineAll(job) {
    for (const [id, entry] of this.pending) if (entry.job === job) this.answer(id, false)
  }
  interrupt(job) {
    // A stop may arrive after turn/start was sent but before a turn ID exists.
    // Wait briefly for the ID and then interrupt exactly once. Only a terminal
    // turn notification proves completion; the interrupt RPC itself does not.
    job.abortTimer ??= setTimeout(() => job.rpc.close(STOP_UNCONFIRMED), 8000)
    if (!job.turnId || job.interruptSent) return
    job.interruptSent = true
    // A terminal event can still be in transit if the server rejects a late interrupt.
    job.rpc.call('turn/interrupt', { threadId: job.threadId, turnId: job.turnId }, 7500).catch(() => {})
  }
  stop(id) {
    const job = this.active.get(id)
    if (!job || job.stopped || job.phase === 'releasing') return
    job.stopped = true
    job.lockWait?.abort()
    job.check?.(false)
    this.declineAll(job)
    if (job.phase !== 'setup') this.interrupt(job)
    else job.rpc.close()
  }
  close() {
    const drain=[...this.holds.keys()].map(id=>this.releaseThread(id))
    for (const job of this.active.values()) {
      this.stop(job.id)
      drain.push(job.rpc.release(job.loaded))
    }
    return Promise.allSettled(drain)
  }
}

function inside(root, candidate) {
  if (!candidate || !path.isAbsolute(candidate)) return false
  const rel = path.relative(root, candidate)
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
}

module.exports = { Runs, observe, settle }
