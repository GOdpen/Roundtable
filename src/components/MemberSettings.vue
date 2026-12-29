<script setup lang="ts">
import {computed,reactive,ref,watch,onBeforeUnmount} from 'vue'
import Permissions from './Permissions.vue'
import {GitFork} from 'lucide-vue-next'
import {store} from '../store'
import {unreadContext} from '../core/context'
import {bridge,type HoldInfo} from '../bridge'
import {errorText} from '../core/entities'
import type {ThreadInfo} from '../types'
import {ui,dialog,close,clock,date,attempt,notify,modelName,effortName} from './ui'
import Portrait from './Portrait.vue'
import Choice from './Choice.vue'
import Threads from './Threads.vue'
const id=ui.selected,p=store.person(id)!,current=store.member(id)!,r=store.room
const m=reactive({...current.membership,speaking:current.membership.speaking||'normal' as const})
const resolved=computed(()=>store.resolveChoice(id))
const browsing=ref(false)
const source=computed(()=>store.threads.find(t=>t.id===m.sourceThreadId)?.title||m.sourceThreadId)
const permission=ref<InstanceType<typeof Permissions>>(),saving=ref(false),preview=ref(false)
const range=computed(()=>{
 const branch=current.membership.savedBranch
 const index=branch?.readMessageId?store.messages.findIndex(msg=>msg.id===branch.readMessageId):-1
 const items=store.messages.slice(index+1).filter(msg=>msg.status==='completed'&&msg.personId!=='system'&&(msg.text||msg.attachments.length)&&
  (!branch?.threadId||msg.personId!==id||!msg.runId||store.getRun(msg.runId)?.threadId!==branch.threadId))
 return !items.length?'暂无待接续消息':items.length+' 条 · '+new Date(items[0].createdAt).toLocaleString()+' 至 '+new Date(items.at(-1)!.createdAt).toLocaleString()
})
function swap(){
 if(!confirm('确认切换？仅影响本群这位成员，未保存的设置不会应用。'))return
 store.clearError();store.switchBranch(id,r.id);if(!store.error)close()
}
const showNotes=ref(false)
const queued=computed(()=>store.activeRuns.filter(task=>task.personId===id&&task.status==='queued'&&task.allowWrite))
const notes=computed(()=>{
 const list=store.messages
 const boundary=changed.value?0:list.findIndex(msg=>msg.id===current.membership.readMessageId)+1
 const unread=list.slice(boundary).filter(msg=>msg.status==='completed'&&msg.personId!=='system'&&(msg.text||msg.attachments.length))
 return unreadContext(unread,new Map(store.members.map(p=>[p.id,p.name])))
})
const sourceChanged=computed(()=>m.sourceThreadId!==current.membership.sourceThreadId||(m.sourceLastTurnId||'')!==(current.membership.sourceLastTurnId||''))
const changed=computed(()=>sourceChanged.value||(!current.membership.savedBranch&&m.cwd!==current.membership.cwd))
const branchId=computed(()=>current.membership.threadId)
const holding=ref<HoldInfo>(),pendingHold=ref(false),pendingRelease=ref(false),holdError=ref('')
const labels={idle:'圆桌未保持连接',waiting:'等待分支可用',held:'圆桌正在保持连接',releasing:'正在释放连接',error:'连接状态异常'}
const holdingDisabled=computed(()=>saving.value||changed.value||m.cwd!==current.membership.cwd||
 ['nickname','role','model','effort'].some(k=>m[k as keyof typeof m]!==current.membership[k as keyof typeof m])||
 store.tasks.some(t=>t.roomId===r.id&&t.personId===id&&['running','approval','queued'].includes(t.status)))
let generation=0,command=0,timer=0
async function pollHold(){
 const thread=branchId.value,seq=++generation
 if(r.demo||!thread||!bridge.holdInfo)return
 try{
  const state=await bridge.holdInfo(thread)
  if(seq===generation)holding.value=state
 }catch(e){if(seq===generation)holding.value={state:'error',reason:errorText(e)}}
}
watch(branchId,()=>{
 ++command;pendingHold.value=pendingRelease.value=false;holdError.value='';holding.value=undefined
 window.clearInterval(timer)
 void pollHold()
 if(!r.demo&&branchId.value&&typeof bridge.holdInfo==='function')timer=window.setInterval(pollHold,1200)
},{immediate:true})
onBeforeUnmount(()=>{++command;++generation;window.clearInterval(timer)})
async function changeHold(enable:boolean){
 const thread=branchId.value
 if(!thread||pendingRelease.value||enable&&(pendingHold.value||holdingDisabled.value))return
 const seq=++command
 pendingHold.value=enable;pendingRelease.value=!enable;holdError.value=''
 try{
  const state=enable?await store.holdConnection(r.id,id,thread):await store.releaseConnection(thread)
  if(seq!==command)return
  ++generation;holding.value=state
  if(state.state==='error')holdError.value=state.reason||'操作未确认，请重新核对。'
 }catch(e){if(seq===command)holdError.value=errorText(e)}
 finally{if(seq===command){pendingHold.value=pendingRelease.value=false;void pollHold()}}
}
const turns=ref<{id:string;status:string;completedAt?:number}[]>([])
const cursor=ref<string|null>(null)
async function loadTurns(){
 await attempt(async()=>{const sourceId=m.sourceThreadId;const result=await bridge.turns(sourceId,cursor.value||undefined)
 if(m.sourceThreadId!==sourceId)return
 turns.value.push(...result.items.filter(item=>item.status==='completed'));cursor.value=result.nextCursor
 if(!turns.value.length)notify(cursor.value?'本页没有已完成回合，可继续加载。':'未找到可选轮次')
 })
}
function sourceChange(t?:ThreadInfo){
 m.sourceThreadId=t?.id||'';m.cwd=t?.cwd||'';m.sourceLastTurnId='';turns.value=[];cursor.value=null;browsing.value=false
}
async function remove(){
 if(confirm('从本群移除 '+current.name+'？群消息会保留，重新加入需重设记忆来源，工作权限将重新跟随人物卡。')){
 store.clearError();await attempt(async()=>{await store.removeMember(id,r.id);if(!store.error)close()})
 }
}
async function save(){
 if(saving.value)return
 if(changed.value&&current.membership.savedBranch){notify('请保留当前来源，以便在两个分支间还原。',true);return}
 if((changed.value||m.cwd!==current.membership.cwd)&&store.tasks.some(t=>t.roomId===r.id&&t.personId===id&&['running','approval','queued'].includes(t.status))){
  notify('请先停止成员任务，再调整工作区或分支。',true);return
 }
 if(store.members.some(other=>other.id!==id&&other.name===(m.nickname.trim()||p.name))){notify('本群已有同名成员，请调整昵称。',true);return}
 if(changed.value&&current.membership.threadId&&!confirm('更改工作区或来源会重新创建会话分支。已有群聊记录保留，是否继续？'))return
 saving.value=true
 try{
  if(permission.value&&!await permission.value.save())return
  store.clearError();store.updateMember(id,m,r.id)
  if(!store.error)close()
 }finally{saving.value=false}
}
</script>
<template>
<div class="scroll modal-body stack">
 <div class="row"><Portrait :avatar="p.avatar" :color="p.color" :name="p.name" :size="52"/><div class="grow"><h2>{{current.name}}</h2><small>人物卡 · {{p.name}}</small></div><button class="link" @click="dialog('editor',id)">编辑原卡</button></div>
 <div class="pair"><label class="field">本群昵称<input v-model="m.nickname" :placeholder="p.name" maxlength="24"></label><label class="field">群内职责<input v-model="m.role" :placeholder="p.role" maxlength="40"></label></div>
 <label v-if="!r.direct" class="field">自由讨论 · 发言偏好
  <select v-model="m.speaking" aria-label="发言偏好"><option value="priority">优先发言</option><option value="normal">正常</option><option value="mention">仅被点名</option></select>
  <small>仅影响本群的自由讨论。全员回答、点名和接力按指定成员执行。</small>
 </label>
 <Choice :value="m" :fallback="p.model||store.defaults.model" hint="跟随人物卡" @change="v=>Object.assign(m,v)"/>
 <p class="hint">当前生效 · {{modelName(resolved.model)}}（{{resolved.modelSource}}） · {{effortName(resolved.effort)}}（{{resolved.effortSource}}）</p>
 <Permissions v-if="!r.demo" ref="permission" :person-id="id" :person-name="m.nickname.trim()||p.name" :room-id="r.id" :room-name="r.name" :cwd="m.cwd" :fallback="r.workspace||p.workspace" :readonly-mode="r.interaction!=='work'" @folder="v=>m.cwd=v"/>
 <h3>会话记忆</h3>
 <section v-if="!r.demo&&typeof bridge.holdInfo==='function'" class="note stack branch-hold">
  <template v-if="branchId">
   <strong aria-live="polite">{{pendingRelease?'正在请求释放':pendingHold&&(!holding||holding.state==='idle')?'正在请求连接':holding?labels[holding.state]:'正在核对连接状态'}}</strong>
   <small v-if="holdError||holding?.reason" class="break">{{holdError||holding?.reason}}</small>
   <div class="row">
    <button v-if="pendingHold||holding?.state==='waiting'||holding?.state==='held'||holding?.state==='releasing'" class="outline" :disabled="pendingRelease||holding?.state==='releasing'" @click="changeHold(false)">{{holding?.state==='held'||holding?.state==='releasing'?'释放给 Codex':'取消等待'}}</button>
    <template v-else>
     <button class="outline" :disabled="!holding||holdingDisabled||pendingRelease" @click="changeHold(true)">由圆桌保持连接</button>
     <button v-if="holding?.state==='error'" class="link" :disabled="pendingRelease" @click="changeHold(false)">释放给 Codex</button>
    </template>
   </div>
   <small v-if="holding?.state==='waiting'">如果 Codex 正占用此分支，请先结束那里的任务并切离会话。圆桌不会强制接管。</small>
   <small v-else-if="holdingDisabled">请先结束本成员任务或保存已修改的设置。</small>
   <small>只连接当前已保存的本群分支，不发送消息。保持期间，其他客户端可能无法写入。退出圆桌或配置变化时会释放，后续任务可能重新连接。</small>
  </template>
  <small v-else>首次发言创建本群分支后，可由圆桌保持连接。</small>
 </section>
 <template v-if="!r.demo&&(current.membership.threadId||current.membership.sourceThreadId||current.membership.savedBranch)">
  <button class="outline" @click="preview=!preview">{{current.membership.localBranch?'恢复原分支':current.membership.savedBranch?'返回本群新分支':'从当前群重新开始'}}</button>
  <div v-if="preview" class="note stack break">
   <b>{{current.membership.savedBranch?'恢复此分支的已读位置':'下次发言时新建空白分支，不带旧聊'}}</b>
   <span>保留人物卡、群内昵称和职责、模型设置以及工作区 · {{current.membership.cwd||r.workspace||p.workspace||'圆桌默认目录'}}</span>
   <span>接续本群消息 · {{range}}。较长内容按原有规则整理。仅计算已完成消息。</span>
   <small>当前分支和已读位置会保留，可随时切回。不会自动发送消息。</small>
   <button class="primary" @click="swap">确认切换分支</button>
  </div>
 </template>
 <div class="note break">
  <div>{{r.demo?'本地演示，不创建真实分支':source?'来源 · '+source:'无旧聊来源'}}</div>
  <div v-if="!r.demo">本群分支 · {{changed?'保存后重新创建':current.membership.threadId||'首次发言时创建'}}</div>
  <div v-if="!changed&&current.membership.forkLastTurnId">实际分叉点 · {{current.membership.forkLastTurnId}}</div>
  <div>已读进度 · {{changed?'保存后重置':current.membership.readAt?date(current.membership.readAt)+' '+clock(current.membership.readAt):'暂无'}}</div>
 </div>
 <details v-if="!r.demo" class="small" @toggle="showNotes=($event.currentTarget as HTMLDetailsElement).open">
  <summary>预览未读消息与纪要</summary>
  <template v-if="showNotes">
   <p class="hint">根据当前记录在本地整理，实际发送时会排除重复引用。可在聊天搜索中输入 #编号 回查来源。</p>
   <div class="note scroll" style="max-height:24vh">{{notes||'目前没有未读消息'}}</div>
  </template>
 </details>
 <template v-if="!r.demo">
  <div v-if="!current.membership.savedBranch" class="row"><button class="link" @click="browsing=!browsing"><GitFork :size="14"/>{{browsing?'收起':'选择旧会话'}}</button>
   <button v-if="source" class="link" @click="sourceChange()">移除来源</button>
   <button v-if="source&&(!turns.length||cursor)" class="link" @click="loadTurns">{{cursor?'加载更多轮次':'指定分叉点'}}</button>
  </div>
  <Threads v-if="browsing" :ids="[m.sourceThreadId]" @pick="sourceChange"/>
  <label v-if="!current.membership.savedBranch&&(turns.length||m.sourceLastTurnId)" class="field">分叉点<select v-model="m.sourceLastTurnId"><option value="">最近已完成回合</option>
   <option v-if="m.sourceLastTurnId&&!turns.some(t=>t.id===m.sourceLastTurnId)" :value="m.sourceLastTurnId">{{m.sourceLastTurnId}}</option>
   <option v-for="t in turns" :key="t.id" :value="t.id">{{t.completedAt?new Date(t.completedAt*(t.completedAt < 1e11?1000:1)).toLocaleString():t.status}} · {{t.id}}</option>
  </select></label>

  <div class="note" v-for="run of queued" :key="run.id">
   <div class="break">{{run.progress}} · {{run.cwd}}</div>
   <button v-if="!run.stopping" class="link danger" @click="store.stop(run.id)">取消排队写入</button>
  </div>

 </template>
</div>
<footer class="modal-footer"><button v-if="!r.direct" class="link danger" @click="remove">移出群聊</button><div class="grow"></div><button class="outline" @click="close">取消</button><button class="primary" :disabled="saving" @click="save">保存本群设置</button></footer>
</template>
