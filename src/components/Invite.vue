<script setup lang="ts">
import {computed,ref} from 'vue'
import {Check,X,FolderOpen} from 'lucide-vue-next'
import {store} from '../store'
import {bridge} from '../bridge'
import type {ThreadInfo} from '../types'
import {ui,close,dialog,openRoom,attempt,notify} from './ui'
import Portrait from './Portrait.vue'
import PersonEditor from './PersonEditor.vue'
import Threads from './Threads.vue'
const emit=defineEmits<{editing:[state:boolean]}>()
const newCard=ref(false)
function edit(value:boolean){newCard.value=value;emit('editing',value)}
function created(id:string){edit(false);toggle(id)}
const isNew=ui.modal==='room'
const direct=isNew&&ui.inviteDirect
const demo=ref(isNew?false:store.room.demo)
const name=ref(''),workspace=ref(''),tab=ref(ui.source==='threads'?'旧聊分支':'人物卡')
const ids=ref<string[]>(ui.selected?[ui.selected]:[])
type PickedThread={light:boolean;role:string;info:ThreadInfo;nickname:string;turn:string;turns:Awaited<ReturnType<typeof bridge.turns>>['items'];loading:boolean;cursor?:string|null}
const threads=ref<PickedThread[]>([])
async function turns(t:PickedThread){
 if(t.loading)return
 t.loading=true
 try{
  const result=await attempt(()=>bridge.turns(t.info.id,t.cursor||undefined))
  if(!result)return
  t.cursor=result.nextCursor
  t.turns.push(...result.items.filter(item=>item.status==='completed'))
  if(!t.turns.length)notify(t.cursor?'本页没有已完成回合，可继续加载。':'没有可选的已完成回合，请检查旧聊。',true)
 }finally{t.loading=false}
}
function stamp(time?:number){
 if(!time)return '已完成'
 return new Date(time*(time<1e11?1000:1)).toLocaleString('zh-CN')
}
const people=computed(()=>store.people.filter(p=>isNew||!store.member(p.id)))
const count=computed(()=>ids.value.length+threads.value.length)
const names=computed(()=>[...ids.value.map(id=>store.person(id)?.name||''),...threads.value.map(t=>t.nickname.trim())])
const suggested=computed(()=>direct?names.value[0]:names.value.slice(0,3).join('、')+(names.value.length>3?' 等':'')||'新群聊')
function toggle(id:string){
 if(ids.value.includes(id)){ids.value=ids.value.filter(i=>i!==id);return}
 if(direct){ids.value=[];threads.value=[]}
 ids.value.push(id)
}
function pick(t:ThreadInfo){
 if(threads.value.some(v=>v.info.id===t.id)){threads.value=threads.value.filter(v=>v.info.id!==t.id);return}
 if(direct){ids.value=[];threads.value=[]}
 threads.value.push({light:false,role:'',info:t,nickname:'',turn:'',turns:[],loading:false})
}
async function folder(){
 await attempt(async()=>{workspace.value=await bridge.pickFolder()||workspace.value})
}
function save(){
 const allNames=isNew?names.value:[...store.members.map(m=>m.name),...names.value]
 if(allNames.some(v=>!v)||new Set(allNames).size!==allNames.length){notify('请为每位成员设置不同的名字，方便 @ 点名。',true);return}
 const additions=threads.value.map((t,i)=>({thread:t.light?undefined:t.info,turn:t.turn,p:store.savePerson({name:t.nickname.trim(),role:t.role.trim()||'Codex 成员',avatar:'avatar-'+((store.people.length+i)%8+1)})}))
 const peopleIds=[...ids.value,...additions.map(a=>a.p.id)]
 if(isNew)store.createRoom({name:name.value.trim()||suggested.value,personIds:peopleIds,direct,demo:demo.value,workspace:workspace.value})
 else peopleIds.forEach(id=>store.addMember(id))
 for(const a of additions)if(a.thread)store.updateMember(a.p.id,{sourceThreadId:a.thread.id,sourceLastTurnId:a.turn,cwd:a.thread.cwd})
 close();openRoom(store.currentId)
}
</script>
<template>
<PersonEditor v-if="newCard" embedded @complete="created" @cancel="edit(false)"/>
<template v-else>
<div class="scroll modal-body stack">
 <div v-if="isNew" class="pair">
  <label class="field">{{direct?'单聊':'群聊'}}名称<input v-model="name" :placeholder="suggested||'跟随人物名称'" maxlength="56"></label>
  <label class="field">运行方式<select v-model="demo" :disabled="!!threads.length" @change="tab='人物卡'"><option :value="false">真实 Codex</option><option :value="true">本地演示</option></select></label>
 </div>
 <button v-if="isNew&&!demo" class="outline" @click="folder"><FolderOpen :size="16"/><span class="trim">{{workspace||'选择默认工作区 · 可选'}}</span></button>
 <div v-if="!demo" class="filters"><button v-for="v in ['人物卡','旧聊分支']" :key="v" :class="{chosen:v===tab}" @click="tab=v">{{v==='人物卡'?'仅带人物设定':'接着旧聊'}}</button></div>
 <template v-if="tab==='人物卡'">
  <p class="hint" v-if="!demo">只带入人物设定与本群消息，不读取旧聊。需要新身份时请填写可公开的姓名和职责。</p>
  <div class="pick-list scroll">
   <button v-for="p in people" :key="p.id" class="row pick-row" :class="{selected:ids.includes(p.id)}" @click="toggle(p.id)">
    <Portrait :avatar="p.avatar" :name="p.name" :color="p.color" :size="36"/><strong>{{p.name}}</strong><small class="grow trim">{{p.role}}</small><Check :size="16" v-if="ids.includes(p.id)"/>
   </button>
   <p v-if="!people.length" class="hint">当前人物卡均已在群内。</p>
  </div>
  <button class="link" @click="edit(true)">新建人物卡</button>
 </template>
 <template v-else>
  <p class="hint">将带入所选旧聊历史，长对话可能增加等待和输入用量。请填写可公开的成员名称。首次发言时从最近已完成回合或指定回合创建独立分支，不回写原会话。文件夹仍与原项目共享，默认只读。</p>
  <Threads :ids="threads.map(t=>t.info.id)" @pick="pick"/>
 </template>
 <div v-if="ids.length" class="row chips"><button class="chip" v-for="id of ids" :key="id" @click="toggle(id)">{{store.person(id)?.name}}<X :size="12"/></button></div>
 <div v-for="t in threads" :key="t.info.id" class="picked-thread">
  <div class="row">
  <input class="grow" v-model="t.nickname" maxlength="24" placeholder="公开的成员名称">
  <div class="grow"><div class="trim">{{t.info.title}}</div><div class="small muted trim" :title="t.info.cwd">{{t.info.cwd}}</div></div>
  <button class="icon" title="移除旧聊" @click="pick(t.info)"><X/></button>
  </div>
  <div class="row"><input class="grow" v-model="t.role" maxlength="40" placeholder="公开职责 · 可选">
   <select v-model="t.light" aria-label="记忆来源"><option :value="false">接着旧聊</option><option :value="true">仅带人物设定</option></select>
  </div>
  <small v-if="t.light">仅使用填写的公开设定，不带入旧聊、分叉点或原目录。</small>
  <div v-else class="row">
   <span class="muted small">分叉点</span>
   <select class="grow" v-model="t.turn" :aria-label="t.nickname+' 分叉点'">
    <option value="">最近已完成回合</option>
    <option v-for="item in t.turns" :key="item.id" :value="item.id">{{stamp(item.completedAt)}} · {{item.id}}</option>
   </select>
   <button v-if="t.cursor!==null||!t.turns.length" class="link" :disabled="t.loading" @click="turns(t)">{{t.loading?'读取中…':t.cursor?'加载更多':'指定历史回合'}}</button>
  </div>
 </div>
 <p class="hint" v-if="demo">演示会话仅使用本地回复。新建真实会话后可邀请旧聊分支。</p>
 <p class="hint" v-else-if="!store.online">当前 Codex 未连接，可先创建会话，再到 AI 连接中检查状态。</p>
</div>
<footer class="modal-footer"><small class="grow">已选 {{count}} 位成员</small><button class="outline" @click="close">取消</button><button :disabled="!count||threads.some(t=>t.loading)" class="primary" @click="save">{{isNew?'创建会话':'加入本群'}}</button></footer>
</template>
</template>
<style scoped>
.picked-thread{display:grid;gap:8px;grid-template-columns:minmax(0,1fr);padding:10px;background:var(--light);border-radius:10px}
.picked-thread select{font-size:12px}
</style>
