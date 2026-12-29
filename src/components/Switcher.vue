<script setup lang="ts">
import {computed,ref,onMounted,nextTick} from 'vue'
import {Search,CornerDownLeft} from 'lucide-vue-next'
import {store} from '../store'
import {modes,titles} from '../core/interaction'
import {ui,close,dialog,openRoom} from './ui'
import {changeMode,go,recent,back,primary,bottom,showFlow} from './navigation'
import {useInkJobs} from '../painting/jobs'
const ink=useInkJobs()
const pageList=[...primary,...bottom]
const query=ref(''),selected=ref(0),input=ref<HTMLInputElement>()
const matches=computed(()=>{
 const term=query.value.trim().toLowerCase()
 const actions=[
  ...recent.value.slice(0,4).map(pos=>({title:(store.rooms.find(r=>r.id===pos.room)?.name||'')+' · '+titles[pos.mode]+' · '+pageList.find(p=>p.id===pos.page)?.label,kind:'最近',open:()=>back(pos)})),
  ...modes.map(m=>({title:titles[m],kind:'模式',open:()=>changeMode(m)})),
  ...store.rooms.map(r=>({title:r.name,kind:r.direct?'单聊':'群聊',open:()=>openRoom(r.id)})),
  ...store.rooms.filter(r=>r.workspace).map(r=>({title:r.name+' · '+r.workspace,kind:'项目',open:()=>{openRoom(r.id);go('workflow')}})),
  ...store.rooms.flatMap(r=>r.workflows.map(w=>({title:w.name+' · '+r.name,kind:'工作流',open:()=>showFlow(r.id,w.id)}))),
  ...store.people.map(p=>({title:p.name+' · '+(p.role||'人物卡'),kind:'人物',open:()=>dialog('editor',p.id)})),
  ...ink.jobs.map(job=>({title:job.name,kind:'画室作业',open:()=>{ink.openJob(job.id);go('painting')}})),
  ...pageList.map(item=>({title:item.label,kind:'功能',open:()=>go(item.id)})),
  {title:'编辑布局',kind:'功能',open:()=>{ui.page='chat';dialog('layout')}},
  {title:'新建群聊',kind:'功能',open:()=>{ui.inviteDirect=false;dialog('room')}},
  {title:'快速邀请',kind:'功能',open:()=>dialog('invite')},
 ]
 return actions.filter(a=>(a.kind+a.title).toLowerCase().includes(term)).slice(0,100)
})
onMounted(()=>nextTick(()=>input.value?.focus()))
function choose(index:number){const hit=matches.value[index];if(hit){close();hit.open()}}
function key(e:KeyboardEvent){
 if(e.isComposing||!matches.value.length)return
 if(e.key==='Enter'){e.preventDefault();choose(selected.value)}
 if(!['ArrowDown','ArrowUp'].includes(e.key))return
 e.preventDefault()
 selected.value=(selected.value+(e.key==='ArrowDown'?1:-1)+matches.value.length)%matches.value.length
 document.getElementById('rt-item-'+selected.value)?.scrollIntoView({block:'nearest'})
}
</script>
<template>
<div class="modal-body stack">
 <label class="search"><Search :size="17"/><input ref="input" v-model="query" @input="selected=0" placeholder="会话、人物、项目、画室任务或功能" @keydown="key"></label>
 <div class="switch-list scroll">
  <button v-for="(item,i) of matches" :id="'rt-item-'+i" :key="i" class="row" :class="{chosen:i===selected}" @click="choose(i)">
   <small>{{item.kind}}</small><span class="grow trim" :title="item.title">{{item.title}}</span><CornerDownLeft v-if="i===selected" :size="15"/>
  </button>
  <p class="empty" v-if="!matches.length">没有匹配的结果</p>
 </div>
</div>
</template>
<style scoped>.switch-list{height:min(51vh,450px)}button{border-radius:9px;padding:9px 13px;width:100%}button:hover,button.chosen{background:var(--tint);color:var(--accent)}button small{width:65px}</style>
