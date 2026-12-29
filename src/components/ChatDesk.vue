<script setup lang="ts">
import {onMounted,onBeforeUnmount,computed, ref, watch, nextTick} from 'vue'
import {PanelLeftClose, PanelLeftOpen, Paperclip, Search, Plus, X, Pin, UsersRound, PanelRight, PanelRightClose, Ellipsis, UserRoundPlus, ListChecks, RefreshCw, MessageSquarePlus, UserRound, Workflow, Bell, Brush, Settings2, PanelsTopLeft, Command} from 'lucide-vue-next'
import {store} from '../store'
import {ui,notify,chatReady,connectionLabel,attempt,label,dialog,date,clock,openRoom,jump,statuses,modelName,effortName} from './ui'
import {fileName} from './fileNames'
import FileLink from './FileLink.vue'
import {summary} from './messageFormat'
import DockModules from './DockModules.vue'
import PaneHandle from './PaneHandle.vue'
import {useWidths} from './widths'
import {active} from '../core/entities'
import {aggregate,cacheIssue,cacheLine,elapsed,rights} from '../core/metrics'
import {modeOf,modes,titles} from '../core/interaction'
import {modeIcon,changeMode,pending,jobs,otherJobs,showFlow,go} from './navigation'
import type {Recipe} from '../workflow/graph'
import type {Run} from '../types'
import {useInkJobs} from '../painting/jobs'
import Timeline from './Timeline.vue'
import Composer from './Composer.vue'
import RoomIcon from './RoomIcon.vue'

const ink=useInkJobs()
const desktopLeft=ref(localStorage.getItem('rt.collapse')!=='yes')
const widths=useWidths()
const drag=ref(0)
watch(desktopLeft,shown=>localStorage.setItem('rt.collapse',shown?'no':'yes'))
const compact=ref(window.innerWidth<=760)
const floatingRight=ref(window.innerWidth<=992)
const drawer=ref(false),more=ref(false)
const left=computed(()=>compact.value?drawer.value:desktopLeft.value)
const conversation=ref<HTMLElement>()
const location=()=>store.currentId+'.'+store.room.interaction
let dropFrom=''
function enter(e:DragEvent){
 if(e.dataTransfer?.types.includes('Files')){
  if(!drag.value)dropFrom=location()
  drag.value++
 }
}
function leave(e:DragEvent){if(e.dataTransfer?.types.includes('Files'))drag.value=Math.max(0,drag.value-1)}
function drop(e:DragEvent){
 e.preventDefault()
 drag.value=0
 const origin=dropFrom
 dropFrom=''
 const files=Array.from(e.dataTransfer?.files||[])
 if(!files.length)return
 if(origin&&origin!==location()){notify('会话已切换，请重新拖入文件。');return}
 if(store.room.interaction!=='work'){notify('请在工作模式添加文件。');return}
 void attempt(()=>store.attachFiles(files))
}
const query=ref(''),filter=ref('全部'), creating=ref(false)
const room=computed(()=>store.room)
const rooms=computed(()=>store.rooms.filter(r=>
 (filter.value==='归档'?r.archived:!r.archived)&&
 (filter.value==='群聊'?!r.direct:filter.value==='单聊'?r.direct:true)&&
 (!query.value||[r.name,r.description,...r.members.map(m=>label(m.personId))].join(' ').toLowerCase().includes(query.value.trim().toLowerCase())))
 .slice().sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.updatedAt-a.updatedAt))
const results=computed(()=>store.messages.filter(m=>!active(m)||store.room.interaction===modeOf(m.interaction)).filter(m=>!ui.search||[m.text,m.id,'#'+m.id.slice(0,8),m.author||label(m.personId),m.action,m.emotion,...m.attachments.map(fileName)].join(' ').toLowerCase().includes(ui.search.toLowerCase())).slice().reverse())
const runs=computed(()=>store.runs.slice().sort((a,b)=>b.startedAt-a.startedAt))
const weighted=computed(()=>room.value.demo?'':aggregate(runs.value))
const messageIndex=computed(()=>new Map(store.messages.map(m=>[m.id,m])))
// Across rooms expose a count only. Navigate before revealing the request.
const unresolved=computed(()=>store.tasks.filter(r=>r.unconfirmed&&!active(r)&&store.rooms.some(item=>item.id===r.roomId)))
const attention=computed(()=>{
 const need=unresolved.value
 const newest=runs.value[0]
 if(pending.value.length)return {count:pending.value.length,kind:'审批',alert:true,open:pending.value[0].open}
 if(need.length)return {count:need.length,kind:'待核对',alert:true,open:()=>{
  const r=need[0]
  openRoom(r.roomId)
  changeMode(modeOf(r.interaction))
  void inspect(r.id)
  const target=runTarget(r)
  if(target)jump(target)
 }}
 if(jobs.value.length)return {count:jobs.value.length,kind:otherJobs.value.length===jobs.value.length?'后台':'任务',alert:false,open:(otherJobs.value[0]||jobs.value[0]).open}
 if(newest?.status==='failed'&&(store.messages.at(-1)?.createdAt||0)<=newest.endedAt)
  return {count:1,kind:'失败',alert:true,open:()=>void inspect(newest.id)}
 return undefined
})
function runTarget(r:Run){
 return messageIndex.value.has(r.messageId)?r.messageId:r.requestMessageId
}
function jumpTo(id:string){
 if(floatingRight.value)ui.right='closed'
 jump(id)
}
async function inspect(id:string){
 const r=store.getRun(id)
 if(!r||r.roomId!==room.value.id)return
 if(modeOf(r.interaction)!==room.value.interaction)changeMode(modeOf(r.interaction))
 ui.right='runs'
 await nextTick()
 const el=document.getElementById('run-info-'+id) as HTMLDetailsElement|null
 if(el){el.open=true;el.scrollIntoView({block:'center'})}
}
function acknowledge(id:string){
 const r=store.getRun(id)
 if(!r?.unconfirmed||r.roomId!==room.value.id)return
 if(modeOf(r.interaction)!==room.value.interaction){
  void inspect(id)
  notify('已切回原模式，请核对任务详情。')
  return
 }
 const detail=[room.value.name+' · '+label(r.personId),r.cwd||'应用独立工作区',r.turnId?'回合 '+r.turnId:'未收到回合编号',r.prompt.slice(0,180)].filter(Boolean).join('\n')
 if(confirm(detail+'\n\n请先在 Codex 和工作区核对实际结果。确认已核对并解除限制？此操作不会把任务标为成功或已停止，也不会重发。')){
  if(store.acknowledge(id))notify('已人工核对，未自动重发。')
  else notify('当前无法更新核对状态，请刷新任务详情。',true)
 }
}
function workflow(id:string){
 const found=(room.value.workflows as Recipe[]).find(f=>f.records?.some(t=>Object.values(t.results||{}).some(n=>n.runId===id)))
 if(found)showFlow(room.value.id,found.id)
 else {go('workflow');notify('未找到原节点，请在工作流中核对执行记录。')}
}
function retry(id:string){
 const r=store.getRun(id)
 if(!r||r.historical||r.roomId!==room.value.id||r.unconfirmed||r.automatic||active(r))return
 if(r.workflow){workflow(id);return}
 const message=messageIndex.value.get(r.messageId)
 if(modeOf(r.interaction)!==room.value.interaction){
  changeMode(modeOf(r.interaction))
  const target=runTarget(r)
  if(target)jump(target)
  notify('已切回'+titles[modeOf(r.interaction)]+'，请核对后再次点击。')
  return
 }
 if(message){
  if(message.runId!==r.id){notify('当前显示的是另一版，请先选择原版本。');return}
  void attempt(()=>store.retry(message.id))
 }else void attempt(()=>store.retryRun(id))
}
function start(direct=false, fromThread=false){
 creating.value=false;ui.inviteDirect=direct;dialog('room','',fromThread?'threads':'')
}
function preview(id:string){
 const m=store.lastMessage(id)
 if(!m)return '暂无消息'
 const background=store.tasks.filter(t=>t.roomId===id&&active(t)&&(store.currentId!==id||store.room.interaction!==modeOf(t.interaction)))
 if(background.length)return background.length+' 项后台任务'
 return (m.personId==='system'?'':(m.author||label(m.personId))+'：')+(summary(m.text) || (m.attachments.length?'[附件]':statuses[m.status]))
}
let size:ResizeObserver|undefined
function toggleLeft(){
 if(compact.value){drawer.value=!drawer.value;ui.right='closed'}
 else desktopLeft.value=!desktopLeft.value
}
function escape(e:KeyboardEvent){
 if(e.key!=='Escape'||e.defaultPrevented||e.isComposing||e.keyCode===229||ui.modal)return
 if(more.value)more.value=false
 else if(creating.value)creating.value=false
 else if(drawer.value)drawer.value=false
 else if(ui.right==='search'||floatingRight.value&&ui.right!=='closed')ui.right='closed'
 else return
 e.preventDefault()
}
onMounted(()=>{
 const shell=conversation.value?.parentElement
 if(shell){
  size=new ResizeObserver(([entry])=>{
   compact.value=entry.contentRect.width<=700
   floatingRight.value=compact.value||window.innerWidth<=992
   if(!compact.value)drawer.value=false
  })
  size.observe(shell)
 }
 window.addEventListener('keydown',escape)
})
onBeforeUnmount(()=>{size?.disconnect();window.removeEventListener('keydown',escape)})
watch(()=>ui.right,v=>{if(v!=='closed')drawer.value=false})
watch(()=>ui.modal,v=>{if(v){creating.value=false;more.value=false}})
function toggle(key:typeof ui.right){
 ui.right=ui.right===key?'closed':key
 if(ui.right==='search')void nextTick(()=>document.querySelector<HTMLInputElement>('#message-search')?.focus())
}
watch(location,()=>{creating.value=false;more.value=false;drawer.value=false})
function selectRoom(id:string){
 drawer.value=false
 openRoom(id)
}
function studio(){ink.openRoomJob(room.value.id);ui.page='painting'}
</script>
<template>
<button v-if="compact&&drawer" class="pane-shade" aria-label="收起会话列表" @click="drawer=false"></button>
<aside v-if="left" class="conversations" :class="{floating:compact}" :style="{width:widths.left+'px'}">
 <PaneHandle v-if="!compact" side="left" :widths="widths"/>
 <div class="section-head">
  <h1>消息</h1><button v-if="compact" class="icon" title="收起会话列表" @click="drawer=false"><X/></button>
  <button class="icon add-icon" aria-label="新建会话" title="新建会话" @click="creating=!creating"><Plus :size="19"/></button>
  <template v-if="creating">
   <div class="dismiss" @click="creating=false"></div>
   <div class="popover new-menu">
    <button @click="start()"><UsersRound/>新建群聊</button>
    <button @click="start(true)"><UserRound/>发起单聊</button>
    <button @click="start(false,true)"><MessageSquarePlus/>从 Codex 旧聊邀请</button>
   </div>
  </template>
 </div>
 <label class="search"><Search :size="16"/><input v-model="query" placeholder="搜索会话、成员"><button v-if="query" class="icon" @click="query=''"><X :size="14"/></button></label>
 <div class="filters"><button v-for="v of ['全部','群聊','单聊','归档']" :key="v" :class="{chosen:filter===v}" @click="filter=v">{{v}}</button></div>
 <div class="scroll room-list">
  <button v-for="r in rooms" :key="r.id" class="room-row" :class="{active:r.id===store.currentId}" @click="selectRoom(r.id)" @contextmenu.prevent="selectRoom(r.id);dialog('settings')">
    <RoomIcon :room="r" :size="42"/>
    <div class="grow">
     <div class="row"><strong class="trim grow">{{r.name}}</strong><time>{{date(r.updatedAt,true)}}</time></div>
     <div class="row summary"><span class="trim grow"><em v-if="r.draft">[草稿] </em>{{r.draft||preview(r.id)}}</span><i v-if="r.unread" class="count">{{r.unread}}</i><Pin v-else-if="r.pinned" :size="13"/></div>
    </div>
  </button>
  <div v-if="!rooms.length" class="empty">没有符合条件的会话</div>
 </div>
 <DockModules zone="left"/>
 <div class="list-end"><img src="/night-reading.png" alt="" draggable="false"></div>
</aside>
<section ref="conversation" v-if="room.blank" class="conversation empty grow">
 <button class="link" @click="dialog('switcher')">快速切换</button>
 <h2>还没有会话</h2><p>新建群聊或与一位成员单独交流。</p>
 <div class="row"><button class="primary" @click="start()">新建群聊</button><button class="outline" @click="start(true)">发起单聊</button></div>
</section>
<section v-else ref="conversation" class="conversation grow" @dragenter="enter" @dragover.prevent @dragleave="leave" @drop="drop">
 <div class="file-drop" v-if="drag"><Paperclip :size="28"/>{{room.interaction==='work'?'松开以引用文件或文件夹':'仅工作模式可添加附件'}}</div>
 <header class="chat-head">
  <div class="chat-title row grow">
   <button class="icon left-toggle" :title="left?'收起会话列表':'展开会话列表'" @click="toggleLeft"><PanelLeftClose v-if="left"/><PanelLeftOpen v-else/></button>
   <div class="grow">
    <div class="row chat-name">
     <h2 class="trim" :title="room.name">{{room.name}}</h2>
     <span v-if="!room.direct" class="muted member-number">({{store.members.length}})</span>
     <span v-if="room.demo" class="tag demo" title="本地预设回复，不会调用模型或执行工具">本地演示</span>
     <button v-else-if="!chatReady" class="tag warn" title="查看 AI 连接" @click="go('connections')">{{connectionLabel}}</button>
    </div>
    <div v-if="room.description" class="trim subhead">{{room.description}}</div>
   </div>
  </div>
  <div class="row mode-segments" aria-label="聊天模式">
   <button v-for="(m,i) in modes" :key="m" :aria-pressed="room.interaction===m" :title="titles[m]+' · Ctrl+'+(i+1)" class="row" @click="changeMode(m)">
    <component :is="modeIcon[m]" :size="15"/>{{titles[m]}}
   </button>
  </div>
  <div class="row header-actions">
   <button v-if="attention" :class="['row','summary-bell',{alert:attention.alert}]" :title="attention.count+' 项'+attention.kind" :aria-label="attention.count+' 项'+attention.kind" @click="attention.open()"><Bell :size="15"/>{{attention.count}}<span>{{attention.kind}}</span></button>
   <button class="icon optional-action" aria-label="快速切换" title="快速切换 Ctrl+K" @click="dialog('switcher')"><Command/></button>
   <button class="icon optional-action" title="查找聊天记录 Ctrl+F" :class="{selected:ui.right==='search'}" @click="toggle('search')"><Search/></button>
   <button class="icon panel-toggle" title="成员与任务" :class="{selected:ui.right!=='closed'}" @click="ui.right=ui.right==='closed'?'members':'closed'"><PanelRightClose v-if="ui.right!=='closed'"/><PanelRight v-else/></button>
   <button class="icon" title="更多" aria-label="更多" :aria-expanded="more" @click="more=!more"><Ellipsis/></button>
   <template v-if="more">
    <div class="dismiss" @click="more=false"></div>
    <div class="popover chat-menu" @click="more=false">
     <button class="compact-action" @click="dialog('switcher')"><Command/>快速切换</button>
     <button class="compact-action" @click="toggle('search')"><Search/>查找聊天记录</button>
     <button @click="toggle('runs')"><ListChecks/>任务与回执<span v-if="store.activeRuns.length" class="count">{{store.activeRuns.length}}</span></button>
     <button @click="toggle('members')"><UsersRound/>会话概览</button>
     <button v-if="!room.direct" @click="dialog('invite')"><UserRoundPlus/>邀请成员</button>
     <button @click="studio"><Brush/>{{ink.jobForRoom(room.id)?'打开关联画布':'去画室，选取本会话要求'}}</button>
     <button @click="dialog('layout')"><PanelsTopLeft/>编辑布局</button>
     <button @click="dialog('settings')"><Settings2/>会话设置</button>
    </div>
   </template>
  </div>
 </header>
 <DockModules zone="center"/>
 <Timeline :key="'messages-'+location()" @inspect="inspect" @check="acknowledge" @retry="retry" @flow="workflow"/>
 <div v-if="room.direct&&!room.members.length" class="empty retired">原成员已移除，单聊仅供查阅。<button class="link" @click="dialog('deleteRoom',room.id)">删除会话</button></div>
 <template v-else>
  <small v-if="!room.direct&&room.mode==='free'&&room.discussion==='friends'&&room.interaction!=='chat'" class="muted friends-note">当前按自然接话，只有闲聊群才会主动开场。</small>
  <Composer :key="location()"/>
 </template>
</section>
<button v-if="ui.right!=='closed'&&floatingRight&&!room.blank" class="pane-shade" aria-label="关闭侧栏" @click="ui.right='closed'"></button>
<aside v-if="ui.right!=='closed'&&!room.blank" class="info-pane" :class="{floating:floatingRight}" :style="{width:widths.right+'px'}">
 <PaneHandle side="right" :widths="widths"/>
 <header class="info-tabs">
  <template v-if="ui.right!=='search'">
   <button :class="{active:ui.right==='members'}" @click="ui.right='members'"><UsersRound :size="16"/>概览</button>
   <button :class="{active:ui.right==='runs'}" @click="ui.right='runs'"><ListChecks :size="17"/>任务<i v-if="store.activeRuns.length" class="count">{{store.activeRuns.length}}</i></button>
   <button class="icon sidebar-dismiss" title="关闭" @click="ui.right='closed'"><X/></button>
  </template>
  <template v-else><strong>聊天记录</strong><button class="icon" title="关闭搜索" @click="ui.right='closed'"><X/></button></template>
 </header>
 <div v-if="ui.right==='members'" class="scroll side-body">
  <DockModules zone="right"/>
 </div>
 <div v-else-if="ui.right==='search'" class="side-body scroll">
  <label class="search"><Search :size="16"/><input id="message-search" v-model.trim="ui.search" placeholder="消息、人物、附件或 #编号"></label>
  <p class="muted small">{{results.length}} 条记录</p>
  <button v-for="m in results" :key="m.id" class="result" @click="jumpTo(m.id)">
   <div class="row spread"><strong>{{m.author||label(m.personId)}}</strong><time>{{date(m.createdAt)}} {{clock(m.createdAt)}}</time></div>
   <div class="limit-lines">{{summary(m.text)||fileName(m.attachments[0])||statuses[m.status]}}</div>
  </button>
 </div>
 <div v-else class="side-body scroll">
  <div class="row spread"><h3>{{titles[room.interaction]}} · 任务</h3></div>
  <p v-if="weighted" class="hint usage-summary">{{weighted}}</p>
  <p v-if="!runs.length" class="empty">还没有执行记录</p>
  <article class="run-card" v-for="r in runs" :key="r.id">
   <div class="row"><span class="dot" :class="r.status"></span><strong class="trim grow">{{label(r.personId)}}</strong><small v-if="r.workflow">工作流</small><small>{{r.unconfirmed?'结果待核对':r.stopping?'停止中':statuses[r.status]}}</small></div>
   <small>{{date(r.startedAt)}} {{clock(r.startedAt)}} · {{modelName(r.model)}} · {{effortName(r.effort)}}</small>
   <p v-if="r.reason" class="small muted">{{r.reason}}<span v-if="r.stopReason&&r.stopReason!==r.progress"> · {{r.stopReason}}</span></p>
   <button class="limit-lines" v-if="runTarget(r)" @click="jumpTo(runTarget(r)||'')">{{r.prompt||'定位消息'}}</button>
   <FileLink v-for="f of r.files" :file="f" :peers="r.files" :key="f.id" compact/>
   <div v-if="r.error||r.progress" class="small break" :class="r.error?'danger':'muted'">{{r.stopping?'正在停止，等待回执':r.progress?.startsWith('已人工核对')?r.progress:r.error||r.progress}}</div>
   <button v-if="!r.historical&&r.unconfirmed" class="link" @click="acknowledge(r.id)">核对结果</button>
   <details :id="'run-info-'+r.id" class="run-info small break"><summary>任务详情</summary>
    <p v-if="r.historical">仅供查阅，未恢复线程、审批或权限。</p>
    <template v-else>
    <p v-if="!room.demo&&r.requested">配置权限 · {{rights[r.requested]}}</p>
    <p>实际权限 · {{room.demo?'本地演示':r.effective?rights[r.effective]:'未确认'}}</p>
    <p v-if="!room.demo&&r.accessReason">{{r.accessReason}}</p>
    <p v-if="r.cwd">目录 · {{r.cwd}}</p>
    <template v-if="!room.demo">
     <p v-if="r.turnId">回合 · {{r.turnId}}</p>
     <p v-if="r.sent===false">{{active(r)?'准备发送':'未发出'}}</p>
     <template v-if="r.usage&&!cacheIssue(r)">
      <p>Token 回合合计 · {{r.usage.total.toLocaleString()}}</p>
      <p>输入 {{r.usage.input}}（含缓存 {{r.usage.cached}}）</p><p>输出 {{r.usage.output}}（含推理 {{r.usage.reasoning}}）</p>
     </template>
     <p class="cache-line">{{cacheLine(r)}}</p>
     <p v-if="!r.usage&&r.lastUsage&&r.threadId&&r.turnId&&!r.unconfirmed&&r.sent!==false">仅最后一次请求 · 输入 {{r.lastUsage.input}}（缓存 {{r.lastUsage.cached}}）· 输出 {{r.lastUsage.output}}，不计入回合汇总</p>
     <p>首段等待 {{elapsed(r,r.visibleAt)}} · 总耗时 {{elapsed(r,r.endedAt)}}</p>
     <details><summary>阶段计时 · 自发送起</summary>
      <p>排队结束 {{elapsed(r,r.queuedUntil)}} · 进程就绪 {{elapsed(r,r.timing?.readyAt)}}</p>
      <p v-if="r.branchType==='fork'">创建旧聊分支 {{elapsed(r,r.forkAt)}}</p>
      <p>{{r.branchType==='resume'?'恢复会话':'分支可用'}} {{elapsed(r,r.timing?.threadAt)}} · 服务接受 {{elapsed(r,r.timing?.acceptedAt)}}</p>
      <p>收到首段 {{elapsed(r,r.timing?.firstTextAt)}} · 服务完成 {{elapsed(r,r.timing?.finishedAt)}} · {{r.timing?.kept?'本轮结束后保留连接':'释放连接 '+elapsed(r,r.timing?.releaseAt)}}</p>
     </details>
     <p>请求模型 · {{r.model||'连接默认'}}</p>
     <p>模型回执 · {{r.actualModel||'未确认'}}</p>
     <p>请求强度 · {{r.effort?effortName(r.effort):'自动'}}</p>
     <p>强度回执 · {{r.actualEffort?effortName(r.actualEffort):'未确认'}}</p>
     <p v-if="r.rerouted" class="danger">服务端切换 · {{r.rerouted.from||r.model}} → {{r.rerouted.to||'未确认'}} {{r.rerouted.reason}}</p>
    </template>
    <p v-if="r.modelSource">模型来源 · {{r.modelSource}}</p>
    <p v-if="r.effortSource">强度来源 · {{r.effortSource}}</p>
    <p v-if="r.threadId">会话分支 · {{r.threadId}}</p>
    <p v-if="r.forkLastTurnId">实际分叉点 · {{r.forkLastTurnId}}</p>
    </template>
    <button class="link" v-if="r.requestMessageId" @click="jumpTo(r.requestMessageId)">定位原请求</button>
    <button class="link" v-if="r.unreadFromId&&r.unreadFromId!==r.requestMessageId" @click="jumpTo(r.unreadFromId)">定位未读起点</button>
    <button class="link" v-if="r.visibleThroughId&&r.visibleThroughId!==r.requestMessageId" @click="jumpTo(r.visibleThroughId)">定位本轮可见末条</button>
   </details>
   <div class="row" v-if="!r.historical"><button v-if="r.status==='approval'&&!r.stopping&&!r.workflow" class="primary" @click="dialog('approval',r.id)">查看审批</button>
    <button v-if="r.workflow" class="link" @click="workflow(r.id)"><Workflow :size="14"/>返回工作流</button>
    <button v-else-if="active(r)" class="link danger" :disabled="r.stopping" @click="store.stop(r.id)">{{r.stopping?'等待回执':r.status==='queued'?'取消排队':'停止回复'}}</button>
    <button v-else-if="!r.automatic&&!r.unconfirmed&&store.member(r.personId)&&['failed','interrupted','stopped'].includes(r.status)&&(!messageIndex.has(r.messageId)||messageIndex.get(r.messageId)?.runId===r.id)" class="link" :disabled="!chatReady" @click="retry(r.id)"><RefreshCw :size="13"/>重试</button>
   </div>
  </article>
 </div>
</aside>
</template>

<style scoped>
.chat-head{padding-inline:16px;gap:14px;height:68px}
.chat-title{gap:10px}
.chat-name{gap:6px}
.chat-name h2{font-size:17px}
.chat-name .tag{white-space:nowrap;flex:none}
.header-actions{gap:3px}
.chat-menu{right:12px;top:calc(100% - 4px);max-height:65vh;overflow:auto}
.chat-head{position:relative}
.chat-menu .compact-action{display:none}
.mode-segments button{padding:6px 10px}
.pane-shade{position:absolute;inset:0;background:#20203b15;z-index:14}
.workspace-page .floating{position:absolute;inset-block:0;z-index:15;max-width:90%;box-shadow:var(--shadow)}
.conversations.floating{left:0}
.info-pane.floating{right:0}
.info-tabs .sidebar-dismiss{display:flex}
.info-pane .info-tabs{padding-inline:10px}
.info-pane .info-tabs>button{white-space:nowrap;gap:4px}
.run-card>.row{flex-wrap:wrap}
@container(max-width:760px){
 .chat-head{gap:7px;padding-inline:10px}
 .chat-menu .compact-action{display:flex}
 .header-actions .optional-action,.summary-bell span{display:none}
 .chat-title{gap:4px}
 .mode-segments button{padding-inline:8px}
 .mode-segments svg{display:none}
}
@container(max-width:515px){
 .conversation .chat-head{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 6px;height:auto;min-height:78px;padding:6px 11px}
 .chat-name h2{font-size:15px}
 .mode-segments{grid-area:2 / 1 / 3 / -1;justify-self:center;padding:2px}
 .mode-segments button{padding:5px 13px}
 .mode-segments svg{display:block}
 .member-number{display:none}
 .header-actions{gap:0}
 .header-actions .summary-bell{padding-inline:5px}
}
@container(max-width:330px){
 .mode-segments svg,.header-actions .panel-toggle{display:none}
 .mode-segments button{padding-inline:8px}
 .chat-name .tag{font-size:10px;padding-inline:4px}
}
</style>
