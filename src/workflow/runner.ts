import { reactive, shallowReactive } from 'vue'
import { store } from '../store'
import { bridge } from '../bridge'
import { errorText, uid } from '../core/entities'
import { agent, check, inputs, modelPlan, related, signature, stageFiles, type Recipe, type Result, type Stage, type Trace } from './graph'

const active = shallowReactive(new Map<string, AbortController>())
const pending = (): Result => ({status:'pending', text:'', note:'等待上游', attempts:0})
export const finished = (t: Trace) => t.state === 'completed' || t.state === 'stopped'
export const live = (t: Trace) => active.has(t.id)
function log(t: Trace, n: Stage, note: string, text?: string) {
  t.history.push({time: Date.now(), title:n.data.title, note, text, messageId:t.results[n.id].messageId})
}
function done(t: Trace, n: Stage, text: string, note = '已完成') {
  Object.assign(t.results[n.id], {status:'done', gate:undefined, note, text})
  log(t,n,note,text)
}
function gate(t: Trace, n: Stage, reason: Result['gate'], note: string) {
  Object.assign(t.results[n.id], {status:'approval', gate:reason, note})
  log(t,n,note)
}
function returned(f: Recipe, t: Trace, n: Stage, note: string) {
  const id = n.data.returnTo
  const previous = related(f,n.id,true)
  const path = related(f,id)
  if (!id || !previous.has(id) || id === n.id || f.nodes.some(node => previous.has(node.id) && path.has(node.id) && (node.data.write||node.data.kind==='deliver'))) {
    gate(t,n,'limit','没有可安全重做的节点。请确认交付或停止。')
    return
  }
  if ((t.returns[n.id] || 0) >= n.data.limit) {
    gate(t,n,'limit','返工已达上限。请核对结果后确认交付或停止。')
    return
  }
  t.returns[n.id] = (t.returns[n.id] || 0) + 1
  log(t,n,'退回第 ' + t.returns[n.id] + ' 次',note)
  for (const stage of f.nodes) {
    if (!path.has(stage.id) || !previous.has(stage.id)) continue
    t.results[stage.id] = {...pending(), attempts:t.results[stage.id].attempts}
  }
  t.feedback[id] = note || '请复核后重新提交。'
}
function usable(f: Recipe,t: Trace,n: Stage) {
  return inputs(f,n.id).filter(e => {
    const result = t.results[e.source]
    return result.status === 'done' && (!result.route || result.route === e.data?.route)
  })
}
function payload(f: Recipe,t: Trace,n: Stage) {
  const sources = usable(f,t,n)
  const start = f.nodes.find(item => item.data.kind === 'start')
  const brief = start?.data.task || ''
  const outputs = [...new Set(sources.map(e => e.source))]
  const collect = (ids:string[]) => ids.map(id => t.results[id].text).filter(Boolean).join('\n\n')
  const previous = collect(outputs)
  // The direct start edge is already represented by the brief. Equal text
  // from another node remains an independent contribution.
  const upstream = n.data.input==='both' ? collect(outputs.filter(id=>id!==start?.id||t.results[id].text!==brief)) : previous
  const context = [
    n.data.input !== 'previous' && '简报：' + brief,
    n.data.input !== 'brief' && upstream,
    t.feedback[n.id] && '返工意见：' + t.feedback[n.id],
  ].filter(Boolean).join('\n\n')
  return { previous, brief, context }
}
function example(f: Recipe,t: Trace,n: Stage) {
  const {brief,previous} = payload(f,t,n)
  if (n.data.kind === 'review') {
    return n.data.mockReject && !t.returns[n.id]
      ? '建议在时间前增加「营业至」，让路人不会把结束时间误认成开始时间。'
      : '评审通过。主要信息清楚，交付前建议检查一遍实际尺寸。'
  }
  if (n.data.kind === 'merge') return (t.feedback[n.id] ? '修订稿 · 已补充「营业至」\n' : '提案汇总\n') + previous
  if (/夜读|书店/.test(brief) && n.data.title === '文案提案') return '「末班车走了，还有一盏灯。」\n周五夜读 · 营业至 02:00。标题置顶，时间放在发光的窗格里。'
  if (/夜读|书店/.test(brief) && n.data.title === '视觉提案') return '把翻开的两页书画成两扇窗，右页贴半透明硫酸纸。用店内暖光衬出靛蓝色纸面。'
  return (n.data.output || n.data.title) + '（模拟）\n' + n.data.task + '\n简报摘录：' + brief.slice(0,120)
}
function cwd(t:Trace,n:Stage) {
  const room = store.rooms.find(r => r.id === t.roomId)
  return store.member(n.data.personId,t.roomId,'work')?.membership.cwd || room?.workspace || ''
}
async function execute(f:Recipe,t:Trace,n:Stage,ctrl:AbortController) {
  const r=t.results[n.id], d=n.data
  const {previous,context}=payload(f,t,n)
  if(d.kind==='deliver'&&!t.demo){r.text=previous;gate(t,n,'deliver','请保存交付文件，成功后继续');return}
  if (d.kind === 'confirm') {r.text=previous; gate(t,n,'confirm',d.task||'请确认上游产物');return}
  if (d.write && !t.demo && r.gate!=='write') { r.text=previous;gate(t,n,'write','需要本次工作区写入授权');return }
  r.status='active'; r.note=t.demo?'本地模拟中':'处理中'; r.attempts++
  log(t,n,r.note)
  const nodeAbort = new AbortController()
  const abort = () => nodeAbort.abort()
  ctrl.signal.addEventListener('abort',abort,{once:true})
  const timer = !t.demo && d.timeout > 0 ? window.setTimeout(abort,d.timeout*60_000) : undefined
  try {
    if(t.demo) await new Promise(resolve=>setTimeout(resolve,agent(d)?850:310))
    if(ctrl.signal.aborted)return
    if(d.kind==='condition'){
      r.route=previous.includes(d.keyword)?'yes':'no'
      done(t,n,previous,r.route==='yes'?'满足条件':'不满足条件')
      return
    }
    if (!agent(d)) {done(t,n,d.kind==='start'?d.task:previous,d.kind==='deliver'?'已模拟交付，未写入磁盘':'已完成');return}
    if(t.roomId!==store.currentId && !store.rooms.some(room=>room.id===t.roomId))throw new Error('原会话已移除')
    if(signature(f,t.roomId)!==t.signature)throw new Error('成员或工作区发生变化，请停止后重新核对配置。')
    const files=stageFiles(f,n,t)
    const entry=t.plan?.[n.id]
    const choice=entry&&(entry.used?entry.next:entry.choice)
    if(!t.demo){
      const room=store.scheduleFor(store.rooms.find(item=>item.id===t.roomId)!,'work')
      const fileId=store.member(d.personId,t.roomId,'work')?.agentFileId
      if(files.length)await bridge.verifyFiles(files.map(file=>file.path))
      if(fileId)await bridge.agentFileInfo(fileId,true)
      if(nodeAbort.signal.aborted)throw new Error('资料校验期间已停止或超时。')
      if(entry&&!entry.used){
        const same=(a?:{model:string;effort:string},b?:{model:string;effort:string})=>a?.model===b?.model&&a?.effort===b?.effort
        if((entry.group&&!same(room.temporary,entry.group))||(entry.person&&!same(room.temporaryByPerson[d.personId],entry.person))){
          throw new Error('临时模型选择已经变化，请停止并重新核对。')
        }
        if(entry.group)store.setTemporary({model:'',effort:''},undefined,t.roomId,'work')
        if(entry.person)store.setTemporary({model:'',effort:''},d.personId,t.roomId,'work')
        entry.used=true
      }
    }
    if (d.write && !t.demo) {
      if (!store.authorizeWrite(d.personId,[cwd(t,n)], t.roomId,true)) throw new Error('无法授权工作区')
      delete r.gate
    }
    const answer = await store.runMember(d.personId,{
      demo:t.demo, roomId:t.roomId, signal:nodeAbort.signal, context, allowWrite:d.write&&!t.demo, attachments:files,choice,
      workflow:{model:d.model,effort:d.effort},
      prompt:[d.task,d.output&&'输出要求：'+d.output,d.kind==='review'&&'最后单独一行标明 [[PASS]] 或 [[REWORK]]。'].filter(Boolean).join('\n'),
      onRun(run){r.runId=run.id;r.model=run.model;r.effort=run.effort;if(!t.demo)r.messageId=run.messageId},
    })
    if(ctrl.signal.aborted)return
    if(nodeAbort.signal.aborted)throw new Error('节点超过 '+d.timeout+' 分钟，已请求停止。请核对会话与文件。')
    if(!answer||answer.status!=='completed')throw new Error(store.getRun(r.runId || '')?.error || '成员任务未完成')
    const text=t.demo?example(f,t,n):answer.text
    if(d.kind==='review'){
      const verdict=t.demo?(d.mockReject&&!t.returns[n.id]?'REWORK':'PASS'):text.trim().match(/\[\[(PASS|REWORK)\]\]$/)?.[1]
      const comments=text.replace(/\[\[(PASS|REWORK)\]\]\s*$/,'').trim()
      r.text=previous+'\n\n评审意见：'+comments
      if(!verdict){gate(t,n,'review','请判断是否通过评审');return}
      if(verdict==='REWORK'){returned(f,t,n,comments);return}
      done(t,n,r.text,'评审通过')
    }else done(t,n,text)
  }catch(e){
    if(ctrl.signal.aborted)return
    r.status=d.write&&!t.demo?'uncertain':'error'
    r.note=errorText(e)
    log(t,n,r.note)
  }finally{
    window.clearTimeout(timer)
    ctrl.signal.removeEventListener('abort',abort)
  }
}
async function pump(f: Recipe,t: Trace) {
  if(active.has(t.id)||finished(t))return
  const ctrl=new AbortController()
  active.set(t.id,ctrl)
  try{
    t.state='running'
    while(!ctrl.signal.aborted && t.state==='running'){
      const group:Stage[]=[]
      let changed=false
      for(const n of f.nodes){
        const r=t.results[n.id]
        if(r.status!=='pending')continue
        if(inputs(f,n.id).some(e=>!['done','skipped'].includes(t.results[e.source].status)))continue
        if(n.data.kind!=='start'&&!usable(f,t,n).length){
          r.status='skipped';r.note='未命中分支';changed=true;continue
        }
        if(!t.demo&&group.some(other=>agent(other.data)&&agent(n.data)&&other.data.personId===n.data.personId))continue
        group.push(n)
      }
      if(group.length) {
        await Promise.all(group.map(n=>execute(f,t,n,ctrl)))
        if(ctrl.signal.aborted || t.state!=='running')return
        await store.flush()
        if(Object.values(t.results).some(r=>r.status==='error'||r.status==='uncertain')){t.state='failed';return}
        if(Object.values(t.results).some(r=>r.status==='approval')){t.state='approval';return}
        continue
      }
      if(changed)continue
      const all=Object.values(t.results)
      if(all.some(r=>r.status==='approval')) t.state='approval'
      else if(all.every(r=>r.status==='done'||r.status==='skipped')) {t.state='completed';t.ended=Date.now()}
      else t.state='failed'
      return
    }
  }catch(error){
    if(!ctrl.signal.aborted){
      t.state='failed'
      t.history.push({time:Date.now(),title:'运行中断',note:errorText(error)})
    }
  }finally{
    active.delete(t.id)
    if(ctrl.signal.aborted)finishStop(t)
  }
}
export function begin(f:Recipe,demo:boolean) {
  const errors=check(f,demo)
  if(errors.length)throw new Error(errors.join('；'))
  if(f.records.some(t=>!finished(t)))throw new Error('请先停止或完成上一轮。')
  const trace=reactive<Trace>({
    id:uid(),roomId:store.currentId,demo,started:Date.now(),state:'running',signature:signature(f,store.currentId),
    results:Object.fromEntries(f.nodes.map(n=>[n.id,pending()])),history:[],feedback:{},returns:{},plan:demo?undefined:modelPlan(f),
  })
  trace.history.push({
    title:demo?'本地模拟':'正式运行',time:Date.now(),
    note:demo?'不调用模型，不发布群消息，不读写真实工作区。':'节点指令存于任务记录，发送给对应成员的 Codex 分支。成员回复会进入本群。',
  })
  f.records.unshift(trace)
  void pump(f,trace)
  return trace
}
export function pause(t:Trace){if(t.state==='running')t.state='paused'}
export function stop(t:Trace){
  const running=active.get(t.id)
  if(running){
    t.state='paused'
    for(const r of Object.values(t.results))if(r.status==='active')r.note='停止中，等待任务回执'
    running.abort()
  }else finishStop(t)
}
function finishStop(t:Trace){
  t.state='stopped';t.ended=Date.now()
  for(const result of Object.values(t.results))if(!['done','skipped'].includes(result.status)){
    result.status='stopped';result.note='已停止，请核对未完成任务'
  }
}
export function recover(f:Recipe,t:Trace){
  if(live(t)||finished(t))return
  if(t.state==='running')t.state='paused'
  for(const n of f.nodes){
    const r=t.results[n.id]
    if(r?.status==='pending' && r.gate==='write' && n.data.write)gate(t,n,'write','重新确认本次写入')
    if(r?.status==='active'){
      r.status=n.data.write&&!t.demo?'uncertain':'error'
      r.note='上次退出时未确认结果。请先核对群消息与文件。'
    }
  }
}
function validateResume(f:Recipe,t:Trace){
  if(finished(t)||live(t))throw new Error('请等待当前批次结束。')
  if(t.roomId!==store.currentId||t.signature!==signature(f,t.roomId))throw new Error('成员或工作区发生变化。请停止旧记录，核对后另开新轮。')
  const errors=check(f,t.demo,t.roomId,t)
  if(errors.length)throw new Error(errors[0])
}
export function resume(f:Recipe,t:Trace){
  validateResume(f,t)
  const items=Object.values(t.results)
  if(items.some(r=>r.status==='approval')){t.state='approval';return}
  if(items.some(r=>r.status==='uncertain'||r.status==='error')){t.state='failed';return}
  void pump(f,t)
}
export function action(f:Recipe,t:Trace,n:Stage,decision:'accept'|'return'|'retry'|'confirmed'|'saved',note=''){
  validateResume(f,t)
  const r=t.results[n.id]
  if(decision==='return'&&r.gate==='review') returned(f,t,n,note||r.text)
  else if(decision==='confirmed'&&r.status==='uncertain'&&note.trim())done(t,n,note,'用户核对后确认写入已完成')
  else if(decision==='retry'&&r.status==='error'&&(!n.data.write||t.demo))t.results[n.id]={...pending(),attempts:r.attempts}
  else if(decision==='saved'&&r.gate==='deliver'&&r.status==='approval')done(t,n,r.text,'交付文件已保存')
  else if(decision==='accept'&&r.status==='approval'&&r.gate!=='deliver'){
    if(r.gate==='write'){r.status='pending';r.note='已授权本次写入'}
    else done(t,n,r.text,'人工确认通过')
  }else throw new Error('当前操作不可用，请核对任务状态。')
  resume(f,t)
}
