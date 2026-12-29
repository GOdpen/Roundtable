<script setup lang="ts">
import {cleanOverrides} from '../core/interaction'
import { computed, ref, watch } from 'vue'
import { Palette, Plus, Search, MessageCircle, UserRoundPlus, Pencil, ArrowUpRight, Download, Upload, Copy, Trash2 } from 'lucide-vue-next'
import { store } from '../store'
import { bridge, type AgentFile } from '../bridge'
import {ui,dialog,attempt,notify,modelName,effortName,openRoom} from './ui'
import Portrait from './Portrait.vue'
import Initiative from './Initiative.vue'
import MigrationDesk from './MigrationDesk.vue'
const transfer=ref<InstanceType<typeof MigrationDesk>>()
const query=ref(''),selected=ref(ui.focusId||store.people[0]?.id||'')
watch(selected,id=>{ui.focusId=id})
const visible=computed(()=>store.people.filter(p=>[p.name,p.role,p.personality,p.tone].join(' ').toLowerCase().includes(query.value.trim().toLowerCase())))
const active=computed(()=>visible.value.find(p=>p.id===selected.value)||visible.value[0])
const rooms=computed(()=>store.rooms.filter(r=>r.members.some(m=>m.personId===active.value?.id)))
const linked=ref<AgentFile>()
const inspecting=ref(false)
watch(()=>active.value?.agentFileId,async(id,_,onCleanup)=>{
 let current=true
 onCleanup(()=>{current=false})
 linked.value=undefined;inspecting.value=!!id
 if(!id)return
 try{const info=await bridge.agentFileInfo(id);if(current)linked.value=info}
 catch{if(current)linked.value=undefined}
 finally{if(current)inspecting.value=false}
},{immediate:true})
function newDirect(){
 const p=active.value;if(!p)return
 ui.inviteDirect=true;dialog('room',p.id)
}
function duplicate(){
 const p=active.value;if(!p)return
 const item=store.savePerson({...p,id:'',workspace:'',name:p.name+' 副本'})
 query.value='';selected.value=item.id;dialog('editor',item.id)
}
function remove(){
 if(active.value)dialog('deleteCard',active.value.id)
}
function selectImported(id:string){
 if(!store.person(id))return
 selected.value=id;query.value='';ui.focusId=id
}
</script>
<template>
<section class="tool-page characters">
 <header class="page-heading row">
  <div class="grow"><h1>人物库</h1><p>在不同会话中复用人物卡，记忆由每个群单独保存。</p></div>
  <button class="outline" @click="transfer?.start('cards')" title="可多选人物卡 JSON 或选取配置文件"><Upload :size="15"/>导入人物卡</button>
  <button class="outline" @click="transfer?.start('export',active?.id)"><Download :size="15"/>批量导出</button>
  <button class="primary" @click="dialog('editor')"><Plus :size="16"/>新建人物</button>
 </header>
 <MigrationDesk ref="transfer" @person="selectImported"/>
 <div class="character-grid">
  <aside class="character-list scroll">
   <label class="search"><Search :size="16"/><input v-model="query" placeholder="搜索人物、职责"></label>
   <button v-for="p in visible" :key="p.id" class="row" :class="{chosen:p.id===active?.id}" @click="selected=p.id">
    <Portrait :name="p.name" :avatar="p.avatar" :color="p.color" :size="44"/>
    <div class="grow"><strong class="trim">{{p.name}}</strong><div class="trim muted small">{{p.role||'暂无职责'}}</div></div>
   </button>
   <p v-if="!visible.length" class="empty">没有匹配的人物</p>
  </aside>
  <section v-if="active" class="person-profile scroll">
   <div class="profile-banner row" :style="{'--tint-color':active.color}">
    <Portrait :avatar="active.avatar" :name="active.name" :color="active.color" :size="96"/>
    <div class="grow"><h1 class="trim">{{active.name}}</h1><p class="trim">{{active.role||'暂无职责'}}</p><div class="row"><span class="tag">{{modelName(active.model)}}</span><span class="tag">思考 · {{effortName(active.effort)}}</span></div></div>
    <div class="profile-actions"><button class="primary" @click="newDirect"><MessageCircle :size="16"/>发起单聊</button><button class="outline" @click="dialog('addTo',active.id)"><UserRoundPlus :size="16"/>加入群聊</button></div>
   </div>
   <div class="profile-columns">
    <div class="panel">
     <div class="row spread"><h2>人物设定</h2><button class="link" @click="dialog('editor',active.id)"><Pencil :size="14"/>编辑与试聊</button></div>
     <dl><dt>性格与背景</dt><dd>{{active.personality||'尚未填写'}}</dd><dt>说话语气</dt><dd>{{active.tone||'尚未填写'}}</dd><dt>行为指令 · AGENTS</dt><dd>{{active.agents||'尚未填写'}}</dd><dt>本地指令文件</dt><dd class="row">
      <button v-if="linked" class="link" :title="linked.path" @click="attempt(()=>bridge.revealAgentFile(linked!.id))">已关联 · {{linked.name}}<ArrowUpRight :size="14"/></button>
      <span v-else :class="{danger:active.agentFileId&&!inspecting}">{{inspecting?'正在检查…':active.agentFileId?'关联不可用，请重新选择':'未关联'}}</span>
     </dd><dt>示例对话</dt><dd class="sample">{{active.examples||'尚未填写'}}</dd></dl>
    </div>
    <div class="panel"><img v-if="active.portrait" class="library-art" :src="active.portrait" :alt="active.name+'的立绘'"><h2>所在会话</h2>
     <button v-for="r in rooms" :key="r.id" class="room-link row" @click="openRoom(r.id)"><div class="grow"><strong class="trim">{{r.name}}</strong><small>{{r.demo?'本地演示':r.members.find(m=>m.personId===active.id)?.sourceThreadId?'旧聊分支':'独立记忆'}}</small></div><ArrowUpRight :size="16"/></button>
     <p v-if="!rooms.length" class="hint">尚未加入会话</p>
     <Initiative :key="active.id" :person="active"/>
     <div class="rule"></div>
     <div class="card-ops">
      <button class="link" @click="ui.studioPersonId=active.id;ui.page='painting'"><Palette :size="14"/>制作头像</button>
      <button class="link" @click="duplicate"><Copy :size="14"/>复制人物卡</button>
      <button class="link" @click="attempt(()=>bridge.exportJson(active.name+'.json',{ ...active,workspace:undefined,overrides:cleanOverrides(active,true),agentFileId:undefined }))"><Download :size="14"/>导出人物卡</button>
      <button class="link danger" @click="remove"><Trash2 :size="14"/>删除人物卡</button>
     </div>
    </div>
   </div>
  </section>
 </div>
</section>
</template>
