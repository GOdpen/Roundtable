<script setup lang="ts">
import {computed,ref,reactive,onMounted,onUnmounted} from 'vue'
import { X,FolderOpen } from 'lucide-vue-next'
import {store} from '../store'
import {bridge} from '../bridge'
import {ui,label,dialog,close,attempt,openRoom,modelName,effortName,notify} from './ui'
import type {ModelChoice} from '../types'
import Preview from './Preview.vue'
import Invite from './Invite.vue'
import MemberSettings from './MemberSettings.vue'
import LayoutEditor from './LayoutEditor.vue'
import RoleSettings from './RoleSettings.vue'
import Switcher from './Switcher.vue'
import PersonEditor from './PersonEditor.vue'
import Choice from './Choice.vue'
import Portrait from './Portrait.vue'
import RoomIcon from './RoomIcon.vue'
import DeleteRecord from './DeleteRecord.vue'

const creatingCard=ref(false)
const titles={
 deleteCard:'删除人物卡',deleteRoom:'删除会话',
 layout:'编辑布局',scene:'编辑场景',identity:'我的身份',switcher:'快速切换',
 room:ui.inviteDirect?'发起单聊':'新建群聊',invite:'邀请成员',editor:ui.selected?'编辑人物卡':'新建人物卡',temporary:'本次模型与思考强度',
 member:'群内身份',settings:'会话设置',addTo:'加入群聊',approval:'操作审批',attachment:'图片预览','':''
}
const modal=ref<HTMLElement>(),focus=document.activeElement as HTMLElement|null
onMounted(()=>{modal.value?.focus()})
onUnmounted(()=>{if(!ui.modal)focus?.focus({preventScroll:true})})
function trap(e:KeyboardEvent){
 const list=Array.from(modal.value?.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),summary')||[]).filter(el=>el.offsetParent!==null)
 if(!list.length)return
 if(e.shiftKey&&(document.activeElement===list[0]||document.activeElement===modal.value)){e.preventDefault();list.at(-1)?.focus()}
 else if(!e.shiftKey&&document.activeElement===list.at(-1)){e.preventDefault();list[0].focus()}
}
const r=store.room
const settings=reactive({name:r.name,description:r.description,pinned:r.pinned,archived:r.archived,workspace:r.workspace})
const approval=computed(()=>store.activeRuns.find(run=>run.id===ui.selected))
const origin=approval.value?.approval?.id
const dialogKey=ui.modalKey
const deciding=ref(false)
async function decide(answer:'accept'|'decline'|'cancel'){
 if(deciding.value||ui.modalKey!==dialogKey||!origin||origin!==approval.value?.approval?.id)return
 deciding.value=true
 try{
  await attempt(()=>store.decide(ui.selected,answer,origin))
  if(ui.modalKey===dialogKey&&ui.modal==='approval')close()
 }finally{deciding.value=false}
}
const groups=computed(()=>store.rooms.filter(room=>!room.direct&&!room.members.some(p=>p.personId===ui.selected)))
function join(id:string){
 const name=store.person(ui.selected)?.name
 if(store.getRoomMembers(id).some(p=>p.name===name)){notify('群内有同名人物，请先调整名称。',true);return}
 store.addMember(ui.selected,id);close();openRoom(id)
}
function save(){
 if(!settings.name.trim())return
 if(settings.workspace!==r.workspace&&r.members.some(m=>!m.cwd&&m.threadId)&&!confirm('更改工作区后，跟随群工作区的普通成员会重新创建会话分支，已保存双分支的成员保留各自进度。继续吗？'))return
 store.clearError();store.updateRoom({...settings,name:settings.name.trim()});if(!store.error)close()
}
const all=reactive({...r.temporary}),byPerson=reactive<Record<string,ModelChoice>>({})
for(const p of store.members)byPerson[p.id]={...(r.temporaryByPerson[p.id]||{model:'',effort:''})}
const empty={model:'',effort:''}
const scope=r.interaction
const preview=computed(()=>store.previewSend())
const targets=computed(()=>preview.value.targets)
const customCount=computed(()=>Object.values(byPerson).filter(v=>!!v.model||!!v.effort).length)
const commonModel=computed(()=>{
 const models=[...new Set(targets.value.map(t=>store.resolveChoice(t.personId,undefined,r.id,{group:false,person:false}).model))]
 return models.length===1&&models[0]!=='local-demo'?models[0]:''
})
function incoming(id:string){
 return store.previewChoice(id,all,byPerson[id]||empty,r.id)
}
const plan=computed(()=>targets.value.map(t=>({id:t.personId,...incoming(t.personId)})))
const mixed=computed(()=>plan.value.some(c=>c.model!==plan.value[0].model||c.effort!==plan.value[0].effort))
function reset(){
 Object.assign(all,empty)
 for(const v of Object.values(byPerson))Object.assign(v,empty)
}
function apply(){
 if(store.currentId!==r.id||store.room.interaction!==scope){notify('会话或模式已更换，请重新选择。',true);close();return}
 store.setTemporary(all)
 for(const [id,item] of Object.entries(byPerson))store.setTemporary(item,id)
 close()
}
</script>
<template>
<div class="veil">
 <section ref="modal" class="modal" :class="{'layout-modal':ui.modal==='layout','wide-modal':['editor','attachment'].includes(ui.modal),'editor-modal':ui.modal==='editor'||creatingCard}" role="dialog" aria-modal="true" :aria-label="titles[ui.modal]" tabindex="-1" @keydown.tab="trap">
  <header class="modal-head row spread"><h2>{{creatingCard?'新建人物卡':titles[ui.modal]}}</h2><button class="icon" title="关闭" @click="close"><X/></button></header>
  <LayoutEditor v-if="ui.modal==='layout'"/>
  <DeleteRecord v-else-if="ui.modal==='deleteCard'||ui.modal==='deleteRoom'"/>
  <Switcher v-else-if="ui.modal==='switcher'"/>
  <RoleSettings v-else-if="ui.modal==='scene'||ui.modal==='identity'"/>
  <Invite v-else-if="ui.modal==='room'||ui.modal==='invite'" @editing="creatingCard=$event"/>
  <Preview v-else-if="ui.modal==='attachment'"/>
  <PersonEditor v-else-if="ui.modal==='editor'"/>
  <MemberSettings v-else-if="ui.modal==='member'"/>
  <template v-else-if="ui.modal==='temporary'">
   <div class="modal-body scroll stack">
    <Choice v-if="!r.direct" :value="all" :fallback="commonModel" hint="沿用个人设置" @change="v=>Object.assign(all,v)"/>
    <template v-else-if="store.members[0]">
     <Choice :value="byPerson[store.members[0].id]" :fallback="all.model||commonModel" hint="沿用" @change="v=>Object.assign(byPerson[store.members[0].id],v)"/>
    </template>
    <p class="hint">{{r.direct?'仅本次使用。':'本次全体使用，个别成员的临时选择优先。'}}{{preview.interjection?'本次补充不改变已安排的接力，设置留给下一轮。':store.busy?'已开始的回复保持原设置。':''}}{{r.demo?'演示会话使用本地模拟回复。':''}}</p>
    <details v-if="!r.direct" class="temporary-custom">
     <summary>为个别成员设置{{customCount?' · 已设置 '+customCount+' 人':''}}</summary>
     <div v-for="p in store.members" :key="p.id" class="temporary-row">
      <div class="row"><Portrait :avatar="p.avatar" :name="p.name" :color="p.color" :size="28"/><strong class="trim">{{p.name}}</strong>
       <small class="trim grow">{{modelName(incoming(p.id).model)}}{{incoming(p.id).effort?' · '+effortName(incoming(p.id).effort):''}}</small>
       <button class="link" @click="Object.assign(byPerson[p.id],empty)">清除</button>
      </div>
      <Choice :value="byPerson[p.id]" :fallback="all.model||p.membership.model||p.model||store.defaults.model" hint="沿用" @change="v=>Object.assign(byPerson[p.id],v)"/>
     </div>
    </details>
    <p v-if="!plan.length" class="hint">{{preview.conflict?'回复范围待确认。':'选择回复人后可查看实际配置。'}}</p>
    <template v-else>
     <div class="row"><strong class="trim grow">{{preview.interjection?'后续设置预览':preview.mode==='free'?'先回答':'本条回复'}} · {{plan.map(c=>label(c.id)).join('、')}}</strong><span v-if="mixed" class="tag">模型或强度不同</span></div>
     <p class="danger" v-for="item of plan.filter(c=>c.incompatible)" :key="item.id">{{label(item.id)}} · {{item.unavailable?'当前模型不可用':'强度与此模型不兼容'}}，请重新选择。</p>
     <details class="temporary-overview note plan" :open="mixed">
      <summary>{{mixed?'查看各成员选择与来源':modelName(plan[0].model)+(plan[0].effort?' · '+effortName(plan[0].effort):'')+' · 查看来源'}}</summary>
      <div class="plan-line" v-for="item of plan" :key="item.id">
       <strong>{{label(item.id)}}</strong><div>{{modelName(item.model)}} · {{item.source}}<small v-if="item.effort">思考{{effortName(item.effort)}} · {{item.effortSource}}</small>
       <small v-if="!r.demo&&item.images!==undefined">{{item.images?'支持':'不支持'}}图片输入</small></div>
      </div>
     </details>
    </template>
   </div>
   <footer class="modal-footer"><button class="link" @click="reset">全部重置</button><div class="grow"></div><button class="outline" @click="close">取消</button><button class="primary" :disabled="plan.some(c=>c.incompatible)" @click="apply">应用到本次</button></footer>
  </template>
  <template v-else-if="ui.modal==='settings'">
   <div class="modal-body scroll stack">
    <label class="field">会话名称<input v-model="settings.name" maxlength="56"></label>
    <label class="field">简介<textarea v-model="settings.description" rows="2"></textarea></label>
    <label class="row"><input type="checkbox" v-model="settings.pinned">置顶会话</label>
    <label class="row"><input type="checkbox" v-model="settings.archived">移入归档</label>
    <template v-if="!r.demo">
     <h3>默认工作区</h3>
     <div class="row"><button class="outline grow" :title="settings.workspace" @click="attempt(async()=>{settings.workspace=await bridge.pickFolder()||settings.workspace})"><FolderOpen :size="16"/><span class="trim">{{settings.workspace||'应用独立工作区'}}</span></button><button v-if="settings.workspace" class="link" @click="settings.workspace=''">重置</button></div>
     <p class="hint">工作权限默认跟随人物卡，可在成员设置单独更改。未授权时只读。</p>
    </template>
    <p v-else class="note">本地演示不会连接真实模型，也不会进入旧会话。需要实际执行时，请新建真实 Codex 会话。</p>
   </div>
   <footer class="modal-footer"><button class="link danger" @click="dialog('deleteRoom',r.id)">删除会话</button><div class="grow"></div><button class="outline" @click="close">取消</button><button class="primary" :disabled="!settings.name.trim()" @click="save">保存设置</button></footer>
  </template>
  <div v-else-if="ui.modal==='addTo'" class="modal-body scroll stack">
   <p v-if="!groups.length" class="hint">暂无可加入的群聊。</p>
   <button v-for="room in groups" :key="room.id" class="row pick-row" @click="join(room.id)"><RoomIcon :room="room" :size="32"/><strong class="grow trim">{{room.name}}</strong><small>{{room.demo?'本地演示':'Codex'}} · {{room.members.length}} 人</small></button>
   <button class="outline" @click="ui.inviteDirect=false;dialog('room',ui.selected)">新建群聊</button>
  </div>
  <template v-else-if="ui.modal==='approval'">
   <template v-if="approval?.approval&&origin===approval.approval.id">
    <div class="modal-body scroll stack break">
     <h3>{{approval.approval.title}}</h3>
     <p>{{label(approval.personId)}} · {{modelName(approval.model)}} · {{effortName(approval.effort)}}</p>
     <p>{{approval.cwd||'应用独立工作区'}} · {{approval.allowWrite?'本次可写':'只读'}}</p>
     <div v-if="approval.files?.length"><h3>输入资料</h3>
      <p v-for="file in approval.files" :key="file.id" class="hint break">{{file.path||file.name}}</p>
     </div>
     <div class="note">{{approval.approval.detail}}</div>
     <p class="hint">{{approval.prompt}}</p>
    </div>
    <footer class="modal-footer"><button :disabled="deciding" class="link danger" @click="decide('cancel')">停止任务</button><div class="grow"></div><button :disabled="deciding" class="outline" @click="decide('decline')">拒绝</button><button :disabled="deciding" class="primary" @click="decide('accept')">仅批准这次</button></footer>
   </template>
   <p v-else class="modal-body">该审批已失效，请查看最新任务状态。</p>
  </template>
 </section>
</div>
</template>
