<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, onUnmounted, watch, type Component } from 'vue'
import { Search, Bell, X } from 'lucide-vue-next'
import { store } from './store'
import { ui, connected, close, dialog } from './components/ui'
import {themeStyle,look} from './components/theme'
import ChatDesk from './components/ChatDesk.vue'
import Library from './components/Library.vue'
import Tools from './components/Tools.vue'
import Dialogs from './components/Dialogs.vue'


const studios = import.meta.glob<{default:Component}>('./workflow/FlowStudio.vue')
const loadStudio = Object.values(studios)[0]
const Flow = loadStudio ? defineAsyncComponent(loadStudio) : null
import { primary,bottom,go,changeMode,back,modeIcon,pending,otherJobs } from './components/navigation'
import {modes,titles} from './core/interaction'
import {useInkJobs} from './painting/jobs'

const ink=useInkJobs()
store.setForeground(()=>ui.page==='chat'&&!ui.modal&&!document.querySelector('dialog[open]'))
store.setPaintingBusy(id=>ink.jobs.some(job=>!job.external&&!job.legacy&&job.mode==='live'&&
 ['starting','running','paused'].includes(job.status)&&job.artistId===id))
watch(()=>ui.modal,store.cancelIdle,{flush:'sync'})
const paintings=import.meta.glob<{default:Component}>('./painting/CreativeStudio.vue')
const loadPainting=Object.values(paintings)[0]
const Painting=loadPainting?defineAsyncComponent(loadPainting):null
const place=computed(()=>[...primary,...bottom].find(item=>item.id===ui.page)?.label)
const jobsLabel=computed(()=>pending.value.length?pending.value.length+' 项审批':otherJobs.value.length+' 项后台任务')
const unread=computed(()=>store.rooms.reduce((s,r)=>s+(r.archived?0:r.unread),0))

function keydown(e:KeyboardEvent){
 if(e.isComposing||e.keyCode===229||e.defaultPrevented||document.querySelector('dialog[open]'))return
 if(e.key==='Escape' && ui.modal){e.preventDefault();close();return}
 if(ui.modal||e.keyCode===229||!(e.ctrlKey||e.metaKey)||e.shiftKey||e.altKey)return
 const editable=e.target instanceof HTMLElement&&e.target.closest('input,textarea,select,[contenteditable=true]')
 if(!editable||e.target instanceof HTMLElement&&e.target.matches('textarea[data-composer]')){
  if(e.key==='Tab'){e.preventDefault();back();return}
  const mode=modes[Number(e.key)-1]
  if(mode){e.preventDefault();changeMode(mode);return}
  if(e.key.toLowerCase()==='k'){e.preventDefault();dialog('switcher');return}
 }
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'&&ui.page==='chat'&&!store.room.blank){
  e.preventDefault();ui.right='search'; window.setTimeout(()=>document.querySelector<HTMLInputElement>('#message-search')?.focus(),30)
 }
}
onMounted(()=>{window.addEventListener('keydown',keydown);void ink.init()})
onUnmounted(()=>window.removeEventListener('keydown',keydown))
watch(()=>ui.page,(page,previous)=>{
 if(previous==='chat'&&page!=='chat')store.leaveChat()
 else store.cancelIdle()
 if(ui.modal)close()
},{flush:'sync'})
function review(){(pending.value[0]||otherJobs.value[0])?.open()}
</script>
<template>
<main class="roundtable" :data-theme="ui.theme" :data-frame="look.frame" :style="themeStyle">
 <nav class="rail">
  <img v-if="ui.logo" class="brand" :src="ui.logo" alt="圆桌"><img v-else class="brand" src="/roundtable.svg" alt="圆桌">
  <button v-for="item in primary" :key="item.id" :class="{active:ui.page===item.id}" @click="go(item.id)">
    <component :is="item.icon" :size="22" :stroke-width="1.85"/>
    <span>{{item.label}}</span>
    <b v-if="item.id==='painting'&&ink.activeCount">{{ink.activeCount}}</b>
    <b v-if="item.id==='chat'&&unread">{{unread>99?'99+':unread}}</b>
  </button>
  <div class="grow"></div>
  <button v-for="item in bottom" :key="item.id" :class="{active:ui.page===item.id}" @click="go(item.id)">
   <component :is="item.icon" :size="21" :stroke-width="1.8"/>
   <span>{{item.label}}</span>
   <i v-if="item.id==='connections'" class="signal" :class="{on:connected}"></i>
  </button>
 </nav>
 <div v-if="!store.ready" class="empty grow">正在读取本地资料…</div>
 <template v-else>
  <div class="workspace-shell grow">
  <div v-if="ui.page==='chat'&&(store.readOnly||store.saveError)" class="row chat-save-alert" role="alert">
   <span v-if="store.readOnly">读取失败 · 已暂停保存</span>
   <template v-else>保存失败，暂时不要退出。<button class="link" @click="store.clearError();store.flush()">重试保存</button></template>
  </div>
  <div class="mode-strip" v-if="ui.page!=='chat'">
   <div class="row mode-segments">
    <button v-for="(m,i) in modes" :key="m" :aria-pressed="store.room.interaction===m" :title="titles[m]+' · Ctrl+'+(i+1)" class="row" @click="changeMode(m)">
     <component :is="modeIcon[m]" :size="16"/>{{titles[m]}}
    </button>
   </div>
   <span class="grow trim location">{{place}}</span>
   <span class="danger" v-if="store.readOnly">读取失败 · 已暂停保存</span>
   <button class="danger link" v-else-if="store.saveError" @click="store.clearError();store.flush()">保存失败 · 重试</button>
   <button v-if="pending.length||otherJobs.length" :class="['row','summary-bell',{alert:pending.length}]" @click="review"><Bell :size="15"/>{{jobsLabel}}</button>
   <button class="row quick-jump" aria-label="快速切换" title="快速切换 Ctrl+K，返回最近位置 Ctrl+Tab" @click="dialog('switcher')"><Search :size="15"/><span>快速切换</span><kbd>Ctrl K</kbd></button>

  </div>
  <div class="workspace-page">
  <ChatDesk v-if="ui.page==='chat'"/>
  <div v-else-if="ui.page==='painting'" class="studio"><Painting v-if="Painting"/><div v-else class="empty">未安装创作画室。</div></div>
  <Library v-else-if="ui.page==='library'"/>

  <div class="empty grow" v-else-if="ui.page==='workflow'&&store.room.blank">先创建会话，再为成员安排工作流。<button class="link" @click="go('chat')">新建会话</button></div>
  <template v-else-if="ui.page==='workflow'">
   <div class="studio"><Flow v-if="Flow"/><div v-else class="empty">当前版本未包含工作流画布。</div></div>
  </template>
  <Tools v-else/>
  </div>
  </div>
  <Dialogs v-if="ui.modal" :key="ui.modalKey"/>
 </template>
 <div v-if="store.error||ui.toast" class="toast" :class="{bad:store.error||ui.toastError}" role="status">
  {{(store.error||ui.toast).replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/,'')}}
  <button class="icon" aria-label="关闭提示" @click="store.clearError();ui.toast=''"><X :size="15"/></button>
 </div>
</main>
</template>
