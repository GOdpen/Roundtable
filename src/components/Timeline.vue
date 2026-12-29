<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import MessageBody from './MessageBody.vue'
import {fileName} from './fileNames'
import FileLink from './FileLink.vue'
import {look} from './theme'
import {summary} from './messageFormat'
import { Brush, Info, Copy, Quote, PencilLine, RefreshCw, ChevronLeft, ChevronRight, ArrowDown, Square, AtSign, LoaderCircle } from 'lucide-vue-next'
import { store } from '../store'
import { bridge } from '../bridge'

import {active as isActive} from '../core/entities'
import {modeOf,rpKinds,titles} from '../core/interaction'
import { reading,ui, reedit, chatReady, label, clock, date, jump, mention, dialog, statuses, modelName, effortName, attempt, notify } from './ui'
import Portrait from './Portrait.vue'
import type {Message,Run} from '../types'
import {rights} from '../core/metrics'
import {useInkJobs} from '../painting/jobs'
const ink=useInkJobs()
const emit=defineEmits<{inspect:[id:string];check:[id:string];retry:[id:string];flow:[id:string]}>()
const runIndex=computed(()=>new Map(store.tasks.filter(r=>r.roomId===store.currentId).map(r=>[r.id,r])))
const lookup=(id:string)=>id?runIndex.value.get(id):undefined
const canCompose=computed(()=>!store.readOnly&&!store.room.archived&&(!store.room.direct||!!store.room.members.length))
const unconfirmed=computed(()=>new Map(store.tasks.filter(r=>r.roomId===store.currentId&&r.unconfirmed).map(r=>[r.messageId,r])))
function canRetry(m:Message){
 const r=lookup(m.runId)
 return canCompose.value&&!!r&&!r.workflow&&!r.historical&&!r.automatic&&!unconfirmed.value.has(m.id)&&!isActive(m)&&!!store.member(m.personId)
}
function allowRetry(m:Message){return modeOf(m.interaction)!==store.room.interaction||chatReady.value}
function permission(r?:Run){return r?.effective&&!store.room.demo?rights[r.effective]:''}
function stopLabel(r:Run){return r.status==='queued'?'取消排队':'停止回复'}
function stop(id:string){
 const r=lookup(id)
 if(r&&!r.workflow&&!r.stopping&&r.roomId===store.currentId&&modeOf(r.interaction)===store.room.interaction&&isActive(r))
  void attempt(()=>store.stop(id))
}
function attend(id:string){
 const r=lookup(id)
 if(r?.approval&&r.roomId===store.currentId&&modeOf(r.interaction)===store.room.interaction&&!r.stopping)
  dialog('approval',id)
}
function quote(m:Message){
 if(!isActive(m))store.quote(m.id)
}
function ping(m:Message){
 if(canCompose.value&&store.member(m.personId)&&!store.room.direct)mention(label(m.personId))
 else detail(m.personId)
}


const viewport=ref<HTMLElement>()
const following=ref(true)
const initialRoom=store.currentId+'.'+store.room.interaction
const scene=computed(()=>store.room.interaction==='rp'&&!store.room.rp.scene.hidden?store.room.rp.scene:undefined)
const now=ref(Date.now())
watch(()=>store.activeRuns.length>0,(busy,_,cleanup)=>{
 if(!busy)return
 now.value=Date.now()
 const timer=window.setInterval(()=>now.value=Date.now(),1000)
 cleanup(()=>clearInterval(timer))
},{immediate:true})
function progress(id:string){
 const r=lookup(id)
 if(!r)return ''
 if(r.progress?.startsWith('已人工核对'))return r.progress
 if(r.unconfirmed)return '结果待核对 · '+(r.error||r.progress||'未收到停止回执')
 const state=r.stopping?'正在停止，等待回执':r.status==='approval'?'等待审批':r.error||r.progress||statuses[r.status]
 if(!isActive(r))return state
 const seconds=Math.max(0,Math.floor((now.value-(r.submittedAt||r.startedAt))/1000))
 return state+' · '+(!r.visibleAt&&!r.stopping?'已等 ':'')+seconds+' 秒'
}
const messages=computed(()=>store.messages.filter(m=>!isActive(m)||modeOf(m.interaction)===store.room.interaction))
// Free discussion may finish without ever producing a message. Keep the
// task at its request until the first real message takes over its progress.
const loose=computed(()=>{
 const visible=new Set(messages.value.map(m=>m.id))
 const grouped=new Map<string,Run[]>()
 for(const r of store.runs){
  if(r.workflow||visible.has(r.messageId))continue
  if(!r.requestMessageId&&!isActive(r)&&!r.unconfirmed&&!r.error)continue
  const key=r.requestMessageId&&visible.has(r.requestMessageId)?r.requestMessageId:''
  if(!grouped.has(key))grouped.set(key,[])
  grouped.get(key)!.push(r)
 }
 return grouped
})
const rows=computed(()=>[...messages.value,undefined])
const pending=ref(0)
watch(()=>messages.value.length,(count,old)=>{
 if(!following.value&&count>old)pending.value+=messages.value.slice(old).filter(m=>m.personId!=='me').length
},{flush:'pre'})
watch(following,atEnd=>{if(atEnd)pending.value=0})
const active=ref('')

const last=computed(()=>messages.value.at(-1))
const content=ref<HTMLElement>()
let observer:ResizeObserver|undefined
function soften(){
 const el=viewport.value
 if(!el)return
 const edge=el.getBoundingClientRect().top
 if(el.scrollTop<=1){el.style.removeProperty('mask-image');return}
 const clipped=document.elementsFromPoint(el.getBoundingClientRect().left+el.clientWidth*.5,edge+1)
 .find(n=>n.classList.contains('message'))
 const fragment=clipped?clipped.getBoundingClientRect().bottom-edge:0
 const quoteEnd=(clipped?.querySelector('.quoted')?.getBoundingClientRect().bottom||0)-edge
 const crop=fragment>0&&fragment<=45?fragment:quoteEnd>0&&quoteEnd<=20?quoteEnd:0
 const stop=following.value?Math.ceil(crop):0
 el.style.maskImage='linear-gradient(to bottom, transparent '+stop+'px, #000 '+(stop+12)+'px)'
}
function bottom(){const el=viewport.value; if(el)el.scrollTop=el.scrollHeight; following.value=true;soften()}
function remember(){
 const el=viewport.value
 if(!el?.clientHeight)return
 const edge=el.getBoundingClientRect().top
 let anchor:HTMLElement|undefined
 if(!following.value){
  // Read the visible row rather than memorising only the absolute scroll
  // offset. Earlier streamed text and late-loading previews can grow.
  const nodes=el.querySelectorAll<HTMLElement>('.message,.run-inline')
  let lo=0,hi=nodes.length
  while(lo<hi){
   const mid=(lo+hi)>>>1
   if(nodes[mid].getBoundingClientRect().bottom<=edge)lo=mid+1
   else hi=mid
  }
  anchor=nodes[lo]
 }
 reading.set(initialRoom,{offset:el.scrollTop,following:following.value,pending:pending.value,anchor:anchor?.id,delta:anchor?anchor.getBoundingClientRect().top-edge:0})
}
function restoreView(initial=false){
 const el=viewport.value,prior=reading.get(initialRoom)
 if(!el?.clientHeight)return
 if(!prior||prior.following){if(initial)bottom();return}
 following.value=false
 if(initial)pending.value=prior.pending
 const anchor=prior.anchor&&document.getElementById(prior.anchor)
 if(anchor){
  const delta=anchor.getBoundingClientRect().top-el.getBoundingClientRect().top-(prior.delta||0)
  if(Math.abs(delta)>=1)el.scrollTop+=delta
 }else if(initial)el.scrollTop=prior.offset
 soften()
}
function scroll(){const el=viewport.value;if(!el?.clientHeight)return;following.value=el.scrollHeight-el.scrollTop-el.clientHeight<24;remember();soften()}
onMounted(()=>{
 restoreView(true)
 observer=new ResizeObserver(()=>{if(following.value)bottom();else restoreView()})
 if(content.value)observer.observe(content.value)
 if(viewport.value)observer.observe(viewport.value)
})
onBeforeUnmount(()=>{remember();observer?.disconnect();clearTimeout(timeout)})
watch(()=>[last.value?.text,last.value?.id,last.value?.status,last.value?.version],()=>{if(following.value)bottom()},{flush:'post'})
let timeout=0
watch(()=>ui.jumpKey,async()=>{
 await nextTick()
 const el=document.getElementById('message-'+ui.jumpId)
 if(el){el.scrollIntoView({block:'center'});scroll();active.value=ui.jumpId;clearTimeout(timeout);timeout=window.setTimeout(()=>active.value='',1800)}
 else notify('未找到这条消息',true)
})
function detail(id:string){
 if(store.members.some(m=>m.id===id))dialog('member',id)
 else if(store.person(id))dialog('editor',id)
}
function copy(m:Message){
 void attempt(async()=>{await bridge.copyText('message',m.text);notify('已复制原文')})
}
function separated(m:Message,i:number){
 const prev=messages.value[i-1]
 return !prev || date(prev.createdAt)!==date(m.createdAt) || m.createdAt-prev.createdAt>12*60*1000
}
function quoted(msg:Message){
 const m=store.quotedMessage(msg.quoteId,msg.roomId,msg.quoteVersion)
 if(msg.quoteVersion!==undefined&&m?.version!==msg.quoteVersion)return '原消息版本不可用'
 return m?(m.author||label(m.personId))+(m.versions.length>1?' · 版本 '+(m.version+1):'')+'：'+(summary(m.text)||fileName(m.attachments[0])||'消息'):'原消息不可用'
}
function locateQuote(msg:Message){
 const target=store.quotedMessage(msg.quoteId,msg.roomId)
 if(!target){notify('原消息不可用',true);return}
 if(msg.quoteVersion!==undefined&&target.version!==msg.quoteVersion){
  if(isActive(target)||!target.versions[msg.quoteVersion]){notify('引用的版本暂时无法打开。');return}
  store.selectVersion(msg.quoteId,msg.quoteVersion)
 }
 jump(msg.quoteId)
}
</script>
<template>
<div class="timeline-wrap">
<img v-if="scene?.image" :src="scene.image" class="chat-wallpaper" :style="{opacity:scene.opacity}" alt="" draggable="false">
<img v-else-if="look.wallpaper" :src="look.wallpaper" class="chat-wallpaper" alt="" draggable="false">
<div ref="viewport" class="timeline scroll" @scroll="scroll">
 <div ref="content" class="timeline-content">
 <div v-if="!messages.length&&!loose.size" class="empty"><b>{{store.room.name}}</b><p>{{store.room.direct?'发一条消息开始单聊':'输入 @ 选择成员，或在下方切换讨论模式'}}</p></div>
 <template v-for="(m,i) in rows" :key="m?.id||'waiting'">
  <template v-if="m">
  <div v-if="separated(m,i)" class="date-line">{{date(m.createdAt)}} {{clock(m.createdAt)}}</div>
  <article :id="'message-'+m.id" :class="['message',{own:m.personId==='me',system:m.personId==='system',flash:active===m.id}]">
   <div v-if="m.personId==='system'" class="system-note">{{m.text}}</div>
   <template v-else>
    <button v-if="m.personId!=='me'" class="portrait-btn" :title="canCompose&&!store.room.direct&&store.member(m.personId)?'点名 '+label(m.personId):m.author||label(m.personId)" @click="ping(m)">
     <Portrait :avatar="m.face" :color="m.color" :name="m.author||label(m.personId)" :size="39"/>
    </button>
    <Portrait v-else :avatar="m.face" :name="m.author||'我'" color="var(--accent)" :size="37"/>
    <div class="message-content">
     <div class="byline row">
      <strong v-if="m.personId==='me'">{{m.author||label(m.personId)}}</strong>
      <button v-else class="author-name trim" title="查看人物" @click="detail(m.personId)">{{m.author||label(m.personId)}}</button>
      <span v-if="lookup(m.runId)?.workflow" class="role-tag">工作流</span>
      <span v-if="m.role" class="role-tag">{{m.role}}</span>
      <span v-if="m.interaction&&m.interaction!==store.room.interaction" class="role-tag">{{titles[m.interaction]}}</span>
      <span v-if="m.interaction==='rp'&&m.kind&&m.kind!=='dialogue'" class="role-tag">{{rpKinds[m.kind]}}</span>
      <time :title="m.model?modelName(m.model)+' · '+effortName(m.effort):''">{{clock(m.createdAt)}}</time>
     </div>
     <div class="bubble" :class="{'rp-action':m.interaction==='rp'&&(m.kind==='action'||m.kind==='narration'),'rp-aside':m.interaction==='rp'&&m.kind==='aside'}">
      <div class="action-line" v-if="m.interaction==='rp'&&(m.emotion||m.action)">{{[m.emotion,m.action].filter(Boolean).join(' · ')}}</div>
      <button v-if="m.quoteId" class="quoted trim" @click="locateQuote(m)">{{quoted(m)}}</button>
      <MessageBody v-if="m.text" :key="m.runId||m.id" :text="m.text" :streaming="isActive(m)"/>
      <FileLink v-for="file of m.attachments" :key="file.id" :file="file" :peers="m.attachments"/>
      <div v-if="m.status!=='completed'||unconfirmed.has(m.id)" class="run-line row" :class="{danger:m.status==='failed'||unconfirmed.has(m.id)}">
       <LoaderCircle v-if="['queued','running'].includes(m.status)" class="spin" :size="15"/>
       <span class="break run-state" :title="progress(m.runId)">{{progress(m.runId)||statuses[m.status]}}</span>
       <button v-if="unconfirmed.has(m.id)" class="link" @click="emit('check',unconfirmed.get(m.id)?.id||m.runId)">核对结果</button>
       <button v-if="m.status==='approval'&&!lookup(m.runId)?.stopping&&!lookup(m.runId)?.workflow" class="primary" @click="attend(m.runId)">查看审批</button>
       <button v-if="lookup(m.runId)?.workflow" class="link" @click="emit('flow',m.runId)">返回工作流</button>
       <button v-else-if="!lookup(m.runId)?.stopping&&isActive(m)" class="link danger" @click="stop(m.runId)"><Square :size="12"/>{{m.status==='queued'?'取消排队':'停止回复'}}</button>
      </div>
     </div>
     <div v-if="m.versions.length>1||canRetry(m)&&m.status!=='completed'||lookup(m.runId)?.accessReason" class="versions row">
      <template v-if="m.versions.length>1">
       <button class="icon tiny" title="上一版本" :disabled="isActive(m)||m.version<=0" @click="store.selectVersion(m.id,m.version-1)"><ChevronLeft/></button>
       {{m.version+1}} / {{m.versions.length}}
       <button class="icon tiny" title="下一版本" :disabled="isActive(m)||m.version>=m.versions.length-1" @click="store.selectVersion(m.id,m.version+1)"><ChevronRight/></button>
      </template>
      <button v-if="canRetry(m)&&m.status!=='completed'" class="link" :disabled="!allowRetry(m)" @click="emit('retry',m.runId)">重试</button>
      <button v-if="lookup(m.runId)?.accessReason" class="link permission-note" :title="lookup(m.runId)?.accessReason" @click="emit('inspect',m.runId)">{{permission(lookup(m.runId))||'权限待核对'}} · 查看权限</button>
     </div>
     <div class="message-actions row">
      <button v-if="m.status==='completed'&&m.personId!=='system'&&(m.text||m.attachments.some(f=>f.isImage))" class="icon tiny" title="以这条消息去画室" @click="ink.create(m.roomId,{id:m.id,version:m.version});ui.page='painting'"><Brush/></button>
      <button v-if="canCompose&&!isActive(m)&&(m.text||m.attachments.length)" class="icon tiny" :title="m.versions.length>1?'引用版本 '+(m.version+1):'引用'" @click="quote(m)"><Quote/></button>
      <button v-if="canCompose&&m.personId==='me'&&m.text" class="icon tiny" title="重新编辑" @click="reedit(m.text)"><PencilLine/></button>
      <button v-if="m.text" class="icon tiny" title="复制原文" aria-label="复制原文" data-copy-text="message" @click="copy(m)"><Copy/></button>
      <button v-if="canCompose&&!store.room.direct&&store.member(m.personId)" class="icon tiny" title="点名" @click="ping(m)"><AtSign/></button>
      <button v-if="m.runId" class="icon tiny" title="任务详情与模型回执" @click="emit('inspect',m.runId)"><Info/></button>
      <button v-if="canRetry(m)&&m.status==='completed'" class="icon tiny" title="重新生成并保留旧版" :disabled="!allowRetry(m)" @click="emit('retry',m.runId)"><RefreshCw/></button>
     </div>
    </div>
   </template>
  </article>
  </template>
  <div v-for="r in loose.get(m?.id||'')" :id="'task-'+r.id" :key="r.id" class="run-inline run-line row" :class="{danger:r.unconfirmed||r.status==='failed'}">
   <LoaderCircle v-if="isActive(r)&&!r.stopping" class="spin" :size="13"/>
   <button class="task-person trim" title="任务详情与模型回执" @click="emit('inspect',r.id)">{{label(r.personId)}}</button>
   <span class="run-state break">{{progress(r.id)}}</span>
   <span v-if="r.historical" class="muted">历史记录</span>
   <button v-else-if="r.status==='approval'&&!r.stopping" class="link" @click="attend(r.id)">查看审批</button>
   <button v-if="!r.historical&&r.unconfirmed" class="link" @click="emit('check',r.id)">核对结果</button>
   <button v-else-if="!r.historical&&isActive(r)&&!r.stopping" class="link danger" @click="stop(r.id)">{{stopLabel(r)}}</button>
   <button v-else-if="canCompose&&!r.historical&&!r.automatic&&store.member(r.personId)&&['failed','interrupted','stopped'].includes(r.status)" class="link" :disabled="!chatReady" @click="emit('retry',r.id)">重试</button>
   <button class="icon tiny" title="任务详情与模型回执" @click="emit('inspect',r.id)"><Info/></button>
  </div>
 </template>
 </div>
</div>
<button v-if="!following" class="to-bottom icon" :class="{pending}" title="回到最新消息" @click="bottom"><span v-if="pending" aria-live="polite">{{pending}} 条新消息</span><ArrowDown/></button>
</div>
</template>

<style scoped>
.author-name{font-size:13px;max-width:12em;font-weight:600}
.author-name:hover,.task-person:hover{color:var(--accent)}
.message .byline{flex-wrap:wrap;row-gap:1px}
.message .message-actions{left:0;right:auto;max-width:calc(100cqw - 90px);overflow-x:auto;scrollbar-width:none}
.message.own .message-actions{left:auto;right:0}
.message .message-actions button{flex:none}
.versions{flex-wrap:wrap;row-gap:3px}
.versions .permission-note{font-size:12px;color:var(--muted)}
.run-inline{margin:4px 0 12px 50px;padding:3px 0;gap:7px;line-height:1.6}
.message+.run-inline{margin-top:-9px}
.run-state{min-width:0;overflow-wrap:anywhere}
.task-person{font-weight:600;color:var(--text);max-width:10em}
.run-inline .link,.run-line button{font-size:12px;flex:none}
.run-inline .icon.tiny{width:21px;height:21px}
.run-line.danger{color:var(--danger)}
@container(max-width:515px){
 .timeline{padding-inline:12px}
 .message .message-content{max-width:calc(100% - 46px)}
 .message .bubble{padding:9px 11px}
 .run-inline{margin-left:4px}
 .message .message-actions{max-width:calc(100cqw - 72px)}
}
@media(hover:none){
 .message .message-actions{position:static;transform:none;opacity:1;pointer-events:auto;box-shadow:none;border:0;background:none;margin-top:3px}
 .message.own .message-actions{justify-content:flex-end}
}
</style>
